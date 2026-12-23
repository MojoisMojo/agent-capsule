import {rowsFromFile} from '../src/session-io.ts';
import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readSummary,recheckAntigravitySummary} from '../src/harnesses/antigravity/index-db.ts';
import {captureAntigravity,discoverAntigravity} from '../src/harnesses/antigravity/source.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

const cleanups:string[]=[];
afterEach(()=>{for(const path of cleanups.splice(0))rmSync(path,{recursive:true,force:true});});
const closed=[
  {step_index:0,source:'USER_EXPLICIT',type:'USER_INPUT',status:'DONE',created_at:'2026-01-01T00:00:00Z',content:'Keep the previous rule.'},
  {step_index:1,source:'MODEL',type:'PLANNER_RESPONSE',status:'DONE',created_at:'2026-01-01T00:00:01Z',content:'I will.'},
];
function fixture(active=false){
  const base=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP||tmpdir(),'agy-state-'));cleanups.push(base);
  const project=join(base,'project');mkdirSync(project);
  const rows=active?[...closed,{...closed[0],step_index:2,content:'Transfer this conversation.'}]:closed;
  const f=writeAntigravityFixture(join(base,'profile'),project,rows);
  const sql=(statement:string)=>{
    const db=new DatabaseSync(join(f.root,'conversation_summaries.db'));
    try{db.exec(statement);}finally{db.close();}
  };
  return {...f,project,base,sql};
}

test('idle, partially idle, killed and future index metadata gate both capture and discovery',async()=>{
  const f=fixture(),roots=new Set([f.project]);
  const listing=()=>discoverAntigravity(f.session,f.project,roots,true);
  const capture=()=>captureAntigravity(f.session,mkdtempSync(join(f.base,'spool-')));
  expect((await listing())?.firstMessage).toBe(closed[0].content);
  expect(capture().harness).toBe('antigravity');
  f.sql("ALTER TABLE conversation_summaries ADD COLUMN status TEXT DEFAULT 'CASCADE_RUN_STATUS_IDLE'; "+
        'ALTER TABLE conversation_summaries ADD COLUMN not_fully_idle INTEGER DEFAULT 0; '+
        'ALTER TABLE conversation_summaries ADD COLUMN killed INTEGER DEFAULT 0;');
  const idle=readSummary(f.root,f.id);
  expect((await listing())?.skipped).toBeUndefined();
  expect(capture().harness).toBe('antigravity');
  for(const state of ["status='CASCADE_RUN_STATUS_BUSY'","status='CASCADE_RUN_STATUS_RUNNING'","status='CASCADE_RUN_STATUS_IDLE',not_fully_idle=1"]){
    f.sql('UPDATE conversation_summaries SET '+state);
    expect((await listing())?.questionsOnly).toBe(true);
    expect(capture().notes.join(' ')).toContain('Q&A only');
    expect(()=>recheckAntigravitySummary(f.root,f.id,idle)).toThrow();
  }
  for(const [state,reason] of [
    ["status='CASCADE_RUN_STATUS_IDLE',not_fully_idle=0,killed=1",'killed'],
    ["status='CASCADE_RUN_STATUS_FUTURE',not_fully_idle=0,killed=0",'run status'],
    ["status=NULL,not_fully_idle=0,killed=0",'run status'],
  ]){
    f.sql('UPDATE conversation_summaries SET '+state);
    expect((await listing())?.skipped).toContain(reason);
    expect(capture).toThrow(reason);
    expect(()=>recheckAntigravitySummary(f.root,f.id,idle)).toThrow(reason);
  }
});

test('a caller-verified business prefix can be taken from busy history; killed and canceling sessions still reject it',()=>{
  const f=fixture(true);
  f.sql("ALTER TABLE conversation_summaries ADD COLUMN status TEXT DEFAULT 'CASCADE_RUN_STATUS_BUSY'; "+
        'ALTER TABLE conversation_summaries ADD COLUMN not_fully_idle INTEGER DEFAULT 1; '+
        'ALTER TABLE conversation_summaries ADD COLUMN killed INTEGER DEFAULT 0;');
  const busy=readSummary(f.root,f.id);
  function capture(){
    const dir=mkdtempSync(join(f.base,'spool-')),prefix=join(dir,'verified-prefix.jsonl');
    writeFileSync(prefix,closed.map(row=>JSON.stringify(row)).join('\n')+'\n');
    return captureAntigravity(f.session,dir,undefined,{path:prefix,count:closed.length});
  }
  expect(capture().harness).toBe('antigravity');
  f.sql("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_RUNNING'");
  expect(capture().harness).toBe('antigravity');
  expect(()=>recheckAntigravitySummary(f.root,f.id,busy,closed.length)).not.toThrow();
  f.sql("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_CANCELING'");
  expect(capture).toThrow('run status');
  f.sql("UPDATE conversation_summaries SET status='CASCADE_RUN_STATUS_BUSY',killed=1");
  expect(capture).toThrow('killed');
  expect(()=>recheckAntigravitySummary(f.root,f.id,busy,closed.length)).toThrow('killed');
});

test('a busy mirror keeps its last completed reply and excludes the unanswered request',async()=>{
  const f=fixture(true);
  f.sql("ALTER TABLE conversation_summaries ADD COLUMN status TEXT DEFAULT 'CASCADE_RUN_STATUS_BUSY'");
  const row=await discoverAntigravity(f.session,f.project,new Set([f.project]),true);
  expect(row).toMatchObject({previousTurn:true,questionsOnly:true,lastMessage:closed[0].content,completedAtMs:Date.parse(closed[1].created_at)});
  const data=captureAntigravity(f.session,mkdtempSync(join(f.base,'spool-')));
  expect([...rowsFromFile(data.nativePath)].map(row=>row.content)).toEqual(closed.map(row=>row.content));
  expect([...rowsFromFile(data.messagesPath)].map(row=>row.role)).toEqual(['user','assistant']);
});
