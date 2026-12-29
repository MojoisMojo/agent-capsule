import {expect,onTestFinished,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectHistory,type Entry} from '../src/history/collect.ts';
import {readHistory} from '../src/history/read.ts';
import {digest,piMessages,Transcript} from '../src/history/messages.ts';
import {searchHistory,searchText} from '../src/history/search.ts';
import {historyStatus} from '../src/history/status.ts';
import {exportHistory,importHistory} from '../src/history/transfer.ts';

const time='2026-03-02T00:00:00Z';
const message=(id:string,parentId:string|null,text:string,role='user')=>({
  type:'message',id,parentId,message:{role,timestamp:time,content:[{type:'text',text}]},
});
const edit=(id:string,parentId:string,targetId:string,text:string|null)=>({
  type:'context_edit',id,parentId,targetId,replacement:text===null?null:{content:text},
});
const fork=[
  message('u',null,'original'),message('a','u','common','assistant'),
  edit('e','a','u','alternative wording'),message('a1','e','old approach'),
  message('a2','a1','old answer','assistant'),
  {type:'compaction',id:'c',parentId:'a',firstKeptEntryId:'a',summary:'MODEL ONLY'},
  message('b1','c','current approach'),message('b2','b1','current answer','assistant'),
];

function fixture(){
  const home=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'pi-history-')));
  onTestFinished(()=>rmSync(home,{recursive:true,force:true}));
  const dir=join(home,'.pi','agent','sessions','--example--');
  mkdirSync(dir,{recursive:true});
  const env={HOME:home,PI_CODING_AGENT_DIR:join(home,'.pi','agent')};
  const write=(rows:object[],name='tree.jsonl')=>writeFileSync(join(dir,name),[
    {type:'session',version:3,id:'private-native-session-id'},...rows,
  ].map(row=>JSON.stringify(row)+'\r\n').join(''));
  const scan=()=>readHistory(env,home,undefined,['pi']);
  const collect=()=>collectHistory([],home,{name:'local',read:scan},home,['pi']);
  return {home,env,write,scan,collect};
}

test('Pi recall keeps the active ancestry by default and makes each alternate readable by its own ID',async()=>{
  const {home,env,write,collect}=fixture();
  write(fork);
  await collect();
  const pack=await exportHistory('pi.hcapsule',home,home,env,false,'pi');
  const receiver=join(home,'receiver');
  await importHistory(pack.file,false,receiver);
  for(const root of [home,receiver]){
    const search=(query:string,opts={})=>searchHistory(query?[query]:[],opts,root);
    const main=search('').items;
    expect(main).toHaveLength(1);
    expect(main[0].count).toBe(4);
    expect(search('old approach').items).toHaveLength(0);
    expect(search('alternative wording').items).toHaveLength(0);
    expect(search('',{session:main[0].id}).items.map(m=>m.text))
      .toEqual(['original','common','current approach','current answer']);
    const side=search('old approach',{'include-internal':true});
    expect(side.items).toMatchObject([{sidechain:true,mainId:main[0].id}]);
    expect(search('',{branches:main[0].id}).items)
      .toMatchObject([{id:side.items[0].id,mainId:main[0].id,text:'old approach',count:4}]);
    expect(search('old answer',{branches:main[0].id}).items).toMatchObject([{text:'old answer'}]);
    expect(search('current answer',{branches:main[0].id}).items).toHaveLength(0);
    expect(()=>search('',{branches:side.items[0].id})).toThrow('main History ID');
    expect(()=>search('',{branches:main[0].id,session:main[0].id})).toThrow('Choose');
    expect(searchText(side)).toContain('Pi branch');
    expect(search('',{session:side.items[0].id}).items.map(m=>m.text))
      .toEqual(['alternative wording','common','old approach','old answer']);
    expect(historyStatus(root,new Date(),2026).annual?.clients.pi).toEqual({sessions:1,messages:4,user:2,assistant:2});
    expect(search('MODEL ONLY',{'include-internal':true}).items).toHaveLength(0);
    expect(readFileSync(join(root,'history',side.items[0].path),'utf8')).not.toContain('private-native-session-id');
  }
});

test('renaming a Pi session preserves its active path and alternate links across repeat imports',async()=>{
  const {home,env,write,collect}=fixture(),receiver=join(home,'receiver');
  for(const name of ['First','Renamed']){
    write([message('u',null,'question'),{type:'session_info',id:'info',parentId:'u',name},
      message('a','info','alternate','assistant'),message('b','info','current','assistant')]);
    await collect();
    const pack=await exportHistory(name+'.hcapsule',home,home,env,false,'pi');
    const receipt=await importHistory(pack.file,false,receiver);
    if(name==='Renamed')expect(receipt).toMatchObject({imported:0,duplicates:2});
    for(const root of [home,receiver]){
      const mains=searchHistory([],{},root).items;
      expect(mains).toMatchObject([{title:name,count:2}]);
      expect(searchHistory(['alternate'],{branches:mains[0].id},root).items).toMatchObject([{mainId:mains[0].id}]);
      expect(historyStatus(root,new Date(),2026).annual?.clients.pi).toMatchObject({sessions:1,messages:2});
    }
  }
});

test('Pi branch lookup isolates roots, omits edited turns and never joins a missing parent',async()=>{
  const {home,write,collect}=fixture();
  write([message('first',null,'private prefix'),message('old','first','old turn'),
    edit('omit','old','first',null),message('second',null,'second root'),
    message('broken','absent','disconnected'),message('last','broken','answer','assistant')]);
  await collect();
  const [main]=searchHistory([],{},home).items;
  expect(main).toMatchObject({text:'disconnected',count:2,gaps:['missing-parent']});
  expect(searchHistory(['private prefix'],{'include-internal':true},home).items).toHaveLength(0);
  const lookup=(...args:string[])=>{
    const result=spawnSync('node',[join(import.meta.dir,'../lib/cli.js'),'history','--branches',main.id,...args,'--json'],
      {cwd:home,encoding:'utf8',timeout:15000,env:{CAPSULE_HOME:home,HOME:home,USERPROFILE:home,
        PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,CAPSULE_NO_UPDATE_CHECK:'1'}});
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout).items;
  };
  const items=lookup();
  expect(items.map((i:{text:string})=>i.text).sort()).toEqual(['old turn','second root']);
  expect(items).toMatchObject([{mainId:main.id,count:1},{mainId:main.id,count:1}]);
  expect(lookup('second root')).toMatchObject([{mainId:main.id,text:'second root'}]);
},20000);

test('Pi edits keep the original message identity and flat logs remain linear',()=>{
  const out=new Transcript();
  piMessages([{type:'session',version:3},...fork],out);
  expect(out.piBranches?.[0].messages[0]).toMatchObject({id:digest('u'),text:'alternative wording'});
  const flat=new Transcript();
  piMessages([{type:'session',version:1},{type:'message',message:{role:'user',content:'legacy'}},
    {type:'message',message:{role:'assistant',content:'reply'}}],flat);
  expect([...flat.messages.values()].map(m=>m.text)).toEqual(['legacy','reply']);
  expect(flat.piBranches).toBeUndefined();
});

test('one local History manifest locates Pi and Codex turns without treating Pi branches as main lines',()=>{
  const {home,env,write}=fixture();
  const state=join(home,'.capsule'),codex=join(home,'.codex'),dir=join(codex,'sessions','2026','03','02');
  mkdirSync(dir,{recursive:true});
  const id='019c0288-ddeb-7a35-b684-c2248396acda';
  writeFileSync(join(dir,'rollout-2026-03-02T00-00-00-'+id+'.jsonl'),[
    {type:'session_meta',payload:{id,cwd:home}},
    {type:'event_msg',timestamp:time,payload:{type:'user_message',message:'Codex prompt'}},
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  const boundary=Date.parse('2025-12-31T16:30:00Z');
  const first={...fork[0],message:{role:'user',content:'first prompt',timestamp:boundary}};
  write([first,...fork.slice(1)]);
  const run=spawnSync('node',[join(import.meta.dir,'../lib/cli.js'),'recall','--local','--harness','pi,codex','--json'],
    {cwd:home,encoding:'utf8',timeout:15000,env:{...env,USERPROFILE:home,CAPSULE_HOME:state,CODEX_HOME:codex,
      PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,CAPSULE_NO_UPDATE_CHECK:'1'}});
  expect(run.status,run.stderr).toBe(0);
  const {directory,status}=JSON.parse(run.stdout);
  const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
  expect(manifest).toMatchObject({version:1,status:'complete'});
  expect(status).toBe(manifest.status);
  const sessions:Entry[]=manifest.sessions;
  expect(sessions.map(s=>s.harness).sort()).toEqual(['codex','pi','pi']);
  const rows=(s:Entry)=>readFileSync(join(directory,s.path),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  const branch=sessions.find(s=>s.harness==='pi' && s.linkedParent)!;
  expect(rows(branch).every(m=>m.sidechain===true)).toBe(true);
  const result=searchHistory([],{source:'local',role:'user'},state);
  expect(result.indexedAt).toBe(manifest.started);
  expect(result.items.map(m=>m.text).sort()).toEqual(['Codex prompt','current approach','first prompt']);
  for(const hit of result.items){
    const session=sessions.find(s=>s.source===hit.source && s.harness===hit.harness && s.path===hit.path)!;
    const row=rows(session)[hit.line-1];
    expect(row).toMatchObject({role:'user',text:hit.text,time:hit.text==='first prompt'?boundary:time});
    expect(row.sidechain).toBeUndefined();
  }
},20000);

test('Pi imports link branches to the matching main version across conflicts and retries',async()=>{
  const {home,env,write}=fixture();
  const target=join(home,'receiver');
  write(fork);
  const first=await exportHistory('first.hcapsule',home,home,env,false,'pi');
  await importHistory(first.file,false,target);
  write([...fork,message('next','b2','new question'),message('third','a','third option'),
    message('latest','next','new response','assistant')]);
  const next=await exportHistory('second.hcapsule',home,home,env,false,'pi');
  expect((await importHistory(next.file,false,target)).conflicts).toBe(1);
  const search=(text:string,opts={})=>searchHistory(text?[text]:[],opts,target).items;
  const [original]=search('');
  expect(search('',{branches:original.id}).map(item=>item.text)).toEqual(['old approach']);
  await importHistory(next.file,true,target);
  expect((await importHistory(next.file,true,target)).imported).toBe(0);
  const [updated]=search('new question');
  expect(updated.id).not.toBe(original.id);
  expect(search('',{branches:updated.id}).map(item=>item.text).sort()).toEqual(['old approach','third option']);
  expect(search('',{branches:original.id}).map(item=>item.text)).toEqual(['old approach']);
});

test('diverging local copies of a Pi session keep their own alternate paths',async()=>{
  const {home,write,collect}=fixture();
  write([message('u',null,'one'),message('a','u','first alt'),message('b','u','first main')]);
  write([message('u',null,'two'),message('a','u','second alt'),message('b','u','second main')],'copy.jsonl');
  await collect();
  for(const label of ['first','second']){
    const [main]=searchHistory([label+' main'],{},home).items;
    expect(searchHistory([],{branches:main.id},home).items).toMatchObject([{text:label+' alt'}]);
  }
});

test('an equal main from another source cannot discard or adopt a unique imported Pi branch',async()=>{
  const {home,env,write,collect}=fixture();
  write([message('u',null,'shared'),message('m','u','active')]);
  await collect();
  const [main]=searchHistory([],{},home).items;
  write([message('u',null,'shared'),message('a','u','import only'),message('m','u','active')]);
  const pack=await exportHistory('another.hcapsule',home,home,env,false,'pi');
  expect(await importHistory(pack.file,false,home)).toMatchObject({duplicates:1,imported:1});
  expect(searchHistory([],{branches:main.id},home).items).toHaveLength(0);
  const [other]=searchHistory(['import only'],{'include-internal':true},home).items;
  expect(other.sidechain).toBe(true);
  expect(other.mainId).toBeUndefined();
  expect(await importHistory(pack.file,false,home)).toMatchObject({duplicates:2,imported:0});
});

test('an empty current Pi path cannot promote a sibling to the default view',async()=>{
  const {home,write,collect}=fixture();
  write(fork);
  await collect();
  write([...fork,{type:'custom',id:'empty',parentId:null}]);
  await collect();
  expect(searchHistory([],{},home).items).toHaveLength(0);
  expect(searchHistory([],{'include-internal':true},home).items).toHaveLength(2);
});

test('Pi recall switches the existing main ID, follows a non-message leaf and confines edits to its ancestry',async()=>{
  const {home,write,collect}=fixture();
  write(fork);
  await collect();
  const id=searchHistory([],{},home).items[0].id;
  write([...fork,edit('hidden','a2','u',null),edit('restore','hidden','u','latest wording'),
    {type:'custom',id:'choice',parentId:'restore',customType:'agenti/selected-leaf',data:{leafId:'restore'}}]);
  await collect();
  expect(searchHistory([],{session:id},home).items.map(m=>m.text))
    .toEqual(['latest wording','common','old approach','old answer']);
  expect(searchHistory(['current answer'],{},home).items).toHaveLength(0);
  expect(searchHistory(['current answer'],{'include-internal':true},home).items).toMatchObject([{sidechain:true}]);
  expect(searchHistory(['alternative wording'],{'include-internal':true},home).items).toHaveLength(0);
  expect(searchHistory([],{'include-internal':true},home).items).toHaveLength(2);
});
