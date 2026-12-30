import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {codexFromView,codexId,codexRecord,codexTeachingMessages,CodexTurnCheckpoint} from '../src/codex-rollout.ts';
import {save,load} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {getHarnessAdapter} from '../src/harnesses/registry.ts';
import {isMainSession} from '../src/cli-sessions.ts';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {writeJsonRows} from '../src/session-io.ts';
import {validateDistributionGraph} from '../src/distribution.ts';
import type {RecordValue} from '../src/types.ts';

const summary='Synthetic compacted context: retain the alpha decision and its evidence.';
const answer='The synthetic checkpoint is complete.';
const time='2000-01-01T00:00:00.000Z';
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const messages=():RecordValue[]=>[
  {role:'user',capsuleCompactionContext:true,content:[{type:'text',text:summary}]},
  {role:'assistant',content:[{type:'text',text:answer}]},
];
const projected=(desktop=true,source=messages())=>[...codexFromView(source,join(tmpdir(),'project'),codexId('summary-only-import'),[],desktop?time:undefined,
  source.some(message=>message.capsuleCompactionContext===true)&&!source.some(message=>message.role==='user'&&message.capsuleCompactionContext!==true))];
const payloads=(rows:RecordValue[],type:string)=>rows.filter(row=>row.type===type).map(row=>row.payload as RecordValue);
const mirror=(rows:RecordValue[])=>payloads(rows,'event_msg').find(event=>event.capsuleImportedContext!==undefined);

for(const sourceHarness of ['pi','dsh','claude'] as const)test('cross-platform '+sourceHarness+' import keeps ordinary Codex turns discoverable and saveable',async()=>{
  const f=fixture(),source=join(f.root,sourceHarness+'.jsonl');
  const messages=[{role:'user',content:'Review the first synthetic release.'},{role:'assistant',content:'First release reviewed.'},
    {role:'user',content:'Review the second synthetic release.'},{role:'assistant',content:'Second release reviewed.'}];
  writeJsonRows(source,convertSessionRows({},messages,{},sourceHarness,f.project,codexId('synthetic-'+sourceHarness),[]));
  const captured=save(f.store,{harness:sourceHarness,session:source,workspace:f.project,workspaceMode:'none',statCache:false});
  const restore=(image:string,name:string)=>load(f.store,image,join(f.root,name),'codex',{desktop:{cwd:f.project,home:join(f.root,'codex-home'),
    sessionId:codexId(name),keepWorkspace:true,timestamp:time}});
  const same=restore(captured.image,'same-platform');
  const foreign=f.store.putJson({...f.store.image(captured.image),platform:{os:process.platform==='win32'?'linux':'win32',arch:process.arch}});
  const moved=restore(foreign,'changed-platform');
  const rows=readFileSync(moved.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line)) as RecordValue[];
  const selected=await getHarnessAdapter('codex').discover(moved.session,f.project,new Set([f.project]),true);
  expect(selected).toBeDefined();expect(selected?.skipped).toBeUndefined();
  const completed=payloads(rows,'event_msg').filter(event=>event.type==='task_complete');
  expect(completed).toHaveLength(2);expect(mirror(rows)).toBeUndefined();
  expect((rows.at(-1)!.payload as RecordValue).type).toBe('task_complete');
  const ordinary=readFileSync(same.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line)) as RecordValue[];
  expect(payloads(rows,'response_item').filter(item=>!JSON.stringify(item).includes(moved.platform.notice!))).toEqual(payloads(ordinary,'response_item'));
  expect([...codexTeachingMessages(rows)].filter(message=>message.role==='user')).toHaveLength(2);
  expect(save(f.store,{harness:'codex',session:moved.session,workspace:f.project,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
});

function fixture(rows=projected()){
  const root=mkdtempSync(join(tmpdir(),'capsule-imported-context-'));roots.push(root);
  const project=join(root,'project');mkdirSync(project);
  const session=join(root,'native.jsonl');
  rows=structuredClone(rows);(rows[0].payload as RecordValue).cwd=project;
  writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const store=new Store(join(root,'store'));
  const capture=()=>save(store,{harness:'codex',workspace:project,session,workspaceMode:'none',statCache:false});
  return {root,project,session,store,capture,rows};
}

test('desktop summary-only imports supply a marked display copy without changing model response items',()=>{
  const rows=projected(),event=mirror(rows);
  expect(event).toBeDefined();
  expect(event!.type).toBe('user_message');
  expect(event!.message).toBe('[Imported compacted context: display only]\n'+summary);
  expect(event!.capsuleImportedContext).toMatchObject({version:1,kind:'compaction-summary'});
  expect(payloads(rows,'response_item')).toEqual(payloads(projected(false),'response_item'));
  expect(payloads(rows,'response_item').filter(item=>item.role==='user')).toEqual([
    {type:'message',role:'user',content:[{type:'input_text',text:summary}],capsuleCompactionContext:true},
  ]);
  expect(payloads(rows,'event_msg').filter(event=>['task_started','task_complete'].includes(String(event.type)))).toEqual([]);
  expect([...codexTeachingMessages(rows)]).toEqual([]);
});

test('summary-only handoffs stay selectable without turning the summary into a human prompt',async()=>{
  const f=fixture(),id=codexId('summary-only-import');
  for(const target of ['pi','claude','codex'] as const){
    const dir=join(f.root,target,claudeProjectDirectory(f.project));
    mkdirSync(dir,{recursive:true});
    const path=join(dir,id+'.jsonl');
    const rows=target==='codex'?f.rows:[...convertSessionRows({},messages(),{},target,f.project,id,[],{sourceHarness:'dsh'})];
    writeJsonRows(path,rows);
    const candidate=await getHarnessAdapter(target).discover(path,f.project,new Set([f.project]),true);
    expect(candidate?.skipped).toBeUndefined();
    expect(candidate?.firstMessage).toBeUndefined();
    expect(candidate?.hasCompactionContext).toBe(true);
    expect(isMainSession(candidate!)).toBe(true);
    if(target==='claude'){
      expect(rows.filter(row=>row.type==='custom-title')).toHaveLength(1);
      expect(rows.filter(row=>row.type==='user'&&!row.isMeta)).toHaveLength(0);
    }
  }
});

test('ordinary submitted turns and isolated conversions keep their existing native presentation',()=>{
  expect(mirror(projected(false))).toBeUndefined();
  const source=[...messages(),{role:'user',content:[{type:'text',text:'A real synthetic follow-up.'}]},
    {role:'assistant',content:[{type:'text',text:'Completed the follow-up.'}]}];
  const rows=projected(true,source);
  expect(mirror(rows)).toBeUndefined();
  expect(payloads(rows,'event_msg').filter(event=>event.type==='user_message').map(event=>event.message)).toEqual(['A real synthetic follow-up.']);
  expect([...codexTeachingMessages(rows)].filter(message=>message.role==='user')).toHaveLength(1);
});

test('receiver context preserves a verified ordinary completed turn across platforms',async()=>{
  const f=fixture(projected(true,[{role:'user',content:[{type:'text',text:'An ordinary synthetic input.'}]},{role:'assistant',content:[{type:'text',text:answer}]}]));
  const saved=f.capture(),foreign=f.store.putJson({...f.store.image(saved.image),platform:{os:process.platform==='win32'?'linux':'win32',arch:process.arch}});
  const restored=load(f.store,foreign,join(f.root,'ordinary-foreign'),'codex');
  expect(save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
  expect((await getHarnessAdapter('codex').discover(restored.session,restored.workspace,new Set([restored.workspace]),true))?.skipped).toBeUndefined();
});

test('ordinary save and same-client round trip retain exactly one summary and its provenance',()=>{
  const f=fixture(),first=f.capture(),before=f.store.image(first.image);
  expect(before.view.messages).toHaveLength(2);expect(before.view.summaryRows).toEqual([0]);
  const restored=load(f.store,first.image,join(f.root,'restored'),'codex');
  const again=save(f.store,{harness:'codex',workspace:restored.workspace,session:restored.session,workspaceMode:'none',statCache:false});
  const after=f.store.image(again.image);
  expect(after.view.messages.map(id=>f.store.json(id))).toEqual(before.view.messages.map(id=>f.store.json(id)));
  expect(after.view.summaryRows).toEqual([0]);
  expect(readFileSync(restored.session,'utf8')).toContain('capsuleImportedContext');
});

test('desktop conversion preflights a real synthetic DSH compacted view without consuming conversion collectors',async()=>{
  const f=fixture(),text=(text:string)=>[{type:'text',text}],identity={compactionId:'synthetic-shrink',sourceCommandId:'synthetic-command'},step={turn:2,step:1};
  const events:RecordValue[]=[
    {type:'turn/start',data:{turn:1}},
    {type:'user/message',surfaceOp:'append',data:{id:'old',role:'user',source:{kind:'user'},content:text('Synthetic earlier input.')}},
    {type:'compaction/start',data:{...identity,turn:1}},
    {type:'compaction/summary',data:{...identity,summary:text(summary),shadowedRange:{start:1,end:1},shadowedSeqs:[1],shadowedTokenCount:20,provider:'fixture',model:'demo'}},
    {type:'user/message',surfaceOp:{op:'replace',startSeq:1,endSeq:1},sourceEventSeqs:[1,2,3],
      data:{id:'checkpoint',role:'user',source:{kind:'compact-checkpoint',...identity},content:text(summary)}},
    {type:'compaction/end',data:{...identity,turn:1}},
    {type:'turn/end',data:{turn:1,reason:{kind:'completed'}}},
    {type:'turn/start',data:{turn:2}},{type:'step/start',data:step},
    {type:'assistant/message',surfaceOp:'append',data:{...step,stream:[],message:{id:'answer',role:'assistant',source:{kind:'model',provider:'fixture',model:'demo'},content:text(answer)}}},
    {type:'todo/write',data:{todos:[{id:'synthetic-task',content:'Retain the synthetic follow-up task.',status:'pending'}]}},
    {type:'step/end',data:step},{type:'turn/end',data:{turn:2,reason:{kind:'completed'}}},
  ];
  const native=[{type:'session',version:4,id:'synthetic-dsh-context',createdAt:0,isSeeded:false,delegationDepth:0,cwd:f.project},
    ...events.map((row,seq)=>({...row,seq,time:seq}))];
  writeFileSync(f.session,native.map(row=>JSON.stringify(row)+'\n').join(''));
  const source=save(f.store,{harness:'dsh',session:f.session,workspace:f.project,workspaceMode:'none',statCache:false});
  expect(f.store.image(source.image).view.summaryRows).toHaveLength(1);
  const restored=load(f.store,source.image,join(f.root,'desktop'),'codex',{desktop:{cwd:f.project,home:join(f.root,'codex-home'),
    sessionId:codexId('synthetic-preflight'),keepWorkspace:true,timestamp:time}});
  const rows=readFileSync(restored.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line)) as RecordValue[];
  expect(mirror(rows)).toBeDefined();expect([...codexTeachingMessages(rows)]).toEqual([]);
  expect(restored.changes.filter(change=>change.startsWith('Environment handoff recorded'))).toHaveLength(1);
  const saved=save(f.store,{harness:'codex',session:restored.session,workspace:f.project,workspaceMode:'none',statCache:false});
  const image=f.store.image(saved.image);expect(image.view.messages).toHaveLength(2);expect(image.view.summaryRows).toEqual([0]);
  const foreign=f.store.putJson({...f.store.image(source.image),platform:{os:process.platform==='win32'?'linux':'win32',arch:process.arch}});
  const moved=load(f.store,foreign,join(f.root,'foreign-platform'),'codex',{desktop:{cwd:f.project,home:join(f.root,'codex-home'),
    sessionId:codexId('synthetic-foreign-preflight'),keepWorkspace:true,timestamp:time}});
  const movedNative=readFileSync(moved.session,'utf8');
  expect(movedNative).toContain('Current checkpoint tasks:');
  expect(movedNative.lastIndexOf('Current checkpoint tasks:')).toBeLessThan(movedNative.lastIndexOf('context-seal'));
  expect(save(f.store,{harness:'codex',session:moved.session,workspace:f.project,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
  const selected=await getHarnessAdapter('codex').discover(moved.session,f.project,new Set([f.project]),true);
  expect(selected?.skipped).toBeUndefined();
});

test('display provenance cannot silently hide mismatched or missing source summaries',async()=>{
  for(const mutation of ['marker','summary','missing'] as const){
    const rows=projected(),event=mirror(rows);
    expect(event).toBeDefined();
    if(mutation==='marker')(event!.capsuleImportedContext as RecordValue).kind='unverified';
    const source=payloads(rows,'response_item').find(item=>item.capsuleCompactionContext===true)!;
    if(mutation==='summary')((source.content as RecordValue[])[0]).text='Changed synthetic summary';
    if(mutation==='missing')delete source.capsuleCompactionContext;
    const f=fixture(rows);
    expect(f.capture).toThrow('CODEX_IMPORTED_CONTEXT');
    expect(()=>[...codexTeachingMessages(rows)]).toThrow('CODEX_IMPORTED_CONTEXT');
    const selected=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
    expect(selected?.skipped).toContain('CODEX_IMPORTED_CONTEXT');
  }
});

test('a display copy does not reset an existing closed turn checkpoint',()=>{
  const event=mirror(projected());expect(event).toBeDefined();
  const checkpoint=new CodexTurnCheckpoint();
  for(const row of projected().filter(row=>row.type==='response_item'))checkpoint.observe(row,row.payload as RecordValue);
  checkpoint.event({type:'task_started'},time,new Map());checkpoint.event({type:'task_complete'},time,new Map());
  checkpoint.event(event!,time,new Map());
  expect(checkpoint.finish(new Map())).toBe(Date.parse(time));
});

test('a verified imported-context checkpoint is discoverable and survives relocation and another save',async()=>{
  const f=fixture(),rows=structuredClone(f.rows),path=join(f.project,'input.ts');
  const source=payloads(rows,'response_item').find(item=>item.capsuleCompactionContext===true)!;
  (source.content as RecordValue[])[0].text=path;
  mirror(rows)!.message='[Imported compacted context: display only]\n'+path;
  writeFileSync(f.session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const captured=f.capture();
  const before=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
  expect(before?.skipped).toBeUndefined();expect(before).toBeDefined();
  expect(before?.firstMessage).toBeUndefined();
  const restored=load(f.store,captured.image,join(f.root,'other-project'),'codex');
  const relocated=readFileSync(restored.session,'utf8');
  expect(relocated).not.toContain(path);expect(relocated).toContain(join(restored.workspace,'input.ts'));
  const selected=await getHarnessAdapter('codex').discover(restored.session,restored.workspace,new Set([restored.workspace]),true);
  expect(selected?.skipped).toBeUndefined();expect(selected).toBeDefined();
  const saved=save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none',statCache:false});
  const image=f.store.image(saved.image);expect(image.view.messages).toHaveLength(2);expect(image.view.summaryRows).toEqual([0]);
  const foreign=f.store.putJson({...image,platform:{os:process.platform==='win32'?'linux':'win32',arch:process.arch}});
  for(const desktop of [false,true]){
    const moved=load(f.store,foreign,join(f.root,'foreign-'+desktop),'codex',desktop?{desktop:{cwd:f.project,home:join(f.root,'codex-home'),
      sessionId:codexId('synthetic-same-client-foreign'),keepWorkspace:true,timestamp:time}}:{});
    expect(save(f.store,{harness:'codex',session:moved.session,workspace:moved.workspace,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
    expect((await getHarnessAdapter('codex').discover(moved.session,moved.workspace,new Set([moved.workspace]),true))?.skipped).toBeUndefined();
  }
});

test('old imported-context provenance cannot seal a later unfinished, aborted or unanswered turn',async()=>{
  for(const tail of [
    [codexRecord('event_msg',{type:'task_started'})],
    [codexRecord('event_msg',{type:'task_started'}),codexRecord('event_msg',{type:'turn_aborted'})],
    [codexRecord('event_msg',{type:'user_message',message:'An unanswered synthetic follow-up.'})],
    [codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'An unanswered response-only follow-up.'}]})],
    [codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'open-call',arguments:'{"cmd":"pwd"}'})],
    [codexRecord('response_item',{type:'function_call_output',call_id:'orphan',output:'unpaired'})],
    [codexRecord('response_item',{type:'reasoning',summary:[{type:'summary_text',text:'A later unfinished synthetic response.'}]})],
    [codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'A later unsealed assistant response.'}]})],
    [codexRecord('event_msg',{type:'agent_message_delta',delta:'A later incomplete response.'})],
    [codexRecord('event_msg',{type:'agent_reasoning',text:'A later unfinished reasoning stream.'})],
    [codexRecord('event_msg',{type:'exec_command_begin',call_id:'later-tool',command:['pwd']})],
  ]){
    for(const repeatMarker of ['none','display','seal'] as const){
      const original=projected(),display=original.find(row=>(row.payload as RecordValue).capsuleImportedContext!==undefined)!,seal=original.at(-1)!;
      const f=fixture([...original,...tail,...(repeatMarker==='display'?[display]:repeatMarker==='seal'?[seal]:[])]);
      expect(f.capture).toThrow();
      const selected=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
      expect(selected?.skipped).toBeTruthy();
    }
  }
});

test('native image admission and restore reject invalid imported provenance across segment boundaries',()=>{
  const f=fixture(),captured=f.capture(),image=f.store.image(captured.image);
  for(const kind of ['summary','tail'] as const){
    const rows=projected();
    if(kind==='summary')((payloads(rows,'response_item').find(p=>p.capsuleCompactionContext===true)!.content as RecordValue[])[0]).text='A different source summary.';
    else rows.push(codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'An unfinished source tail.'}]}));
    const native=rows.map(row=>f.store.put(Buffer.from(JSON.stringify(row)+'\n')));
    const invalid=f.store.putJson({...image,native});
    expect(()=>validateDistributionGraph(f.store,invalid)).toThrow();
    expect(()=>load(f.store,invalid,join(f.root,'bad-'+kind),'codex')).toThrow();
  }
});

test('multiple source summaries keep their first verified display and a final whole-context seal',()=>{
  const rows=projected(true,[...messages(),{role:'user',capsuleCompactionContext:true,content:[{type:'text',text:'A later synthetic source summary.'}]}]);
  const f=fixture(rows),saved=f.capture();
  expect(f.store.image(saved.image).view.summaryRows).toEqual([0,2]);
  expect(payloads(rows,'response_item')).toEqual(payloads(projected(false,[...messages(),{role:'user',capsuleCompactionContext:true,content:[{type:'text',text:'A later synthetic source summary.'}]}]),'response_item'));
  expect([...codexTeachingMessages(rows)]).toEqual([]);
});

test('completed native follow-up and full compaction remain saveable and restorable',async()=>{
  const f=fixture([...projected(),codexRecord('event_msg',{type:'task_started'}),
    codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'A genuine synthetic follow-up.'}]}),
    codexRecord('event_msg',{type:'user_message',message:'A genuine synthetic follow-up.'}),
    codexRecord('compacted',{message:'',replacement_history:[{type:'message',role:'user',content:[{type:'input_text',text:'A new native compacted checkpoint.'}]}],
      window_number:2,resume_metadata:{previous_turn_settings:{model:'fixture'}}}),
    codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Completed after compaction.'}]}),
    codexRecord('event_msg',{type:'task_complete'})]);
  const saved=f.capture();expect(()=>validateDistributionGraph(f.store,saved.image)).not.toThrow();
  const restored=load(f.store,saved.image,join(f.root,'compacted'),'codex');
  expect(save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
  expect((await getHarnessAdapter('codex').discover(restored.session,restored.workspace,new Set([restored.workspace]),true))?.skipped).toBeUndefined();
});

test('a display copy without its final seal is not a completed imported checkpoint',async()=>{
  const f=fixture(projected().filter(row=>(row.payload as RecordValue).type!=='context_compacted'));
  expect(f.capture).toThrow('no completed checkpoint');
  const selected=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
  expect(selected?.skipped).toContain('no completed checkpoint');
});

test('a later genuine completed human turn remains eligible after the imported context',async()=>{
  const f=fixture([...projected(),codexRecord('event_msg',{type:'task_started'}),
    codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'A synthetic real follow-up.'}]}),
    codexRecord('event_msg',{type:'user_message',message:'A synthetic real follow-up.'}),
    codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Finished the follow-up.'}]}),
    codexRecord('event_msg',{type:'task_complete'})]);
  const saved=f.capture();expect(saved.image).toHaveLength(64);
  const selected=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
  expect(selected?.skipped).toBeUndefined();expect(selected?.lastMessage).toBe('A synthetic real follow-up.');
  const foreign=f.store.putJson({...f.store.image(saved.image),platform:{os:process.platform==='win32'?'linux':'win32',arch:process.arch}});
  for(const desktop of [false,true]){
    const moved=load(f.store,foreign,join(f.root,'completed-foreign-'+desktop),'codex',desktop?{desktop:{cwd:f.project,home:join(f.root,'codex-home'),
      sessionId:codexId('synthetic-completed-foreign'),keepWorkspace:true,timestamp:time}}:{});
    expect(save(f.store,{harness:'codex',session:moved.session,workspace:moved.workspace,workspaceMode:'none',statCache:false}).image).toHaveLength(64);
    expect((await getHarnessAdapter('codex').discover(moved.session,moved.workspace,new Set([moved.workspace]),true))?.skipped).toBeUndefined();
  }
});

test.skipIf(!process.env.CAPSULE_CODEX_BIN)('official Codex lists imported context as one completed historical turn without model requests',()=>{
  for(const source of [messages(),[...messages(),{role:'user',capsuleCompactionContext:true,content:[{type:'text',text:'A later source summary.'}]}]]){
  const f=fixture(projected(true,source)),home=join(f.root,'profiles'),env:Record<string,string>={PATH:process.env.PATH??'',LANG:'C.UTF-8',GIT_CONFIG_GLOBAL:join(home,'empty-gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
  for(const [key,name]of [['HOME','home'],['CODEX_HOME','codex'],['PI_CODING_AGENT_DIR','pi'],['DSH_HOME','dsh'],['CLAUDE_CONFIG_DIR','claude'],['CAPSULE_HOME','capsule'],['CAPSULE_ANTIGRAVITY_HOME','antigravity']]){
    const directory=join(home,name);mkdirSync(directory,{recursive:true});env[key]=directory;
  }
  const id=String((f.rows[0].payload as RecordValue).id),directory=join(env.CODEX_HOME,'sessions','2000','01','01');mkdirSync(directory,{recursive:true});
  writeFileSync(join(directory,'rollout-2000-01-01T00-00-00-'+id+'.jsonl'),readFileSync(f.session));
  const probe=spawnSync('python3',[join(import.meta.dir,'codex-imported-context-probe.py'),process.env.CAPSULE_CODEX_BIN!,id,f.project],{env,encoding:'utf8',timeout:30000});
  expect(probe.status,probe.stderr).toBe(0);
  expect(JSON.parse(probe.stdout)).toEqual({indexedBeforeResume:true,indexedAfterResume:true,
    turnsBefore:['completed'],turnsResumed:['completed'],turnsAfter:['completed'],modelRequests:0});
  }
},35000);

test('unmarked legacy summaries retain their strict source-discovery checkpoint requirement',async()=>{
  const f=fixture(projected(false));
  const selected=await getHarnessAdapter('codex').discover(f.session,f.project,new Set([f.project]),true);
  expect(selected?.skipped).toContain('no completed checkpoint');
  const saved=f.capture();expect(()=>validateDistributionGraph(f.store,saved.image)).not.toThrow();
  expect(()=>load(f.store,saved.image,join(f.root,'legacy'),'codex')).not.toThrow();
});
