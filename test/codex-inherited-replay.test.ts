import {afterEach,beforeEach,expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {zstdCompressSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {codexRecord} from '../src/codex-rollout.ts';
import {save,load} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {discoverSessions} from '../src/session-discovery.ts';
import {validateDistributionGraph} from '../src/distribution.ts';
import {auditShare} from '../src/share-audit.ts';
import type {RecordValue} from '../src/types.ts';

const roots:string[]=[];
let previousHome:string|undefined;
beforeEach(()=>{previousHome=process.env.CAPSULE_HOME;const path=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-replay-profile-'));roots.push(path);process.env.CAPSULE_HOME=path;});
afterEach(()=>{if(previousHome===undefined)delete process.env.CAPSULE_HOME;else process.env.CAPSULE_HOME=previousHome;for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const wire=(rows:RecordValue[])=>rows.map(row=>JSON.stringify(row)+'\n').join('');
const response=(p:RecordValue)=>codexRecord('response_item',p);
const event=(type:string)=>codexRecord('event_msg',{type});
const text=(role:string,value:string)=>({type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text:value}]});
const call=(id:string)=>response({type:'function_call',call_id:id,name:'exec_command',arguments:'{"cmd":"pwd"}'});
const output=(id:string)=>response({type:'function_call_output',call_id:id,output:'fixture result'});
function fixture(compact:boolean){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-inherited-replay-'));roots.push(root);
  const home=join(root,'home'),codex=join(home,'.codex'),directory=join(codex,'sessions','2000','01','01'),project=join(root,'project');mkdirSync(directory,{recursive:true});mkdirSync(project);
  const parentId=randomUUID(),childId=randomUUID(),meta=(id:string)=>({id,cwd:project,originator:'codex_exec',timestamp:new Date(0).toISOString(),cli_version:'0.175.0',history_mode:'paginated'});
  const prefix=[codexRecord('session_meta',meta(parentId)),event('task_started'),response(text('user','Parent visible context'))];
  if(compact)prefix.push(call('covered'),output('covered'),output('covered'),codexRecord('compacted',{message:'',window_number:1,
    replacement_history:[text('user','Ancestor checkpoint'),text('assistant','Earlier answer')],resume_metadata:{previous_turn_settings:{model:'ancestor-model'}}}));
  prefix.push(call('cross-cutoff'));prefix.forEach((row,index)=>{row.ordinal=index;});
  const parent=join(directory,'rollout-2000-01-01T00-00-00-'+parentId+'.jsonl');
  writeFileSync(parent,wire([...prefix,{...output('cross-cutoff'),ordinal:prefix.length}, {...event('task_complete'),ordinal:prefix.length+1}]));
  const base={thread_id:parentId,end_ordinal_exclusive:prefix.length,end_byte_offset:Buffer.byteLength(wire(prefix))};
  const rows=[codexRecord('session_meta',{...meta(childId),history_base:base}),codexRecord('turn_context',{model:'child-model'}),output('cross-cutoff'),response(text('assistant','Child answer')),event('task_complete')];
  const session=join(directory,'rollout-2000-01-01T00-00-01-'+childId+'.jsonl');
  const write=()=>{rows.forEach((row,index)=>{row.ordinal=prefix.length+index;});writeFileSync(session,wire(rows));};write();
  const store=new Store(join(root,'store'));
  const capture=()=>save(store,{harness:'codex',session,workspace:project,workspaceMode:'none',statCache:false});
  const discover=()=>discoverSessions(project,{harness:'codex',home,env:{HOME:home,CODEX_HOME:codex},includeSkipped:true});
  return {root,project,session,parent,prefix,base,store,rows,write,capture,discover,childId};
}
for(const compact of [false,true])test('inherited replay crosses frozen tool pairs with ancestor checkpoint='+compact,async()=>{
  const f=fixture(compact),candidate=(await f.discover()).find(row=>row.id===f.childId);
  expect(candidate?.skipped).toBeUndefined();expect(candidate).toBeDefined();
  const saved=f.capture(),image=f.store.image(saved.image),header=f.store.json<any>(image.view.header);
  expect(header.agentGoCodexLineage.checkpoint).toBe(compact?6:null);
  expect(f.store.json<any>(image.view.model).modelId).toBe('child-model');
  const messages=image.view.messages.map(id=>f.store.json<any>(id));
  expect(messages[0].content[0].text).toBe(compact?'Ancestor checkpoint':'Parent visible context');
  expect(messages.at(-1).content[0].text).toBe('Child answer');
  expect(messages.filter(row=>row.role==='toolResult').length).toBe(1);
  expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(image.native.length);
  const restored=load(f.store,saved.image,join(f.root,'codex-restored'),'codex');
  const again=save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none'});
  expect(f.store.image(again.image).view.messages.length).toBe(image.view.messages.length);
  expect(auditShare(f.store,saved.image).counts['inherited-private-history']).toBe(1);
});
test('compressed Codex leaf and parent use the uncompressed frozen byte boundary',async()=>{
  const f=fixture(true);
  for(const path of [f.parent,f.session]){
    writeFileSync(path+'.zst',zstdCompressSync(readFileSync(path)));
    rmSync(path);
  }
  const candidate=(await f.discover()).find(row=>row.id===f.childId);
  expect(candidate).toBeDefined();
  expect(candidate?.skipped).toBeUndefined();
  const saved=save(f.store,{harness:'codex',session:f.session+'.zst',workspace:f.project,workspaceMode:'none'});
  const restored=load(f.store,saved.image,join(f.root,'restored'),'codex');
  const again=save(f.store,{harness:'codex',session:restored.session,workspace:restored.workspace,workspaceMode:'none'});
  expect(f.store.image(again.image).view.messages).toEqual(f.store.image(saved.image).view.messages);
});
test('a newer incomplete child compaction forces strict full replay instead of an older ancestor boundary',async()=>{
  const f=fixture(true);f.rows.splice(1,0,codexRecord('compacted',{message:'Newer readable legacy summary'}));f.write();
  expect(f.capture).toThrow('CODEX_UNPAIRED_OUTPUT');
  expect((await f.discover()).find(row=>row.id===f.childId)?.skipped).toContain('CODEX_UNPAIRED_OUTPUT');
});
test('unpaired current observations and unfinished inherited tools remain explicit blockers',async()=>{
  for(const observation of [true,false]){
    const f=fixture(false);
    if(observation)f.rows[2]=response({type:'function_call_output',name:'notifications',namespace:'fixture',output:'Unpaired observation'});
    else f.rows.splice(2,1);
    f.write();
    expect(f.capture).toThrow(observation?'CODEX_INVALID_FIELD call_id':'CODEX_UNFLUSHED_TURN');
    expect((await f.discover()).find(row=>row.id===f.childId)?.skipped).toBeDefined();
  }
});
test('inherited save trims a pending question and rejects leaves without a safe turn boundary',async()=>{
  for(const kind of ['aborted','no-completion','user-leaf','tool-leaf']){
    const f=fixture(false);
    if(kind==='aborted')f.rows[f.rows.length-1]=event('turn_aborted');
    if(kind==='no-completion'){
      f.prefix[1]={...event('token_count'),ordinal:1};writeFileSync(f.parent,wire(f.prefix));
      f.base.end_byte_offset=Buffer.byteLength(wire(f.prefix));f.rows.pop();
    }
    if(kind==='user-leaf')f.rows.push(response(text('user','A new unanswered prompt')));
    if(kind==='tool-leaf')f.rows.push(call('late-pair'),output('late-pair'));
    f.write();
    if(kind==='user-leaf'){
      const saved=f.capture();
      expect(saved.notes.join(' ')).toContain('last completed turn');
      expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(0);
      continue;
    }
    expect(f.capture).toThrow(kind==='aborted'?'aborted':'completed checkpoint');
    expect((await f.discover()).find(row=>row.id===f.childId)?.skipped).toBeDefined();
  }
});

test('an open inherited turn cannot replace the frozen answer with its new compaction',async()=>{
  const f=fixture(true),end=f.rows.length;
  f.rows.push(event('task_started'),response(text('user','Unfinished question')),codexRecord('compacted',{
    window_number:2,replacement_history:[text('user','Unfinished summary')],resume_metadata:{},
  }));
  f.write();
  const candidate=(await f.discover()).find(row=>row.id===f.childId);
  expect(candidate?.previousTurn).toBe(true);
  expect(candidate?.skipped).toBeUndefined();
  const saved=f.capture(),image=f.store.image(saved.image);
  expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(0);
  const restored=load(f.store,saved.image,join(f.root,'previous'),'codex');
  const native=readFileSync(restored.session,'utf8');
  expect(native.trim().split('\n')).toHaveLength(end);
  expect(native).not.toContain('Unfinished');
  expect(f.store.json<any>(image.view.messages.at(-1)!).content[0].text).toBe('Child answer');
});

test('the first pending user message on a fork can retain a fully closed parent cutoff',async()=>{
  const f=fixture(false);
  const parent=f.prefix;
  parent.push(output('cross-cutoff'),response(text('assistant','Completed parent')),event('task_complete'));
  parent.forEach((item,i)=>{item.ordinal=i;});
  writeFileSync(f.parent,wire(parent));
  f.base.end_byte_offset=Buffer.byteLength(wire(parent));
  f.base.end_ordinal_exclusive=parent.length;
  f.rows.splice(1,f.rows.length-1,event('thread_settings_applied'),response(text('user','Pending fork input')));
  f.write();
  const child=(await f.discover()).find(item=>item.id===f.childId);
  expect(child?.previousTurn).toBe(true);
  expect(child?.skipped).toBeUndefined();
  const saved=f.capture(),image=f.store.image(saved.image);
  expect(f.store.json<any>(image.view.messages.at(-1)!).content[0].text).toBe('Completed parent');
  expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(0);
  const restored=load(f.store,saved.image,join(f.root,'fork'),'codex');
  expect(readFileSync(restored.session,'utf8')).not.toContain('Pending fork input');
});

test('a canceled fork appends just the submitted question after the verified prefix with a local or inherited compaction',async()=>{
  for(const local of [false,true]){
    const f=fixture(true);
    if(local)f.rows.splice(-2,0,codexRecord('compacted',{window_number:2,replacement_history:[
      text('user','Local question'),text('assistant','Local answer')],resume_metadata:{}}));
    const end=f.rows.length;
    f.rows.push(event('task_started'),response(text('user','Stopped question')),call('omit-this'),event('turn_aborted'));
    f.write();
    if(local){
      writeFileSync(f.session+'.zst',zstdCompressSync(readFileSync(f.session)));
      rmSync(f.session);
    }
    const row=(await f.discover()).find(r=>r.id===f.childId)!;
    expect(row).toMatchObject({unanswered:true,lastMessage:'Stopped question'});
    expect(row.skipped).toBeUndefined();
    const saved=save(f.store,{harness:'codex',session:row.session,workspace:f.project,workspaceMode:'none'});
    expect(saved.notes.join(' ')).toContain('last submitted question');
    const image=f.store.image(saved.image);
    expect(f.store.json<any>(image.view.messages.at(-1)!).content[0].text).toBe('Stopped question');
    expect(validateDistributionGraph(f.store,saved.image).size).toBeGreaterThan(0);
    const restored=load(f.store,saved.image,join(f.root,'restored'),'codex');
    const native=readFileSync(restored.session,'utf8');
    expect(native.trim().split('\n')).toHaveLength(end+2);
    expect(native).toContain('Stopped question');
    expect(native).not.toContain('omit-this');
  }
});
