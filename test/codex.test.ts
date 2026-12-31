import type {RecordValue} from '../src/types.ts';
import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureCodexSpool,codexFromView,codexId,codexRecord,CODEX_VERSION} from '../src/codex-rollout.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {translateBuiltinCall,translateBuiltinResult} from '../src/tool-dialects.ts';
import {claudeFromView} from '../src/harnesses/claude/import.ts';
import {Store} from '../src/store.ts';
import {save} from '../src/image.ts';
import {validateNativeStream} from '../src/harnesses/formats.ts';
import {foldResult} from '../src/migration/tools/result.ts';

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
const commandCall=(call_id:string,name='exec_command')=>codexRecord('response_item',
  {type:'function_call',name,call_id,arguments:JSON.stringify({cmd:'check'})});
const commandOutput=(call_id:string,output='same output')=>codexRecord('response_item',{type:'function_call_output',call_id,output});
const commandEnd=(call_id:string,exit_code:RecordValue[string])=>codexRecord('event_msg',{type:'exec_command_end',call_id,exit_code});
const commandFrame='Chunk ID: abcdef\r\nWall time: 0.1 seconds\r\nProcess exited with code 0\r\nOutput:\r\n';
function commandResults(rows:RecordValue[]) {
  const captured=spool(rows);
  expect([...rowsFromFile(captured.nativePath)]).toEqual(rows);
  return [...rowsFromFile(captured.messagesPath)].filter(m=>m.role==='toolResult');
}

test('Codex joins late and interleaved process events by ID and keeps the raw result intact',()=>{
  const printed=commandFrame+'Process exited with code 4';
  const results=commandResults([meta(),commandCall('a'),commandCall('b'),commandCall('c'),commandEnd('a',0),
    commandOutput('b',printed),commandOutput('c'),commandOutput('a'),commandEnd('b',-17),commandEnd('orphan',3)]);
  expect(results.map(m=>[m.toolCallId,m.isError,m.details.processStatus])).toEqual([
    ['b',true,{state:'exited',source:'codex-exec-command-end',exitCode:-17}],
    ['c',false,{state:'unknown',source:'not-recorded'}],
    ['a',false,{state:'exited',source:'codex-exec-command-end',exitCode:0}],
  ]);
  expect(results[0].content).toEqual([{type:'text',text:printed}]);
});

test('Codex status rejects duplicate IDs and events, non-integers, unrelated tools and stale evidence',()=>{
  const results=commandResults([meta(),
    commandCall('a'),commandEnd('a',3),commandEnd('a',0),commandOutput('a',commandFrame),
    commandCall('b'),commandEnd('b',9),commandOutput('b'),commandCall('b'),commandOutput('b'),
    commandCall('c'),commandEnd('c','17'),commandEnd('c',1.5),commandOutput('c','log\nProcess exited with code 3'),
    commandCall('d','other'),commandEnd('d',1),commandOutput('d',commandFrame+'Process exited with code 3')]);
  expect(results.map(m=>m.isError)).toEqual([false,false,false,false,false]);
  expect(results.map(m=>m.details?.processStatus.source)).toEqual([
    'ambiguous-native-events','ambiguous-native-events','ambiguous-native-events','ambiguous-native-events',undefined]);
  const [current]=commandResults([meta(),commandCall('old'),commandEnd('old',3),commandOutput('old'),
    codexRecord('compacted',{message:'Summary'}),commandCall('old'),commandOutput('old')]);
  expect(current.details.processStatus).toEqual({state:'unknown',source:'not-recorded'});
});

test('Codex keeps results paired when a completed ID is reused before the parallel group closes',()=>{
  const results=commandResults([meta(),commandCall('a'),commandCall('b'),commandOutput('a'),commandEnd('a',0),
    commandCall('a','other'),commandOutput('a'),commandOutput('b'),commandEnd('b',4)]);
  expect(results.map(r=>[r.toolName,r.details?.processStatus.source,r.isError])).toEqual([
    ['exec_command','ambiguous-native-events',false],['other',undefined,false],['exec_command','codex-exec-command-end',true]]);
});

test('Codex malformed completion events cannot certify a zero via fallback, ordering or a duplicate',()=>{
  const receipt={version:1,callId:'d',state:'exited',exitCode:0};
  const results=commandResults([meta(),
    commandCall('a'),commandOutput('a',commandFrame),commandEnd('a',null),
    commandCall('b'),commandEnd('b','7'),commandOutput('b'),commandEnd('b',0),
    commandCall('c'),commandEnd('c',0),commandOutput('c'),commandEnd('c',1.5),
    commandCall('d'),{...commandOutput('d'),agentGoImport:1,capsuleProcessStatus:receipt},commandEnd('d',Number.MAX_SAFE_INTEGER+1)]);
  expect(results).toHaveLength(4);
  for(const result of results)expect(result.details.processStatus).toEqual({state:'unknown',source:'ambiguous-native-events'});
});

test('Codex indexes an invalid completion even when no other command has a valid exit',()=>{
  for(const code of [null,'0',0.5,Number.MAX_SAFE_INTEGER+1]){
    const output={...commandOutput('solo',commandFrame),agentGoImport:1,capsuleProcessStatus:{version:1,callId:'solo',state:'exited',exitCode:0}};
    for(const v of [output,commandOutput('solo',commandFrame)]){
      const [r]=commandResults([meta(),commandCall('solo'),v,commandEnd('solo',code)]);
      expect(r.details.processStatus).toEqual({state:'unknown',source:'ambiguous-native-events'});
    }
  }
});

test('Codex honors anchored headers, running sessions and explicit custom declarations',()=>{
  const frame=commandFrame+'quoted\nExit code: 4';
  const results=commandResults([meta(),commandCall('a'),commandOutput('a',frame),
    commandCall('b'),commandOutput('b',frame.replace('exited with code 0','running with session ID 42')),
    commandCall('c'),commandOutput('c',frame.replace('code 0','code 7'))]);
  expect(results.map(m=>[m.isError,m.details.processStatus])).toEqual([
    [false,{state:'exited',source:'codex-frame',exitCode:0}],
    [false,{state:'running',source:'codex-frame'}],
    [true,{state:'exited',source:'codex-frame',exitCode:7}]]);
  const header=meta();
  (header.payload as RecordValue).dynamic_tools=[{name:'exec_command'}];
  const [custom]=commandResults([header,commandCall('x'),commandEnd('x',42),commandOutput('x',frame)]);
  expect(custom.details).toBeUndefined();
  expect(custom.isError).toBe(false);
});

test('Codex receipt metadata must match its call and can never outrank a native event',()=>{
  const receipt={version:1,callId:'a',state:'exited',exitCode:7};
  const invalidReceipts:RecordValue[]=[{version:2},{callId:'b'},{exitCode:'7'},{exitCode:1.25},{exitCode:Number.MAX_SAFE_INTEGER+1},
    {state:'unknown'},{state:'running'},{state:'finished'},{unexpected:true},{toolError:'true'}];
  for(const invalid of invalidReceipts){
    const [result]=commandResults([meta(),commandCall('a'),{...commandOutput('a'),agentGoImport:1,capsuleProcessStatus:{...receipt,...invalid}}]);
    expect(result.details.processStatus).toEqual({state:'unknown',source:'not-recorded'});
    expect(result.isError).toBe(false);
  }
  const output={...commandOutput('a'),agentGoImport:1,capsuleProcessStatus:receipt};
  const [unmarked]=commandResults([meta(),commandCall('a'),{...commandOutput('a'),capsuleProcessStatus:receipt}]);
  expect(unmarked.details.processStatus.state).toBe('unknown');
  const custom=meta();
  (custom.payload as RecordValue).dynamic_tools=[{name:'functions.exec_command'}];
  const [shadowed]=commandResults([custom,commandCall('a'),output]);
  expect(shadowed.details).toBeUndefined();
  expect(shadowed.isError).toBe(false);
  const [imported]=commandResults([meta(),commandCall('a'),output]);
  expect(imported.details.processStatus).toEqual({state:'exited',source:'capsule-history',exitCode:7});
  const [native]=commandResults([meta(),commandCall('a'),output,commandEnd('a',0)]);
  expect(native.details.processStatus).toEqual({state:'exited',source:'codex-exec-command-end',exitCode:0});
  expect(native.isError).toBe(false);
});

test('Codex process history survives Claude transcript capture without copying tool metadata into the receipt',()=>{
  const root=dir(),session=join(root,'claude.jsonl'),store=new Store(join(root,'store')),workspace=join(root,'project');
  mkdirSync(workspace);
  const [result]=commandResults([meta(),commandCall('a'),commandOutput('a'),commandEnd('a',7)]);
  const rows=[...claudeFromView([
    {role:'user',content:'Run check.'},
    {role:'assistant',content:[{type:'toolCall',name:'Bash',arguments:{command:'check'},id:'a'}]},
    {...result,toolName:'Bash',details:{...result.details,session_id:42,trace:'PRIVATE-TRACE'}},
    {role:'assistant',content:'It failed.'},
  ],workspace,codexId('claude'),[])];
  const annotated=rows.find(row=>row.capsuleProcessStatus)!;
  expect(annotated.capsuleProcessStatus).toEqual({version:1,callId:'a',state:'exited',exitCode:7});
  expect(JSON.stringify(annotated.message)).not.toContain('capsuleProcessStatus');
  expect(JSON.stringify(rows)).not.toMatch(/PRIVATE-TRACE|session_id/);
  writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const image=store.image(save(store,{harness:'claude',workspace,session}).image);
  const again=image.view.messages.map(id=>store.json<RecordValue>(id)).find(row=>row.role==='toolResult');
  expect(again).toMatchObject({isError:true,details:{processStatus:{source:'capsule-history',state:'exited',exitCode:7}}});
});

test('Codex folded shell results retain the call-bound exit across native recapture',()=>{
  const cases:[string,RecordValue][]=[
    ['exec_command',{cmd:'check'}],['shell_command',{command:'check'}],
    ['shell',{command:['check']}],['write_stdin',{session_id:42,chars:''}],
    ['functions.shell_command',{command:'check'}],
  ];
  for(const [name,args] of cases){
    const call={type:'toolCall',id:'a',name,arguments:args};
    const result={role:'toolResult',toolCallId:'a',toolName:name,isError:false,content:'private output'};
    const folded=foldResult('codex',call,result,1024,'/work',undefined,7);
    const rows=[...codexFromView([{role:'assistant',content:[call]},folded],'/work','example',[])];
    const output=rows.find(r=>(r.payload as RecordValue).type==='function_call_output')!;
    expect(output.capsuleProcessStatus).toEqual({version:1,callId:'a',state:'exited',exitCode:7});
    expect(JSON.stringify(output.payload)).not.toContain('private output');
    const [again]=commandResults(rows);
    expect(again).toMatchObject({isError:true,details:{processStatus:{source:'capsule-history',state:'exited',exitCode:7}}});
    const [native]=commandResults([...rows,commandEnd('a',0)]);
    expect(native.isError).toBe(false);
    const custom=meta();
    (custom.payload as RecordValue).dynamic_tools=[{name}];
    const [shadowed]=commandResults([custom,...rows.slice(1)]);
    expect(shadowed.details).toBeUndefined();
    const unrelated=[...codexFromView([{role:'assistant',content:[{...call,name:'read_file'}]},folded],'/work','other',[])];
    expect(unrelated.some(row=>row.capsuleProcessStatus)).toBe(false);
  }
});

test('Codex source-bound local shell calls retain outcomes without copying user or env into the View',()=>{
  const frame='Exit code: 7\nWall time: 0.2 seconds\nOutput:\ncheck';
  const bindings:RecordValue[]=[{env:{}},{env:{LABEL:'private-env'}},{user:'private-user'}];
  for(const fields of bindings){
    const call=codexRecord('response_item',{type:'local_shell_call',status:'completed',id:'legacy',call_id:null,
      action:{type:'exec',command:['check'],...fields}});
    const rows=[meta(),call,commandOutput('legacy',frame)];
    const captured=spool(rows);
    const view=[...rowsFromFile(captured.messagesPath)];
    expect(view[0].content[0]).toMatchObject({name:'local_shell_call',arguments:{command:['check']}});
    expect(JSON.stringify(view)).not.toMatch(/private-env|private-user/);
    expect(view[1]).toMatchObject({isError:true,details:{processStatus:{state:'exited',source:'codex-frame',exitCode:7}}});
    const [again]=commandResults([...codexFromView(view,'/work','example',[])]);
    expect(again).toMatchObject({toolName:'local_shell_call',isError:true,details:{processStatus:{source:'capsule-history',exitCode:7}}});
    const [withEvent]=commandResults([...rows,commandEnd('legacy',7)]);
    expect(withEvent).toMatchObject({isError:true,details:{processStatus:{source:'codex-exec-command-end',exitCode:7}}});
    const [success]=commandResults([...rows,commandEnd('legacy',0)]);
    expect(success.isError).toBe(false);
  }
});

test('Codex keeps enclosing tool errors distinct from a child exit on recapture',()=>{
  const outcomes:RecordValue[]=[{state:'unknown'},{state:'exited',exitCode:0}];
  for(const status of outcomes){
    const rows=[...codexFromView([
      {role:'assistant',content:[{type:'toolCall',name:'exec_command',arguments:{cmd:'check'},id:'a'}]},
      {role:'toolResult',toolName:'exec_command',toolCallId:'a',isError:true,content:'failure',
        details:{processStatus:{source:'codex-desktop',...status}}},
    ],'/work','example',[])];
    const [result]=commandResults(rows);
    expect(result).toMatchObject({isError:true,details:{processStatus:{source:'capsule-history',...status}}});
    expect(result.capsuleHistory).toBeUndefined();
    const [native]=commandResults([...rows,commandEnd('a',0)]);
    expect(native.isError).toBe(false);
  }
});

test('Codex omitted failure annotations retain only the bound error bit and defer to process evidence',()=>{
  const annotation={version:1,callId:'x'};
  const omitted={...commandOutput('x','[omitted]'),agentGoImport:1,capsuleOmittedError:annotation};
  const read=(row:RecordValue,end?:RecordValue)=>commandResults([meta(),commandCall('x'),row,...(end?[end]:[])])[0];
  expect(read(omitted)).toMatchObject({isError:true,details:{processStatus:{state:'unknown',source:'not-recorded'}}});
  expect(read(commandOutput('x','[omitted]')).isError).toBe(false);
  const labeled=commandOutput('x','[Imported pi bash failure]\n[omitted]');
  expect(read(labeled).isError).toBe(false);
  expect(read({...labeled,capsuleOmittedError:annotation}).isError).toBe(false);
  expect(read({...labeled,agentGoImport:1,capsuleOmittedError:annotation}).isError).toBe(true);
  expect(read({...commandOutput('x','[Imported pi bash failure]\n[omitted] result'),agentGoImport:1,capsuleOmittedError:annotation}).isError).toBe(false);
  const invalid:RecordValue[]=[{version:2},{callId:'other'},{code:0},{state:'exited'},{exitCode:17}];
  for(const extra of invalid){
    expect(read({...omitted,capsuleOmittedError:{...annotation,...extra}}).isError).toBe(false);
  }
  expect(read({...commandOutput('x','real output'),agentGoImport:1,capsuleOmittedError:annotation}).isError).toBe(false);
  expect(read(omitted,commandEnd('x',0))).toMatchObject({isError:false,details:{processStatus:{state:'exited',exitCode:0}}});
  expect(read(omitted,commandEnd('x',null))).toMatchObject({isError:false,details:{processStatus:{state:'unknown'}}});
  expect(read({...omitted,capsuleProcessStatus:{...annotation,state:'exited',exitCode:0}}).isError).toBe(false);
  const [other]=commandResults([meta(),commandCall('x','read_file'),omitted]);
  expect(other.isError).toBe(false);
});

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

test('Codex automatic skill evidence requires a successful shell read before reducing the shared text',()=>{
  const root=dir(),home=join(root,'home'),workspace=join(home,'work'),session=join(root,'source.jsonl');
  const original=process.env.HOME,store=new Store(join(root,'store'));
  mkdirSync(workspace,{recursive:true});
  const source=meta();
  (source.payload as RecordValue).cwd=workspace;
  const dynamic=['Bash','Read','read_file','shell_command'];
  (source.payload as RecordValue).dynamic_tools=dynamic.map(name=>({name}));
  const rows=[source,codexRecord('event_msg',{type:'task_started'}),codexRecord('response_item',txt('check')),
    codexRecord('event_msg',{type:'user_message',message:'check'})];
  function skillPath(name:string){
    const folder=join(home,'.codex','skills',name);
    mkdirSync(folder,{recursive:true});
    writeFileSync(join(folder,'SKILL.md'),'fixture '+name);
    writeFileSync(join(folder,'helper.txt'),'sibling '+name);
    return '$HOME/.codex/skills/'+name+'/SKILL.md';
  }
  for(const [name,output] of [['denied',commandFrame.replace('code 0','code 7')],['late',commandFrame],
    ['unknown','no completion'],['ambiguous',commandFrame],['allowed',commandFrame],
    ['verified',commandFrame.replace('code 0','code 7')]]){
    rows.push(codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:name,
      arguments:JSON.stringify({cmd:'cat "'+skillPath(name)+'"'})}),commandOutput(name,output));
  }
  for(const name of dynamic){
    const path=skillPath(name);
    const args=name==='Read'||name==='read_file'?{file_path:path}:{command:'cat "'+path+'"'};
    const code=name==='shell_command'?0:7;
    rows.push(codexRecord('response_item',{type:'function_call',name,call_id:name,arguments:JSON.stringify(args)}),
      commandOutput(name,'Exit code: '+code+'\nWall time: 0.1 seconds\nOutput:\n'));
  }
  rows.push(commandEnd('late',7),commandEnd('verified',0),commandEnd('ambiguous',0),commandEnd('ambiguous',7),
    codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Done.'}]}),
    codexRecord('event_msg',{type:'task_complete'}));
  writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  try{
    process.env.HOME=home;
    for(const turns of [undefined,'1']){
      const saved=save(store,{harness:'codex',session,workspace,workspaceMode:'none',share:true,
        content:{chat:'text',skills:'auto',paths:'remap',turns}});
      expect(store.image(saved.image).globalSkills?.slice().sort()).toEqual(['allowed','verified']);
      for(const id of store.reachable(saved.image))
        expect(store.get(id).toString()).not.toMatch(/sibling (denied|late|unknown|ambiguous|Bash|Read|read_file|shell_command)/);
    }
  }finally{if(original===undefined)delete process.env.HOME;else process.env.HOME=original;}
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
