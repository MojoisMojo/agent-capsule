import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {captureAntigravity} from '../src/harnesses/antigravity/source.ts';
import {assertSessionUnchanged,discoverSessions,freezeSessionSelection,pickDiscovered} from '../src/session-discovery.ts';
import {filterSessions,sessionsText} from '../src/cli-sessions.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {antigravityField as field,writeAntigravityFixture} from './antigravity-fixture.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {Store} from '../src/store.ts';
import {save,load} from '../src/image.ts';

const clean:string[]=[];
afterEach(()=>{for(const dir of clean.splice(0))rmSync(dir,{recursive:true,force:true});});
const at='2000-01-01T00:00:00Z';
function fixture(content='Synthetic file contents.'){
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'agy-compat-'));clean.push(dir);
  const workspace=join(dir,'project');mkdirSync(workspace);
  const rows:Record<string,any>[]=[
    {source:'USER_EXPLICIT',type:'USER_INPUT',content:'Review the synthetic file.'},
    {type:'PLANNER_RESPONSE',tool_calls:[{name:'read_file',args:{Path:'example.txt'}}]},
    {type:'GENERIC',content},
    {type:'PLANNER_RESPONSE',content:'Review complete.'},
  ].map((row,step_index)=>({step_index,created_at:at,status:'DONE',source:'MODEL',...row}));
  const f=writeAntigravityFixture(join(dir,'profile'),workspace,rows);
  return {...f,dir,workspace,rows,
    discover:()=>discoverSessions(workspace,{harness:'antigravity',env:{CAPSULE_ANTIGRAVITY_HOME:f.root},includeSkipped:true}),
    capture:()=>captureAntigravity(f.session,mkdtempSync(join(dir,'spool-')))};
}

function native(f:ReturnType<typeof fixture>,status=3){
  f.rows[2].status='RUNNING';
  writeFileSync(f.session,f.rows.map(row=>JSON.stringify(row)+'\n').join(''));
  mkdirSync(join(f.root,'conversations'));
  const path=join(f.root,'conversations',f.id+'.db');
  const update=(fn:(db:InstanceType<typeof DatabaseSync>)=>void)=>{
    const db=new DatabaseSync(path);try{fn(db);}finally{db.close();}
  };
  const call=Buffer.concat([field(1,'synthetic-call'),field(2,'read_file'),field(3,JSON.stringify({Path:'example.txt'}))]);
  update(db=>{
    db.exec('CREATE TABLE trajectory_meta(cascade_id TEXT,trajectory_type INTEGER); '+
      'CREATE TABLE steps(idx INTEGER PRIMARY KEY,step_type INTEGER,status INTEGER,step_format INTEGER,has_subtrajectory INTEGER,step_payload BLOB,metadata BLOB)');
    db.prepare('INSERT INTO trajectory_meta VALUES(?,4)').run(f.id);
    db.prepare('INSERT INTO steps VALUES(1,15,3,0,0,?,NULL)').run(field(20,field(7,call)));
    db.prepare('INSERT INTO steps VALUES(2,132,?,0,0,NULL,?)').run(status,Buffer.concat([
      field(1,field(1,Date.parse(at)/1000)),field(4,call),
    ]));
  });
  return {path,update};
}

test('a stale GENERIC/RUNNING mirror requires a completed matching native receipt and survives offline loading',async()=>{
  const f=fixture(),db=native(f),before=readFileSync(f.session),nativeBefore=readFileSync(db.path);
  expect((await f.discover())[0].skipped).toBeUndefined();
  const store=new Store(join(f.dir,'store'));
  const saved=save(store,{harness:'antigravity',session:f.session,workspace:f.workspace,workspaceMode:'none'});
  expect(readFileSync(db.path)).toEqual(nativeBefore);
  rmSync(db.path);
  const restored=load(store,saved.image,join(f.dir,'restored'),'codex');
  expect(readFileSync(join(restored.directory,'source-native.jsonl'))).toEqual(before);
  expect([...rowsFromFile(restored.session)].some(row=>row.payload?.output==='Synthetic file contents.')).toBe(true);
});

test('native completion remains a dependency of a frozen selection',async()=>{
  const f=fixture(),db=native(f),[row]=await f.discover();
  expect(freezeSessionSelection(row).files.some(file=>file.path===db.path)).toBe(true);
  db.update(db=>db.exec('UPDATE steps SET status=6 WHERE idx=2'));
  expect(()=>assertSessionUnchanged(row)).toThrow('changed');
});

test('unfinished, foreign, stale and malformed native steps never authorize a running mirror',async()=>{
  for(const sql of [
    'UPDATE steps SET status=6 WHERE idx=2',
    'UPDATE steps SET status=2 WHERE idx=2',
    'UPDATE steps SET status=7 WHERE idx=2',
    'UPDATE steps SET status=99 WHERE idx=2',
    'UPDATE steps SET has_subtrajectory=1 WHERE idx=2',
    'UPDATE steps SET step_type=15 WHERE idx=2',
    'UPDATE steps SET step_format=1 WHERE idx=2',
    'UPDATE steps SET status=2 WHERE idx=1',
    "UPDATE trajectory_meta SET cascade_id='foreign'",
    "UPDATE steps SET metadata=x'22ff' WHERE idx=2",
    'DELETE FROM steps WHERE idx=2',
    "UPDATE steps SET metadata=CAST(replace(CAST(metadata AS TEXT),'synthetic-call','unrelated-call') AS BLOB) WHERE idx=2",
    "UPDATE steps SET step_payload=CAST(replace(CAST(step_payload AS TEXT),'example.txt','foreign.txt') AS BLOB) WHERE idx=1",
  ]){
    const f=fixture(),db=native(f);db.update(db=>db.exec(sql));
    expect((await f.discover())[0].questionsOnly).toBe(true);
    const spool=f.capture();
    expect(spool.notes.join(' ')).toContain('terminal');
    expect([...rowsFromFile(spool.messagesPath)].map(row=>row.role)).toEqual(['user','assistant']);
    expect(readFileSync(spool.nativePath,'utf8')).not.toContain('Synthetic file contents.');
  }
});

test('native completion does not excuse duplicate, missing, shifted or index-mismatched steps',async()=>{
  for(const change of [
    (rows:Record<string,any>[])=>[...rows,rows[2]],
    (rows:Record<string,any>[])=>rows.filter(row=>row.step_index!==2),
    (rows:Record<string,any>[])=>rows.map(row=>({...row,step_index:row.step_index+1})),
    (rows:Record<string,any>[])=>[...rows,{...rows[3],step_index:4}],
  ]){
    const f=fixture();native(f);
    writeFileSync(f.session,change(f.rows).map(row=>JSON.stringify(row)+'\n').join(''));
    expect((await f.discover())[0].skipped).toBeDefined();
    expect(f.capture).toThrow();
  }
});

test('paths mentioned in tool text do not promise an external output',()=>{
  const text='The documentation mentions .system_generated/steps/99/output.txt as an example.';
  const f=fixture(text);
  const spool=f.capture();
  expect([...rowsFromFile(spool.messagesPath)].find(row=>row.role==='toolResult')?.content[0].text).toBe(text);
});

test('only an explicit output envelope resolves the exact owned artifact',async()=>{
  const header='Created At: '+at+'\nCompleted At: '+at+'\n';
  for(const mode of ['valid','missing','wrong-step','foreign','quoted'] as const){
    const f=fixture(),brain=join(f.root,'brain',f.id),rel='.system_generated/steps/2/output.txt';
    const file=join(brain,rel);mkdirSync(dirname(file),{recursive:true});
    const mention='Example path .system_generated/steps/99/output.txt stays in the body.';
    writeFileSync(file,mention);
    const {pathToFileURL}=await import('node:url');
    let uri=pathToFileURL(file).href;
    if(mode==='wrong-step'){
      const wrong=join(brain,'.system_generated','steps','3','output.txt');mkdirSync(dirname(wrong),{recursive:true});writeFileSync(wrong,mention);uri=pathToFileURL(wrong).href;
    }else if(mode==='foreign'){
      const foreign=join(f.workspace,'output.txt');writeFileSync(foreign,mention);uri=pathToFileURL(foreign).href;
    }else if(mode==='missing')rmSync(file);
    const envelope="The tool's output was truncated due to being too long. You can find the full output in a file at "+uri+'.\nPreview only.';
    f.rows[2].content=header+(mode==='quoted'?'The documentation quotes:\n':'')+envelope;
    if(mode==='quoted')writeFileSync(file,'The documentation quotes:\n'+envelope);
    writeFileSync(f.session,f.rows.map(row=>JSON.stringify(row)+'\n').join(''));
    if(mode==='valid'||mode==='quoted'){
      expect((await f.discover())[0].skipped).toBeUndefined();
      const messages=[...rowsFromFile(f.capture().messagesPath)];
      expect(messages[2].content[0].text).toBe(mode==='valid'?mention:f.rows[2].content);
    }else{
      expect((await f.discover())[0].questionsOnly).toBe(true);
      const recovered=f.capture();
      expect(recovered.artifactsPath).toBeUndefined();
      expect(readFileSync(recovered.nativePath,'utf8')).not.toContain(uri);
      expect([...rowsFromFile(recovered.messagesPath)].map(row=>row.role)).toEqual(['user','assistant']);
    }
  }
});

test('chunk-only main conversations show a visible reason and cannot be selected',async()=>{
  const f=fixture(),chunks=join(dirname(f.session),'chunks','transcript_full');mkdirSync(chunks,{recursive:true});
  renameSync(f.session,join(chunks,'0.jsonl'));
  const rows=filterSessions(await f.discover(),{});
  expect(rows).toHaveLength(1);
  expect(rows[0].skipped).toContain('chunk');
  expect(sessionsText(rows,{all:false,total:1,truncated:false,scanLimited:false})).toContain('chunk');
  expect(()=>pickDiscovered(rows,f.id)).toThrow('skipped');
});
