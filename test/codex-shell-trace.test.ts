import {expect,test} from 'bun:test';
import {codexShellScript,codexShellResults} from '../src/harnesses/codex/shell-trace.ts';
import {rewriteToolMessages} from '../src/migration/conversion/dialect.ts';
import type {RecordValue} from '../src/types.ts';

const one="tools.exec_command({cmd:'printf hello', workdir:'src', max_output_tokens:300})";
const two="tools.exec_command({cmd:'pwd'})";
const wrap=(code:string,name='exec'):RecordValue=>({role:'assistant',content:[{type:'toolCall',id:'trace',name,arguments:name==='exec'?{input:code}:{code}}]});
const output=(text:string):RecordValue=>({role:'toolResult',toolCallId:'trace',content:[{type:'text',text}],isError:false});
const frame=(output:string,code=0)=>JSON.stringify({chunk_id:'example',wall_time_seconds:0.01,exit_code:code,output});
const message=(text:string):RecordValue=>({role:'assistant',content:[{type:'text',text}]});

test('literal code-mode shell programs are inspected in full and never evaluated',()=>{
  for(const script of [
    'text(await '+one+');', 'nodeRepl.write((await '+one+').output);',
    'const result = await '+one+'; text(result.output);',
  ])expect(codexShellScript(script)).toEqual([{cmd:'printf hello',workdir:'src',max_output_tokens:300}]);
  expect(codexShellScript('text(await Promise.all(['+one+','+two+']));')?.length).toBe(2);
  expect(codexShellScript('text(await '+one+');text(await '+two+');')?.length).toBe(2);
  for(const script of ['text(await tools.exec_command({cmd:process.env.CMD}));',
    'text(await tools.exec_command({cmd:`pwd ${variable}`}));','if(false) text(await '+one+');',
    'text(await '+one+'); sideEffect();','text(await tools.exec_command({...defaults,cmd:"pwd"}));',
    'const text=await '+one+'; text(text);','const tools=await '+one+'; text(tools);',
    'const out=await '+one+'; text(other);','const out=await '+one+'; text(out); text(out);',
    'text(await tools.exec_command({get cmd(){return "pwd"}}));','text(await tools.exec_command({["cmd"]:"pwd"}));',
    'text(await tools.exec_command({cmd:"pwd",cmd:"ls"}));','text(await tools.exec_command({__proto__:null,cmd:"pwd"}));',
  ])expect(codexShellScript(script)).toBeUndefined();
});

test('Desktop shell and opaque plugin activity survive as matched native blocks',()=>{
  const code='text(await '+one+')';
  const raw='Script completed\nWall time: 0.1 seconds\nOutput:\n'+frame('hello')+'\n'+frame(' world',7);
  for(const target of ['dsh','pi','claude'] as const){
    for(const name of ['exec','js','js_repl']){
      const changes:string[]=[];
      const rows=[...rewriteToolMessages([wrap(code,name),output(raw),message('Done.')],'codex',target,'/target',changes,{sourceCwd:'/source',pathMappings:[['/source','/target']]})];
      const [block]=rows[0].content as RecordValue[];
      expect(block.type).toBe('toolCall');expect(block.name).toBe(target==='claude'?'Bash':'bash');
      expect(JSON.stringify(block.arguments)).toContain('printf hello');
      expect(JSON.stringify(block.arguments)).toContain('/target/src');
      expect(rows[1]).toMatchObject({role:'toolResult',toolName:block.name,toolCallId:block.id,isError:true,content:[{type:'text',text:'hello world'}]});
      expect(rows[2]).toEqual(message('Done.'));
      expect(JSON.stringify(rows)).not.toContain('chunk_id');
    }
    for(const name of ['js','spawn_agent','mcp__research__inspect']){
      const rows=[...rewriteToolMessages([wrap('canRunOnlyInSource()',name),output(raw),message('Done.')],'codex',target,'/work',[],{})];
      expect(rows[0].content).toEqual([{type:'toolCall',id:'trace',name,arguments:{code:'canRunOnlyInSource()'}}]);
      expect(rows[1]).toMatchObject({role:'toolResult',toolCallId:'trace',content:[{type:'text',text:raw}]});
      expect(rows[2]).toEqual(message('Done.'));
      expect(JSON.stringify(rows)).toContain('canRunOnlyInSource');
      expect(JSON.stringify(rows)).toContain('chunk_id');
    }
  }
});

test('compound calls have distinct paired results and ambiguous output stays archived',()=>{
  const code='text(await Promise.all(['+one+','+two+']));';
  const events=[...rewriteToolMessages([wrap(code),output('['+frame('first')+','+frame('second',3)+']')],'codex','dsh','/work',[],{})];
  const [a,b]=events[0].content as RecordValue[];
  expect(a.id).not.toBe(b.id);
  expect(events[1]).toMatchObject({toolCallId:a.id,isError:false,content:[{type:'text',text:'first'}]});
  expect(events[2]).toMatchObject({toolCallId:b.id,isError:true,content:[{type:'text',text:'second'}]});
  const detail=[{type:'text',text:frame('unassigned')}];
  expect(codexShellResults(detail,2,false).map(r=>r.text)).toEqual(Array(2).fill('Output retained in the source archive.'));
});
