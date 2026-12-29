import {afterEach,beforeEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from '../src/sqlite.ts';
import {readAgentsView} from '../src/history/agentsview.ts';
import {searchHistory} from '../src/history/search.ts';
import {importSessions} from '../src/history/transfer.ts';

let root:string,file:string,home:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'archive-'));
  file=join(root,'sessions.db');
  home=join(root,'home');
  const db=new DatabaseSync(file);
  try{
    db.exec(`PRAGMA user_version=228;
      CREATE TABLE sessions(id TEXT,agent TEXT,deleted_at TEXT,is_automated INTEGER DEFAULT 0,
        parent_session_id TEXT,is_truncated INTEGER DEFAULT 0,message_count INTEGER);
      CREATE TABLE messages(session_id TEXT,ordinal INTEGER,role TEXT,content TEXT,dialogue_text TEXT,
        timestamp TEXT DEFAULT '2025-06-01T00:01:00Z',is_system INTEGER DEFAULT 0,
        is_sidechain INTEGER DEFAULT 0,is_compact_boundary INTEGER DEFAULT 0,
        has_thinking INTEGER DEFAULT 0,has_tool_use INTEGER DEFAULT 0);
      INSERT INTO sessions(id,agent,message_count) VALUES
        ('chatgpt:one','chatgpt',8),('gemini-apps:two','gemini-apps',2),
        ('gemini:cli','gemini',1),('chatgpt:gone','chatgpt',1),('chatgpt:auto','chatgpt',1);
      UPDATE sessions SET deleted_at='deleted' WHERE id='chatgpt:gone';
      UPDATE sessions SET is_automated=1 WHERE id='chatgpt:auto';
      INSERT INTO messages(session_id,ordinal,role,content,dialogue_text) VALUES
        ('chatgpt:one',7,'assistant','PRIVATE','final'),
        ('chatgpt:one',0,'user','你好',NULL),
        ('chatgpt:gone',0,'user','PRIVATE',NULL),('chatgpt:auto',0,'user','PRIVATE',NULL),
        ('gemini:cli',0,'user','PRIVATE',NULL),
        ('gemini-apps:two',0,'user','another question',NULL),
        ('gemini-apps:two',1,'assistant','another answer',NULL);
      INSERT INTO messages(session_id,ordinal,role,content) VALUES ('chatgpt:one',6,'tool','PRIVATE');`);
    for(const [i,name] of ['is_system','is_sidechain','is_compact_boundary','has_thinking','has_tool_use'].entries())
      db.prepare(`INSERT INTO messages(session_id,ordinal,role,content,${name}) VALUES ('chatgpt:one',?,'assistant','PRIVATE',1)`).run(i+1);
  }finally{db.close();}
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));

test('one explicit provider, timeline, visible dialogue and source protection in the packaged CLI',()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall','agentsview',...args,'--json'],
    {cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8'});
  const db=new DatabaseSync(file);
  try{db.exec("ALTER TABLE sessions ADD COLUMN title TEXT; UPDATE sessions SET title='Welcome' WHERE id='chatgpt:one'");}
  finally{db.close();}
  const before=readFileSync(file);
  for(const args of [['chatgpt'],['unknown',file],['gemini',file,'--local'],['gemini',file,'--host','test']])
    expect(run(...args).status).not.toBe(0);
  const reply=run('chatgpt','sessions.db');
  expect(reply.status,reply.stderr).toBe(0);
  expect(reply.stdout).not.toContain('你好');
  expect(JSON.parse(reply.stdout)).toMatchObject({sources:['import:agentsview'],imported:1,partial:1,messages:2});
  const [first]=searchHistory([],{source:'import:agentsview',since:'2025-06-01',until:'2025-06-02'},home).items;
  expect(first).toMatchObject({harness:'chatgpt',title:'Welcome',gaps:['incomplete-log']});
  expect(searchHistory([],{session:first.id},home).items.map(i=>i.text)).toEqual(['你好','final']);
  expect(searchHistory([],{harness:'gemini'},home).items).toHaveLength(0);
  expect(JSON.parse(run('gemini',file).stdout)).toMatchObject({imported:1,partial:0,messages:2});
  expect(JSON.parse(run('gemini',file).stdout)).toMatchObject({imported:0,duplicates:1});
  expect(searchHistory(['another answer'],{harness:'gemini',role:'assistant'},home).items).toHaveLength(1);
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
  expect(readFileSync(file)).toEqual(before);
});

test('unknown schema and ambiguous turn order fail without publishing a partial batch',async()=>{
  const db=new DatabaseSync(file);
  try{
    db.exec('PRAGMA user_version=227');
    expect(()=>readAgentsView(file,'chatgpt',()=>{})).toThrow('schema 228');
    db.exec(`PRAGMA user_version=228;
      INSERT INTO sessions(id,agent,message_count) VALUES ('chatgpt:two','chatgpt',2);
      INSERT INTO messages(session_id,ordinal,role,content) VALUES
      ('chatgpt:two',0,'user','a'),('chatgpt:two',0,'assistant','b');`);
  }finally{db.close();}
  await expect(importSessions(home,false,async add=>readAgentsView(file,'chatgpt',s=>add('import:agentsview',s)))).rejects.toThrow();
  expect(()=>searchHistory([],{harness:'chatgpt'},home)).toThrow();
});
