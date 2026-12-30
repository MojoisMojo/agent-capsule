import type {RecordValue} from '../src/types.ts';
import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureCodexSpool,codexFromView,codexId,codexRecord,CODEX_VERSION} from '../src/codex-rollout.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {translateBuiltinCall,translateBuiltinResult} from '../src/tool-dialects.ts';
import {validateNativeStream} from '../src/harnesses/formats.ts';

const roots:string[]=[];
function dir(){const d=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-rollout-'));roots.push(d);return d;}
afterEach(()=>{for(const d of roots.splice(0))rmSync(d,{recursive:true,force:true});});
const meta=()=>codexRecord('session_meta',{id:codexId('test'),cwd:'/work',originator:'codex_exec',timestamp:'2000-01-01T00:00:00Z',cli_version:CODEX_VERSION});
const txt=(text:string)=>({type:'message',role:'user',content:[{type:'input_text',text}]});
function spool(rows:unknown[]){
  const root=dir(),file=join(root,'rollout.jsonl'),out=join(root,'spool');mkdirSync(out);
  writeFileSync(file,rows.map(v=>JSON.stringify(v)+'\n').join(''));
  return captureCodexSpool(file,out);
}
test('Codex rejects malformed versions, sensitive state transitions and incomplete call lifecycles',()=>{
  const h=meta();(h.payload as any).cli_version='not-a-version';
  expect(()=>spool([h])).toThrow('CODEX_UNSUPPORTED_VERSION');
  expect(()=>validateNativeStream([Buffer.from(JSON.stringify(h)+'\n')],'codex')).toThrow('CODEX_UNSUPPORTED_VERSION');
  expect(()=>spool([meta(),codexRecord('event_msg',{type:'thread_rolled_back',num_turns:1})])).toThrow('CODEX_UNSUPPORTED_EVENT');
  expect(()=>spool([meta(),codexRecord('response_item',{type:'unknown_history_replacement'})])).toThrow('CODEX_UNSUPPORTED_RESPONSE_ITEM');
  expect(()=>spool([meta(),codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'call',arguments:'{'})])).toThrow('CODEX_MALFORMED_ARGUMENTS');
  expect(()=>spool([meta(),codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'call',arguments:'{}'})])).toThrow('CODEX_UNFLUSHED_TURN');
});
test('Codex retains new peripheral records but refuses nested history or tool operations',()=>{
  const sideband=codexRecord('event_msg',{type:'mcp_heartbeat',metadata:{peer:'connected',quota:{remaining:3}}});
  const notification=codexRecord('status_bar_update',{theme:'light',payload:{count:2}});
  const rows=[meta(),sideband,notification,codexRecord('response_item',txt('Still here'))];
  const captured=spool(rows);
  expect([...rowsFromFile(captured.nativePath)]).toEqual(rows);
  expect([...rowsFromFile(captured.messagesPath)].map(m=>m.content[0].text)).toEqual(['Still here']);
  expect(captured.notes.join(' ')).toContain('mcp_heartbeat, status_bar_update');
  for(const fields of [{future:{replacement_history:[]}}, {descriptor:[{type:'tool_result'}]}, {value:{encrypted_content:'opaque'}},
    {metadata:['user','Please revise the abstract']},{metadata:{argv:['echo','fixture']}},{metadata:{question:'Please revise the abstract'}}] as RecordValue[]){
    for(const [outer,inner] of [['event_msg','mcp_heartbeat'],['response_item','new_badge'],['status_bar_update','ui_status']]){
      expect(()=>spool([meta(),codexRecord(outer,{type:inner,...fields})])).toThrow();
    }
  }
  expect(()=>spool([meta(),codexRecord('response_item',{type:'additional_tools',tools:[{name:'demo',cmd:'echo fixture'}]})])).toThrow();
  expect(()=>spool([meta(),meta()])).toThrow('duplicate session metadata');
});
test('Codex effective projection resets at replacement_history, native retains source bytes and reasoning envelope',()=>{
  const reason={type:'reasoning',summary:[{type:'summary_text',text:'Brief summary'}],encrypted_content:'fixture-ciphertext'};
  const data=spool([meta(),codexRecord('response_item',txt('before compact')),codexRecord('compacted',{message:'summary',replacement_history:[txt('replacement'),reason]})]);
  const messages=[...rowsFromFile(data.messagesPath)];
  expect(messages.map(row=>row.content[0].text??row.content[0].thinking)).toEqual(['replacement','Brief summary']);
  expect(readFileSync(data.nativePath,'utf8')).toContain('before compact');
  const regenerated=[...codexFromView(messages,'/target',codexId('test'),[])];
  expect(regenerated.at(-1)?.payload).toEqual(reason);
});
test('multi-file Codex patch converts add, delete, anchor, repeated contexts, EOF and move to receiver-native operations',()=>{
  const root=dir();
  for(const target of ['pi','dsh'] as const){
    const cwd=join(root,target);mkdirSync(cwd);
    writeFileSync(join(cwd,'old.txt'),'first\nvalue\nsecond\nvalue\nending\n');
    writeFileSync(join(cwd,'delete.txt'),'obsolete\n');
    const patch='*** Begin Patch\n*** Add File: greeting.txt\n+hello\n*** Update File: old.txt\n*** Move to: nested/new.txt\n@@ second\n-value\n+replacement\n@@\n-ending\n+done\n*** End of File\n*** Delete File: delete.txt\n*** End Patch';
    const map=translateBuiltinCall('codex',target,'apply_patch',{input:patch});
    expect(map.calls.map(call=>call.name)).toEqual(['bash']);
    for(const call of map.calls) {
      if(call.name==='write')writeFileSync(join(cwd,String(call.args.path??call.args.file_path)),String(call.args.content));
      else execFileSync('/bin/sh',['-c',String(call.args.command)],{cwd});
    }
    expect(readFileSync(join(cwd,'nested','new.txt'),'utf8')).toBe('first\nvalue\nsecond\nreplacement\ndone\n');
    expect(readFileSync(join(cwd,'greeting.txt'),'utf8')).toBe('hello\n');
    expect(existsSync(join(cwd,'old.txt'))).toBe(false);
    expect(existsSync(join(cwd,'delete.txt'))).toBe(false);
  }
});
test('Codex literal heredoc envelopes honor native grammar, source-specific environments and aggregate outcomes',()=>{
  const body='*** Begin Patch\n*** Add File: x.txt\n+text\n*** Delete File: y.txt\n*** End Patch';
  for(const target of ['pi','dsh'] as const){
    const baseline=translateBuiltinCall('codex',target,'apply_patch',{input:body});
    for(const delimiter of ['EOF',"'EOF'",'"EOF"']){
      const input='<<'+delimiter+'\n'+body+'\nEOF';
      const mapped=translateBuiltinCall('codex',target,'apply_patch',{input});
      expect(mapped.calls).toEqual(baseline.calls);
      const content=[{type:'text',text:'fixture result body, including whitespace\n'}];
      for(const isError of [false,true]){
        const result=translateBuiltinResult(mapped,content,isError);
        expect(result.content).toEqual(content);
        if(isError)expect(result.audit.join(' ')).toContain('without assigning outcomes');
      }
    }
    expect(()=>translateBuiltinCall('codex',target,'apply_patch',{input:'<<CUSTOM\n'+body+'\nCUSTOM'})).toThrow('Invalid Codex patch envelope');
    const scoped=translateBuiltinCall('codex',target,'apply_patch',{input:body.replace('*** Add File:', '*** Environment ID: fixture-remote\n*** Add File:')});
    expect(scoped.category).toBe('unmappable');expect(scoped.calls).toEqual([]);
    expect(scoped.audit.join(' ')).toContain('environment ID');
    expect(scoped.visibleText).toBeUndefined();
  }
});

test('public share audit detects text confined to a Codex group result without echoing it',async()=>{
  const {save}=await import('../src/image.ts');
  const {Store}=await import('../src/store.ts');
  const {auditShare}=await import('../src/share-audit.ts');
  const root=dir(),cwd=join(root,'workspace'),session=join(root,'session.jsonl');
  mkdirSync(cwd);const h=meta();(h.payload as any).cwd=cwd;
  const term='DUMMY_PRIVATE_GROUP_RECEIPT';
  const patch='*** Begin Patch\n*** Add File: a.txt\n+ok\n*** Delete File: b.txt\n*** End Patch';
  const rows=[h,codexRecord('response_item',{type:'custom_tool_call',name:'apply_patch',call_id:'group',input:patch}),
    codexRecord('response_item',{type:'custom_tool_call_output',call_id:'group',output:'Exit code: 1\n'+term})];
  writeFileSync(session,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const store=new Store(join(root,'store')),image=save(store,{harness:'codex',runtime:'',workspace:cwd,session,ref:'fixture'}).image;
  const audit=auditShare(store,image,{denyTerms:[term]});
  expect(audit.counts['deny-term']).toBeGreaterThan(0);
  expect(JSON.stringify(audit)).not.toContain(term);
});
test('reverse edit, read and search become Codex exec_command; stateful terminals remain recorded',()=>{
  expect(translateBuiltinCall('pi','codex','edit',{path:'a.txt',edits:[{oldText:'a',newText:'b'}]}).calls[0].name).toBe('exec_command');
  expect(translateBuiltinCall('dsh','codex','read',{file_path:'a.txt',offset:2,limit:1}).calls[0].args.cmd).toContain('2,2p');
  expect(translateBuiltinCall('dsh','codex','grep',{pattern:'TODO'}).calls[0].args.cmd).toContain('rg');
  expect(translateBuiltinCall('codex','pi','write_stdin',{session_id:22,chars:'more'}).category).toBe('unmappable');
});

test('Codex live exec_command preserves explicit shell and accepts native empty or null option fields',()=>{
  const args={cmd:'git status --short',workdir:'/work',shell:'zsh',login:false,tty:false,
    max_output_tokens:2048,yield_time_ms:1000,justification:'',prefix_rule:[],sandbox_permissions:'use_default'};
  const mapped=translateBuiltinCall('codex','dsh','exec_command',args);
  expect(mapped.calls).toEqual([{name:'bash',args:{description:'Imported Codex command',workdir:'/work',command:"'zsh' '-c' 'git status --short'"}}]);
  const nullable=Object.fromEntries(Object.keys(args).map(key=>[key,key==='cmd'?args.cmd:null]));
  expect(translateBuiltinCall('codex','pi','exec_command',nullable).calls[0].args).toEqual({command:args.cmd});
});

test('Codex distillation uses submitted user turns, physically prunes native history, and creates an isolated UUID',async()=>{
  const {save,load}=await import('../src/image.ts');
  const {Store}=await import('../src/store.ts');
  const {legacyTemplate}=await import('../scripts/legacy-template.ts');
  const {auditShare}=await import('../src/share-audit.ts');
  const root=dir(),workspace=join(root,'workspace'),file=join(root,'input.jsonl');
  mkdirSync(workspace);writeFileSync(join(workspace,'draft.txt'),'private-fixture');
  const resp=(value:any)=>codexRecord('response_item',value);
  const evt=(type:string,fields={})=>codexRecord('event_msg',{type,...fields});
  const source=meta();(source.payload as Record<string,any>).cwd=workspace;
  const answer=(text:string)=>resp({type:'message',role:'assistant',content:[{type:'output_text',text}]});
  const rows=[source,evt('task_started'),resp(txt('private-fixture environment')),resp(txt('use a short title')),evt('item_completed',{item:{type:'UserMessage',content:[{type:'text',text:'use a short title'}]}}),evt('user_message',{message:'use a short title'}),
    resp({type:'reasoning',summary:[],encrypted_content:'private-fixture'}),answer('Use four words.'),evt('task_complete'),
    evt('task_started'),resp(txt('private-fixture scratch')),evt('item_completed',{item:{type:'UserMessage',content:[{type:'text',text:'private-fixture scratch'},{type:'image',image_url:'private-fixture'}]}}),answer('private-fixture debug'),evt('task_complete')];
  writeFileSync(file,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const store=new Store(join(root,'store'));
  const original=save(store,{harness:'codex',session:file,runtime:'',workspace}).image;
  const template=legacyTemplate(store,original,{turns:'1',workspaceMode:'none'});
  expect(()=>legacyTemplate(store,original,{turns:'2',workspaceMode:'none'})).toThrow('CODEX_TEACHING_MEDIA');
  expect(template.sourceTurns).toBe(2);expect(template.selectedTurns).toEqual([1]);
  expect(auditShare(store,template.image,{denyTerms:['private-fixture']}).passed).toBe(true);
  const recovery=load(store,template.image,join(root,'recovered'),'codex');
  expect(recovery.sessionId).not.toBe((source.payload as any).id);
  const restored=readFileSync(recovery.session,'utf8');
  expect(restored).toContain('Use four words.');expect(restored).not.toContain('private-fixture');
  const replayed=spool([...rowsFromFile(recovery.session)]);
  expect([...rowsFromFile(replayed.messagesPath)].length).toBe(2);
});

test('a linked parent cannot redirect a Codex receiver into the active home',async()=>{
  const {isolatedCodexDestination}=await import('../src/codex-rollout.ts');
  const {symlinkSync}=await import('node:fs');
  const root=dir(),protectedHome=join(root,'protected'),link=join(root,'alias'),previous=process.env.CODEX_HOME;
  mkdirSync(protectedHome);symlinkSync(protectedHome,link);
  try{
    process.env.CODEX_HOME=protectedHome;
    expect(()=>isolatedCodexDestination(join(link,'new','recovery'))).toThrow('isolated');
    expect(()=>isolatedCodexDestination(join(root,'isolated'))).not.toThrow();
  }finally{if(previous===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=previous;}
});

test('overlapping Codex call batches reach Pi and DSH as one assistant followed by every result',async()=>{
  const {convertSessionRows}=await import('../src/migration/conversion/stream.ts');
  const call=(id:string)=>({role:'assistant',content:[{type:'toolCall',id,name:'exec_command',arguments:{cmd:'ls'}}]});
  const output=(id:string)=>({role:'toolResult',toolName:'exec_command',toolCallId:id,content:[{type:'text',text:'ok'}],isError:false});
  const input=[call('a'),call('b'),output('b'),call('c'),output('a'),output('c')];
  for(const target of ['pi','dsh'] as const){
    const rows=[...convertSessionRows({},input,{},target,'/work','test',[],{sourceHarness:'codex'})];
    const messages=target==='pi'?rows.filter(row=>row.type==='message').map(row=>row.message as any):
      rows.filter(row=>row.type==='assistant/message'||row.type==='tool/result').map(row=>(row.data as any).message);
    const [assistant,...following]=messages;
    expect(assistant.content.map((b:any)=>b.id)).toEqual(['a','b','c']);
    expect(following.map(row=>row.toolCallId)).toEqual(['b','a','c']);
  }
});

test('a source-only result inside a mixed parallel group never interrupts target calls',async()=>{
  const {convertSessionRows}=await import('../src/migration/conversion/stream.ts');
  const assistant:RecordValue={role:'assistant',content:[
    {type:'toolCall',id:'keep',name:'exec_command',arguments:{cmd:'ls'}},
    {type:'toolCall',id:'host',name:'write_stdin',arguments:{session_id:1}}]};
  const result=(id:string)=>({role:'toolResult',toolCallId:id,toolName:id,content:[{type:'text',text:'done'}],isError:false});
  const rows=[...convertSessionRows({},[assistant,result('host'),result('keep')],{},'pi','/tmp/work','demo',[],{sourceHarness:'codex'})];
  const messages=rows.filter(row=>row.type==='message').map(row=>row.message as any);
  expect(messages.slice(0,2).map(row=>row.role)).toEqual(['assistant','toolResult']);
  expect(messages.slice(1,3).map(row=>row.toolCallId)).toEqual(['host','keep']);
  expect(messages[0].content.map((b:RecordValue)=>[b.type,b.name])).toEqual([['toolCall','bash'],['toolCall','write_stdin']]);
});

test('Codex bootstraps captured Pi skills into its native root and preserves the receiver override',async()=>{
  const {bootstrapResources}=await import('../src/attach.ts');
  const root=dir(),project=join(root,'workspace'),student=join(root,'student');
  const local=join(project,'.pi','skills','reviewer');
  mkdirSync(local,{recursive:true});writeFileSync(join(local,'SKILL.md'),'source skill');
  expect(bootstrapResources(undefined,project,'codex')).toEqual(['.agents/skills/reviewer']);
  expect(readFileSync(join(project,'.agents','skills','reviewer','SKILL.md'),'utf8')).toBe('source skill');
  const existing=join(student,'.agents','skills','reviewer');
  mkdirSync(existing,{recursive:true});writeFileSync(join(existing,'SKILL.md'),'target priority');
  expect(bootstrapResources(undefined,project,'codex',student)).toEqual([]);
  expect(readFileSync(join(existing,'SKILL.md'),'utf8')).toBe('target priority');
});

test('forward Codex rollouts retain native extensions through save, cached save and restore', async()=>{
  const {save,load}=await import('../src/image.ts');
  const {Store}=await import('../src/store.ts');
  const root=dir(),workspace=join(root,'project'),session=join(root,'rollout.jsonl');
  mkdirSync(workspace);
  const store=new Store(join(root,'store'));
  const header=meta(),payload=header.payload as RecordValue;
  payload.cwd=workspace;
  payload.cli_version='0.136.2';
  payload.dynamic_tools=[{name:'example',input_schema:{type:'object'},annotation:{future:true}}];
  const response=codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'done'}],new_stats:{first:123,next:[3,1]}});
  const metric=codexRecord('event_msg',{type:'telemetry.latency',metrics:{queue:42}});
  const rows=[header,response,metric];
  const setRows=(values:RecordValue[])=>writeFileSync(session,values.map(row=>JSON.stringify(row)+'\n').join(''));
  setRows(rows);
  const options={harness:'codex' as const,workspace,session,ref:'main'};
  const current=save(store,options);
  expect(store.image(current.image).harnessVersion).toBe('0.136.2');
  expect(save(store,options).image).toBe(current.image);
  const restored=load(store,'main',join(root,'next'),'codex');
  const actual=readFileSync(restored.session,'utf8').trimEnd().split('\n');
  expect(actual.slice(1)).toEqual(rows.slice(1).map(r=>JSON.stringify(r)));
  expect(JSON.parse(actual[0]).payload.dynamic_tools).toEqual(payload.dynamic_tools);
  expect(JSON.parse(readFileSync(join(root,'next','recovery.json'),'utf8')).compatibilityWarning).toEqual({
    tier:'compatible-structural',harness:'codex',sourceVersion:'0.136.2',verifiedVersion:CODEX_VERSION,
    nativeExtensions:'retained',validation:'structural',features:['tool-annotations','telemetry-event'],
  });
  const breaking=[
    [header,codexRecord('response_item',{type:'function_call',name:'exec_command',arguments:'{}'})],
    [header,codexRecord('event_msg',{type:'telemetry.latency',metrics:{queue:42},replacement_history:[]})],
    [header,codexRecord('compacted',{ciphertext:'opaque'})],
    [{...header,payload:{...payload,schema_version:5}}],
  ];
  for (const mutation of breaking) {
    setRows(mutation);
    expect(()=>save(store,options)).toThrow();
    expect(store.readRef('main')).toBe(current.image);
  }
});
