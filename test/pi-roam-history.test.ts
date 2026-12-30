import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fixture} from './pi-roam-fixture.ts';
import {marker} from '../integrations/pi-roam/history.ts';
import {readMain} from '../src/harnesses/pi-roam/source.ts';
import {collectHistory,type Entry} from '../src/history/collect.ts';
import {collectionSelection,harnessScope} from '../src/history/harness-scope.ts';
import {roamHistorySource} from '../src/history/local.ts';
import {digest} from '../src/history/messages.ts';
import {searchHistory,searchText} from '../src/history/search.ts';
import {historyStatus} from '../src/history/status.ts';

function localCli({root,home,pis,project}:ReturnType<typeof fixture>){
  const state=join(home,'.capsule');
  const env={HOME:home,USERPROFILE:home,CAPSULE_HOME:state,CAPSULE_PI_ROAM_HOME:pis,
    CAPSULE_NO_UPDATE_CHECK:'1',PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:root,TMP:root,TMPDIR:root};
  const run=(...args:string[])=>{
    const child=spawnSync('node',[join(import.meta.dir,'../lib/cli.js'),...args,'--json'],
      {cwd:project,env,encoding:'utf8',timeout:15000});
    expect(child.status,child.stderr).toBe(0);
    return JSON.parse(child.stdout);
  };
  return {run,state};
}

test('Pi Roam is a local opt-in and cannot expand automatic, archive or remote reads',()=>{
  const f=fixture(),{worker,server}=f,{run,state}=localCli(f);
  expect(harnessScope('all').native).not.toContain('pi-roam');
  expect(()=>harnessScope('pi-roam')).toThrow();
  expect(()=>harnessScope('pi,pi-roam')).toThrow();
  for(const harness of ['pi,pi-roam','pi-roam,workbuddy']){
    for(const extra of [{},{local:true,host:'peer'},{local:true,profile:'0'.repeat(12)},{local:true,'all-hosts':true}])
      expect(()=>collectionSelection({harness,...extra})).toThrow('--local --harness pi-roam');
  }
  for(const harness of ['pi-roam,chatgpt','all,pi-roam','pi-roam,unknown','pi-roam,','pi-roam,doubao'])
    expect(()=>collectionSelection({local:true,harness})).toThrow();
  for(const extra of [{},{local:true,host:'peer'},{local:true,profile:'0'.repeat(12)}])
    expect(()=>collectionSelection({harness:'pi-roam',...extra})).toThrow('--local --harness pi-roam');
  const before=readMain(worker.path,true);
  const seq=()=>[server,worker].map(x=>x.db.prepare('SELECT last_seq,next_id FROM chord_meta').get());
  const original=seq();
  expect(run('recall','--local').sources[0].clients['pi-roam']).toBeUndefined();
  const receipt=run('recall','--local','--harness','pi-roam');
  expect(receipt.sources[0].clients['pi-roam']).toMatchObject({sessions:1,messages:5,partial:0});
  const [hit]=run('history','question sample','--harness','pi-roam').items;
  expect(hit.time).toBeNull();
  expect(run('history','--session',hit.id).items.map((m:{text:string})=>m.text))
    .toEqual(['excluded-before-summary','inherited','parent answer','question sample','final answer']);
  expect(readFileSync(join(state,'history',hit.path),'utf8')).not.toMatch(/kept summary|excluded-(?!before-summary)|toolCall|toolResult|providerCache/);
  expect(existsSync(join(state,'pi-roam-inbox'))).toBe(false);
  expect(existsSync(join(state,'store'))).toBe(false);
  expect(seq()).toEqual(original);
  expect(readMain(worker.path,true)).toEqual(before);
},30000);

test('explicit local clients share a Roam snapshot and refresh only the selected histories',()=>{
  const f=fixture(),{home,worker,server}=f,{run,state}=localCli(f);
  const folder=join(home,'.pi','agent','sessions','--example--');
  mkdirSync(folder,{recursive:true});
  const time=Date.UTC(2026,3,1);
  function writePi(id:string){
    const path=join(folder,id+'.jsonl');
    writeFileSync(path,[
      {type:'session',version:3,id},
      {type:'message',id:'u',parentId:null,message:{role:'user',content:'Pi '+id,timestamp:time}},
      {type:'message',id:'a',parentId:'u',message:{role:'assistant',content:'Pi answer',timestamp:time+1}},
    ].map(row=>JSON.stringify(row)+'\n').join(''));
    return path;
  }
  const old=writePi('previous');
  writePi('current');
  worker.append(14,10,{kind:'pi.harness.input',data:{author:{kind:'person',person:'no-name-in-export'}},
    model:[{role:'user',timestamp:time+2,content:[{type:'text',text:'sender tag'},{type:'text',text:'Roam prompt'}]}]});
  worker.fork();
  const scan=()=>run('recall','--local','--harness','pi-roam,pi,workbuddy,pi-roam');
  const receipt=scan();
  const manifest=()=>JSON.parse(readFileSync(join(receipt.directory,'manifest.json'),'utf8'));
  const first=manifest();
  expect(receipt.sources).toHaveLength(1);
  expect(receipt.sources[0]).toMatchObject({source:'local',clients:{pi:{sessions:2},'pi-roam':{sessions:2}}});
  expect(receipt.warnings[0]).toContain('Pi Roam');
  expect(first).toMatchObject({version:1,status:'complete',warnings:receipt.warnings});
  expect(first.selected.sort()).toEqual(['pi','pi-roam','workbuddy']);
  const sessions:Entry[]=first.sessions;
  expect(sessions).toHaveLength(4);
  const text=(s:Entry)=>readFileSync(join(receipt.directory,s.path),'utf8');
  const main=sessions.find(s=>s.harness==='pi-roam' && !s.linkedParent)!;
  expect(text(main)).not.toMatch(/sender tag|no-name-in-export|kept summary|branch prompt/);
  expect(text(main)).toContain('final answer');
  const branch=sessions.find(s=>s.linkedParent===main.id)!;
  expect(text(branch).trim().split('\n').every(line=>JSON.parse(line).sidechain===true)).toBe(true);
  const hits=searchHistory(['prompt'],{source:'local',role:'user'},state);
  expect(hits.indexedAt).toBe(first.started);
  expect(hits.items).toMatchObject([{path:main.path,text:'Roam prompt'}]);
  expect(JSON.parse(text(main).split('\n')[hits.items[0].line-1])).toMatchObject({role:'user',time:time+2,text:'Roam prompt'});

  unlinkSync(old);
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=1');
  expect(scan().status).toBe('partial');
  expect(manifest().sessions.map((s:Entry)=>s.harness)).toEqual(['pi']);
  expect(searchHistory(['Pi previous'],{},state).items).toHaveLength(0);
  expect(searchHistory(['Roam prompt'],{},state).items).toMatchObject([{retained:true}]);
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=0');
  expect(scan().status).toBe('complete');
  expect(searchHistory(['Roam prompt'],{},state).items[0].retained).toBeUndefined();
  expect(run('recall','--local','--harness','pi').warnings).toBeUndefined();
  expect(manifest().sessions.map((s:Entry)=>s.harness)).toEqual(['pi']);
  expect(searchHistory(['Roam prompt'],{},state).items).toMatchObject([{retained:true}]);
},30000);

test('Roam keeps originating times separate from import time and rejects incomplete rounds without partial text',()=>{
  const {home,pis,worker}=fixture();
  const source=roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis});
  const time=Date.UTC(2026,1,1);
  worker.append(5,1,{kind:marker,data:{key:'b'.repeat(64)}});
  worker.append(6,1,{kind:'pi.user',model:[{role:'user',content:'imported',timestamp:time}]});
  worker.db.exec('UPDATE "pi.harness.durable:entries" SET commit_seq=5 WHERE id=6');
  worker.append(17,10,{kind:'pi.assistant',model:[{role:'assistant',content:'local answer',timestamp:time+1000,stopReason:'stop'}]});
  const read=()=>Array.from(source.read() as Iterable<unknown>);
  expect(read()).toMatchObject([{messages:[{text:'excluded-before-summary'},{text:'imported',time:null},{text:'question sample',time:null},
    {text:'local answer',time:time+1000}]}]);
  worker.db.exec('DELETE FROM "pi.harness.durable:entries" WHERE id=16');
  expect(read()).toMatchObject([{reason:'unreadable-session'}]);
  expect(JSON.stringify(read())).not.toContain('imported');
});

test('a Roam reset, replacement and omission cannot reintroduce discarded history or summaries',async()=>{
  const {home,pis,worker}=fixture();
  const state=join(home,'.capsule');
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  await refresh();
  const [before]=searchHistory(['question sample'],{},state).items;
  worker.append(20,10,{kind:'pi.reset',head:20,model:[{role:'user',content:'context only'}]});
  worker.append(21,10,{kind:'pi.user',model:[{role:'user',content:'before edit'}]});
  worker.append(22,10,worker.answer('hidden reply'));
  worker.append(23,10,{kind:'pi.context-edit',edits:[
    {target:21,action:'replace',messages:[{role:'user',content:'revised prompt'},{role:'user',content:'second part'}]},
    {target:22,action:'omit'},
  ]});
  worker.append(24,10,worker.answer('new reply'));
  await refresh();
  const after=searchHistory([],{session:before.id},state);
  expect(after.items.map(m=>m.text)).toEqual(['revised prompt','second part','new reply']);
  expect(searchHistory(['question sample'],{'include-internal':true},state).items).toHaveLength(0);
  expect(readFileSync(join(state,'history',before.path),'utf8')).not.toMatch(/context only|hidden reply|before edit|question sample/);
});

test('refreshing one Roam instance preserves coding and office history in the same index',async()=>{
  const {home,pis}=fixture(),state=join(home,'.capsule');
  const local={name:'local',profiles:new Map([['workbuddy',null]]),read:()=>
    (['pi','workbuddy'] as const).map(harness=>({
      harness,id:digest(harness),profile:digest('account'),gaps:[],
      messages:[{id:digest(harness,'question'),role:'user' as const,time:null,text:'saved '+harness}],
    }))};
  await collectHistory([],state,local);
  const before=searchHistory(['saved'],{},state).items.map(row=>row.id).sort();
  expect(before).toHaveLength(2);
  await collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  expect(searchHistory(['saved'],{},state).items.map(row=>row.id).sort()).toEqual(before);
  expect(searchHistory(['question sample'],{harness:'pi-roam'},state).items).toHaveLength(1);
  expect(JSON.parse(readFileSync(join(state,'history','manifest.json'),'utf8')).selected).toEqual(['pi-roam']);
  await collectHistory([],state,local);
  expect(searchHistory(['question sample'],{harness:'pi-roam'},state).items).toHaveLength(1);
});

test('scoped refresh keeps another Roam instance and retains the last valid text while a main is busy',async()=>{
  const first=fixture(),other=fixture(),state=join(first.home,'.capsule');
  const refresh=(f:ReturnType<typeof fixture>)=>collectHistory([],state,
    roamHistorySource({HOME:f.home,CAPSULE_PI_ROAM_HOME:f.pis}));
  await refresh(first);
  const id=searchHistory(['final answer'],{},state).items[0].id;
  other.worker.append(17,10,other.worker.answer('another instance'));
  await refresh(other);
  expect(searchHistory(['final answer'],{},state).items).toMatchObject([{id,retained:true}]);
  first.server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=1');
  expect((await refresh(first)).status).toBe('failed');
  expect(searchHistory(['final answer'],{},state).items).toMatchObject([{id,retained:true}]);
  first.server.db.exec('DELETE FROM "pi.sessions.store:pi.sessions.agents"');
  await refresh(first);
  expect(searchHistory(['final answer'],{},state).items).toHaveLength(0);
  expect(searchHistory(['another instance'],{},state).items).toHaveLength(1);
});

test('Roam restores compacted authored turns once, applies edits across every compaction and preserves dates',async()=>{
  const {home,pis,worker}=fixture(),state=join(home,'.capsule');
  const time=Date.UTC(2024,3,1);
  const input=(content:string)=>({role:'user',content,timestamp:time});
  worker.append(4,1,{kind:'pi.user',model:[input('original private prompt')]});
  worker.append(20,10,{kind:'pi.context-edit',edits:[
    {target:4,action:'replace',messages:[input('first revision')]},{target:5,action:'omit'},
  ]});
  worker.append(21,10,{kind:'pi.compaction',head:14,model:[input('later summary')]});
  worker.append(22,10,{kind:'pi.context-edit',edits:[
    {target:4,action:'replace',messages:[input('final revision')]},{target:6,action:'omit'},
  ]});
  await collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  const [main]=searchHistory([],{},state).items;
  expect(searchHistory([],{session:main.id},state).items.map(m=>m.text))
    .toEqual(['final revision','question sample','final answer']);
  expect(historyStatus(state,new Date(),2024).annual?.clients['pi-roam'])
    .toEqual({sessions:1,messages:1,user:1,assistant:0});
  expect(JSON.stringify(readMain(worker.path,true).transcript)).not.toMatch(/revision|original private|parent answer/);
  expect(readFileSync(join(state,'history',main.path),'utf8')).not.toMatch(/first revision|original private|summary|inherited|parent answer/);
});

test('Roam forks use independent, stable History IDs and never change default results or annual totals',async()=>{
  const {home,pis,worker}=fixture(),state=join(home,'.capsule');
  const time=Date.UTC(2025,1,1);
  worker.append(4,1,{kind:'pi.user',model:[{role:'user',content:'early question',timestamp:time}]});
  worker.fork();
  worker.fork(40,{conversationId:1,at:6});
  worker.fork(50,{conversationId:30,at:34});
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  await refresh();
  const search=(text:string,opts={})=>searchHistory(text?[text]:[],opts,state);
  const [main]=search('').items;
  expect(search('').items).toHaveLength(1);
  expect(search('branch').items).toHaveLength(0);
  const all=search('',{branches:main.id,harness:'pi-roam'});
  expect(all.items.map(i=>i.text).sort()).toEqual(['branch prompt 30','branch prompt 40','branch prompt 50']);
  expect(all.items.every(i=>i.sidechain && i.mainId===main.id)).toBe(true);
  expect(searchText(all)).toContain('Pi Roam branch');
  const [other]=search('branch answer 40',{branches:main.id}).items;
  expect(search('',{session:other.id}).items.map(m=>m.text))
    .toEqual(['early question','inherited','parent answer','branch prompt 40','branch answer 40']);
  expect(search('branch answer 30',{branches:main.id}).items).toHaveLength(2);
  expect(()=>search('',{branches:main.id,harness:'pi'})).toThrow('main History ID');
  expect(historyStatus(state,new Date(),2025).annual?.clients['pi-roam'])
    .toEqual({sessions:1,messages:1,user:1,assistant:0});
  await refresh();
  expect(search('',{branches:main.id}).items.map(i=>i.id)).toEqual(all.items.map(i=>i.id));
});

test('Roam drops old copies of main edits and refuses forks outside server and Durable visibility',async()=>{
  const {home,pis,worker,server}=fixture(),state=join(home,'.capsule');
  worker.fork();
  worker.fork(40,null);
  worker.fork(50);
  worker.fork(60);
  worker.fork(70);
  worker.fork(80);
  worker.fork(90,{conversationId:1,at:2});
  worker.fork(25);
  server.put('pi.sessions.settings',{agentThing:'thing-sample',session:'sample',conversation:'25',name:'hidden agent'});
  server.db.exec(`UPDATE "pi.sessions.store:pi.sessions.conversations" SET archived=1 WHERE conversation='50';
    UPDATE "pi.sessions.store:pi.sessions.conversations" SET subagent=1,forked=1 WHERE conversation='60';
    DELETE FROM "pi.sessions.store:pi.sessions.conversations" WHERE conversation='70'`);
  worker.put('conversations',{id:80,owner_conversation_id:10,owner_task_id:18,
    record:{id:80,parent:{conversationId:10,at:17},owner:{conversationId:10,taskId:18}}});
  worker.append(20,10,{kind:'pi.context-edit',edits:[
    {target:4,action:'omit'},{target:5,action:'replace',messages:[{role:'user',content:'public version'}]},
  ]});
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  await refresh();
  const all=(query:string)=>searchHistory([query],{'include-internal':true},state).items;
  expect(all('public version')).toHaveLength(1);
  expect(all('inherited')).toHaveLength(0);
  expect(all('excluded-before-summary')).toHaveLength(0);
  expect(all('branch answer').map(m=>m.text)).toEqual(['branch answer 30']);
  worker.append(95,10,{kind:'pi.reset',head:95});
  worker.append(96,10,{kind:'pi.user',model:[{role:'user',content:'new beginning'}]});
  worker.append(97,10,worker.answer('new ending'));
  await refresh();
  expect(all('branch answer')).toHaveLength(0);
  expect(all('public version')).toHaveLength(0);
  expect(all('new beginning')).toHaveLength(1);
  worker.append(98,10,{kind:'pi.reset',head:98});
  await refresh();
  expect(all('new beginning')).toHaveLength(0);
});

test('a busy Roam main retains its own family without blocking another reset, archive or branch retirement',async()=>{
  const {home,pis,worker,server,addSession}=fixture(),state=join(home,'.capsule');
  worker.fork();
  const busy=addSession('busy');
  busy.fork(40);
  addSession('archived');
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  const search=(q:string)=>searchHistory([q],{'include-internal':true},state).items;
  await refresh();
  expect(search('branch answer 30')).toHaveLength(1);
  server.db.exec(`UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=1 WHERE session='busy';
    UPDATE "pi.sessions.store:pi.sessions.conversations" SET archived=1 WHERE agentThing='thing-archived' OR conversation='30'`);
  await refresh();
  expect(search('question busy')).toMatchObject([{retained:true},{retained:true}]);
  expect(search('branch answer 40')).toMatchObject([{retained:true}]);
  expect(search('question archived')).toHaveLength(0);
  expect(search('branch answer 30')).toHaveLength(0);
  worker.append(50,10,{kind:'pi.reset',head:50});
  await refresh();
  expect(search('question sample')).toHaveLength(0);
  expect(search('branch answer 40')).toHaveLength(1);
  server.db.exec('UPDATE chord_store_schema SET version=99');
  expect((await refresh()).status).toBe('failed');
  expect(search('branch answer 40')).toHaveLength(1);
});

test('a busy Roam main switch retains the last readable family until its replacement settles',async()=>{
  const {home,pis,server,worker}=fixture(),state=join(home,'.capsule');
  worker.fork(30,{conversationId:1,at:6});
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  const search=(opts={})=>searchHistory([],opts,state).items;
  await refresh();
  const [main]=search(),[branch]=search({branches:main.id});
  expect(branch.text).toBe('branch prompt 30');
  // setMain may remove the previous server row before the new main is idle.
  server.db.exec(`UPDATE "pi.sessions.store:pi.sessions.agents" SET main='30',busy=1;
    DELETE FROM "pi.sessions.store:pi.sessions.conversations" WHERE conversation='10'`);
  const receipt=await refresh();
  expect(receipt.status).toBe('failed');
  expect(JSON.parse(readFileSync(join(receipt.directory,'manifest.json'),'utf8')).sessions).toEqual([]);
  expect(search()).toMatchObject([{id:main.id,retained:true}]);
  expect(search({branches:main.id})).toMatchObject([{id:branch.id,mainId:main.id,retained:true}]);
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=0');
  expect((await refresh()).status).toBe('complete');
  expect(search()).toMatchObject([{id:main.id}]);
  expect(search()[0].retained).toBeUndefined();
  expect(search({branches:main.id})).toEqual([]);
  expect(searchHistory(['branch answer 30'],{},state).items).toMatchObject([{id:main.id}]);
  expect(searchHistory(['question sample'],{'include-internal':true},state).items).toEqual([]);
});

test('archiving a Roam workspace retires its main and forks even when the conversation stays open',async()=>{
  const {home,pis,server,worker}=fixture(),state=join(home,'.capsule');
  worker.fork();
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  const all=()=>searchHistory([],{'include-internal':true},state).items;
  await refresh();
  const original=all().map(item=>item.id);
  expect(original).toHaveLength(2);
  // The web app archives the session's agent Thing, not its main conversation.
  server.db.exec(`UPDATE "pi.things.store:pi.things.things" SET archivedAt=123 WHERE thing='thing-sample'`);
  expect((await refresh()).status).toBe('complete');
  expect(all()).toHaveLength(0);
  expect(()=>readMain(worker.path,true)).toThrow('archived');
  server.db.exec(`UPDATE "pi.things.store:pi.things.things" SET archivedAt=0 WHERE thing='thing-sample'`);
  await refresh();
  expect(all().map(item=>item.id)).toEqual(original);
  // An unknown version cannot prove an archive or authorize a fresh capture.
  server.db.exec(`UPDATE "pi.things.store:pi.things.things" SET archivedAt=123,"$v"=2 WHERE thing='thing-sample'`);
  expect((await refresh()).status).toBe('failed');
  expect(all().map(item=>item.retained)).toEqual([true,true]);
  expect(()=>readMain(worker.path,true)).toThrow();
});

test('an explicit omission of the final reply cannot leave that reply searchable as a stale result',async()=>{
  const {home,pis,worker}=fixture(),state=join(home,'.capsule');
  const refresh=()=>collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  await refresh();
  expect(searchHistory(['final answer'],{},state).items).toHaveLength(1);
  worker.append(20,10,{kind:'pi.context-edit',edits:[{target:17,action:'omit'}]});
  await refresh();
  expect(searchHistory(['final answer'],{},state).items).toHaveLength(0);
  expect(searchHistory(['question sample'],{},state).items).toHaveLength(1);
  expect(()=>readMain(worker.path,true)).toThrow('incomplete');
});

test('an active Roam image-only turn keeps its completed reply searchable without indexing the image',async()=>{
  const {home,pis,worker}=fixture(),state=join(home,'.capsule');
  worker.append(20,10,{kind:'pi.user',model:[{role:'user',content:[{type:'image',data:'private-media'}]}]});
  worker.append(21,10,worker.answer('image description'));
  const receipt=await collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  expect(receipt.status).toBe('partial');
  expect(receipt.sources[0].clients['pi-roam']).toMatchObject({sessions:1,messages:6,skipped:0});
  const [hit]=searchHistory(['image description'],{},state).items;
  expect(hit.gaps).toContain('visible-only');
  expect(readFileSync(join(receipt.directory,hit.path),'utf8')).not.toContain('private-media');
  expect(()=>readMain(worker.path,true)).toThrow('input has no portable text');
});

test('a broken alternate never publishes a prefix and old media does not prevent text recovery',async()=>{
  const {home,pis,worker}=fixture(),state=join(home,'.capsule');
  worker.append(4,1,{kind:'pi.user',model:[{role:'user',content:[{type:'image',data:'private-media'}]}]});
  worker.fork();
  worker.fork(40);
  worker.append(34,30,{kind:'pi.assistant',model:[{role:'assistant',stopReason:'toolUse',
    content:[{type:'text',text:'incomplete branch'},{type:'toolCall',name:'read',id:'unclosed',arguments:{path:'private'}}]}]});
  const receipt=await collectHistory([],state,roamHistorySource({HOME:home,CAPSULE_PI_ROAM_HOME:pis}));
  expect(receipt.status).toBe('partial');
  const [main]=searchHistory([],{},state).items;
  expect(main.gaps).toContain('visible-only');
  expect(main.gaps).toContain('unsupported');
  expect(searchHistory([],{branches:main.id},state).items.map(m=>m.text)).toEqual(['branch prompt 40']);
  expect(searchHistory(['branch prompt 30'],{'include-internal':true},state).items).toHaveLength(0);
  expect(readFileSync(join(state,'history',main.path),'utf8')).not.toMatch(/private-media|incomplete branch/);
});

test('a fully omitted Roam main owns live branches without restoring a single main message',async()=>{
  const {home,pis,worker,server}=fixture(),state=join(home,'.capsule');
  const env={HOME:home,CAPSULE_PI_ROAM_HOME:pis};
  const refresh=()=>collectHistory([],state,roamHistorySource(env));
  const search=(opts={})=>searchHistory([],opts,state).items;
  worker.fork();
  worker.append(33,30,{kind:'pi.user',model:[{role:'user',content:'branch prompt 30',timestamp:Date.UTC(2026,1)}]});
  await refresh();
  const [main]=search(),[branch]=search({branches:main.id});
  worker.append(40,10,{kind:'pi.context-edit',edits:[4,5,6,14,15,16,17].map(target=>({target,action:'omit'}))});
  await refresh();
  expect(search()).toEqual([]);
  expect(search({branches:main.id})).toMatchObject([{id:branch.id,mainId:main.id,sidechain:true}]);
  expect(search({session:main.id})).toEqual([]);
  expect(search({'include-internal':true})).toMatchObject([{id:branch.id,mainId:main.id}]);
  expect(search({session:branch.id}).map(m=>m.text)).toEqual(['branch prompt 30','branch answer 30']);
  expect(()=>search({branches:branch.id})).toThrow('main History ID');
  expect(searchHistory(['question sample'],{'include-internal':true},state).items).toEqual([]);
  expect(historyStatus(state,new Date(),2026).annual?.clients['pi-roam']).toBeUndefined();
  server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=1');
  await refresh();
  expect(search({branches:main.id})).toMatchObject([{id:branch.id,mainId:main.id,retained:true}]);
  server.db.exec(`UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=0;
    UPDATE "pi.sessions.store:pi.sessions.conversations" SET archived=1 WHERE conversation='30'`);
  await refresh();
  expect(search({'include-internal':true})).toEqual([]);
  expect(()=>search({branches:main.id})).toThrow('not found');
});
