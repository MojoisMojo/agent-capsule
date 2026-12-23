import {expect,test} from 'bun:test';
import {mkdirSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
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

test('T3 reads a closed WAL database without creating sidecars and refuses recovery',()=>{
  const f=t3Fixture();
  try{
    f.add();
    f.db.close();
    const files=()=>readdirSync(f.directory).sort();
    const before=files();
    expect(before).toEqual(['statev2.sqlite']);
    expect(listT3(f.session).map(r=>r.id)).toEqual(['thread-a']);
    expect(readThread(f.session,'thread-a').messages).toHaveLength(2);
    expect(files()).toEqual(before);
    for(const suffix of ['-journal','-wal']){
      writeFileSync(f.session+suffix,'');
      expect(()=>listT3(f.session)).toThrow('recovery');
      rmSync(f.session+suffix);
    }
  }finally{rmSync(f.root,{recursive:true,force:true});}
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
      ["UPDATE "+projection+"provider_threads SET status='active'",'active provider'],
      ["UPDATE "+projection+"provider_threads SET payload_json='{\"pendingBackgroundTasks\":[{}]}'",'active provider'],
      ["UPDATE "+projection+"messages SET payload_json='{\"text\":\"ok\",\"attachments\":[{\"id\":\"../invalid\"}]}'",'attachment'],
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
      if(reason==='active provider')f.db.exec("UPDATE "+projection+"provider_threads SET status='idle',payload_json='{}'");
      if(reason==='attachment')f.db.exec("UPDATE "+projection+"messages SET payload_json='{\"text\":\"ok\"}'");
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

test('T3 honors inherited membership, rollback, activity positions and project deletion',()=>{
  const f=t3Fixture();
  try{
    f.add();
    f.db.exec(`
      INSERT INTO ${projection}runs VALUES('thread-a','rolled',2,'rolled_back',NULL,'codex',NULL,'{}');
      INSERT INTO ${projection}messages VALUES('thread-a','old','rolled','user',0,'before','{"text":"undone"}');
      INSERT INTO ${projection}messages VALUES('thread-a','notice',NULL,'user',0,'before','{"text":"hidden","notification":{}}');
      INSERT INTO ${projection}turn_items VALUES('thread-a','edit','thread-a-run',10,'file_change','completed','{}');
      INSERT INTO ${projection}turn_items VALUES('thread-a','search','thread-a-run',1,'file_search','completed','{}');
      INSERT INTO orchestration_v2_turn_item_positions VALUES('thread-a','search',15);
      ALTER TABLE ${projection}threads ADD COLUMN fork_run_ids_json TEXT;`);
    const row=readThread(f.session,'thread-a');
    expect(row.messages.map(m=>m.text)).toEqual(['A question','An answer']);
    expect(row.activities.map(a=>a.type)).toEqual(['file_change','file_search']);
    f.db.exec("UPDATE "+projection+"threads SET fork_run_ids_json='[\"other\"]'");
    expect(()=>readThread(f.session,'thread-a')).toThrow('inherited');
    f.db.exec("UPDATE projection_projects SET deleted_at='deleted'");
    expect(listT3(f.session)).toEqual([]);
  }finally{f.close();}
});

test('T3 recognizes checkouts nested below the resolved task folder path',()=>{
  const f=t3Fixture();
  try{
    f.add();
    f.db.prepare('INSERT INTO task_folders VALUES(?,?,?)').run('alias',f.root,'[{},{}]');
    expect(readThread(f.session,'thread-a').historyOnly).toBe(true);
  }finally{f.close();}
});

test('T3 rejects changed column types and malformed workspace headers',()=>{
  const f=t3Fixture();
  try{
    f.add('bad',{worktreePath:42});
    expect(()=>listT3(f.session)).toThrow('thread headers');
    f.add('good');
    expect(listT3(f.session).map(r=>r.id)).toEqual(['good']);
    f.db.exec('ALTER TABLE '+projection+'messages DROP COLUMN streaming; ALTER TABLE '+projection+'messages ADD COLUMN streaming BLOB');
    expect(()=>listT3(f.session)).toThrow('unsupported column type');
  }finally{f.close();}
});
