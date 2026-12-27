import {afterEach,beforeEach,expect,setSystemTime,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {collectHistory,SourceError,type Source} from '../src/history/collect.ts';
import {searchHistory} from '../src/history/search.ts';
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
  expect(statSync(join(root(),'index.sqlite')).mode&0o777).toBe(0o600);
  expect(readFileSync(join(root(),'index.sqlite')).includes(Buffer.from('选择分支 ... 选择目录'))).toBeFalse();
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

test('annual coverage uses visible message dates and separates undated turns',async()=>{
  const shared=user('shared');
  await collectHistory([],home,local(chat('origin',shared,user('repeat'),user('repeat'),user('unknown',null),
    {...user('end','2026-12-31T23:59:59Z'),role:'assistant'},user('next','2027-01-01T00:00:00Z')),
    chat('fork',shared,{...user('hidden'),sidechain:true}),{...chat('internal',user('job')),subagent:true}));
  const report=historyStatus(home,undefined,2026);
  expect(report.annual?.clients.codex).toMatchObject({messages:4,user:3,assistant:1});
  expect(report.coverage?.codex).toEqual({undatedUser:1,undatedAssistant:0,partialSessions:0});
  expect(JSON.stringify(report)).not.toContain('shared');
  expect(search('',{role:'user',year:'2026'}).items).toHaveLength(3);
  expect(search('unknown',{year:'2026'}).items).toEqual([]);
  expect(search('unknown').items).toHaveLength(1);
  expect(()=>search('',{year:'2026',until:'2026-12-01'})).toThrow('--year');
  expect(()=>search('',{year:'26'})).toThrow('--year');
});
