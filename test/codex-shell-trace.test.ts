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
      const rows=[...rewriteToolMessages([wrap(code,name),output(raw),message('Done.')],'codex',target,'/target',changes,
        {sourceCwd:'/source',pathMappings:[['/source','/target']],availableTargetTools:target==='dsh'?['bash']:undefined})];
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

test('code-mode chunks keep a unique exit code regardless of output ordering',()=>{
  const plain=JSON.stringify({chunk_id:'x',output:'tail',exit_code:null});
  const status=(chunks:string[])=>codexShellResults([{type:'text',text:chunks.join('\n')}],1,false)[0].details?.processStatus;
  for(const chunks of [[plain,frame('failed',3)],[frame('failed',3),plain]])
    expect(status(chunks)).toEqual({state:'exited',source:'codex-desktop',exitCode:3});
  expect(status([frame('first',0),frame('second',3)])).toEqual({state:'unknown',source:'codex-desktop'});
  expect(status([plain])).toEqual({state:'unknown',source:'codex-desktop'});
});

test('Desktop text block boundaries do not erase a split frame or transport header',()=>{
  const raw='Script completed\nOutput:\n'+frame('body',7);
  for(const split of [6,raw.indexOf('chunk_id')+2,raw.indexOf('body')+1]){
    const content=[raw.slice(0,split),raw.slice(split)].map(text=>({type:'text',text}));
    expect(codexShellResults(content,1,false)[0]).toMatchObject({
      text:'body',error:true,details:{processStatus:{state:'exited',exitCode:7}}});
  }
  const blocks=[frame('a',0),frame('b',9)].map(text=>({type:'text',text}));
  expect(codexShellResults(blocks,2,false).map(r=>r.error)).toEqual([false,true]);
});

test('Desktop scripts that print only stdout cannot establish a process exit from that text',()=>{
  for(const code of ['text((await '+one+').output)','const r=await '+one+'; text(r.output)',
    'const out=(await '+one+').output; text(out)']){
    const printed=frame('ordinary stdout',0);
    const [,result]=rewriteToolMessages([wrap(code),output(printed)],'codex','pi','/work',[],{});
    expect(result).toMatchObject({content:[{type:'text',text:printed}],details:{processStatus:{state:'unknown'}}});
  }
});

test('JS REPL distinguishes a full shell frame from identical JSON in stdout',()=>{
  const raw=JSON.stringify({chunk_id:'example',exit_code:7,output:'verified-path'});
  for(const stdout of [true,false]){
    const code='const shell = await '+two+'; nodeRepl.write(shell'+(stdout?'.output':'')+');';
    const [,result]=rewriteToolMessages([wrap(code,'js_repl'),output(raw)],'codex','pi','/work',[],{});
    expect(result).toMatchObject({
      content:[{type:'text',text:stdout?raw:'verified-path'}],isError:!stdout,
      details:{processStatus:stdout?{state:'unknown'}:{state:'exited',exitCode:7}},
    });
  }
});

test('a PowerShell-only DSH keeps the Desktop invocation and does not invent a Bash result',()=>{
  const script='text(await '+one+');',raw=frame('only data',3);
  const rows=[...rewriteToolMessages([wrap(script),output(raw)],'codex','dsh','/work',[],{availableTargetTools:['pwsh']})];
  expect(rows[0].content).toEqual([{type:'toolCall',id:'trace',name:'exec',arguments:{input:script}}]);
  expect(rows[1]).toMatchObject({role:'toolResult',toolName:'exec',toolCallId:'trace',content:[{type:'text',text:raw}]});
  expect(rows[1].details).toBeUndefined();
});

test('compound calls have distinct paired results and ambiguous output stays archived',()=>{
  const code='text(await Promise.all(['+one+','+two+']));';
  const events=[...rewriteToolMessages([wrap(code),output('['+frame('first')+','+frame('second',3)+']')],'codex','dsh','/work',[],{availableTargetTools:['bash']})];
  const [a,b]=events[0].content as RecordValue[];
  expect(a.id).not.toBe(b.id);
  expect(events[1]).toMatchObject({toolCallId:a.id,isError:false,content:[{type:'text',text:'first'}]});
  expect(events[2]).toMatchObject({toolCallId:b.id,isError:true,content:[{type:'text',text:'second'}]});
  const detail=[{type:'text',text:frame('unassigned')}];
  expect(codexShellResults(detail,2,false).map(r=>r.text)).toEqual(Array(2).fill('Output retained in the source archive.'));
});
