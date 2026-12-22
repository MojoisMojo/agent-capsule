import {expect,test} from 'bun:test';
import {existsSync,readFileSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {snapshot,workerTables} from '../src/harnesses/pi-roam/chord.ts';
import {instances,listMain,readMain} from '../src/harnesses/pi-roam/source.ts';
import {fixture} from './pi-roam-fixture.ts';

test('Chord snapshots see committed WAL content, isolate worker ancestry and leave closed stores untouched',()=>{
  const {server,worker,addSession,project,instance,pis}=fixture();
  const other=addSession('else',false);
  expect([...instances(pis)]).toEqual([instance]);
  expect([...instances(instance)]).toEqual([instance]);
  expect(listMain(instance)).toHaveLength(2);
  expect(existsSync(worker.path+'-wal')).toBe(true);
  const read=()=>readMain(worker.path,true);
  const first=read();
  expect(first.workspace).toBe(project);
  expect(readMain(other.path,true).workspace).toBeUndefined();
  expect(JSON.stringify(first.transcript)).not.toContain('excluded-');
  expect(JSON.stringify(first.transcript)).toContain('inherited');
  expect(first.transcript?.messages).toHaveLength(5);
  snapshot(worker.path,workerTables,({db})=>{
    expect(db.prepare('PRAGMA query_only').get()?.query_only).toBe(1);
    expect(db.prepare('PRAGMA trusted_schema').get()?.trusted_schema).toBe(0);
    expect(()=>db.exec('UPDATE chord_meta SET next_id=999')).toThrow();
  });
  worker.close();server.close();
  const files=[worker.path,server.path];
  const before=files.map(path=>readFileSync(path));
  expect(read().transcript).toEqual(first.transcript);
  for(const [i,path] of files.entries()){
    expect(readFileSync(path)).toEqual(before[i]);
    expect(existsSync(path+'-wal')||existsSync(path+'-shm')).toBe(false);
  }
});

test('workers cannot redirect history-only capture to a symlinked project or another worker',()=>{
  const {project,root,instance,addSession,worker}=fixture();
  const alias=join(root,'alias');
  symlinkSync(project,alias);
  expect(readMain(addSession('link',true,alias).path,true).workspace).toBeUndefined();
  symlinkSync(join(instance,'workers','sample'),join(instance,'workers','redirect'));
  expect(()=>snapshot(worker.path.replace('sample','redirect'),workerTables,()=>{})).toThrow('database path');
});

test('rejects non-idle server flags and mismatched location reports',()=>{
  const {server,worker}=fixture();
  const read=()=>readMain(worker.path,true);
  for(const set of ['busy=1','pending=1','active=1','wakeAt=2','main=2',`run='{"kind":"busy"}'`,'"$v"=2','"run$v"=2']){
    server.db.exec('BEGIN; UPDATE "pi.sessions.store:pi.sessions.agents" SET '+set);
    // Uncommitted server state is invisible.
    expect(read().workspace).toBeDefined();
    server.db.exec('ROLLBACK; UPDATE "pi.sessions.store:pi.sessions.agents" SET '+set);
    expect(read).toThrow();
    server.db.exec('UPDATE "pi.sessions.store:pi.sessions.agents" SET busy=0,pending=0,active=0,wakeAt=0,main=10,run=json_object(\'kind\',\'idle\'),"$v"=1,"run$v"=1');
  }
  server.put('pi.sessions.settings',{agentThing:'thing-sample',session:'sample',conversation:'10',machine:'elsewhere',
    location:{kind:'set',value:{machine:'elsewhere',folder:'remote'}}});
  expect(read).toThrow('stale');
});

for(const change of [
    'UPDATE "pi.harness.durable:tasks" SET status=\'sleeping\'',
    'UPDATE "pi.harness.durable:submissions" SET record=json_set(record,\'$.status\',\'queued\'), status=\'queued\'',
    'UPDATE chord_revisions SET content=json_object(\'run\',1) WHERE document_id=11',
    'UPDATE chord_revisions SET kind=\'delta\'',
    'UPDATE "pi.harness.durable:entries" SET "record$v"=2',
    'DELETE FROM "pi.harness.durable:entry_heads"',
    'DELETE FROM "pi.harness.durable:entries" WHERE id=6',
    'DELETE FROM "pi.harness.durable:record_ids" WHERE id=11',
    'DELETE FROM "pi.harness.durable:record_ids" WHERE id=18',
    'UPDATE "pi.harness.durable:submissions" SET record=json_set(record,\'$.answer\',14)',
    'UPDATE chord_documents SET version=5 WHERE id=11',
    'UPDATE chord_store_schema SET version=5',
    'UPDATE chord_tables SET definition=json_set(definition,\'$.columns.id.type\',\'str\')',
    'ALTER TABLE "pi.harness.durable:tasks" DROP COLUMN "record$v"',
])test('rejects Chord drift or unclosed history after '+change,()=>{
  const {worker}=fixture();
  worker.db.exec(change);
  expect(()=>readMain(worker.path,true)).toThrow();
});
