import {afterEach,beforeEach,expect,setSystemTime,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectHistory,SourceError,type Source} from '../src/history/collect.ts';
import {searchHistory,searchText} from '../src/history/search.ts';
import {supportsPairs} from '../src/history/index.ts';
import {historyStatus} from '../src/history/status.ts';
import {importSessions} from '../src/history/transfer.ts';
import {digest,type Message} from '../src/history/messages.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import type {Session} from '../src/history/read.ts';

let home:string;
beforeEach(()=>{home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'history-search-'));});
afterEach(()=>rmSync(home,{recursive:true,force:true}));
const when='2026-03-02T00:00:00.000Z';
const user=(text:string,time:Message['time']=when):Message=>({time,role:'user',text,id:digest(text)});
const chat=(name:string,...messages:Message[]):Session=>({
  harness:'codex',id:digest(name),profile:digest('default'),messages,project:'Demo-app',gaps:[],
});
const local=(...chats:Session[]):Source=>({name:'local',read:()=>chats});
const search=(query:string,opts:Record<string,unknown>={})=>searchHistory(query?[query]:[],opts,home);
const root=()=>join(home,'history');

test('monthly pages separate optional titles from previews, message counts and receipts',async()=>{
  const one={...chat('one',user('before','2026-02-28'),user('first'),user('second'),user('later','2026-04-01')),
    title:'  Spring\n\u202ePlan  '};
  const two=chat('two',user('other','2026-03-01'));
  const receipt=await collectHistory([],home,local(one,two));
  const march={since:'2026-03-01',until:'2026-04-01',limit:1};
  const page=search('',march);
  expect(page.items).toMatchObject([{title:'Spring Plan',text:'first',count:2}]);
  expect(searchText(page)).toContain('Spring Plan');
  expect(searchText(page,'/cap')).toContain('Spring Plan');
  expect(page.nextOffset).toBe(1);
  const last=search('',{...march,offset:page.nextOffset});
  expect(last.items).toMatchObject([{text:'other',count:1}]);
  expect(last.items[0]).not.toHaveProperty('title');
  expect(last.nextOffset).toBeNull();
  expect(search('Spring').items).toEqual([]);
  expect(search('first').items[0].title).toBe('Spring Plan');
  expect(search('',{session:page.items[0].id}).items[0].title).toBe('Spring Plan');
  expect(JSON.stringify([receipt,historyStatus(home)])).not.toContain('Spring');
  expect(readFileSync(join(root(),'manifest.json'),'utf8')).not.toContain('Spring');
});

test('an old index stays readable and a title-only refresh preserves the transcript',async()=>{
  const original=chat('rename',user('body'));
  await collectHistory([],home,local(original));
  const db=new DatabaseSync(join(root(),'index.sqlite'));
  try{db.exec('DROP TABLE session_titles');}finally{db.close();}
  const before=search('').items[0];
  expect(before).not.toHaveProperty('title');
  for(const title of ['First','Updated',' ']){
    await collectHistory([],home,local({...original,title}));
    expect(search('').items).toEqual([title.trim()?{...before,title}:before]);
  }
});

test('a duplicate can add or update only its own title, including a kept conflict',async()=>{
  const first=chat('one',user('original'));
  const second=chat('one',user('changed'));
  const put=(session:Session)=>importSessions(home,true,async add=>add('import:sample',session));
  await put(first);
  await put(second);
  for(const title of ['First','Renamed']){
    expect(await put({...first,title})).toMatchObject({duplicates:1,imported:0});
    expect(search('original').items[0].title).toBe(title);
  }
  await put({...second,title:'Other version'});
  await put({...first,id:digest('unrelated'),title:'Wrong'});
  await put(first);
  expect(search('original').items[0].title).toBe('Renamed');
  expect(search('changed').items[0].title).toBe('Other version');
  expect(search('').items).toHaveLength(2);
});

test('status uses the local collection date, not the last chat, index mtime, SSH failure or import date',async()=>{
  const evening=new Date(2026,5,20,23,55);
  const midnight=new Date(2026,5,21,0,1);
  expect(historyStatus(home,evening)).toMatchObject({status:'missing',hasHistory:false,needsRecall:true});
  expect(existsSync(root())).toBeFalse();
  setSystemTime(evening);
  try{
    await importSessions(home,false,async add=>{add('import:sample',chat('web',user('imported')));});
    expect(historyStatus(home)).toMatchObject({status:'empty',hasHistory:true,hasLocalHistory:false,lastLocalScanAt:null,needsRecall:true});
    await collectHistory([{name:'ssh:peer',read(){throw new SourceError('unreachable');}}],home,
      local(chat('one',user('confidential',null))));
    const current=historyStatus(home);
    expect(current).toMatchObject({status:'current',today:'2026-06-20',hasLocalHistory:true,needsRecall:false});
    expect(JSON.stringify(current)).not.toMatch(/confidential|peer|Demo-app/);
    setSystemTime(midnight);
    await importSessions(home,false,async add=>{add('import:sample',chat('web2',user('newer')));});
    expect(historyStatus(home)).toMatchObject({status:'stale',today:'2026-06-21',lastLocalScanAt:current.lastLocalScanAt,needsRecall:true});
    const db=new DatabaseSync(join(root(),'index.sqlite'));
    try{db.exec('DROP TABLE local_scan');}finally{db.close();}
    expect(historyStatus(home,evening)).toEqual(current);
    rmSync(join(root(),'manifest.json'));
    expect(historyStatus(home)).toMatchObject({status:'unknown',hasHistory:true,needsRecall:true});
  }finally{setSystemTime();}
});

test('internal chats and failed or partial local scans do not count as a complete daily refresh',async()=>{
  await collectHistory([],home,local({...chat('one',user('internal')),subagent:true}));
  expect(historyStatus(home)).toMatchObject({status:'empty',hasHistory:false,needsRecall:true});
  await collectHistory([],home,local({...chat('two',user('visible')),gaps:['incomplete-log']}));
  expect(historyStatus(home)).toMatchObject({status:'partial',hasHistory:true,needsRecall:true});
  await collectHistory([],home,{name:'local',read(){throw new SourceError('interrupted');}});
  expect(historyStatus(home)).toMatchObject({status:'failed',hasLocalHistory:true,needsRecall:true});
});

test('indexes UTF-8 messages by date, role and project and verifies literal hits against the JSONL',async()=>{
  const multi=chat('one',user('first','2025-12-31T23:59:59.000Z'),
    user('🐣 选择分支 ... 选择目录'),{...user('使用 A+B "Foo"'),role:'assistant'},
    user('新年','2027-01-01T00:00:00Z'));
  const other=chat('two',user('选择、择分、分支'),user('café',null),user('no clock',0));
  await collectHistory([],home,local(multi,other));
  expect(search('选择分支').items.map(row=>row.line)).toEqual([2]);
  expect(search('选择').items).toHaveLength(2);
  for(const word of ['a+b "foo"','+','🐣','🐣 选择','ＦＯＯ','使用','A+B','a+B "FoO"'])
    expect(search(word).items).toHaveLength(1);
  expect(search('cafe\u0301').items).toHaveLength(1);
  expect(search('OR "x"').items).toEqual([]);
  const opts={since:'2026-01-01',until:'2027-01-01',source:'local',project:'DEMO',harness:'codex'};
  const result=search('',opts);
  expect(result.items).toHaveLength(2);
  expect(result.items.find(row=>row.count===2)).toMatchObject({line:2,first:when,last:when});
  expect(search('',{...opts,role:'assistant'}).items).toMatchObject([{line:3}]);
  expect(search('使用',{role:'user'}).items).toEqual([]);
  expect(search('新年',opts).items).toEqual([]);
  expect(search('no clock').items[0].time).toBeNull();
  const pick=search('🐣').items[0];
  expect(search('',{session:pick.id}).items.map(row=>row.line)).toEqual([1,2,3,4]);
  expect(search('',{session:pick.id,limit:'2',offset:'2'}).items.map(row=>row.line)).toEqual([3,4]);
  expect(search('',{limit:'1'}).nextOffset).toBe(1);
  expect(search('',{offset:1}).nextOffset).toBeNull();
  const index=statSync(join(root(),'index.sqlite'));
  expect(index.isFile() && index.nlink===1).toBeTrue();
  if(process.platform!=='win32')expect(index.mode&0o777).toBe(0o600);
  expect(readFileSync(join(root(),'index.sqlite')).includes(Buffer.from('选择分支 ... 选择目录'))).toBeFalse();
});

test('a missing or changed retained source defers indexing without rolling back local refresh',async()=>{
  await collectHistory([{name:'ssh:peer',read:()=>[chat('peer',user('retained words'))]}],home,local());
  const file=join(root(),search('retained').items[0].path);
  const db=new DatabaseSync(join(root(),'index.sqlite'));
  try{
    if(!supportsPairs(db))return;
    db.exec('UPDATE state SET fts=0');
  }finally{db.close();}
  renameSync(file,file+'.bak');
  const fresh=local(chat('new',user('fresh words')));
  expect((await collectHistory([],home,fresh)).indexDeferred).toBeTrue();
  expect(search('fresh',{source:'local'}).items).toHaveLength(1);
  writeFileSync(file,'changed');
  expect((await collectHistory([],home,fresh)).indexDeferred).toBeTrue();
  expect(()=>search('retained')).toThrow('changed');
  rmSync(file);
  renameSync(file+'.bak',file);
  expect(search('retained').items).toHaveLength(1);
  expect((await collectHistory([],home,fresh)).indexDeferred).toBeUndefined();
  const reopened=new DatabaseSync(join(root(),'index.sqlite'));
  try{expect(reopened.prepare('SELECT fts FROM state').get()?.fts).toBe(1);}
  finally{reopened.close();}
  expect(search('words').items).toHaveLength(2);
});

test('excerpts use original text offsets for expanded and composed prefixes and queries',async()=>{
  for(const [prefix,word,query] of [['ﬀ','核心检索词','核心检索词'],['e\u0301','🐣 Cafe\u0301','🐣 CAFÉ'],['字','oﬃce','office'],['a','普通文字','普通文字']]){
    await collectHistory([],home,local(chat('sample',user(prefix.repeat(370)+word+'x'.repeat(640)))));
    const result=search(query);
    expect(result.items[0].text).toContain(word);
    expect(result.items[0].truncated).toBeTrue();
  }
});

test('retains unselected and interrupted sources, updates changed postings and removes retired sessions',async()=>{
  const chatA=chat('a',user('old words')),chatB=chat('b',user('offline words'));
  const remote={name:'ssh:peer',read:()=>[chatB]};
  await collectHistory([remote],home,local(chatA));
  const id=search('offline').items[0].id;
  await collectHistory([],home,local(chat('a',user('replacement'))));
  expect(search('old').items).toEqual([]);
  expect(search('replacement').items).toHaveLength(1);
  expect(search('offline',{source:'peer'}).items).toMatchObject([{retained:true,id}]);
  await collectHistory([{name:remote.name,read(){throw new SourceError('unreachable');}}],home,local());
  expect(search('').items).toMatchObject([{id,retained:true}]);
  await collectHistory([remote],home,local());
  expect(search('offline').items[0].retained).toBeUndefined();
  const db=new DatabaseSync(join(root(),'index.sqlite'));
  try{db.exec('UPDATE state SET fts=0');}finally{db.close();}
  expect(search('offline').items).toMatchObject([{id}]);
  await collectHistory([],home,local(chat('a',user('brand new'))));
  const reopened=new DatabaseSync(join(root(),'index.sqlite'));
  try{expect(reopened.prepare('SELECT fts FROM state').get()?.fts).toBe(Number(supportsPairs(reopened)));}
  finally{reopened.close();}
  expect(search('offline').items).toMatchObject([{id}]);
  expect(search('brand new').items).toHaveLength(1);
});

test('Bun and Node share a history through additions, replacements, deletions and reindexing',async()=>{
  const dir=join(home,'.pi','agent','sessions','--project--');
  mkdirSync(dir,{recursive:true});
  const file=join(dir,'sample.jsonl');
  const write=(...texts:string[])=>writeFileSync(file,[
    {type:'session',version:3,id:'sample'},
    ...texts.map((content,i)=>({type:'message',id:'m'+i,message:{role:'user',content}})),
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  const run=(...args:string[])=>{
    const result=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
      [join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:home,env:{HOME:home,CAPSULE_HOME:home,PATH:''},encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  await collectHistory([{name:'ssh:peer',read:()=>[chat('peer',user('retained chat'))]}],home,local());
  expect(run('history','retained chat').items).toHaveLength(1);
  // A single message may leave a small structure rowid instead of the deletion marker.
  write('first','obsolete');
  run('recall','--local');
  write('first','updated','added');
  run('recall','--local');
  expect(run('history','obsolete').items).toHaveLength(0);
  expect(run('history','added').items).toMatchObject([{line:3}]);
  expect(search('added').items).toHaveLength(1);
  await collectHistory([],home,local(),home,['codex']);
  expect(search('added').items).toHaveLength(1);
  expect(search('obsolete').items).toHaveLength(0);
  rmSync(file);
  run('recall','--local');
  expect(run('history','added').items).toHaveLength(0);
  await collectHistory([],home,local());
  expect(search('added').items).toHaveLength(0);
  expect(search('retained chat').items).toHaveLength(1);
});

test('two local scans in the same clock tick still mark retained sources and retire deleted sessions',async()=>{
  setSystemTime(new Date(when));
  try{
    const remote={name:'ssh:peer',read:()=>[chat('b',user('remote chat'))]};
    await collectHistory([remote],home,local(chat('a',user('removed chat'))));
    await collectHistory([],home,local());
    expect(search('remote chat').items[0].retained).toBe(true);
    expect(search('removed chat').items).toHaveLength(0);
  }finally{setSystemTime();}
});

test('search suppresses delegated work and copied fork events, not independent repetitions',async()=>{
  const first=user('repeated');
  const a=chat('a',first,user('repeated','2026-03-03T00:00:00Z'));
  const b=chat('b',first,user('new branch'));
  const c=chat('c',user('delegated'));c.subagent=true;
  const d=chat('d',user('undated',null),user('undated',null));
  await collectHistory([],home,local(a,b,c,d));
  expect(search('repeated').items).toHaveLength(2);
  expect(search('undated').items).toHaveLength(2);
  expect(search('delegated').items).toHaveLength(0);
  expect(search('delegated',{'include-internal':true}).items).toMatchObject([{subagent:true}]);
  const id=search('new branch').items[0].id;
  expect(search('',{session:id}).items).toHaveLength(2);
});

test('offline lookup never collects, rejects changed content and validates dates and identifiers',async()=>{
  expect(()=>search('x')).toThrow('cap recall');
  expect(existsSync(root())).toBeFalse();
  await collectHistory([],home,local(chat('one',user('fixture'))));
  for(const opt of [{since:'2026-02-30'},{until:'today'},{limit:'0'},{limit:101},{offset:'-1'},
    {session:'../other'},{role:'system'},{harness:'bogus'},{until:'2020-01-01',since:'2026-01-01'}])
    expect(()=>search('',opt)).toThrow();
  const file=join(root(),search('fixture').items[0].path);
  writeFileSync(file,'altered');
  expect(()=>search('fixture')).toThrow('changed');
});

test('installed CLI reads offline with literal quotes, defaults and pagination',async()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'history',...args],{cwd:home,env:{HOME:home,CAPSULE_HOME:home,PATH:''},encoding:'utf8'});
  expect(JSON.parse(run('--status','--json').stdout)).toMatchObject({status:'missing',needsRecall:true});
  expect(existsSync(root())).toBeFalse();
  await collectHistory([],home,local(chat('one',user('A search query'),user('B search query'))));
  expect(JSON.parse(run('--status','--json').stdout)).toMatchObject({status:'current',needsRecall:false});
  expect(run('--status').stdout).not.toContain('search query');
  expect(run('--status','--source','local').status).not.toBe(0);
  expect(run('--status','term').status).not.toBe(0);
  const result=run('search query','-n','1','--json');
  expect(result.status,result.stderr).toBe(0);
  const page=JSON.parse(result.stdout);
  expect(page.nextOffset).toBe(1);
  expect(run('--session',page.items[0].id).stdout).toContain('A search query');
  expect(run('--host','anything').status).not.toBe(0);
  expect(run('two','words').status).not.toBe(0);
});
