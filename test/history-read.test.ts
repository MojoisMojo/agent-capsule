import {spawnSync} from 'node:child_process';
import {afterEach,beforeEach,expect,test} from 'bun:test';
import {appendFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {zstdCompressSync} from 'node:zlib';
import {readHistory,type Session} from '../src/history/read.ts';
import {progressChannel} from '../src/progress.ts';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from '../src/sqlite.ts';
import {collectHistory} from '../src/history/collect.ts';
import {searchHistory} from '../src/history/search.ts';
import {exportHistory,importHistory} from '../src/history/transfer.ts';
import {readSummary} from '../src/harnesses/antigravity/index-db.ts';
import {isHarness} from '../src/harnesses/catalog.ts';
import {fixture as roamFixture} from './pi-roam-fixture.ts';
import {t3Fixture} from './t3code-fixture.ts';

let home:string;
beforeEach(()=>{home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'history-fixture-'));});
afterEach(()=>rmSync(home,{recursive:true,force:true}));
function file(relative:string,rows:object[],tail=''){
  const path=join(home,relative);
  mkdirSync(dirname(path),{recursive:true});
  const lines=rows.map(row=>JSON.stringify(row)+'\n');
  writeFileSync(path,path.endsWith('.zst')?Buffer.concat(lines.map(line=>zstdCompressSync(Buffer.from(line)))):lines.join('')+tail);
}
const time='2026-01-02T03:04:05.123Z';
const text=(text:string)=>({type:'text',text});
const answer=[text('answer'),{type:'thinking',thinking:'PRIVATE'},{type:'toolCall',arguments:'PRIVATE'}];
const pi=(id:string)=>[{type:'session',version:3,id,cwd:join(home,'removed')},
  {type:'message',id:'1',parentId:null,message:{role:'user',content:'question',timestamp:123}},
  {type:'message',id:'2',parentId:'1',message:{role:'assistant',content:answer,timestamp:456}}];
const scan=()=>[...readHistory({HOME:home},home)];
test('native scans keep reader order and restrict callbacks and problems to selected clients',()=>{
  file('.dsh/sessions/.segments/sessions.sqlite',[],'unreadable');
  const clients:string[]=[];
  const visited=(client:string)=>clients.push(client);
  expect([...readHistory({HOME:home},home,undefined,['claude','pi'],visited)]).toEqual([]);
  expect(clients).toEqual(['pi','claude']);
  clients.length=0;
  expect([...readHistory({HOME:home},home,undefined,undefined,visited)]).toEqual([{harness:'dsh',reason:'unsupported-database'}]);
  expect(clients.filter(isHarness)).toEqual(['pi','dsh','codex','claude','antigravity']);
});

test('recall keeps its existing sources when other clients have indexed sessions',()=>{
  file('.pi/agent/sessions/--demo--/p.jsonl',pi('p'));
  const roam=roamFixture(),t3=t3Fixture();
  try{
    t3.add();
    const results=[...readHistory({HOME:home,T3CODE_HOME:t3.home,CAPSULE_PI_ROAM_HOME:roam.pis},home)];
    expect(results).toEqual([expect.objectContaining({harness:'pi',messages:expect.any(Array)})]);
  }finally{t3.close();}
});

test('all profiles return only visible authored text with source time and no archive or tools',()=>{
  const header={type:'session_meta',payload:{id:'rollout'}};
  const event=(type:string,message:string)=>({timestamp:time,type:'event_msg',payload:{type,message}});
  const item=(role:string,body:string)=>({timestamp:time,type:'response_item',payload:{type:'message',role,content:[text(body)]}});
  file('.codex/session_index.jsonl',[{id:'rollout',thread_name:'Old'},{id:'rollout',thread_name:'Build',updated_at:time},
    {id:'rollout',thread_name:'PRIVATE',updated_at:'invalid'}],'broken tail');
  file('.codex/archived_sessions/2026/01/02/rollout-old.jsonl',[header,event('user_message','PRIVATE')]);
  file('.codex/sessions/2026/01/02/rollout-live.jsonl.zst',[header,item('user','PRIVATE'),event('user_message','question'),
    {type:'event_msg',payload:{type:'item_completed',item:{type:'UserMessage',content:[text('question')]}}},
    item('developer','PRIVATE'),item('assistant','answer'),event('agent_message','answer'),event('task_complete','PRIVATE'),
    event('user_message','question')]);
  file('.claude/projects/demo/log.jsonl',[
    {type:'custom-title',customTitle:'Review'},{type:'ai-title',aiTitle:'Generated'},
    {type:'user',uuid:'meta',isMeta:true,message:{role:'user',content:'PRIVATE'}},
    {type:'user',uuid:'u',timestamp:time,message:{role:'user',content:[{type:'tool_result',content:'PRIVATE'},text('question')]}},
    {type:'assistant',uuid:'a',timestamp:time,message:{role:'assistant',content:answer}}]);
  file('.pi/agent/sessions/--demo--/p.jsonl',[...pi('p'),{type:'session_info',name:'Demo'}]);
  file('.dsh/sessions/_no-cwd/example/session.v4.jsonl',[
    {type:'session',version:4,id:'example'},
    {type:'session/title',data:{title:'Plan'}},
    {type:'user/message',time:1,seq:0,surfaceOp:'append',data:{role:'user',source:{kind:'runtime'},content:'PRIVATE'}},
    {type:'user/message',time:2,seq:1,surfaceOp:'append',data:{role:'user',source:{kind:'user'},content:'PRIVATE'}},
    {type:'user/message',time:3,seq:2,surfaceOp:{op:'replace',startSeq:1,endSeq:1},data:{role:'user',source:{kind:'user'},content:'question'}},
    {type:'assistant/message',time:4,seq:3,surfaceOp:'append',data:{message:{role:'assistant',source:{kind:'model'},content:answer}}}]);
  for(const profile of ['antigravity','antigravity-cli','antigravity-ide']){
    file(join('.gemini',profile,'brain',randomUUID(),'.system_generated','logs','transcript_full.jsonl'),[
      {step_index:1,source:'MODEL',type:'RUN_COMMAND',content:'PRIVATE'},
      {step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',content:'<USER_REQUEST>question</USER_REQUEST><ADDITIONAL_METADATA>PRIVATE</ADDITIONAL_METADATA>',created_at:time},
      {step_index:2,source:'MODEL',type:'PLANNER_RESPONSE',content:'answer',created_at:time}]);
  }
  const result=scan();
  expect(result).toHaveLength(7);
  expect(JSON.stringify(result)).not.toContain('PRIVATE');
  for(const session of result){
    if(!('messages' in session))throw new Error(JSON.stringify(session));
    const {harness,messages}=session;
    const titles:Record<string,string>={codex:'Build',claude:'Review',pi:'Demo',dsh:'Plan'};
    expect(session.title).toBe(titles[harness]);
    expect(messages.map(m=>m.text)).toEqual(harness==='codex'?['question','answer','question']:['question','answer']);
    expect(messages[0].time).toBe(harness==='pi'?123:harness==='dsh'?3:time);
    expect(session.gaps).toEqual([]);
  }
});

test('workspace-free Antigravity chats and linked prefixes remain readable without relaxing native capture',async()=>{
  const root=join(home,'.gemini','antigravity'),base=randomUUID(),child=randomUUID(),hole=randomUUID();
  function chat(id:string,indices:number[]){
    file(join(root.slice(home.length+1),'brain',id,'.system_generated','logs','transcript_full.jsonl'),
      indices.map((step_index,i)=>({step_index,source:'USER_EXPLICIT',type:'USER_INPUT',
        content:'<USER_REQUEST>'+id+' '+i+'</USER_REQUEST>',created_at:time})));
  }
  chat(base,[0]);chat(child,[8,9]);chat(hole,[10,12]);
  const db=new DatabaseSync(join(root,'conversation_summaries.db'));
  try{
    db.exec('CREATE TABLE conversation_summaries(conversation_id TEXT,step_count INTEGER,workspace_uris TEXT,title TEXT);'+
      'CREATE TABLE conversation_parents(conversation_id TEXT,parent_id TEXT);');
    db.prepare("INSERT INTO conversation_summaries VALUES(?,1,'[]','Design')").run(base);
    for(const id of [child,hole])db.prepare('INSERT INTO conversation_parents VALUES(?,?)').run(id,base);
  }finally{db.close();}
  expect(()=>readSummary(root,base)).toThrow();
  const result=await collectHistory([],home,{name:'local',read:scan});
  expect(result).toMatchObject({complete:1,partial:2});
  expect(result.sources[0].issues).toEqual({'linked-prefix':2,'missing-steps':1});
  const packed=await exportHistory('transfer.hcapsule',home,home,{HOME:home});
  const target=join(home,'receiver');
  await importHistory(packed.file,false,target);
  for(const dir of [home,target]){
    const {id:parentId,title}=searchHistory([base],{},dir).items[0];
    expect(title).toBe('Design');
    expect(searchHistory([child],{},dir).items[0]).toMatchObject({parentId,gaps:['linked-prefix']});
    expect(searchHistory([hole],{},dir).items[0].gaps).toContain('missing-steps');
  }
});

test('history labels delegated threads without retaining an absolute workspace',()=>{
  const cwd=join(home,'private-parent','demo-project');
  file('.codex/sessions/2026/01/02/rollout-branch.jsonl',[
    {type:'session_meta',payload:{id:'branch',source:{subagent:{thread_spawn:{}}},cwd}},
    {type:'session_meta',payload:{id:'parent',source:'cli',cwd:join(home,'other')}},
    {type:'event_msg',payload:{type:'user_message',message:'delegated task'}}]);
  const result=scan();
  expect(result).toMatchObject([{project:'demo-project',subagent:true}]);
  expect(JSON.stringify(result)).not.toContain('private-parent');
});

test('508 sessions include deleted projects, first questions and the readable prefix of a broken tail',()=>{
  for(let i=0;i<507;i++)file('.pi/agent/sessions/--demo--/'+i+'.jsonl',pi('pi-'+i).slice(0,i===505?2:3));
  file('.pi/agent/sessions/--demo--/broken.jsonl',pi('tail'),'{"id":');
  file('.pi/agent/sessions/--demo--/archived.jsonl',[{...pi('archived')[0],archived:true},...pi('archived').slice(1)]);
  const sessions=scan() as Session[];
  expect(sessions).toHaveLength(508);
  expect(sessions.filter(s=>s.gaps.length===0)).toHaveLength(507);
  expect(sessions.find(s=>s.gaps.length)?.messages.map(m=>m.text)).toEqual(['question','answer']);
  expect(sessions.filter(s=>s.messages.length===1)).toHaveLength(1);
  const collect=()=>{
    const run=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
      [join(import.meta.dir,'../lib/cli.js'),'recall','--local','--json'],{
        cwd:home,env:{HOME:home,PATH:process.env.PATH,CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8',timeout:12000});
    expect(run.status,run.stderr).toBe(0);
    const receipt=JSON.parse(run.stdout);
    const manifest=JSON.parse(readFileSync(join(receipt.directory,'manifest.json'),'utf8'));
    expect(receipt).toMatchObject({complete:manifest.complete,partial:manifest.partial,status:manifest.status});
    const paths=manifest.sessions.map((entry:any)=>join(receipt.directory,entry.path));
    expect(new Set(paths).size).toBe(508);
    expect(readdirSync(dirname(paths[0]))).toHaveLength(508);
    for(const path of paths)for(const row of readFileSync(path,'utf8').trimEnd().split('\n'))JSON.parse(row);
    return {receipt,paths:paths.sort()};
  };
  const partial=collect();
  expect(partial.receipt).toMatchObject({status:'partial',complete:507,partial:1});
  file('.pi/agent/sessions/--demo--/broken.jsonl',pi('tail'));
  const repaired=collect();
  expect(repaired.receipt).toMatchObject({status:'complete',complete:508,partial:0});
  expect(repaired.paths).toEqual(partial.paths);
},30000);

test('concurrent appends keep the verified prefix while a rewritten prefix invalidates the session',()=>{
  const name='.pi/agent/sessions/--demo--/active.jsonl';
  function duringRead(rewrite:boolean){
    file(name,pi('active'));
    let changed=false;
    const change=()=>{
      if(changed)return;
      changed=true;
      if(rewrite)file(name,pi('active').map(row=>({...row,extra:true})));
      appendFileSync(join(home,name),JSON.stringify({type:'message',id:'3',message:{role:'user',content:'new turn'}})+'\n');
    };
    progressChannel.subscribe(change);
    try{return scan();}finally{progressChannel.unsubscribe(change);}
  }
  expect(duringRead(false)).toMatchObject([{gaps:['incomplete-log'],messages:[{text:'question'},{text:'answer'}]}]);
  expect((scan()[0] as Session).messages.at(-1)?.text).toBe('new turn');
  expect(duringRead(true)).toMatchObject([{reason:'changed'}]);
});

test('repeated CLI collection authenticates compressed inputs and repairs a changed output',()=>{
  const name='.codex/sessions/2026/01/02/rollout-solo.jsonl.zst';
  const write=(message:string)=>file(name,[{type:'session_meta',payload:{id:'solo'}},
    {type:'event_msg',payload:{type:'user_message',message}}]);
  const run=()=>{
    const status=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
      [join(import.meta.dir,'../lib/cli.js'),'recall','--local','--json'],{
        cwd:home,env:{HOME:home,PATH:process.env.PATH},encoding:'utf8'});
    expect(status.status,status.stderr).toBe(0);
    const dir=JSON.parse(status.stdout).directory;
    const [entry]=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8')).sessions;
    const path=join(dir,entry.path);
    return {path,text:JSON.parse(readFileSync(path,'utf8')).text,version:entry.localVersion};
  };
  write('first');
  const initial=run();
  expect(initial.version).toHaveLength(64);
  file('.codex/session_index.jsonl',[{id:'solo',thread_name:'Renamed'}]);
  expect(run()).toEqual(initial);
  expect(searchHistory([],{},join(home,'.capsule')).items[0].title).toBe('Renamed');
  writeFileSync(initial.path,'untrusted');
  expect(run()).toEqual(initial);
  write('other');
  const changed=run();
  expect(changed.version).not.toBe(initial.version);
  expect(changed.text).toBe('other');
  expect(changed.path).toBe(initial.path);
});

test('custom Pi locations, edits, independent branches and exact formatting survive',()=>{
  const body='  line 1\n  line 2\n';
  file('.pi/agent/settings.json',[{sessionDir:join(home,'custom')}]);
  file('custom/a.jsonl',[...pi('a'),{type:'context_edit',id:'edit',parentId:'2',targetId:'1',replacement:{content:body}},
    {type:'message',id:'3',parentId:'1',message:{role:'assistant',content:answer}}]);
  const sessions=scan() as Session[];
  expect(sessions).toHaveLength(2);
  const main=sessions.find(s=>!s.linkedParent)!;
  const branch=sessions.find(s=>s.linkedParent===main.id)!;
  expect(main.messages.map(m=>m.text)).toEqual(['question','answer']);
  expect(branch.messages.map(m=>m.text)).toEqual([body,'answer']);
  expect(branch.messages.every(m=>m.sidechain)).toBe(true);
});

test('a missing inherited parent and a broken database are reported without raw details',()=>{
  file('.codex/sessions/2026/01/01/rollout-partial.jsonl',[
    {type:'session_meta',payload:{id:'p',history_base:{thread_id:randomUUID()}}},
    {type:'event_msg',payload:{type:'user_message',message:'suffix'}}]);
  file('.dsh/sessions/.segments/sessions.sqlite',[],'PRIVATE');
  expect(scan()).toEqual([expect.objectContaining({harness:'dsh',reason:'unsupported-database'}),
    expect.objectContaining({harness:'codex',gaps:['missing-parent']})]);
});

const runtime=process.env.AGENT_GO_DSH_RUNTIME??process.env.CAPSULE_DSH_RUNTIME;
test.skipIf(!runtime)('DSH recall is model-free, only its receipt reaches the requesting agent on its next turn',()=>{
  const result=spawnSync(process.execPath,['--tsconfig-override',join(runtime!,'tsconfig.json'),
    join(import.meta.dir,'history-dsh-runner.ts'),runtime!],{
    env:{PATH:process.env.PATH,HOME:home,TMPDIR:home},encoding:'utf8',timeout:20000});
  expect(result.status,result.stderr).toBe(0);
},25000);
