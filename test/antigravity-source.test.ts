import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {antigravitySessionFiles} from '../src/harnesses/antigravity/files.ts';
import {captureAntigravity,discoverAntigravity} from '../src/harnesses/antigravity/source.ts';
import {discoverSessions,pickDiscovered} from '../src/session-discovery.ts';
import {filterSessions,sessionsText} from '../src/cli-sessions.ts';
import {Store} from '../src/store.ts';
import {save,load} from '../src/image.ts';
import {saveSettings} from '../src/save-options.ts';
import {saveFromImage} from '../src/save-content.ts';
import {createBundle,unbundle} from '../src/bundle.ts';
import {auditShare} from '../src/share-audit.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

const clean:string[]=[];
afterEach(()=>{for(const p of clean.splice(0))rmSync(p,{force:true,recursive:true});});
const at='2026-11-30T00:00:00Z';
const step=(step_index:number,source:string,type:string,body:Record<string,unknown>)=>({step_index,source,type,status:'DONE',created_at:at,...body});
const log=[
  step(0,'SYSTEM','SYSTEM_MESSAGE',{content:'Do not render fixture metadata'}),
  step(1,'USER_EXPLICIT','USER_INPUT',{content:'# Files mentioned by the user:\n## report.tex (/fixture/report.tex)\nReview the abstract.'}),
  step(2,'MODEL','PLANNER_RESPONSE',{model:'test-model',thinking:'private synthetic trace',tool_calls:[{name:'view_file',args:{AbsolutePath:'/fixture/report.tex',StartLine:1,EndLine:2}}]}),
  step(3,'MODEL','GENERIC',{content:'Contents of the abstract'}),
  step(4,'MODEL','PLANNER_RESPONSE',{model:'test-model',content:'The abstract is ready.'}),
];
function setup(steps:unknown[]=log){
  const r=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-agy-source-'));clean.push(r);
  const root=join(r,'antigravity'),workspace=join(r,'project'),directory=join(r,'spool');
  mkdirSync(workspace);mkdirSync(directory);
  return {...writeAntigravityFixture(root,workspace,steps),workspace,directory};
}

test('reported full mirror binds URI, pairs one native call and preserves the source records',async()=>{
  const f=setup();
  expect([...antigravitySessionFiles(f.root,true)]).toEqual([f.session]);
  const candidate=await discoverAntigravity(f.session,undefined,new Set(),true);
  expect(candidate?.firstMessage).toBe('Review the abstract.');
  expect(candidate?.skipped).toBeUndefined();
  const sp=captureAntigravity(f.session,f.directory);
  expect(readFileSync(sp.nativePath)).toEqual(readFileSync(f.session));
  const msgs=[...rowsFromFile(sp.messagesPath)];
  expect(msgs.map(m=>m.role)).toEqual(['user','assistant','toolResult','assistant']);
  expect(msgs[0].content[0].text).toBe('Review the abstract.');
  expect(msgs[1].content[0].id).toBe(msgs[2].toolCallId);
  expect(msgs[2].content[0].text).toBe('Contents of the abstract');
  expect(JSON.stringify(msgs)).not.toMatch(/private synthetic trace|fixture metadata/);
  expect(JSON.parse(readFileSync(sp.headerPath,'utf8')).capsuleAntigravity).toEqual({id:f.id,workspace:f.workspace});
  expect(JSON.parse(readFileSync(sp.modelPath,'utf8'))).toEqual({modelId:'test-model'});
  expect(await discoverAntigravity(f.session,'/unrelated',new Set(['/unrelated']),true)).toBeUndefined();
});

test('a terminal system heartbeat round-trips to the native archive without a chat bubble',()=>{
  const marker=step(5,'SYSTEM','QUOTA_STATUS',{metrics:{remaining:2}});
  const f=setup([...log,marker]),store=new Store(join(f.directory,'store'));
  const options={harness:'antigravity' as const,workspace:f.workspace,session:f.session};
  const saved=save(store,options),restored=load(store,saved.image,join(f.directory,'restored'),'codex');
  expect([...rowsFromFile(join(restored.directory,'source-native.jsonl'))].at(-1)).toEqual(marker);
  expect(restored.notes.join(' ')).toContain('QUOTA_STATUS');
  expect(readFileSync(restored.session,'utf8')).not.toContain('QUOTA_STATUS');
  const invalid=setup([...log,{...marker,descriptor:{operation:'history_reset'}}]);
  expect(()=>captureAntigravity(invalid.session,invalid.directory)).toThrow('Unrecognized Antigravity system step');
});

test('a blocked main chat remains searchable without making it selectable or listing empty or nested chats',async()=>{
  const f=setup([...log.slice(0,2),step(2,'SYSTEM','CHECKPOINT',{})]);
  writeAntigravityFixture(f.root,f.workspace,[log[0]]);
  const child=writeAntigravityFixture(f.root,f.workspace,log.slice(0,3));
  const db=new DatabaseSync(join(f.root,'conversation_summaries.db'));
  try{
    db.exec("ALTER TABLE conversation_summaries ADD COLUMN parent_conversation_id TEXT DEFAULT ''");
    db.prepare('UPDATE conversation_summaries SET parent_conversation_id=? WHERE conversation_id=?').run(f.id,child.id);
  }finally{db.close();}
  const options={harness:'antigravity' as const,env:{CAPSULE_ANTIGRAVITY_HOME:f.root}};
  const rows=await discoverSessions(f.workspace,{...options,includeSkipped:true});
  expect(rows).toHaveLength(3);
  const main=filterSessions(rows,{});
  expect(main.map(row=>row.id)).toEqual([f.id]);
  expect(filterSessions(rows,{grep:'Review the abstract'})).toEqual(main);
  expect(filterSessions(rows,{grep:f.id})).toEqual(main);
  expect(main[0].skipped).toContain('compaction');
  expect(main[0].completedAtMs).toBe(0);
  expect(()=>pickDiscovered(main,f.id)).toThrow('skipped');
  expect(filterSessions(await discoverSessions(f.workspace,options),{})).toEqual([]);
  const text=sessionsText(main,{all:false,total:1,truncated:false,scanLimited:false});
  expect(text).toContain('antigravity ');
  expect(text).toContain('Review the abstract.  skipped');
});

test('Antigravity prefers full and compact mirrors before the lowest numbered chunk witness',()=>{
  const f=setup(),logs=join(f.root,'brain',f.id,'.system_generated','logs');
  const compact=join(logs,'transcript.jsonl'),chunks=join(logs,'chunks','transcript_full');
  mkdirSync(chunks,{recursive:true});
  for(const name of ['10','2','01'])writeFileSync(join(chunks,name+'.jsonl'),'');
  writeFileSync(compact,'');
  expect([...antigravitySessionFiles(f.root,true)]).toEqual([f.session]);
  rmSync(f.session);
  expect([...antigravitySessionFiles(f.root,true)]).toEqual([compact]);
  rmSync(compact);
  expect([...antigravitySessionFiles(f.root,true)]).toEqual([join(chunks,'2.jsonl')]);
  expect([...antigravitySessionFiles(f.root,false)]).toEqual([]);
});

test('compact-only, unpaired results and ambiguous parallel results are not capturable',async()=>{
  for(const [steps,reason] of [
    [[log[0],log[1],step(2,'MODEL','GENERIC',{content:'unmatched'})],'Unpaired'],
    [[...log.slice(0,2),step(2,'MODEL','PLANNER_RESPONSE',{tool_calls:[{name:'view_file',args:{}},{name:'run_command',args:{}}]}),step(3,'MODEL','GENERIC',{content:'no origin ID'})],'Parallel'],
    [[...log.slice(0,2),step(2,'SYSTEM','CHECKPOINT',{content:'Summary'})],'compaction'],
    [[...log,step(5,'MODEL','PLANNER_RESPONSE',{status:'RUNNING',content:'Partial'})],'terminal'],
  ] as [unknown[],string][]){
    const f=setup(steps);
    expect(()=>captureAntigravity(f.session,f.directory)).toThrow(reason);
    expect((await discoverAntigravity(f.session,undefined,new Set(),true))?.skipped).toContain(reason);
  }
  const f=setup();
  const compact=f.session.replace('transcript_full','transcript');
  renameSync(f.session,compact);
  expect([...antigravitySessionFiles(f.root,false)]).toEqual([]);
  expect([...antigravitySessionFiles(f.root,true)]).toEqual([compact]);
  expect((await discoverAntigravity(compact,undefined,new Set(),true))?.skipped).toContain('compact');
  expect(()=>captureAntigravity(compact,f.directory)).toThrow('transcript_full');
  renameSync(compact,f.session);
  symlinkSync(join(f.workspace,'private'),join(f.root,'brain',f.id,'private.md'));
  expect(()=>captureAntigravity(f.session,f.directory)).toThrow();
});

test('read a committed WAL-only index update without replacing the original DB or following external mirrors',async()=>{
  const f=setup(),path=join(f.root,'conversation_summaries.db');
  const db=new DatabaseSync(path);
  try{
    db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0');
    db.prepare('UPDATE conversation_summaries SET step_count=step_count+1 WHERE conversation_id=?').run(f.id);
    expect(existsSync(path+'-wal')).toBe(true);
    const main=readFileSync(path),wal=readFileSync(path+'-wal');
    expect(()=>captureAntigravity(f.session,f.directory)).toThrow('step count');
    expect(readFileSync(path)).toEqual(main);expect(readFileSync(path+'-wal')).toEqual(wal);
    const external=join(f.workspace,'other.jsonl');renameSync(f.session,external);symlinkSync(external,f.session);
    expect(()=>captureAntigravity(f.session,f.directory)).toThrow('regular file');
  }finally{db.close();}
});

test('schema probe emits whitelisted structures without echoing private field names, IDs, paths or values',()=>{
  const secret='private-SENTINEL-4782';
  const steps=[step(0,'USER_EXPLICIT','USER_INPUT',{content:secret,[secret]:secret}),step(1,'MODEL','PLANNER_RESPONSE',{
    content:secret,tool_calls:[{name:secret,args:{[secret]:secret}},{name:'view_file',args:{AbsolutePath:secret,[secret]:secret}}]})];
  const f=setup(steps);
  const run=spawnSync('python3',[resolve(import.meta.dir,'../scripts/probe-antigravity.py'),'--root',f.root],{encoding:'utf8'});
  expect(run.status).toBe(0);expect(run.stderr).toBe('');
  expect(run.stdout).not.toContain(secret);expect(run.stdout).not.toContain(f.id);expect(run.stdout).not.toContain(f.workspace);
  const report=JSON.parse(run.stdout);
  expect(report.rows).toBe(2);expect(report.toolShapes.view_file.AbsolutePath).toBe('string');
  expect(report.workspaceUriShapes['one-file-uri-in-json-array']).toBe(1);
});

test('CLI run_command may embed the complete shell sidecar after a repeated timestamp header',async()=>{
  const header='Created At: 2026-11-30T12:00:00Z\nCompleted At: 2026-11-30T12:00:01Z\n';
  const bytes=header+'Command exited with code 0.\n\nCommand output:\nfixture ✨\r\n';
  const rows=log.map((row,index)=>index===2?step(2,'MODEL','PLANNER_RESPONSE',{
    tool_calls:[{name:'run_command',args:{CommandLine:'pwd',toolSummary:'Show directory',WaitMsBeforeAsync:500}}]
  }):index===3?step(3,'MODEL','GENERIC',{content:header+bytes}):row);
  const f=setup(rows),dir=join(f.root,'brain',f.id,'.system_generated','steps','3');
  mkdirSync(dir,{recursive:true});
  const file=join(dir,'output.txt');
  writeFileSync(file,bytes);
  const discover=()=>discoverAntigravity(f.session,f.workspace,new Set([f.workspace]),true);
  expect((await discover())?.skipped).toBeUndefined();
  const spool=captureAntigravity(f.session,f.directory);
  expect([...rowsFromFile(spool.messagesPath)].find(m=>m.role==='toolResult')?.content[0].text).toBe(header+bytes);
  for(const different of [bytes.trimEnd(),bytes.replace('fixture','outside'),bytes.slice(6)]){
    writeFileSync(file,different);
    expect((await discover())?.questionsOnly).toBe(true);
    const recovered=captureAntigravity(f.session,mkdtempSync(join(f.directory,'attempt-')));
    expect(recovered.notes.join(' ')).toContain('does not identify');
    expect(recovered.artifactsPath).toBeUndefined();
    expect([...rowsFromFile(recovered.messagesPath)].map(row=>row.role)).toEqual(['user','assistant']);
  }
});

test('a generic tool can inline its exact step output after a single timestamp header',async()=>{
  const header='Created At: 2026-11-30T12:00:00Z\nCompleted At: 2026-11-30T12:00:01Z\n';
  const bytes='Synthetic answer ✨\r\n';
  const f=setup(log.map((row,index)=>index===3?{...row,content:header+bytes}:row));
  const dir=join(f.root,'brain',f.id,'.system_generated','steps','3');
  mkdirSync(dir,{recursive:true});
  const file=join(dir,'output.txt');
  writeFileSync(file,bytes);
  const discover=()=>discoverAntigravity(f.session,f.workspace,new Set([f.workspace]),true);
  expect((await discover())?.skipped).toBeUndefined();
  const spool=captureAntigravity(f.session,f.directory);
  expect([...rowsFromFile(spool.messagesPath)].find(m=>m.role==='toolResult')?.content[0].text).toBe(header+bytes);
  writeFileSync(file,bytes.trimEnd());
  expect((await discover())?.questionsOnly).toBe(true);
});

test('native artifact plane survives offline distribution, stays outside the receiver workspace and participates in audit',async()=>{
  const relative='.system_generated/steps/3/output.txt';
  const rows=log.map((row,index)=>index===3?{...row,content:'Read '+relative+' for the complete output.'}:row);
  const f=setup(rows),brain=join(f.root,'brain',f.id);
  mkdirSync(join(brain,'.system_generated/steps/3'),{recursive:true});
  writeFileSync(join(brain,relative),'Complete deterministic output.');
  writeFileSync(join(brain,'research-notes.md'),'Synthetic private artifact: orchard-283.');
  const store=new Store(join(f.directory,'store')),receiver=new Store(join(f.directory,'receiver'));
  const {image}=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  expect(store.image(image).artifacts).toBeDefined();
  expect(auditShare(store,image,{denyTerms:['orchard-283']}).findings.some(f=>f.plane==='artifacts')).toBe(true);
  const file=join(f.directory,'example.capsule');await createBundle(store,image,file);await unbundle(receiver,file);
  const result=load(receiver,image,join(f.directory,'loaded'),'pi');
  expect(readFileSync(join(f.directory,'loaded/artifacts',relative),'utf8')).toBe('Complete deterministic output.');
  expect(readFileSync(join(f.directory,'loaded/artifacts/research-notes.md'),'utf8')).toContain('orchard-283');
  expect(existsSync(join(f.directory,'loaded/workspace/research-notes.md'))).toBe(false);
  expect(JSON.stringify(result)).toContain('artifacts');
  const human=store.image(image).view.messages.map(id=>store.json<any>(id));
  expect(human.find(m=>m.role==='toolResult').content[0].text).toBe('Complete deterministic output.');
});

test('publisher SDK mirror orders a real parallel read/write, unwraps the human input and preserves source order in native',()=>{
  const fixture=resolve(import.meta.dir,'fixtures/antigravity/sdk-0.1.24-parallel.jsonl');
  const rows=[...rowsFromFile(fixture)];
  expect(rows.map(r=>r.step_index)).toEqual([0,2,1,3,4,5,6]);
  const f=setup(rows),sp=captureAntigravity(f.session,f.directory);
  expect([...rowsFromFile(sp.nativePath)].map(r=>r.step_index)).toEqual([0,2,1,3,4,5,6]);
  const messages=[...rowsFromFile(sp.messagesPath)];
  expect(messages.filter(m=>m.role==='user').map(m=>m.content[0].text)).toEqual(['Answer one synthetic test.','Continue the synthetic test.']);
  const calls=messages.find(m=>m.role==='assistant').content;
  const results=messages.filter(m=>m.role==='toolResult');
  expect(calls.map((c:any)=>c.name)).toEqual(['view_file','write_to_file']);
  expect(results.map(m=>m.toolCallId)).toEqual(calls.map((c:any)=>c.id));
  expect(results[0].content[0].text).toContain('Observable synthetic file content.');
  expect(results[1].content[0].text).toContain('second.txt');
  expect(JSON.stringify(messages)).not.toContain('ADDITIONAL_METADATA');
});

test('scoped probe reads only the requested project or explicit conversation and never emits identities',()=>{
  const f=setup(),otherWorkspace=join(f.directory,'other');mkdirSync(otherWorkspace);
  const other=writeAntigravityFixture(f.root,otherWorkspace,[step(0,'SYSTEM','CHECKPOINT',{content:'private'})]);
  for(const selector of [['--workspace',f.workspace],['--conversation',f.id],['--workspace',join(f.workspace,'missing')]]){
    const run=spawnSync('python3',[resolve(import.meta.dir,'../scripts/probe-antigravity.py'),'--root',f.root,...selector],{encoding:'utf8'});
    expect(run.status).toBe(0);
    const result=JSON.parse(run.stdout);
    expect(result.rows).toBe(selector[1].endsWith('missing')?0:log.length);
    expect(result.stepShapes['SYSTEM/CHECKPOINT/DONE']).toBeUndefined();
    for(const privateValue of [other.id,f.workspace,f.id])expect(run.stdout).not.toContain(privateValue);
  }
});

test('active prefix capture excludes the current turn and rejects unowned conversation sidecars',()=>{
  const active=[...log,step(5,'USER_EXPLICIT','USER_INPUT',{content:'Hand off this conversation.'})];
  const f=setup(active),src=join(f.root,'brain',f.id),owned=join(src,'.system_generated/steps/5');
  mkdirSync(owned,{recursive:true});writeFileSync(join(owned,'output.txt'),'private active tool output');
  const prefix=join(f.directory,'caller-prefix.jsonl');
  writeFileSync(prefix,log.map(row=>JSON.stringify(row)).join('\n')+'\n');
  const sp=captureAntigravity(f.session,f.directory,undefined,{path:prefix,count:5});
  expect(sp.artifactsPath).toBeUndefined();expect([...rowsFromFile(sp.nativePath)].length).toBe(5);
  writeFileSync(join(src,'plan.md'),'unowned');
  const other=join(f.directory,'second');mkdirSync(other);
  const next=join(other,'prefix');writeFileSync(next,readFileSync(prefix));
  expect(()=>captureAntigravity(f.session,other,undefined,{path:next,count:5})).toThrow('no verified step owner');
});

test('default discovery finds CLI and App profiles, deduplicates shared IDs and honors an explicit profile',async()=>{
  const f=setup(),home=join(f.directory,'home'),base=join(home,'.gemini');
  const cli=writeAntigravityFixture(join(base,'antigravity-cli'),f.workspace,log);
  const app=writeAntigravityFixture(join(base,'antigravity'),f.workspace,[...log,
    step(5,'USER_EXPLICIT','USER_INPUT',{content:'Another turn.'}),
    {...step(6,'MODEL','PLANNER_RESPONSE',{content:'Two turns.'}),created_at:'2026-12-01T00:00:00Z'}],cli.id);
  const rows=await discoverSessions(f.workspace,{harness:'antigravity',home,env:{}});
  expect(rows.map(r=>r.session)).toEqual([app.session]);
  const isolated=await discoverSessions(f.workspace,{harness:'antigravity',home,env:{CAPSULE_ANTIGRAVITY_HOME:join(base,'antigravity-cli')}});
  expect(isolated.map(r=>r.session)).toEqual([cli.session]);
});

test('step-0 media, pre-scan lifecycle blocks and summary titles stay visible for main chats while excluding empty and nested chats',async()=>{
  const mediaSteps=[
    step(0,'USER_EXPLICIT','USER_INPUT',{
      content:'<USER_REQUEST>\nInspect this synthetic diagram.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nIgnored\n</ADDITIONAL_METADATA>',
      media:[{mime_type:'image/png',uri:'synthetic.png'}],
    }),
    step(1,'MODEL','PLANNER_RESPONSE',{model:'test-model',content:'Reviewed.'}),
  ];
  const mediaOnly=setup(mediaSteps);
  const mediaRows=await discoverSessions(mediaOnly.workspace,{harness:'antigravity',env:{CAPSULE_ANTIGRAVITY_HOME:mediaOnly.root},includeSkipped:true});
  expect(mediaRows).toHaveLength(1);
  expect(mediaRows[0].title).toBeUndefined();
  expect(mediaRows[0].firstMessage).toBe('Inspect this synthetic diagram.');
  expect(mediaRows[0].skipped).toContain('media');
  expect(filterSessions(mediaRows,{})).toEqual(mediaRows);
  expect(filterSessions(mediaRows,{grep:'synthetic diagram'})).toEqual(mediaRows);
  expect(()=>pickDiscovered(mediaRows,mediaOnly.id)).toThrow('skipped');
  expect(()=>captureAntigravity(mediaOnly.session,mediaOnly.directory)).toThrow('media');

  const f=setup(log);
  const running=writeAntigravityFixture(f.root,f.workspace,[
    step(0,'USER_EXPLICIT','USER_INPUT',{content:'Running first prompt.'}),
    step(1,'MODEL','PLANNER_RESPONSE',{status:'RUNNING',content:'Working'}),
  ]);
  const idleWait=writeAntigravityFixture(f.root,f.workspace,log);
  const compact=writeAntigravityFixture(f.root,f.workspace,log);
  const compactPath=compact.session.replace('transcript_full','transcript');
  renameSync(compact.session,compactPath);
  const empty=writeAntigravityFixture(f.root,f.workspace,[log[0]]);
  const nested=writeAntigravityFixture(f.root,f.workspace,log);
  const db=new DatabaseSync(join(f.root,'conversation_summaries.db'));
  try{
    db.exec("ALTER TABLE conversation_summaries ADD COLUMN title TEXT DEFAULT ''; "+
      "ALTER TABLE conversation_summaries ADD COLUMN status TEXT DEFAULT 'CASCADE_RUN_STATUS_IDLE'; "+
      'ALTER TABLE conversation_summaries ADD COLUMN not_fully_idle INTEGER DEFAULT 0; '+
      "ALTER TABLE conversation_summaries ADD COLUMN parent_conversation_id TEXT DEFAULT ''; "+
      'ALTER TABLE conversation_summaries ADD COLUMN nesting_depth INTEGER DEFAULT 0');
    db.prepare('UPDATE conversation_summaries SET title=? WHERE conversation_id=?').run('Ready Synthetic Title',f.id);
    db.prepare("UPDATE conversation_summaries SET title=?,status='CASCADE_RUN_STATUS_RUNNING' WHERE conversation_id=?").run('Active Synthetic Title',running.id);
    db.prepare('UPDATE conversation_summaries SET title=?,not_fully_idle=1 WHERE conversation_id=?').run('Not Idle Synthetic Title',idleWait.id);
    db.prepare('UPDATE conversation_summaries SET title=? WHERE conversation_id=?').run('Compact Synthetic Title',compact.id);
    db.prepare('UPDATE conversation_summaries SET title=? WHERE conversation_id=?').run('   \t\n ',empty.id);
    db.prepare('UPDATE conversation_summaries SET title=?,parent_conversation_id=?,nesting_depth=1 WHERE conversation_id=?').run('Nested Child Title',f.id,nested.id);
  }finally{db.close();}

  const rows=await discoverSessions(f.workspace,{harness:'antigravity',env:{CAPSULE_ANTIGRAVITY_HOME:f.root},includeSkipped:true});
  expect(rows).toHaveLength(6);
  const main=filterSessions(rows,{});
  expect(new Set(main.map(r=>r.id))).toEqual(new Set([f.id,running.id,idleWait.id,compact.id]));
  const byId=new Map(main.map(r=>[r.id,r]));
  expect(byId.get(f.id)?.title).toBe('Ready Synthetic Title');
  expect(byId.get(running.id)?.title).toBe('Active Synthetic Title');
  expect(byId.get(running.id)?.firstMessage).toBe('Running first prompt.');
  expect(byId.get(idleWait.id)?.title).toBe('Not Idle Synthetic Title');
  expect(byId.get(idleWait.id)?.firstMessage).toBe('Review the abstract.');
  expect(byId.get(compact.id)?.title).toBe('Compact Synthetic Title');
  expect(byId.get(compact.id)?.firstMessage).toBe('Review the abstract.');
  expect(filterSessions(rows,{grep:'Active Synthetic Title'}).map(r=>r.id)).toEqual([running.id]);
  expect(filterSessions(rows,{grep:'Running first prompt'}).map(r=>r.id)).toEqual([running.id]);
  expect(()=>pickDiscovered(main,compact.id)).toThrow('skipped');
  expect(pickDiscovered(main,running.id)).toMatchObject({unanswered:true,completedAtMs:0});
  const active=captureAntigravity(running.session,mkdtempSync(join(f.directory,'run-')));
  expect([...rowsFromFile(active.nativePath)].map(row=>row.content)).toEqual(['Running first prompt.']);
  expect(pickDiscovered(main,idleWait.id).questionsOnly).toBe(true);
  expect(captureAntigravity(idleWait.session,mkdtempSync(join(f.directory,'idle-'))).notes.join(' ')).toContain('Q&A only');
  expect(()=>captureAntigravity(compactPath,mkdtempSync(join(f.directory,'compact-')))).toThrow('transcript_full');
  const text=sessionsText(main,{all:false,total:main.length,truncated:false,scanLimited:false});
  expect(text).toContain('unanswered question · Active Synthetic Title');
  expect(text).toContain('Q&A only · Not Idle Synthetic Title');
  expect(text).toContain('Compact Synthetic Title  skipped');
  expect(text).not.toContain('Nested Child Title');
});

test('verified conversation media artifacts capture as portable references, cross-load cleanly and reject external or malformed media',async()=>{
  const r=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-agy-media-'));clean.push(r);
  const root=join(r,'antigravity'),workspace=join(r,'project'),directory=join(r,'spool');
  mkdirSync(workspace);mkdirSync(directory);
  const f=writeAntigravityFixture(root,workspace,[]);
  const brain=join(root,'brain',f.id);
  const uploaded=join(brain,'.user_uploaded'),logMedia=join(brain,'.system_generated','logs','media');
  mkdirSync(uploaded,{recursive:true});mkdirSync(logMedia,{recursive:true});
  const diagram=join(uploaded,'diagram.png'),spec=join(uploaded,'spec.pdf'),toolShot=join(logMedia,'step_3_media_0.png');
  writeFileSync(diagram,'png-diagram-bytes');
  writeFileSync(spec,'%PDF-1.4\n');
  writeFileSync(toolShot,'png-tool-bytes');
  const validSteps=[
    step(0,'SYSTEM','SYSTEM_MESSAGE',{content:'Synthetic system'}),
    step(1,'USER_EXPLICIT','USER_INPUT',{
      content:'<USER_REQUEST>\nReview the synthetic uploads.\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nIgnored\n</ADDITIONAL_METADATA>',
      media:[{mime_type:'image/png',uri:diagram},{mime_type:'application/pdf',uri:spec}],
    }),
    step(2,'MODEL','PLANNER_RESPONSE',{model:'test-model',tool_calls:[{name:'view_file',args:{AbsolutePath:'/fixture/report.tex'}}]}),
    step(3,'MODEL','GENERIC',{content:'Showing binary file of type image/png',media:[{mime_type:'image/png',uri:pathToFileURL(toolShot).href}]}),
    step(4,'MODEL','PLANNER_RESPONSE',{model:'test-model',content:'Reviewed all media.'}),
  ];
  writeFileSync(f.session,validSteps.map(row=>JSON.stringify(row)+'\n').join(''));
  const db=new DatabaseSync(join(root,'conversation_summaries.db'));
  try{db.prepare('UPDATE conversation_summaries SET step_count=? WHERE conversation_id=?').run(validSteps.length,f.id);}
  finally{db.close();}

  const candidate=await discoverAntigravity(f.session,workspace,new Set([workspace]),true);
  expect(candidate?.skipped).toBeUndefined();
  expect(candidate?.firstMessage).toBe('Review the synthetic uploads.');

  const store=new Store(join(directory,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace,workspaceMode:'none'});
  const viewMessages=store.image(saved.image).view.messages.map(id=>store.json<any>(id));
  expect(JSON.stringify(viewMessages)).not.toContain(brain);
  expect(viewMessages[0].content).toEqual([
    {type:'text',text:'Review the synthetic uploads.'},
    {type:'image',mimeType:'image/png',artifact:'.user_uploaded/diagram.png'},
    {type:'media',mimeType:'application/pdf',artifact:'.user_uploaded/spec.pdf'},
  ]);
  expect(viewMessages[2].content).toEqual([
    {type:'text',text:'Showing binary file of type image/png'},
    {type:'image',mimeType:'image/png',artifact:'.system_generated/logs/media/step_3_media_0.png'},
  ]);

  const outCodex=join(directory,'codex-restored'),outDsh=join(directory,'dsh-restored');
  const codexLoaded=load(store,saved.image,outCodex,'codex');
  const dshLoaded=load(store,saved.image,outDsh,'dsh');
  expect(codexLoaded.handoff?.unavailableMedia).toHaveLength(3);
  expect(dshLoaded.handoff?.unavailableMedia).toHaveLength(3);
  for(const out of [outCodex,outDsh]){
    expect(readFileSync(join(out,'artifacts','.user_uploaded','diagram.png'),'utf8')).toBe('png-diagram-bytes');
    expect(readFileSync(join(out,'artifacts','.user_uploaded','spec.pdf'),'utf8')).toBe('%PDF-1.4\n');
    expect(readFileSync(join(out,'artifacts','.system_generated','logs','media','step_3_media_0.png'),'utf8')).toBe('png-tool-bytes');
  }
  const codexRows=[...rowsFromFile(codexLoaded.session)];
  expect(codexRows.length).toBeGreaterThan(2);

  const externalFile=join(workspace,'outside.png');
  writeFileSync(externalFile,'outside');
  const badCases:[unknown[],string][]=[
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Missing media',media:[{mime_type:'image/png',uri:join(uploaded,'missing.png')}]}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'missing'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Outside media',media:[{mime_type:'image/png',uri:externalFile}]}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'outside verified'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Transcript as media',media:[{mime_type:'text/plain',uri:pathToFileURL(f.session).href}]}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'outside verified'],
    [[step(0,'SYSTEM','SYSTEM_MESSAGE',{content:'Sys',media:[{mime_type:'image/png',uri:diagram}]}),step(1,'USER_EXPLICIT','USER_INPUT',{content:'Hi'}),step(2,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'unsupported media'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Bad media',media:'invalid'}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'malformed media'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Missing mime',media:[{uri:diagram}]}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'malformed media'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Truncated',truncated_fields:['content']}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'truncated data'],
    [[step(0,'USER_EXPLICIT','USER_INPUT',{content:'Subtraj',has_subtrajectory:true}),step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'})],'child trajectory'],
  ];
  for(const [steps,reason] of badCases){
    const bad=setup(steps);
    expect((await discoverAntigravity(bad.session,bad.workspace,new Set([bad.workspace]),true))?.skipped).toContain(reason);
    expect(()=>captureAntigravity(bad.session,mkdtempSync(join(bad.directory,'attempt-')))).toThrow(reason);
  }
  const sym=setup([
    step(0,'USER_EXPLICIT','USER_INPUT',{content:'Symlink media',media:[{mime_type:'image/png',uri:join(root,'brain','__ID__','.user_uploaded','link.png')}]}),
    step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'}),
  ]);
  const symUpload=join(sym.root,'brain',sym.id,'.user_uploaded');
  mkdirSync(symUpload,{recursive:true});
  symlinkSync(externalFile,join(symUpload,'link.png'));
  writeFileSync(sym.session,[
    step(0,'USER_EXPLICIT','USER_INPUT',{content:'Symlink media',media:[{mime_type:'image/png',uri:join(symUpload,'link.png')}]}),
    step(1,'MODEL','PLANNER_RESPONSE',{content:'Done'}),
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  expect((await discoverAntigravity(sym.session,sym.workspace,new Set([sym.workspace]),true))?.skipped).toContain('symlink');
  expect(()=>captureAntigravity(sym.session,mkdtempSync(join(sym.directory,'sym-')))).toThrow('symlink');
});

test('save completed Antigravity questions and answers despite missing external output',async()=>{
  const f=setup(log.map((row,i)=>i===3?{...row,content:'Read .system_generated/steps/3/output.txt for the complete output.'}:row));
  const row=await discoverAntigravity(f.session,f.workspace,new Set([f.workspace]),true);
  expect(row?.skipped).toBeUndefined();
  const data=captureAntigravity(f.session,f.directory);
  expect([...rowsFromFile(data.messagesPath)].map(m=>m.content[0].text)).toEqual(['Review the abstract.','The abstract is ready.']);
});

test('text recovery retains the canceled request when the index lags and drops ambiguous edits and tool payloads',async()=>{
  const rows=[
    ...log.map((row,i)=>i===3?{...row,status:'RUNNING'}:row),
    step(5,'USER_EXPLICIT','USER_INPUT',{content:'Ambiguous first'}),
    step(5,'USER_EXPLICIT','USER_INPUT',{content:'Ambiguous edit'}),
    step(6,'MODEL','PLANNER_RESPONSE',{content:'Unattributed answer'}),
    step(7,'SYSTEM','CHECKPOINT',{content:'Private checkpoint'}),
    step(8,'USER_EXPLICIT','USER_INPUT',{content:'Second question'}),
    step(9,'MODEL','PLANNER_RESPONSE',{content:'Second answer',thinking:'Hidden reasoning'}),
    step(10,'USER_EXPLICIT','USER_INPUT',{content:'Unanswered request'}),
    step(11,'MODEL','PLANNER_RESPONSE',{content:'Partial answer',status:'CANCELED'}),
  ];
  const f=setup(rows);
  const db=new DatabaseSync(join(f.root,'conversation_summaries.db'));
  try{db.exec('UPDATE conversation_summaries SET step_count=10');}finally{db.close();}
  writeFileSync(join(f.root,'brain',f.id,'private.md'),'unrelated sidecar');
  const before=readFileSync(f.session);
  const selected=await discoverAntigravity(f.session,f.workspace,new Set([f.workspace]),true);
  expect(selected).toMatchObject({questionsOnly:true,unanswered:true,lastMessage:'Unanswered request'});
  expect(selected?.skipped).toBeUndefined();
  const store=new Store(join(f.directory,'store'));
  const saved=save(store,{harness:'antigravity',workspace:f.workspace,session:f.session,workspaceMode:'none'});
  const image=store.image(saved.image);
  expect(image.artifacts).toBeUndefined();
  expect(image.notes.join(' ')).toContain('Q&A only');
  const text=['Review the abstract.','The abstract is ready.','Second question','Second answer','Unanswered request'];
  expect(image.view.messages.map(id=>store.json<any>(id).content[0].text)).toEqual(text);
  const restored=load(store,saved.image,join(f.directory,'restored'),'codex');
  const archive=[...rowsFromFile(join(restored.directory,'source-native.jsonl'))];
  expect(archive.map(row=>row.step_index)).toEqual([0,1,2,3,4]);
  expect(JSON.stringify(archive)).not.toMatch(/thinking|private|Ambiguous|Unattributed|Partial|tool_calls|GENERIC/);
  expect(readFileSync(f.session)).toEqual(before);
});

test('Antigravity retains a submitted question without unfinished tools or a canceled answer',async()=>{
  for(const prior of [[],log]){
    const offset=prior.length;
    const tail=log.slice(0,3).map((row,i)=>({...row,step_index:i+offset}));
    if(prior.length)tail.push(step(offset+3,'MODEL','PLANNER_RESPONSE',{status:'CANCELED',content:'Partial reply'}));
    const f=setup([...prior,...tail]),store=new Store(join(f.directory,'store'));
    const found=await discoverAntigravity(f.session,f.workspace,new Set([f.workspace]),true);
    expect(found?.skipped).toBeUndefined();
    expect(found?.unanswered).toBe(true);
    const saved=save(store,{workspace:f.workspace,harness:'antigravity',session:f.session,workspaceMode:'none'});
    const image=store.image(saved.image);
    expect(image.notes.join(' ')).toContain('last submitted question');
    const text=save(store,{workspace:f.workspace,harness:'antigravity',session:f.session,workspaceMode:'none',
      content:{chat:'text',skills:'none',paths:'keep'}});
    expect(store.image(text.image).view.messages.map(id=>store.json<any>(id).role))
      .toEqual(prior.length?['user','assistant','user']:['user']);
    const settings=saveSettings({share:true,skills:'none'});
    for(const share of [
      ()=>save(store,{workspace:f.workspace,harness:'antigravity',session:f.session,...settings}),
      ()=>saveFromImage(store,saved.image,settings),
    ]){
      if(!prior.length)expect(share).toThrow('No answered text to share');
      else{
        const copy=store.image(share().image);
        expect(copy.view.messages.map(id=>store.json<any>(id).role)).toEqual(['user','assistant']);
        expect(copy.notes.join(' ')).not.toContain('last submitted question');
      }
    }
    expect(image.view.messages.map(id=>store.json<any>(id).role)).toEqual(prior.length?['user','assistant','user']:['user']);
    const restored=load(store,saved.image,join(f.directory,'restored'),'codex');
    const archive=[...rowsFromFile(join(restored.directory,'source-native.jsonl'))];
    expect(archive.at(-1)?.type).toBe('USER_INPUT');
    expect(JSON.stringify(archive)).not.toMatch(/tool_calls|GENERIC|Partial reply|thinking/);
    expect(readFileSync(restored.session,'utf8')).toContain('Review the abstract.');
  }
});
