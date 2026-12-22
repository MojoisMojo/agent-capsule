import {expect,test} from 'bun:test';
import {mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {listT3,readThread} from '../src/harnesses/t3code/database.ts';
import {t3Fixture,projection} from './t3code-fixture.ts';

test('T3 projection is a read-only WAL snapshot with thread-local revisions',()=>{
  const f=t3Fixture();
  try{
    f.add();
    const bytes=()=>[f.session,f.session+'-wal'].map(path=>readFileSync(path));
    const before=bytes();
    const row=readThread(f.session,'thread-a');
    expect(row.messages.map(m=>m.text)).toEqual(['A question','An answer']);
    expect(listT3(f.session).map(r=>r.cwd)).toEqual([f.cwd]);
    expect(bytes()).toEqual(before);
    f.add('thread-b');
    expect(readThread(f.session,'thread-a').revision).toBe(row.revision);
    f.db.exec("BEGIN; UPDATE "+projection+"messages SET streaming=1 WHERE thread_id='thread-a'");
    expect(readThread(f.session,'thread-a').revision).toBe(row.revision);
    f.db.exec('COMMIT');
    expect(()=>readThread(f.session,'thread-a')).toThrow('streaming');
  }finally{f.close();}
});

test('T3 gates unfinished, deleted, malformed and inherited threads',()=>{
  const f=t3Fixture();
  try{
    f.add();
    for(const status of ['preparing','queued','starting','running','waiting','unknown']){
      f.db.prepare('UPDATE '+projection+'runs SET status=?').run(status);
      expect(()=>readThread(f.session,'thread-a')).toThrow('unfinished run');
    }
    f.db.exec("UPDATE "+projection+"runs SET status='completed'");
    for(const [change,reason] of [
      ['UPDATE '+projection+'provider_turns SET completed_at=NULL','provider turn'],
      ["INSERT INTO "+projection+"runtime_requests VALUES('thread-a','pending')",'pending'],
      ["UPDATE "+projection+"messages SET payload_json='{'",'malformed'],
      ["UPDATE "+projection+"threads SET payload_json='{\"forkedFrom\":{}}'",'inherited'],
      ['UPDATE '+projection+'metadata SET schema_version=99','version'],
      ['ALTER TABLE '+projection+'messages DROP COLUMN streaming','missing'],
      ['DROP TABLE '+projection+'messages; CREATE VIEW '+projection+'messages AS SELECT 1 AS message_id','expected table'],
    ]){
      f.db.exec('BEGIN; '+change+'; COMMIT');
      expect(()=>readThread(f.session,'thread-a')).toThrow(reason);
      if(reason==='provider turn')f.db.exec("UPDATE "+projection+"provider_turns SET completed_at='done'");
      if(reason==='pending')f.db.exec('DELETE FROM '+projection+'runtime_requests');
      if(reason==='malformed')f.db.exec("UPDATE "+projection+"messages SET payload_json='{\"text\":\"ok\"}'");
      if(reason==='inherited')f.db.exec("UPDATE "+projection+"threads SET payload_json='{}'");
      if(reason==='version')f.db.exec('UPDATE '+projection+'metadata SET schema_version=2');
    }
  }finally{f.close();}
});

test('T3 uses checkout cwd and treats task folders as history-only',()=>{
  const f=t3Fixture();
  try{
    const worktreePath=join(f.root,'checkout');mkdirSync(worktreePath);
    f.add('branch',{worktreePath});
    expect(readThread(f.session,'branch').cwd).toBe(worktreePath);
    f.db.prepare('INSERT INTO task_folders VALUES(?,?,?)').run(worktreePath,worktreePath,'[{},{}]');
    expect(readThread(f.session,'branch').historyOnly).toBe(true);
    f.db.exec("UPDATE "+projection+"threads SET deleted_at='deleted'");
    expect(listT3(f.session)).toEqual([]);
    expect(()=>readThread(f.session,'branch')).toThrow('changed');
  }finally{f.close();}
});
