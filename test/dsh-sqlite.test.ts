import {readHistory} from '../src/history/read.ts';
import {nativeFileReaders} from '../src/history/native-files.ts';
import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {zstdCompressSync} from 'node:zlib';
import {DatabaseSync} from '../src/sqlite.ts';
import {assertSessionUnchanged,discoverSessions,freezeSessionSelection,assertSessionProofUnchanged} from '../src/session-discovery.ts';
import {sqliteRows} from '../src/harnesses/dsh/sqlite.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';

const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const dispose of cleanup.splice(0).reverse())dispose();});

// Model only the tables and views used by the offline reader.
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'dsh-db-')));
  cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
  const project=join(root,'project'),home=join(root,'home'),dsh=join(home,'.dsh');
  const segments=join(dsh,'sessions','.segments'),database=join(segments,'sessions.sqlite');
  mkdirSync(segments,{recursive:true});mkdirSync(project);
  const env={HOME:home,DSH_HOME:dsh,CAPSULE_HOME:join(home,'capsule')};
  const db=new DatabaseSync(database);
  cleanup.push(()=>db.close());
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA application_id=0x44535043; PRAGMA user_version=3;
    CREATE TABLE sessions(session_id TEXT UNIQUE,header TEXT,head_segment_id INTEGER,inherited_count INTEGER);
    CREATE TABLE events(event_no INTEGER PRIMARY KEY,segment_id INTEGER,seq INTEGER,type TEXT,time INTEGER,
      surface_op TEXT,source_seqs TEXT,ignorable INTEGER,codec INTEGER,data);
    CREATE TABLE cold_segments(segment_id INTEGER,archive TEXT,sha256 TEXT,bytes INTEGER);
    CREATE TABLE paths(id INTEGER,member INTEGER,cut INTEGER);
    CREATE VIEW session_heads AS SELECT s.*, 'segment-'||head_segment_id head_segment_uuid,
      (SELECT max(seq)+1 FROM events WHERE segment_id=s.head_segment_id) event_count FROM sessions s;
    CREATE VIEW session_events AS SELECT session_id,e.* FROM sessions s JOIN paths p ON p.id=s.head_segment_id
      JOIN events e ON e.segment_id=p.member AND e.seq<p.cut;`);
  const session=(key:number,id:string,cut=0)=>{
    const header={version:4,id,cwd:project,createdAt:1,isSeeded:!!cut,delegationDepth:0,...(cut?{parentSession:'parent'}:{})};
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(id,JSON.stringify(header),key,cut);
    db.prepare('INSERT INTO paths VALUES(?,?,1000000)').run(key,key);
    if(cut)db.prepare('INSERT INTO paths VALUES(?,1,?)').run(key,cut);
    return header;
  };
  const add=(key:number,seq:number,type:string,data:object,codec=0)=>{
    const text=JSON.stringify(data),time=key*100+seq;
    const surface=type==='user/message'?'append':null;
    db.prepare('INSERT INTO events VALUES(NULL,?,?,?,?,?,NULL,NULL,?,?)')
      .run(key,seq,type,time,surface,codec,codec===0?text:codec===1?zstdCompressSync(Buffer.from(text)):Buffer.alloc(0));
    return {seq,type,time,data,...(surface?{surfaceOp:surface}:{})};
  };
  const turn=(key:number,start:number,text:string,codec=0)=>{
    const turn=start?2:1;
    return [
      add(key,start,'turn/start',{turn}),
      add(key,start+1,'user/message',{id:'u'+turn,role:'user',source:{kind:'user'},content:[{type:'text',text}]},codec),
      add(key,start+2,'turn/end',{turn,reason:{kind:'completed'}}),
    ];
  };
  const discover=(includeSkipped=false)=>discoverSessions(project,{harness:'dsh',env,home,includeSkipped});
  const run=(...args:string[])=>spawnSync(process.execPath,[join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{
    env:{...process.env,...env,CAPSULE_NO_UPDATE_CHECK:'1'},cwd:project,encoding:'utf8',timeout:15000});
  const cli=(...args:string[])=>run(...args,'--dir',project,'--harness','dsh');
  return {db,root,project,database,session,add,turn,discover,cli,run};
}

test('DSH enumerates SQLite before remaining logs and only scans no-cwd buckets with a History error handler',()=>{
  const f=fixture(),home=join(f.root,'home'),dsh=join(home,'.dsh');
  const context={env:{HOME:home},userHome:home,workspace:f.project};
  f.session(1,'indexed');
  const log=(bucket:string,id:string)=>{
    const dir=join(dsh,'sessions',bucket,id);
    mkdirSync(dir,{recursive:true});
    const path=join(dir,'session.v4.jsonl');
    writeFileSync(path,'');
    return path;
  };
  log('--project--','indexed');
  const legacy=log('--project--','legacy'),unscoped=log('_no-cwd','unscoped');
  const indexed=expect.objectContaining({session:f.database,record:expect.objectContaining({id:'indexed'})});
  expect([...nativeFileReaders.dsh(dsh,true,context)]).toEqual([indexed,legacy]);
  const errors:unknown[]=[];
  const history={...context,historyError:(error:unknown)=>errors.push(error)};
  const [first,...rest]=nativeFileReaders.dsh(dsh,true,history);
  expect(first).toEqual(indexed);
  expect(rest.sort()).toEqual([legacy,unscoped].sort());
  expect(errors).toHaveLength(0);
  f.db.exec('PRAGMA user_version=99');
  expect([...nativeFileReaders.dsh(dsh,true,history)]).toContain(unscoped);
  expect(errors).toHaveLength(1);
});

test('DSH migration lists one current session and restores both turns from an offline export',()=>{
  const f=fixture(),id='migrated';
  const header=f.session(1,id),first=f.turn(1,0,'before migration');
  const old=join(f.database,'..','..','--project--',id);
  mkdirSync(old,{recursive:true});
  const retained=join(old,'session.v4.jsonl');
  writeFileSync(retained,[{type:'session',...header},...first].map(row=>JSON.stringify(row)+'\n').join(''));
  f.turn(1,3,'after migration',1);
  const json=(result:ReturnType<typeof f.run>)=>{
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  const history=[...readHistory({HOME:join(f.root,'home')},f.project)];
  expect(history).toHaveLength(1);
  expect(history[0]).toMatchObject({harness:'dsh',gaps:[],messages:[{text:'before migration'},{text:'after migration'}]});
  const listed=json(f.cli('sessions'));
  expect(listed.sessions).toHaveLength(1);
  expect(listed.sessions[0]).toMatchObject({id,status:'ready',session:f.database});
  const numbered=json(f.cli('save','1','-w','none','-t','numbered'));
  const archive=join(f.project,'session.capsule');
  const named=json(f.cli('save',id,'-w','none','-t','named','-o',archive));
  expect(named.image).toBe(numbered.image);
  const restored=json(f.run('load',archive,'dsh','--isolated-state','--into',join(f.root,'copy')));
  const rows=readFileSync(restored.session,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  expect(rows.filter(row=>row.type==='user/message').map(row=>row.data.content[0].text))
    .toEqual(['before migration','after migration']);
  const stale=f.cli('save','--session',retained,'-w','none','-t','stale');
  expect(stale.status).toBe(1);
  expect(stale.stderr).toContain('SQLite');
  expect(json(f.run('store','fsck')).refs.stale).toBeUndefined();
});

test('DSH SQLite pins one session through WAL commits, numbered selection and capture',async()=>{
  const f=fixture();
  f.session(1,'first');f.turn(1,0,'older');
  f.session(2,'second');f.turn(2,0,'newer',1);
  const rows=await f.discover();
  expect(rows.map(row=>[row.id,row.firstMessage])).toEqual([['second','newer'],['first','older']]);
  const chosen=rows[0];
  const proof=JSON.parse(JSON.stringify(freezeSessionSelection(chosen)));
  const list=f.cli('sessions');
  expect(list.status,list.stderr).toBe(0);
  expect(JSON.parse(list.stdout).sessions.map((row:any)=>row.id),list.stdout).toEqual(['second','first']);
  f.turn(1,3,'another session advanced');
  assertSessionUnchanged(chosen);
  assertSessionProofUnchanged(proof);
  const saved=f.cli('save','1','-w','none','-t','selected');
  expect(saved.status,saved.stderr).toBe(0);
  expect(JSON.parse(saved.stdout)).toMatchObject({source:{id:'second'},sessionCache:'off'});
  f.turn(2,3,'the selected session advanced');
  expect(()=>assertSessionProofUnchanged(proof)).toThrow('Session changed');
  const stale=f.cli('save','1','-w','none','-t','stale');
  expect(stale.status).toBe(1);
  expect(stale.stderr).toContain('Session changed');
  const store=new Store(join(f.root,'store'));
  expect(()=>save(store,{harness:'dsh',session:chosen.session,record:chosen.record,workspace:f.project,
    workspaceMode:'none',ref:'stale'})).toThrow('Session changed');
  expect(store.readRef('stale')).toBeNull();
  f.add(2,6,'turn/start',{turn:3});
  expect((await f.discover()).find(row=>row.id==='second')).toMatchObject({
    previousTurn:true,lastMessage:'the selected session advanced',completedAtMs:205,
  });
});

test('numbered DSH SQLite saves keep the last submitted question on cancellation',()=>{
  const f=fixture();
  f.session(1,'other');f.turn(1,0,'unrelated');
  f.session(2,'active');f.turn(2,0,'retained',1);
  f.add(2,3,'turn/start',{turn:2});
  f.add(2,4,'user/message',{id:'u2',role:'user',source:{kind:'user'},content:[{type:'text',text:'pending'}]});
  for(const state of ['open','aborted']){
    if(state==='aborted')f.add(2,5,'turn/end',{turn:2,reason:{kind:state}});
    const list=f.cli('sessions');
    expect(list.status,list.stderr).toBe(0);
    expect(JSON.parse(list.stdout).sessions[0]).toMatchObject({
      id:'active',status:'ready',...(state==='open'?{previousTurn:true,lastMessage:'retained'}:{unanswered:true,lastMessage:'pending'}),
    });
    const saved=f.cli('save','1','-w','none','-t',state);
    expect(saved.status,saved.stderr).toBe(0);
    expect(JSON.parse(saved.stdout).notes.join(' ')).toContain(state==='open'?'last completed turn':'last submitted question');
    const loaded=f.run('load',state,'dsh','--isolated-state','--into',join(f.root,state));
    expect(loaded.status,loaded.stderr).toBe(0);
    const native=readFileSync(JSON.parse(loaded.stdout).session,'utf8').trim().split('\n').map(line=>JSON.parse(line));
    const turn=['turn/start','user/message','turn/end'];
    expect(native.map(row=>row.type)).toEqual(['session',...turn,...(state==='open'?[]:turn)]);
    if(state==='aborted'){
      expect(native[5].data.content[0].text).toBe('pending');
      expect(native[6].data.reason.kind).toBe('interrupted');
    }
    expect(native[2].data.content[0].text).toBe('retained');
    expect(native[3].data.reason.kind).toBe('completed');
    expect(f.db.prepare('SELECT count(*) AS n FROM events WHERE segment_id=2').get()?.n).toBe(state==='open'?5:6);
  }
});

test('DSH SQLite fork includes the inherited prefix and excludes later parent events',async()=>{
  const f=fixture();
  f.session(1,'parent');f.turn(1,0,'shared');
  f.session(2,'fork',3);
  f.add(2,3,'session/end-seed',{inherited:true});
  f.turn(1,3,'parent only');
  f.turn(2,4,'child only');
  const child=(await f.discover()).find(row=>row.id==='fork')!;
  expect(child).toMatchObject({firstMessage:'shared',lastMessage:'child only'});
  const native=[...sqliteRows(f.database,child.record!)];
  expect(native.slice(1).map(row=>row.seq)).toEqual([0,1,2,3,4,5,6]);
  expect(JSON.stringify(native)).not.toContain('parent only');
  f.db.exec('UPDATE sessions SET inherited_count=2 WHERE head_segment_id=2');
  expect((await f.discover(true)).find(row=>row.id==='fork')?.skipped).toContain('Incomplete');
});

test('DSH SQLite refuses gaps, unreadable events and unknown schemas without falling back to retained JSONL',async()=>{
  const f=fixture();
  f.session(1,'broken');f.turn(1,0,'invalid',255);
  f.session(2,'gap');f.turn(2,0,'missing');
  f.db.exec('DELETE FROM events WHERE segment_id=2 AND seq=1');
  const old=join(f.database,'..','..','--project--','broken');
  mkdirSync(old,{recursive:true});
  writeFileSync(join(old,'session.v4.jsonl'),[
    {type:'session',version:4,id:'broken',cwd:f.project},
    {type:'turn/start',data:{turn:1}},{type:'turn/end',time:1,data:{turn:1,reason:{kind:'completed'}}},
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  expect(await f.discover()).toEqual([]);
  const skipped=await f.discover(true);
  expect(skipped).toHaveLength(2);
  expect(skipped.find(row=>row.id==='broken')?.skipped).toContain('Unreadable');
  expect(skipped.find(row=>row.id==='gap')?.skipped).toContain('gaps');
  f.db.exec('PRAGMA user_version=99');
  expect(await f.discover()).toEqual([]);
  expect((await f.discover(true))[0].skipped).toContain('SQLite');
});

test('DSH SQLite verifies a cold archive before reading it and leaves archived events untouched',async()=>{
  const f=fixture();
  const header=f.session(1,'cold'),events=f.turn(1,0,'archived');
  const archive=randomUUID(),directory=f.database+'.cold',file=join(directory,archive+'.jsonl.zst');
  mkdirSync(directory);
  const bytes=zstdCompressSync(Buffer.from([header,...events].map(row=>JSON.stringify(row)+'\n').join('')));
  writeFileSync(file,bytes);
  f.db.prepare('INSERT INTO cold_segments VALUES(1,?,?,?)').run(archive,createHash('sha256').update(bytes).digest('hex'),bytes.length);
  f.db.exec("UPDATE events SET codec=254,data=x''");
  const [row]=await f.discover();
  expect(row.firstMessage).toBe('archived');
  expect(f.db.prepare('SELECT count(*) AS n FROM events WHERE codec=254').get()?.n).toBe(3);
  expect(readFileSync(file).equals(bytes)).toBe(true);
  bytes[0]^=1;
  writeFileSync(file,bytes);
  expect((await f.discover(true))[0].skipped).toContain('Damaged DSH cold archive');
});

test('DSH SQLite accepts a pending route and rejects conflicting markers even after selection',async()=>{
  const f=fixture(),id='routed';
  f.session(1,id);f.turn(1,0,'here');
  const [pending]=await f.discover();
  const marker=join(f.database,'..',createHash('sha256').update(id).digest('hex')+'.json');
  writeFileSync(marker,JSON.stringify({id,database:f.database}));
  assertSessionUnchanged(pending);
  for(const value of [JSON.stringify({id,database:f.database+'.moved'}),JSON.stringify({id:'other',database:f.database}),'broken']){
    writeFileSync(marker,value);
    expect(()=>assertSessionUnchanged(pending)).toThrow('Session changed');
    expect(await f.discover()).toEqual([]);
    expect((await f.discover(true))[0]?.skipped).toContain('routing record');
  }
});
