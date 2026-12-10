import {expect,test} from 'bun:test';
import {appendFileSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,relative} from 'node:path';
import {planBatchMigration,preflightBatchMigration,readBatchManifest,runBatchMigration,writeBatchManifest} from '../src/batch-migration.ts';
import {discoverSessions,nativeSessionFiles} from '../src/session-discovery.ts';
import {Store} from '../src/store.ts';
import {getReceiver} from '../src/harnesses/registry.ts';
import {projectKey} from '../src/harnesses/layout.ts';

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-batch-'))),home=join(root,'home'),workspace=join(root,'project');
  const env={HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),
    CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini/antigravity'),CAPSULE_HOME:join(home,'.agentcapsule')};
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));Object.assign(process.env,env);
  mkdirSync(workspace,{recursive:true});writeFileSync(join(workspace,'AGENTS.md'),'Keep the existing project.\n');writeFileSync(join(workspace,'business.txt'),'Do not copy this file per session.\n');
  const directory=join(env.CODEX_HOME,'sessions/2025/01/01');mkdirSync(directory,{recursive:true});
  const add=(index:number,active=false)=>{
    const id='00000000-0000-4000-8000-'+String(index).padStart(12,'0'),timestamp='2025-01-01T00:00:00.000Z';
    const rows=[
      {type:'session_meta',payload:{id,timestamp,cwd:workspace,originator:'codex_exec',cli_version:'0.135.0',source:'exec'}},
      {type:'event_msg',payload:{type:'task_started'}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Synthetic batch conversation '+index}]}},
      {type:'event_msg',payload:{type:'user_message',message:'Synthetic batch conversation '+index,local_images:[]}},
      {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Finished synthetic conversation '+index}]}},
      {type:'event_msg',payload:{type:'task_complete',last_agent_message:'Finished synthetic conversation '+index}},
      ...(active?[{type:'event_msg',payload:{type:'task_started'}}]:[]),
    ];
    const file=join(directory,'rollout-'+index+'.jsonl');writeFileSync(file,rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n');utimesSync(file,1000+index,1000+index);return file;
  };
  const plan=async(selection:{all:true}|{last:number}={all:true})=>planBatchMigration(await discoverSessions(workspace,{includeSkipped:true}),{workspace,harness:'codex',selection,target:{harness:'pi'}});
  const native=()=>[...nativeSessionFiles('pi',env,home)];
  return {root,home,workspace,env,store:new Store(join(root,'store')),add,plan,native,close:()=>{
    for(const key of Object.keys(env))if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];rmSync(root,{recursive:true,force:true});
  }};
}

test('last N freezes activity ordering, retains a blocked denominator and publishes independent native sessions in the shared project',async()=>{
  const f=fixture();
  try{
    f.add(1);f.add(2);f.add(3);const blocked=f.add(4,true);
    const manifest=await f.plan({last:3}),selected=manifest.items.map(item=>item.source.id);
    expect(selected.map(id=>Number(id.slice(-1)))).toEqual([4,3,2]);
    expect(preflightBatchMigration(manifest).map(row=>row.status)).toEqual(['blocked','with-differences','with-differences']);
    const result=await runBatchMigration(f.store,manifest,{confirmed:true});
    expect(result.total).toBe(3);expect(result.counts.blocked).toBe(1);expect(result.counts.succeeded).toBe(2);
    expect(f.native()).toHaveLength(2);expect(result.items.map(item=>item.key)).toEqual(manifest.items.map(item=>item.key));
    for(const item of result.items.filter(item=>item.status==='succeeded')){
      expect(item.recovery?.workspace).toBe(f.workspace);
      const image=f.store.image(item.image!);expect(image.workspaceMode).toBe('none');expect(f.store.json<{entries:unknown[]}>(image.workspace).entries).toHaveLength(0);
    }
    expect(readFileSync(join(f.workspace,'business.txt'),'utf8')).toBe('Do not copy this file per session.\n');
    expect(readFileSync(blocked,'utf8')).toContain('task_started');
    expect(readBatchManifest(result.manifestPath).items.map(item=>item.source.id)).toEqual(selected);
  }finally{f.close();}
});

test('default preview, explicit dry run and cancellation before publication create no native sessions',async()=>{
  const f=fixture();
  try{
    f.add(1);const manifest=await f.plan(),abort=new AbortController();abort.abort();
    for(const options of [{},{confirmed:true,dryRun:true},{confirmed:true,signal:abort.signal}]){
      const result=await runBatchMigration(f.store,manifest,options);
      expect(result.counts.succeeded).toBe(0);expect(f.native()).toHaveLength(0);
      expect(existsSync(f.store.root)).toBe(false);expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);
    }
    const path=writeBatchManifest(manifest);expect(readBatchManifest(path).batchId).toBe(manifest.batchId);expect(f.native()).toHaveLength(0);
    const cancel=new AbortController();
    const result=await runBatchMigration(f.store,manifest,{confirmed:true,signal:cancel.signal,onProgress:event=>{if(event.phase==='publishing')cancel.abort();}});
    expect(result.cancelled).toBe(true);expect(result.counts.succeeded).toBe(0);expect(f.native()).toHaveLength(0);
  }finally{f.close();}
});

test('one native publication failure rolls back independently, later items continue and retry-failed adds only the missing target',async()=>{
  const f=fixture(),desktop=getReceiver('pi').desktop;
  if(desktop.kind!=='file')throw new Error('Expected a file receiver');
  const originalPath=desktop.path;
  try{
    f.add(1);f.add(2);f.add(3);const manifest=await f.plan();
    const first=await runBatchMigration(f.store,manifest,{confirmed:true,onProgress:event=>{
      if(event.phase==='publishing'&&event.index===1){const existing=relative(f.env.PI_CODING_AGENT_DIR,f.native()[0]);desktop.path=()=>existing;}
      if(event.phase==='result'&&event.result?.status==='failed')desktop.path=originalPath;
    }});
    expect(first.items.map(item=>item.status)).toEqual(['succeeded','failed','succeeded']);expect(f.native()).toHaveLength(2);
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true,mode:'retry-failed'});
    expect(resumed.counts.succeeded).toBe(1);expect(resumed.counts['already-migrated']).toBe(2);expect(f.native()).toHaveLength(3);
  }finally{desktop.path=originalPath;f.close();}
});

test('a DSH receiver that persists native state then throws cannot be automatically published twice',async()=>{
  const f=fixture();let calls=0;
  try{
    f.add(1);const manifest=planBatchMigration(await discoverSessions(f.workspace,{includeSkipped:true}),
      {workspace:f.workspace,harness:'codex',selection:{all:true},target:{harness:'dsh',profile:'desktop'}});
    const registerDsh=async(request:{session:string;sessionId:string})=>{
      calls++;const native=join(f.env.DSH_HOME,'sessions',projectKey(f.workspace),request.sessionId,'session.v4.jsonl');
      mkdirSync(dirname(native),{recursive:true});copyFileSync(request.session,native);throw new Error('Synthetic receiver lost its acknowledgement');
    };
    const first=await runBatchMigration(f.store,manifest,{confirmed:true,registerDsh});
    const native=[...nativeSessionFiles('dsh',f.env,f.home)];expect(first.counts['needs-review']).toBe(1);expect(native).toHaveLength(1);const bytes=readFileSync(native[0]);
    const retry=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true,mode:'retry-failed',registerDsh});
    expect(retry.counts['needs-review']).toBe(1);expect(calls).toBe(1);
    const ledger=JSON.parse(readFileSync(first.ledgerPath,'utf8'));delete ledger.entries[manifest.items[0].key].result;ledger.entries[manifest.items[0].key].phase='publishing';
    writeFileSync(first.ledgerPath,JSON.stringify(ledger));
    const interrupted=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true,mode:'retry-failed',registerDsh});
    expect(interrupted.counts['needs-review']).toBe(1);expect(calls).toBe(1);expect([...nativeSessionFiles('dsh',f.env,f.home)]).toHaveLength(1);expect(readFileSync(native[0])).toEqual(bytes);
  }finally{f.close();}
});

test('a registered DSH host may own its native path without returning that path in its acknowledgement',async()=>{
  const f=fixture();let calls=0;
  try{
    f.add(1);const manifest=planBatchMigration(await discoverSessions(f.workspace,{includeSkipped:true}),
      {workspace:f.workspace,harness:'codex',selection:{all:true},target:{harness:'dsh',profile:'desktop'}});
    const registerDsh=async(request:{session:string;sessionId:string})=>{
      calls++;const native=join(f.env.DSH_HOME,'sessions',projectKey(f.workspace),request.sessionId,'session.v4.jsonl');
      mkdirSync(dirname(native),{recursive:true});copyFileSync(request.session,native);
      return {status:'registered' as const,sessionId:request.sessionId,workspace:f.workspace,profile:'desktop' as const};
    };
    const first=await runBatchMigration(f.store,manifest,{confirmed:true,registerDsh});expect(first.counts.succeeded).toBe(1);
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true,registerDsh});
    expect(resumed.counts['already-migrated']).toBe(1);expect(calls).toBe(1);expect([...nativeSessionFiles('dsh',f.env,f.home)]).toHaveLength(1);
  }finally{f.close();}
});

test('mid-batch cancellation keeps completed targets and resume never overwrites a target that continued',async()=>{
  const f=fixture();
  try{
    f.add(1);f.add(2);f.add(3);const manifest=await f.plan(),abort=new AbortController();
    const first=await runBatchMigration(f.store,manifest,{confirmed:true,signal:abort.signal,onProgress:event=>{if(event.phase==='result'&&event.result?.status==='succeeded')abort.abort();}});
    expect(first.cancelled).toBe(true);expect(first.counts.succeeded).toBe(1);expect(f.native()).toHaveLength(1);
    const session=first.items[0].recovery!.session;appendFileSync(session,'{"type":"custom","data":"Target continued after migration"}\n');const continued=readFileSync(session);
    const result=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(result.counts.succeeded).toBe(2);expect(result.counts['already-migrated']).toBe(1);expect(result.items[0].targetContinued).toBe(true);
    expect(readFileSync(session)).toEqual(continued);expect(f.native()).toHaveLength(3);
    const repeated=await runBatchMigration(f.store,await f.plan(),{confirmed:true});expect(repeated.counts['already-migrated']).toBe(3);expect(f.native()).toHaveLength(3);
  }finally{f.close();}
});

test('publication receipts recover a lost final ledger update without making another native conversation',async()=>{
  const f=fixture();
  try{
    f.add(1);const manifest=await f.plan(),first=await runBatchMigration(f.store,manifest,{confirmed:true});
    const ledger=JSON.parse(readFileSync(first.ledgerPath,'utf8')),entry=ledger.entries[manifest.items[0].key];
    entry.phase='publishing';delete entry.result;writeFileSync(first.ledgerPath,JSON.stringify(ledger));
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(resumed.counts['already-migrated']).toBe(1);expect(resumed.items[0].recovery?.sessionId).toBe(first.items[0].recovery?.sessionId);expect(f.native()).toHaveLength(1);
  }finally{f.close();}
});

test('an unreadable publication receipt never authorizes a duplicate native session',async()=>{
  const f=fixture();
  try{
    f.add(1);const manifest=await f.plan(),first=await runBatchMigration(f.store,manifest,{confirmed:true});
    const ledger=JSON.parse(readFileSync(first.ledgerPath,'utf8')),entry=ledger.entries[manifest.items[0].key];
    entry.phase='publishing';delete entry.result;writeFileSync(first.ledgerPath,JSON.stringify(ledger));
    writeFileSync(join(first.items[0].recovery!.directory,'recovery.json'),'{');
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(resumed.counts['needs-review']).toBe(1);expect(f.native()).toHaveLength(1);
    const repeated=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(repeated.counts['needs-review']).toBe(1);expect(f.native()).toHaveLength(1);
  }finally{f.close();}
});

test('live DSH registration is checked once and queued jobs survive cancellation without duplicate submissions',async()=>{
  const f=fixture();let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    f.add(1);f.add(2);const manifest=planBatchMigration(await discoverSessions(f.workspace,{includeSkipped:true}),
      {workspace:f.workspace,harness:'codex',selection:{all:true},target:{harness:'dsh',profile:'desktop'}});
    const profile=join(f.env.DSH_HOME,'profiles/desktop');mkdirSync(profile,{recursive:true});writeFileSync(join(profile,'lock'),String(process.pid));
    let timerFired=false;timer=setTimeout(()=>{timerFired=true;},0);const abort=new AbortController();
    const first=await runBatchMigration(f.store,manifest,{confirmed:true,signal:abort.signal,onProgress:event=>{if(event.phase==='result'&&event.result?.status==='queued')abort.abort();}});
    expect(first.counts.queued).toBe(1);expect(first.counts.succeeded).toBe(0);expect(first.cancelled).toBe(true);expect(timerFired).toBe(false);
    const jobs=()=>readdirSync(f.env.DSH_HOME,{recursive:true}).filter(path=>String(path).endsWith('request.json'));
    expect(jobs()).toHaveLength(1);
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(resumed.counts.queued).toBe(2);expect(resumed.items[0].recovery?.sessionId).toBe(first.items[0].recovery?.sessionId);expect(jobs()).toHaveLength(2);expect(timerFired).toBe(false);
  }finally{if(timer)clearTimeout(timer);f.close();}
});

test('Codex index pending remains distinct from success and does not republish on resume',async()=>{
  const f=fixture(),previous=process.env.CAPSULE_CODEX_BIN;process.env.CAPSULE_CODEX_BIN=join(f.root,'unavailable-codex');
  try{
    f.add(1);const manifest=planBatchMigration(await discoverSessions(f.workspace,{includeSkipped:true}),
      {workspace:f.workspace,harness:'codex',selection:{all:true},target:{harness:'codex'}});
    const first=await runBatchMigration(f.store,manifest,{confirmed:true});
    expect(first.counts.pending).toBe(1);expect(first.counts.succeeded).toBe(0);
    const resumed=await runBatchMigration(f.store,readBatchManifest(first.manifestPath),{confirmed:true});
    expect(resumed.counts.pending).toBe(1);expect(resumed.items[0].recovery?.sessionId).toBe(first.items[0].recovery?.sessionId);
    expect([...nativeSessionFiles('codex',f.env,f.home)]).toHaveLength(2);
  }finally{if(previous===undefined)delete process.env.CAPSULE_CODEX_BIN;else process.env.CAPSULE_CODEX_BIN=previous;f.close();}
});

test('concurrent coordinators cannot publish the same checkpoint twice',async()=>{
  const f=fixture();let release:()=>void=()=>{};
  try{
    f.add(1);const manifest=await f.plan();let entered:()=>void=()=>{};
    const waiting=new Promise<void>(resolve=>{entered=resolve;}),gate=new Promise<void>(resolve=>{release=resolve;});
    const first=runBatchMigration(f.store,manifest,{confirmed:true,onProgress:async event=>{if(event.phase==='publishing'){entered();await gate;}}});
    await waiting;
    await expect(runBatchMigration(f.store,manifest,{confirmed:true})).rejects.toThrow('Another batch migration is running');
    release();expect((await first).counts.succeeded).toBe(1);expect(f.native()).toHaveLength(1);
  }finally{release();f.close();}
});

test('changed source checkpoints or target profile environments block execution without replacing selected rows',async()=>{
  const f=fixture();
  try{
    const source=f.add(1);f.add(2);const manifest=await f.plan();appendFileSync(source,'\n');
    const result=await runBatchMigration(f.store,manifest,{confirmed:true});expect(result.total).toBe(2);expect(result.counts.blocked).toBe(1);expect(result.counts.succeeded).toBe(1);
    const original=f.env.PI_CODING_AGENT_DIR;process.env.PI_CODING_AGENT_DIR=join(f.root,'other-pi');
    const changed=await runBatchMigration(f.store,manifest,{confirmed:true});expect(changed.counts.blocked).toBe(2);expect(existsSync(process.env.PI_CODING_AGENT_DIR!)).toBe(false);
    process.env.PI_CODING_AGENT_DIR=original;
  }finally{f.close();}
});

test('serialized batch proofs retain inherited parent checkpoints and reject changed ancestry',async()=>{
  const f=fixture();
  try{
    const original=f.add(1),parentRows=readFileSync(original,'utf8').trimEnd().split('\n').map((line,ordinal)=>({...JSON.parse(line),ordinal}));
    const parentId=parentRows[0].payload.id;parentRows[0].payload.cli_version='0.175.0';parentRows[0].payload.history_mode='paginated';
    const wire=(rows:unknown[])=>rows.map(row=>JSON.stringify(row)+'\n').join('');
    const prefix=wire(parentRows.slice(0,3)),parent=join(f.env.CODEX_HOME,'sessions/2025/01/01','rollout-2025-01-01T00-00-00-'+parentId+'.jsonl');
    renameSync(original,parent);writeFileSync(parent,wire(parentRows));
    const childId='00000000-0000-4000-8000-000000000002';
    const child=join(f.env.CODEX_HOME,'sessions/2025/01/01','rollout-2025-01-01T00-00-01-'+childId+'.jsonl');
    const timestamp='2025-01-01T00:00:01.000Z';
    writeFileSync(child,wire([
      {timestamp,ordinal:3,type:'session_meta',payload:{...parentRows[0].payload,id:childId,history_base:{thread_id:parentId,end_byte_offset:Buffer.byteLength(prefix),end_ordinal_exclusive:3}}},
      {timestamp,ordinal:4,type:'compacted',payload:{message:'',replacement_history:[
        {type:'message',role:'user',content:[{type:'input_text',text:'Current inherited checkpoint'}]},
        {type:'message',role:'assistant',content:[{type:'output_text',text:'Checkpoint response'}]}],replacement_history_metadata:[{},{}],
        retained_context:{verified_answers:[],incomplete:false},window_number:2,resume_metadata:{previous_turn_settings:{model:'fixture-model'}}}},
      {timestamp,ordinal:5,type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Current child suffix'}]}},
      {timestamp,ordinal:6,type:'event_msg',payload:{type:'task_complete'}},
    ]));
    const manifest=planBatchMigration(await discoverSessions(f.workspace,{harness:'codex',includeSkipped:true}),
      {workspace:f.workspace,harness:'codex',selection:{ids:[childId]},target:{harness:'pi'}});
    expect(manifest.items[0].issue).toBeUndefined();expect(manifest.items[0].proof?.files).toHaveLength(2);
    const resumed=readBatchManifest(writeBatchManifest(manifest));appendFileSync(parent,'\n');
    expect(preflightBatchMigration(resumed)[0].status).toBe('blocked');
    const result=await runBatchMigration(f.store,resumed,{confirmed:true});expect(result.counts.blocked).toBe(1);expect(f.native()).toHaveLength(0);
  }finally{f.close();}
});

test('editing a persisted destination or checkpoint proof requires a new plan before any publication',async()=>{
  const f=fixture();
  try{
    f.add(1);const manifest=await f.plan(),file=writeBatchManifest(manifest);
    const target=JSON.parse(readFileSync(file,'utf8'));target.items[0].target.workspace=f.root;writeFileSync(file,JSON.stringify(target));
    expect(()=>readBatchManifest(file)).toThrow('Batch source, checkpoint or destination changed');
    const proof=JSON.parse(JSON.stringify(manifest));proof.items[0].proof.files[0].stamp.size='0';writeFileSync(file,JSON.stringify(proof));
    expect(()=>readBatchManifest(file)).toThrow('Batch selection changed');expect(f.native()).toHaveLength(0);expect(existsSync(f.store.root)).toBe(false);
  }finally{f.close();}
});
