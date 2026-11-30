import {expect, test} from 'bun:test';
import {createHash, randomUUID} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {convertSessionRows} from '../src/convert-stream.ts';
import {load, save} from '../src/image.ts';
import {rowsFromFile, writeJsonRows} from '../src/session-io.ts';
import {canonical, Store} from '../src/store.ts';
import type {Harness, Json, RecordValue} from '../src/types.ts';

const hosts: Harness[] = ['codex', 'dsh', 'pi', 'claude'];
const shellName = {codex:'exec_command', dsh:'bash', pi:'bash', claude:'Bash'};
const question = '启动控制台。';
const answer = '已启动并打开原版控制台，本地页面正常。未启动测试任务。';
const followup = '请保留示例占位符 <API_TOKEN>。';
const finalAnswer = '示例占位符已保留。';
const ambient = '<environment_context><workspace_roots>one,two</workspace_roots><subagents>ready</subagents></environment_context>';
const browser = '<external_browser_tabs><in-app-browser-context source="ambient-ui-state">preview</in-app-browser-context></external_browser_tabs>';
const resultText = 'console ready';
const toolId = 'call_console';

function sourceNative(host: Harness, cwd: string): RecordValue[] {
  const sid = randomUUID();
  const tool = shellName[host];
  const args: RecordValue = host==='codex' ? {cmd:'printf "console ready"'} : {command:'printf "console ready"'};
  if (host==='dsh') args.description = 'Check the local console';
  const messages: RecordValue[] = [
    {role:'user',content:ambient}, {role:'user',content:browser},
    {role:'user',content:'# Files mentioned by the user:\n## paper.md (/fixtures/paper.md)\n\n'+question},
    {role:'assistant',content:[{type:'toolCall',id:toolId,name:tool,arguments:args}],stopReason:'toolUse'},
    {role:'toolResult',toolCallId:toolId,toolName:tool,content:[{type:'text',text:resultText}],isError:false},
    {role:'assistant',content:answer},
    {role:'user',content:'<system-reminder>editor metadata</system-reminder>\n'+followup},
    {role:'assistant',content:finalAnswer},
  ];
  const rows = [...convertSessionRows({},messages,{},host,cwd,sid,[])];
  if(host==='codex'){
    const header=rows[0].payload as RecordValue;
    Object.assign(header,{cli_version:'0.166.0-alpha.6',originator:'Codex Desktop',source:'vscode'});
  }
  if(host!=='claude') return rows;
  // Claude checkpoints are built from its checksummed request ledger and the
  // matching final response, not solely from the UI transcript.
  const hash = (value:Json) => createHash('sha256').update(canonical(value)).digest('hex');
  const shape = {system:[],tools:[{name:'Bash',input_schema:{type:'object',properties:{command:{type:'string'}},required:['command']}}]};
  const params = {model:'test-model',max_tokens:100};
  const last=rows.pop()!;
  const wire = rows.filter(r=>r.type==='user'||r.type==='assistant').map(r=>{
    const m=r.message as RecordValue;
    return {role:m.role,content:m.content};
  });
  const requestRef=randomUUID();
  return [...rows,{type:'api-request-shape',sessionId:sid,shape,shapeHash:hash(shape)},
    {type:'api-request',sessionId:sid,id:requestRef,shapeHash:hash(shape),params,keep:0,tail:wire.map(hash),
      cacheControl:[],requestDigest:hash({...params,...shape,messages:wire})},
    {...last,requestRef,apiBlockIndex:0}];
}

// Read the target transcript itself. In particular, Claude tool results have
// role user, DSH repeats tool IDs in lifecycle events, and Codex has an echo
// event stream alongside response_item. Only the chat lane counts as a bubble.
function nativeSurface(host:Harness, rows:Iterable<RecordValue>) {
  const conversation: {role:string,text:string}[] = [];
  const calls: {id:string,name:string}[] = [];
  const results: {id:string,text:string}[] = [];
  const textOf = (value:Json) => typeof value==='string' ? value :
    (value as RecordValue[]).filter(b=>['text','input_text','output_text'].includes(String(b.type))).map(b=>b.text).join('');
  const call = (id:Json,name:Json) => calls.push({id:String(id),name:String(name)});
  const result = (id:Json,value:Json) => results.push({id:String(id),text:textOf(value)});
  for (const row of rows) {
    let msg:RecordValue;
    if (host==='dsh') {
      const data=row.data as RecordValue;
      if(row.type==='tool/call'){call(data.callId,data.name);continue;}
      if(row.type==='tool/result'){const item=data.message as RecordValue; result(item.toolCallId,item.content);continue;}
      if(row.type==='user/message')msg=data;
      else if(row.type==='assistant/message')msg=data.message as RecordValue;
      else continue;
    } else if(host==='codex'){
      if(row.type!=='response_item')continue;
      msg=row.payload as RecordValue;
      if(msg.type==='function_call'){call(msg.call_id,msg.name);continue;}
      if(msg.type==='function_call_output'){result(msg.call_id,msg.output);continue;}
      if(msg.type!=='message')continue;
    } else {
      if(row.isMeta || !row.message)continue;
      msg=row.message as RecordValue;
      if(msg.role==='toolResult'){result(msg.toolCallId,msg.content);continue;}
      if(Array.isArray(msg.content)) for(const block of msg.content as RecordValue[]){
        if(block.type==='tool_use'||block.type==='toolCall')call(block.id,block.name);
        if(block.type==='tool_result')result(block.tool_use_id,block.content);
      }
    }
    if(msg.role!=='user' && msg.role!=='assistant')continue;
    const blocks=msg.content;
    if(Array.isArray(blocks) && blocks.length && !(blocks as RecordValue[]).some(b=>['text','input_text','output_text'].includes(String(b.type))))continue;
    conversation.push({role:msg.role,text:textOf(blocks)});
  }
  return {conversation,calls,results};
}

for (const source of hosts) for (const target of hosts.filter(h=>h!==source)) {
  test(`${source} → ${target} preserves the source archive and projects only human dialogue and paired tool events`,()=>{
    const dir=mkdtempSync(join(tmpdir(),'capsule-chat-matrix-'));
    try {
      const cwd=join(dir,'project');
      mkdirSync(cwd);
      const session=join(dir,source==='dsh'?'session.v4.jsonl':'session.jsonl');
      writeJsonRows(session,sourceNative(source,cwd));
      const store=new Store(join(dir,'store'));
      const {image}=save(store,{harness:source,workspace:cwd,session,statCache:false});
      const restored=load(store,image,join(dir,'receiver'),target);
      const archive=readFileSync(join(restored.directory,'source-native.jsonl'),'utf8');
      expect(archive).toContain(ambient);
      expect(archive).toContain('<external_browser_tabs>');
      expect([...rowsFromFile(join(restored.directory,'source-native.jsonl'))]).toEqual([...rowsFromFile(session)]);
      const view=JSON.parse(readFileSync(join(restored.directory,'view.json'),'utf8')).messages as RecordValue[];
      const projectedText=JSON.stringify(view.filter(row=>row.role==='user'||row.role==='assistant'));
      for(const wrapper of ['<environment_context>','<external_browser_tabs>','<system-reminder>','# Files mentioned by the user:']){
        expect(projectedText).not.toContain(wrapper);
      }
      expect(projectedText).toContain(followup);
      const observed=nativeSurface(target,rowsFromFile(restored.session));
      expect(observed.conversation).toEqual([
        {role:'user',text:question},{role:'assistant',text:answer},
        {role:'user',text:followup},{role:'assistant',text:finalAnswer},
      ]);
      expect(observed.calls).toEqual([{id:toolId,name:shellName[target]}]);
      expect(observed.results.map(r=>r.id)).toEqual([toolId]);
      expect(observed.results[0].text).toContain(resultText);
    } finally {rmSync(dir,{recursive:true,force:true});}
  });
}
