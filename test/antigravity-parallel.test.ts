import {afterEach,expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureAntigravity,discoverAntigravity} from '../src/harnesses/antigravity/source.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {assertSessionUnchanged,discoverSessions,freezeSessionSelection} from '../src/session-discovery.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

// Minimal synthetic protobuf fields for the planner and its receipts.
function uint(value:number):Buffer{
  return value<128?Buffer.from([value]):Buffer.concat([Buffer.from([128+value%128]),uint(Math.floor(value/128))]);
}
function field(n:number,value:number|string|Buffer){
  if(typeof value==='number')return Buffer.concat([uint(n*8),uint(value)]);
  const bytes=Buffer.from(value);
  return Buffer.concat([uint(n*8+2),uint(bytes.length),bytes]);
}
const clean:string[]=[];
afterEach(()=>{for(const dir of clean.splice(0))rmSync(dir,{recursive:true,force:true});});

function fixture(){
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'agy-parallel-'));clean.push(dir);
  const workspace=join(dir,'project');mkdirSync(workspace);
  const tool_calls=['first','second'].map(Path=>({name:'read_file',args:{Path}}));
  const created_at='2000-01-01T00:00:00Z';
  const rows=[
    {source:'USER_EXPLICIT',type:'USER_INPUT',content:'Read two files.'},
    {type:'PLANNER_RESPONSE',tool_calls},
    {type:'GENERIC',content:'Second file.'},
    {type:'GENERIC',status:'ERROR',error:'First file missing.'},
    {type:'PLANNER_RESPONSE',content:'One file was available.'},
  ].map((row,step_index)=>({step_index,created_at,status:'DONE',source:'MODEL',...row}));
  const f=writeAntigravityFixture(join(dir,'profile'),workspace,rows);
  mkdirSync(join(f.root,'conversations'));
  const path=join(f.root,'conversations',f.id+'.db');
  const update=(fn:(db:InstanceType<typeof DatabaseSync>)=>void)=>{
    const db=new DatabaseSync(path);
    try{fn(db);}finally{db.close();}
  };
  const calls=tool_calls.map(({name,args},i)=>Buffer.concat([field(1,'id-'+i),field(2,name),field(3,JSON.stringify(args))]));
  const planner=field(20,Buffer.concat(calls.map(call=>field(7,call))));
  const receipt=(call:Buffer)=>Buffer.concat([field(1,field(1,Date.parse(created_at)/1000)),field(4,call)]);
  update(db=>{
    db.exec('CREATE TABLE trajectory_meta(trajectory_id TEXT,cascade_id TEXT,trajectory_type INTEGER); '+
      'CREATE TABLE steps(idx INTEGER PRIMARY KEY,step_type INTEGER,status INTEGER,step_format INTEGER,step_payload BLOB,metadata BLOB)');
    db.prepare('INSERT INTO trajectory_meta VALUES(?,?,4)').run(randomUUID(),f.id);
    db.prepare('INSERT INTO steps VALUES(1,15,3,0,?,NULL)').run(planner);
    const insert=db.prepare('INSERT INTO steps VALUES(?,132,?,0,NULL,?)');
    insert.run(2,3,receipt(calls[1]));
    insert.run(3,7,receipt(calls[0]));
  });
  return {path,workspace,root:f.root,update,discover:()=>discoverAntigravity(f.session,workspace,new Set([workspace]),true),
    capture:()=>captureAntigravity(f.session,mkdtempSync(join(dir,'spool-')))};
}

test('parallel generic results follow native identities even for reversed results of the same tool',async()=>{
  const f=fixture(),before=readFileSync(f.path);
  const candidate=await f.discover();
  expect(candidate?.skipped).toBeUndefined();
  const sp=f.capture();
  const messages=[...rowsFromFile(sp.messagesPath)];
  const calls=messages[1].content;
  expect(messages.slice(2,4).map(m=>[m.toolCallId,m.isError])).toEqual([[calls[1].id,false],[calls[0].id,true]]);
  expect(readFileSync(f.path)).toEqual(before);
  expect(readFileSync(sp.nativePath,'utf8')).not.toContain('id-0');
});

test('session selection depends on the exact trajectory used for parallel calls',async()=>{
  const f=fixture();
  const [row]=await discoverSessions(f.workspace,{harness:'antigravity',env:{CAPSULE_ANTIGRAVITY_HOME:f.root}});
  expect(freezeSessionSelection(row).files.map(file=>file.path)).toContain(f.path);
  expect(JSON.stringify(row)).not.toContain('conversations');
  f.update(db=>db.exec('UPDATE steps SET status=3 WHERE idx=3'));
  expect(()=>assertSessionUnchanged(row)).toThrow('changed');
});

test('foreign, stale, malformed and reused native identities cannot authorize ambiguous receipts',async()=>{
  for(const sql of [
    "UPDATE trajectory_meta SET cascade_id='other'",
    'UPDATE steps SET metadata=(SELECT metadata FROM steps WHERE idx=2) WHERE idx=3',
    'UPDATE steps SET status=3 WHERE idx=3',
    "UPDATE steps SET metadata=x'22ff' WHERE idx=2",
    "UPDATE steps SET metadata=CAST(replace(CAST(metadata AS TEXT),'id-1','id-9') AS BLOB) WHERE idx=2",
    "UPDATE steps SET step_payload=CAST(replace(CAST(step_payload AS TEXT),'id-1','id-0') AS BLOB) WHERE idx=1",
    "UPDATE steps SET step_payload=CAST(replace(CAST(step_payload AS TEXT),'first','other') AS BLOB) WHERE idx=1",
    'DELETE FROM steps WHERE idx=3',
  ]){
    const f=fixture();
    f.update(db=>db.exec(sql));
    expect((await f.discover())?.skipped).toContain('Parallel');
    expect(f.capture).toThrow('Parallel');
  }
  const f=fixture();
  rmSync(f.path);symlinkSync(join(f.path,'..','..','conversation_summaries.db'),f.path);
  expect(f.capture).toThrow();
});
