import {selectCaller} from '../src/caller-selection.ts';
import {afterEach,beforeEach,expect,test,setSystemTime} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {codexId,codexRecord} from '../src/codex-rollout.ts';
import {readHistory,type Session} from '../src/history/read.ts';
import {collectHistory} from '../src/history/collect.ts';
import {searchHistory} from '../src/history/search.ts';
import {saveFromImage} from '../src/save-content.ts';
import {saveSettings} from '../src/save-options.ts';
import {save,load} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {discoverSessions,assertSessionUnchanged,freezeSessionSelection,assertSessionProofUnchanged} from '../src/session-discovery.ts';
import {validateDistributionGraph} from '../src/distribution.ts';
import {createBundle,unbundle} from '../src/bundle.ts';
import {cliRecentSelection,rememberCliRecent} from '../src/cli-recent.ts';
import {desktopRestore} from '../src/desktop-restore.ts';
import {getReceiver} from '../src/harnesses/registry.ts';
import {auditShare} from '../src/share-audit.ts';
import {legacyTemplate} from '../scripts/legacy-template.ts';
import {createHash} from 'node:crypto';
import {jsonLines,rowsFromFile,fileBuffers} from '../src/session-io.ts';
import type {RecordValue,TreeNode} from '../src/types.ts';

const roots:string[]=[];
const envKeys=['HOME','CODEX_HOME','PI_CODING_AGENT_DIR','DSH_HOME','CLAUDE_CONFIG_DIR','CAPSULE_HOME'];
let previousEnv:Record<string,string|undefined>={};
beforeEach(()=>{
  previousEnv=Object.fromEntries(envKeys.map(key=>[key,process.env[key]]));
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-lineage-profile-'));roots.push(home);
  for(const [key,path]of Object.entries({HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.capsule')}))process.env[key]=path;
});
afterEach(()=>{
  for(const key of envKeys)if(previousEnv[key]===undefined)delete process.env[key];else process.env[key]=previousEnv[key];
  for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});
});
const message=(role:string,text:string)=>({type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text}]});
const row=(ordinal:number,type:string,payload:RecordValue)=>({...codexRecord(type,payload),ordinal});
const wire=(rows:RecordValue[])=>rows.map(value=>JSON.stringify(value)+'\n').join('');
function fixture(){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-lineage-'));roots.push(root);
  const home=join(root,'home'),codex=join(home,'.codex'),project=join(root,'project');mkdirSync(project);
  const directory=join(codex,'sessions','2000','01','01');mkdirSync(directory,{recursive:true});
  const owner=randomUUID(),physical=randomUUID(),child=randomUUID();
  const meta=(id:string,base?:RecordValue)=>({id,cwd:project,originator:'codex_exec',timestamp:new Date(0).toISOString(),cli_version:'0.175.0',history_mode:'paginated',
    ...(base?{history_base:base}:{}),base_instructions:{text:'Keep project conventions'},model_provider:'openai'});
  const prefix=[row(0,'session_meta',meta(owner)),row(1,'event_msg',{type:'task_started'}),row(2,'response_item',message('user','Ancestor before the fork')),
    row(3,'response_item',{type:'function_call',call_id:'covered-parent-call',name:'exec_command',arguments:'{"cmd":"pwd"}'})];
  const parent=join(directory,'rollout-2000-01-01T00-00-00-'+owner+'_'+physical+'.jsonl');
  const cutoff=Buffer.byteLength(wire(prefix));
  writeFileSync(parent,wire([...prefix,row(4,'response_item',{type:'function_call_output',call_id:'covered-parent-call',output:'PARENT_FUTURE_TAIL'}),row(5,'event_msg',{type:'task_complete'})]));
  const base={thread_id:physical,end_byte_offset:cutoff,end_ordinal_exclusive:4};
  const childRows=[row(4,'session_meta',meta(child,base)),row(5,'compacted',{message:'',replacement_history:[message('user','Current checkpoint'),message('assistant','Checkpoint answer')],
    replacement_history_metadata:[{},{}],retained_context:{verified_answers:[],incomplete:false},window_number:2,resume_metadata:{previous_turn_settings:{model:'fixture-model'}}}),
    row(6,'response_item',message('assistant','Current suffix')),row(7,'event_msg',{type:'task_complete'})];
  const session=join(directory,'rollout-2000-01-01T00-00-01-'+child+'.jsonl');writeFileSync(session,wire(childRows));
  const store=new Store(join(root,'store'));
  const capture=(ref?:string)=>save(store,{harness:'codex',session,workspace:project,workspaceMode:'none',statCache:true,...(ref?{ref}:{})});
  const discover=()=>discoverSessions(project,{harness:'codex',env:{HOME:home,CODEX_HOME:codex},home,includeSkipped:true});
  return {root,home,codex,project,parent,session,store,owner,physical,child,base,prefix,childRows,capture,discover};
}

test('recall keeps the frozen prefix and live tail of the same owner, without importing summaries or archived parents',()=>{
  const f=fixture();
  const scan=()=>[...readHistory({HOME:f.home},f.project)] as Session[];
  const visible=()=>scan().map(s=>s.messages.map(m=>m.text));
  expect(visible()).toContainEqual(['Ancestor before the fork','Current suffix']);
  rmSync(f.session);
  const successor=join(dirname(f.session),'rollout-2000-01-01T00-00-01-'+f.owner+'.jsonl');
  writeFileSync(successor,wire(f.childRows).replace(f.child,f.owner));
  expect(visible()).toEqual([['Ancestor before the fork','Current suffix']]);
  const archived=join(f.codex,'archived_sessions');
  mkdirSync(archived);
  writeFileSync(join(archived,f.parent.split('/').at(-1)!),readFileSync(f.parent));
  rmSync(f.parent);
  expect(visible()).toEqual([['Current suffix']]);
  expect(scan()[0].gaps).toEqual(['missing-parent']);
});

test('repeated recall invalidates a verified inherited copy when the frozen parent changes or disappears',async()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  const home=join(f.root,'local-history');
  const collect=()=>collectHistory([],home);
  const child=()=>searchHistory(['Current suffix'],{},home).items[0].id;
  const read=(session:string)=>searchHistory([],{session},home).items.map(item=>item.text);
  await collect();
  const original=child();
  await collect();
  expect(read(original)).toEqual(['Ancestor before the fork','Current suffix']);
  writeFileSync(f.parent,readFileSync(f.parent,'utf8').replace('Ancestor','ancestor'));
  await collect();
  expect(read(original)).toEqual(['ancestor before the fork','Current suffix']);
  rmSync(f.parent);
  expect((await collect()).partial).toBe(1);
  expect(read(original)).toEqual(['Current suffix']);
});

test('checkpoint-backed inherited Codex sessions retain a frozen native closure across distribution and isolated restore',async()=>{
  const f=fixture();
  const selected=(await f.discover()).find(item=>item.id===f.child);
  expect(selected?.skipped).toBeUndefined();expect(selected).toBeDefined();assertSessionUnchanged(selected!);
  const proof=JSON.parse(JSON.stringify(freezeSessionSelection(selected!)));expect(proof.files.length).toBe(2);assertSessionProofUnchanged(proof);
  const saved=f.capture('inherited'),image=f.store.image(saved.image);
  expect(saved.sessionCache).toBe('off');
  expect(image.artifacts).toBeDefined();
  expect(f.store.json<any>(image.view.model).modelId).toBe('fixture-model');
  const native=[...jsonLines((function*(){for(const id of image.native)yield*fileBuffers(f.store.objectPath(id));})())];
  expect(native[0].payload.history_base).toMatchObject({thread_id:f.physical,end_ordinal_exclusive:4});
  expect(image.view.messages.map(id=>f.store.json<any>(id).content[0].text)).toEqual(['Current checkpoint','Checkpoint answer','Current suffix']);
  const graph=validateDistributionGraph(f.store,saved.image);expect(graph.size).toBeGreaterThan(image.native.length);
  const bundle=join(f.root,'inherited.capsule');await createBundle(f.store,saved.image,bundle);
  const receiver=new Store(join(f.root,'receiver-store'));await unbundle(receiver,bundle);
  expect([...validateDistributionGraph(receiver,saved.image)].sort()).toEqual([...graph].sort());
  const pi=load(receiver,saved.image,join(f.root,'isolated-pi'),'pi');
  const piBody=readFileSync(pi.session,'utf8');expect(piBody).toContain('Current checkpoint');expect(piBody).not.toContain('Ancestor before the fork');
  expect(piBody).not.toContain('PARENT_FUTURE_TAIL');
  const restored=load(receiver,saved.image,join(f.root,'isolated-codex'),'codex');
  const restoredHeader=[...rowsFromFile(restored.session)][0];expect(restoredHeader.payload.history_base).toBeDefined();
  const roundtrip=save(receiver,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none'});
  expect(receiver.image(roundtrip.image).view.messages.map(id=>receiver.json<any>(id).content[0].text)).toEqual(['Current checkpoint','Checkpoint answer','Current suffix']);
  const archived=readFileSync(join(restored.directory,'artifacts','codex-lineage',f.physical+'.jsonl'),'utf8');
  expect(archived).toContain('Ancestor before the fork');expect(archived).not.toContain('PARENT_FUTURE_TAIL');
  const before=readFileSync(f.session,'utf8');appendFileSync(f.parent,wire([row(6,'event_msg',{type:'token_count'})]));
  expect(()=>assertSessionUnchanged(selected!)).toThrow('Session changed');
  expect(()=>assertSessionProofUnchanged(proof)).toThrow('Session changed');
  expect(readFileSync(f.session,'utf8')).toBe(before);
});

test('full save recomputes Codex ancestry pointers when remapping a frozen project',()=>{
  const f=fixture(),source=f.capture();
  const derived=saveFromImage(f.store,source.image,saveSettings({paths:'remap',workspace:'none'}));
  const graph=validateDistributionGraph(f.store,derived.image);
  const data=[...graph].map(id=>f.store.get(id).toString()).join('\n');
  expect(data).not.toContain(f.project);
  expect(data).toContain('Ancestor before the fork');
  const restored=load(f.store,derived.image,join(f.root,'remapped'),'codex');
  expect(readFileSync(restored.session,'utf8')).toContain('Current suffix');
  const share=saveFromImage(f.store,source.image,saveSettings({share:true}));
  const portable=[...validateDistributionGraph(f.store,share.image)].map(id=>f.store.get(id).toString()).join('\n');
  expect(portable).not.toContain('Ancestor before the fork');
  expect(portable).toContain('Current suffix');
});

test('a change between discovery and listing only blocks that session number',async()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  const rows=await f.discover();
  const child=rows.find(item=>item.id===f.child)!;
  const parent=rows.find(item=>item.id===f.owner)!;
  expect(parent.skipped).toBeUndefined();
  appendFileSync(f.session,wire([row(8,'event_msg',{type:'token_count'})]));
  rememberCliRecent([child,parent],f.project);
  expect(child.skipped).toBe('changed during scan');
  await expect(cliRecentSelection(1,f.project)).rejects.toThrow('skipped');
  expect((await cliRecentSelection(2,f.project)).id).toBe(f.owner);
  expect(()=>assertSessionUnchanged(child)).toThrow('Session changed');
});

test('an open fork can append during listing, but cannot replace listed bytes or its frozen parent',async()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  appendFileSync(f.session,wire([row(8,'event_msg',{type:'task_started'})]));
  const discover=async()=>(await f.discover()).find(item=>item.id===f.child)!;
  const child=await discover();
  expect(child.previousTurn).toBe(true);
  appendFileSync(f.session,wire([row(9,'event_msg',{type:'token_count'})]));
  rememberCliRecent([child],f.project);
  expect(child.skipped).toBeUndefined();
  expect((await cliRecentSelection(1,f.project)).id).toBe(f.child);
  expect(()=>assertSessionUnchanged(child)).toThrow('Session changed');
  const original=readFileSync(f.session,'utf8');
  writeFileSync(f.session,original.replace('Current suffix','Changed suffix')+wire([row(10,'event_msg',{type:'token_count'})]));
  rememberCliRecent([child],f.project);
  expect(child.skipped).toBe('changed during scan');
  const fresh=await discover();
  appendFileSync(f.parent,wire([row(6,'event_msg',{type:'token_count'})]));
  appendFileSync(f.session,wire([row(11,'event_msg',{type:'token_count'})]));
  rememberCliRecent([fresh],f.project);
  expect(fresh.skipped).toBe('changed during scan');
});

test('a changed or missing parent blocks the listed child without exposing a path',async()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  for(const missing of [false,true]){
    const child=(await f.discover()).find(item=>item.id===f.child)!;
    expect(child.skipped).toBeUndefined();
    if(missing)rmSync(f.parent);
    else appendFileSync(f.parent,wire([row(6,'event_msg',{type:'token_count'})]));
    rememberCliRecent([child],f.project);
    expect(child.skipped).toBe('changed during scan');
    await expect(cliRecentSelection(1,f.project)).rejects.toThrow('skipped');
  }
});

test('numeric selectors reject a changed ancestor even when the selected file is unchanged',async()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  const child=(await f.discover()).find(item=>item.id===f.child)!;
  rememberCliRecent([child],f.project);
  expect((await cliRecentSelection(1,f.project)).id).toBe(f.child);
  appendFileSync(f.parent,wire([row(6,'event_msg',{type:'token_count'})]));
  await expect(cliRecentSelection(1,f.project)).rejects.toThrow('Session changed');
});

test('frozen ancestry rejects missing, ambiguous, torn and inconsistent source boundaries without publishing a ref',async()=>{
  for(const kind of ['missing','ambiguous','torn','ordinal','newer-incomplete','current-orphan']){
    const f=fixture();
    if(kind==='missing'){
      rmSync(f.parent);writeFileSync(join(f.codex,'session_index.jsonl'),JSON.stringify({id:f.child,thread_name:'Inherited fixture title',updated_at:new Date(0).toISOString()})+'\n');
    }
    if(kind==='ambiguous'){
      const archive=join(f.codex,'archived_sessions',f.parent.split('/').at(-1)!);mkdirSync(dirname(archive),{recursive:true});
      writeFileSync(archive,readFileSync(f.parent,'utf8').replace('Ancestor before the fork','ancestor before the fork'));
    }
    if(kind==='torn')f.base.end_byte_offset--;
    if(kind==='ordinal')f.base.end_ordinal_exclusive++;
    if(kind==='newer-incomplete'){
      f.childRows.splice(1,0,row(5,'response_item',{type:'function_call_output',call_id:'covered-parent-call',output:'First historical result'}),
        row(6,'response_item',{type:'function_call_output',call_id:'covered-parent-call',output:'Duplicate historical result'}));
      f.childRows.splice(4,0,row(8,'compacted',{message:'A newer incomplete checkpoint'}));
      f.childRows.forEach((value,index)=>{value.ordinal=index+4;});
    }
    if(kind==='current-orphan')f.childRows[2]=row(6,'response_item',{type:'function_call_output',call_id:'missing',output:'orphan'});
    writeFileSync(f.session,wire(f.childRows));
    expect(()=>f.capture('blocked')).toThrow();expect(f.store.readRef('blocked')).toBeNull();
    const candidate=(await f.discover()).find(value=>value.id===f.child);
    expect(candidate).toBeDefined();expect(candidate?.skipped).toBeDefined();
    if(kind==='missing')expect(candidate?.title).toBe('Inherited fixture title');
  }
});

test('recursive frozen archive closure keeps physical identities and recomputes relocated byte cutoffs',()=>{
  const f=fixture(),grandOwner=randomUUID(),grandPhysical=randomUUID();
  const parentRows=[...rowsFromFile(f.parent)];
  const grand=[row(0,'session_meta',{...(parentRows[0].payload as RecordValue),id:grandOwner}),row(1,'event_msg',{type:'task_started'})];
  const grandPath=join(f.codex,'archived_sessions','rollout-2000-01-01T00-00-00-'+grandOwner+'_'+grandPhysical+'.jsonl');
  mkdirSync(dirname(grandPath),{recursive:true});writeFileSync(grandPath,wire(grand));
  parentRows[0].payload.history_base={thread_id:grandPhysical,end_ordinal_exclusive:2,end_byte_offset:Buffer.byteLength(wire(grand))};
  parentRows.forEach((value,index)=>{value.ordinal=index+2;});writeFileSync(f.parent,wire(parentRows));
  f.base.end_ordinal_exclusive=6;f.base.end_byte_offset=Buffer.byteLength(wire(parentRows.slice(0,4)));
  f.childRows.forEach((value,index)=>{value.ordinal=index+6;});writeFileSync(f.session,wire(f.childRows));
  const saved=f.capture(),image=f.store.image(saved.image),descriptor=f.store.json<any>(image.view.header).agentGoCodexLineage;
  expect(descriptor.segments.map((segment:any)=>segment.physical)).toEqual([grandPhysical,f.physical,f.child]);
  const restored=load(f.store,saved.image,join(f.root,'recursive-restore'),'codex');
  expect(restored.codexDependencies?.length).toBe(2);
  const again=save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none'});
  expect(f.store.json<any>(f.store.image(again.image).view.header).agentGoCodexLineage.segments.length).toBe(3);
});

test('local replacement checkpoints cannot authorize unfinished inherited turns',async()=>{
  for(const kind of ['aborted','user-leaf','tool-leaf']){
    const f=fixture();
    if(kind==='aborted')f.childRows[f.childRows.length-1]=row(7,'event_msg',{type:'turn_aborted'});
    if(kind==='user-leaf')f.childRows.push(row(8,'response_item',message('user','Unanswered child prompt')));
    if(kind==='tool-leaf')f.childRows.push(row(8,'response_item',{type:'function_call',call_id:'late',name:'exec_command',arguments:'{"cmd":"pwd"}'}),
      row(9,'response_item',{type:'function_call_output',call_id:'late',output:'Completed tool without a turn completion'}));
    writeFileSync(f.session,wire(f.childRows));
    if(kind==='user-leaf'){
      const saved=f.capture();
      expect(saved.notes.join(' ')).toContain('last completed turn');
      expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(0);
      continue;
    }
    expect(f.capture).toThrow(kind==='aborted'?'aborted':'completed checkpoint');
    expect((await f.discover()).find(item=>item.id===f.child)?.skipped).toBeDefined();
  }
});

test('distributed lineage requires verified native and artifact edges and matching frozen relationships',()=>{
  const f=fixture(),saved=f.capture(),original=f.store.image(saved.image);
  const head=f.store.json<any>(original.view.header),descriptor=structuredClone(head.agentGoCodexLineage);
  const root=f.store.json<TreeNode>(original.artifacts!),directoryEntry=root.entries.find(entry=>entry.name==='codex-lineage')!;
  const directory=f.store.json<TreeNode>(directoryEntry.id!);
  const missing=f.store.putJson({...directory,entries:directory.entries.filter(entry=>entry.name==='manifest.json')});
  const missingRoot=f.store.putJson({...root,entries:root.entries.map(entry=>entry===directoryEntry?{...entry,id:missing}:entry)});
  expect(()=>validateDistributionGraph(f.store,f.store.putJson({...original,artifacts:missingRoot}))).toThrow('missing regular lineage dependency');
  const leaf=[...jsonLines((function*(){for(const id of original.native)yield*fileBuffers(f.store.objectPath(id));})())];
  leaf[0].payload.history_base.end_byte_offset++;
  const leafBytes=Buffer.from(wire(leaf)),last=descriptor.segments.at(-1);
  last.bytes=leafBytes.length;last.hash=createHash('sha256').update(leafBytes).digest('hex');
  const manifest=f.store.putJson({kind:'file',mode:0o600,chunks:[f.store.put(Buffer.from(JSON.stringify(descriptor)+'\n'))]});
  const alteredDirectory=f.store.putJson({...directory,entries:directory.entries.map(entry=>entry.name==='manifest.json'?{...entry,id:manifest}:entry)});
  const alteredRoot=f.store.putJson({...root,entries:root.entries.map(entry=>entry.name==='codex-lineage'?{...entry,id:alteredDirectory}:entry)});
  const altered={...original,artifacts:alteredRoot,native:[f.store.put(leafBytes)],view:{...original.view,header:f.store.putJson({...head,agentGoCodexLineage:descriptor})}};
  const image=f.store.putJson(altered);
  expect(()=>validateDistributionGraph(f.store,image)).toThrow('dangling or mismatched');
  expect(()=>load(f.store,image,join(f.root,'invalid-load'),'codex')).toThrow('dangling or mismatched');
  expect(existsSync(join(f.root,'invalid-load'))).toBe(false);
  for(const segment of original.native)expect(validateDistributionGraph(f.store,saved.image).has(segment)).toBe(true);
});

test('private inherited context remains auditable and cannot silently become a selected public teaching session',async()=>{
  const f=fixture(),saved=f.capture();
  expect(auditShare(f.store,saved.image).counts['inherited-private-history']).toBe(1);
  expect(()=>legacyTemplate(f.store,saved.image)).toThrow('detached teaching session');
  await expect(createBundle(f.store,saved.image,join(f.root,'public.capsule'),undefined,{public:true})).rejects.toThrow('Public sharing blocked');
  expect(existsSync(join(f.root,'public.capsule'))).toBe(false);
});

test('Codex desktop publishes parents before the leaf and rolls back only files created by this import',async()=>{
  for(const conflict of ['parent','leaf',undefined]){
    const f=fixture(),saved=f.capture(),newId=randomUUID(),home=join(f.root,'receiver-home','.codex');
    const prior=process.env.CODEX_HOME,oldCapsule=process.env.CAPSULE_HOME,receiver=getReceiver('codex'),newIdFactory=receiver.newId;
    process.env.CODEX_HOME=home;process.env.CAPSULE_HOME=join(f.root,'receiver-capsule');receiver.newId=()=>newId;
    setSystemTime(new Date('2001-01-01T00:00:00Z'));
    try{
      const parent=join(home,'archived_sessions','rollout-2000-01-01T00-00-00-'+codexId('lineage-owner/'+newId+'/'+f.owner)+'_'+codexId('lineage/'+newId+'/'+f.physical)+'.jsonl');
      const leaf=join(home,'sessions','2001','01','01','rollout-2001-01-01T00-00-00-'+newId+'.jsonl');
      const sentinel=conflict==='parent'?parent:leaf;
      if(conflict){mkdirSync(dirname(sentinel),{recursive:true});writeFileSync(sentinel,'PREEXISTING_NATIVE_FILE');}
      if(conflict){
        await expect(desktopRestore(f.store,saved.image,'codex',f.project,undefined,true)).rejects.toThrow();
        expect(readFileSync(sentinel,'utf8')).toBe('PREEXISTING_NATIVE_FILE');
        if(conflict==='leaf')expect(existsSync(parent)).toBe(false);
      }else{
        const restored=await desktopRestore(f.store,saved.image,'codex',f.project,undefined,true);
        expect(existsSync(parent)).toBe(true);expect(existsSync(restored.session)).toBe(true);
        expect([...rowsFromFile(restored.session)][0].payload.history_base).toBeDefined();
        expect(()=>save(f.store,{harness:'codex',session:restored.session,workspace:f.project,workspaceMode:'none'})).not.toThrow();
      }
    }finally{
      if(prior===undefined)delete process.env.CODEX_HOME;else process.env.CODEX_HOME=prior;
      if(oldCapsule===undefined)delete process.env.CAPSULE_HOME;else process.env.CAPSULE_HOME=oldCapsule;
      receiver.newId=newIdFactory;setSystemTime();
    }
  }
});


test('self-capture selects the same-thread leaf and seals only completed frozen history',()=>{
  const f=fixture();
  process.env.CODEX_HOME=f.codex;
  const previous=process.env.CODEX_THREAD_ID;
  const args=['save','-t','example','--harness','codex','--allow-active-caller-turn'];
  const live=(start:number)=>[row(start,'event_msg',{type:'task_started'}),
    row(start+1,'response_item',message('user','CURRENT_SAVE_REQUEST')),
    row(start+2,'response_item',{type:'function_call',name:'exec_command',call_id:'live',arguments:JSON.stringify({cmd:'cap '+args.join(' ')})})];
  const leaf=f.session.replace(f.child,f.owner+'_'+randomUUID());
  rmSync(f.session);
  const rows=JSON.parse(JSON.stringify(f.childRows).replaceAll(f.child,f.owner));
  writeFileSync(leaf,wire([...rows,...live(8)]));
  const select=()=>selectCaller('codex',undefined,f.project,args);
  try{
    process.env.CODEX_THREAD_ID=f.owner;
    expect(select().session).toBe(leaf);
    delete process.env.CODEX_THREAD_ID;
    const selected=select();
    expect(selected.caller.expectedCallId).toBe('live');
    const capture=()=>save(f.store,{harness:'codex',session:selected.session,workspace:f.project,workspaceMode:'none',activeCaller:selected.caller});
    const saved=capture();
    validateDistributionGraph(f.store,saved.image);
    const restored=load(f.store,saved.image,join(f.root,'restored'),'codex');
    expect(readFileSync(restored.session,'utf8')).not.toContain('CURRENT_SAVE_REQUEST');
    expect(readFileSync(restored.session,'utf8')).toContain('Current suffix');
    expect(restored.codexDependencies).toHaveLength(1);
    expect(readFileSync(restored.codexDependencies![0].source,'utf8')).not.toContain('PARENT_FUTURE_TAIL');
    // Rotate again immediately before the save request. The last business
    // turn now ends in the frozen parent and the new leaf seals just its header.
    const nextId=randomUUID(),next=leaf.replace(/_[^_]+\.jsonl$/,'_'+nextId+'.jsonl');
    const parentId=leaf.slice(-42,-6);
    const rotated=row(8,'session_meta',{...rows[0].payload,history_base:{
      thread_id:parentId,end_ordinal_exclusive:8,end_byte_offset:Buffer.byteLength(wire(rows))}});
    writeFileSync(next,wire([rotated,...live(9)]));
    const current=select();
    expect(current.session).toBe(next);
    const rotatedSave=save(f.store,{harness:'codex',session:next,workspace:f.project,workspaceMode:'none',activeCaller:current.caller});
    validateDistributionGraph(f.store,rotatedSave.image);
    const again=load(f.store,rotatedSave.image,join(f.root,'rotated'),'codex');
    expect(again.codexDependencies).toHaveLength(2);
    expect(readFileSync(again.session,'utf8').trim().split('\n')).toHaveLength(1);
    rmSync(next);
    const fork=leaf.replace(/_[^_]+\.jsonl$/,'_'+randomUUID()+'.jsonl');
    writeFileSync(fork,readFileSync(leaf));
    process.env.CODEX_THREAD_ID=f.owner;
    expect(select).toThrow('locate the caller');
    rmSync(fork);rmSync(f.parent);
    expect(capture).toThrow('missing physical ancestor');
  }finally{if(previous===undefined)delete process.env.CODEX_THREAD_ID;else process.env.CODEX_THREAD_ID=previous;}
});


test('legacy damaged reasoning repair retains frozen ordinals and replacement metadata on re-save',()=>{
  const f=fixture();
  const damaged={type:'reasoning',summary:[{type:'summary_text',text:'Synthetic historical reasoning'}],
    encrypted_content:'gAAAA-synthetic-[REDACTED]='};
  const parentRows=[...rowsFromFile(f.parent)];
  parentRows[3].payload=damaged;
  writeFileSync(f.parent,wire(parentRows));
  f.base.end_byte_offset=Buffer.byteLength(wire(parentRows.slice(0,4)));
  const checkpoint=(f.childRows[1] as RecordValue).payload as RecordValue;
  checkpoint.replacement_history=[message('user','Current checkpoint'),damaged,message('assistant','Checkpoint answer')];
  checkpoint.replacement_history_metadata=[{history_sequence:1},{history_sequence:2},{history_sequence:3}];
  writeFileSync(f.session,wire(f.childRows));
  const saved=f.capture(),restored=load(f.store,saved.image,join(f.root,'repaired-lineage'),'codex');
  const ancestor=[...rowsFromFile(restored.codexDependencies![0].source)];
  expect(ancestor.map(row=>row.ordinal)).toEqual([0,1,2,3]);
  expect(ancestor.at(-1)?.payload.type).toBe('warning');
  const replacement=[...rowsFromFile(restored.session)].find(row=>row.type==='compacted')!.payload;
  expect(replacement.replacement_history_metadata).toEqual([{history_sequence:1},{history_sequence:3}]);
  expect(JSON.stringify(replacement)).not.toContain(damaged.encrypted_content);
  expect(save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none'}).image).toHaveLength(64);
});
