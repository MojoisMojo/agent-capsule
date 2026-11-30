import {expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifyAntigravityCaller} from '../src/harnesses/antigravity/index-db.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {writeAntigravityFixture} from './antigravity-fixture.ts';

test('the caller accepts both native ID layouts and rejects nested or unbound CLI trajectories',()=>{
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'agy-id-'));
  try{
    const {id}=writeAntigravityFixture(root,root,[]),tid=randomUUID();
    expect(verifyAntigravityCaller(root,id,id).workspace).toBe(root);
    expect(()=>verifyAntigravityCaller(root,id,tid)).toThrow('root Antigravity');
    const index=new DatabaseSync(join(root,'conversation_summaries.db'));
    try{
      index.exec("ALTER TABLE conversation_summaries ADD COLUMN parent_conversation_id TEXT DEFAULT ''; "+
        'ALTER TABLE conversation_summaries ADD COLUMN nesting_depth INTEGER DEFAULT 0');
      mkdirSync(join(root,'conversations'));
      const db=new DatabaseSync(join(root,'conversations',id+'.db'));
      try{
        db.exec('CREATE TABLE trajectory_meta(trajectory_id TEXT PRIMARY KEY,cascade_id TEXT,trajectory_type INTEGER)');
        db.prepare('INSERT INTO trajectory_meta VALUES(?,?,4)').run(tid,id);
        expect(verifyAntigravityCaller(root,id,tid).workspace).toBe(root);
        expect(()=>verifyAntigravityCaller(root,id,randomUUID())).toThrow('root Antigravity');
        db.exec('UPDATE trajectory_meta SET trajectory_type=9');
        expect(()=>verifyAntigravityCaller(root,id,tid)).toThrow('root Antigravity');
        db.exec('UPDATE trajectory_meta SET trajectory_type=4');
        db.prepare('INSERT INTO trajectory_meta VALUES(?,?,4)').run(randomUUID(),id);
        expect(()=>verifyAntigravityCaller(root,id,tid)).toThrow('root Antigravity');
        db.prepare('DELETE FROM trajectory_meta WHERE trajectory_id!=?').run(tid);
      }finally{db.close();}
      index.exec('UPDATE conversation_summaries SET nesting_depth=1');
      for(const t of [id,tid,undefined])expect(()=>verifyAntigravityCaller(root,id,t)).toThrow('root Antigravity');
      index.prepare('UPDATE conversation_summaries SET nesting_depth=0,parent_conversation_id=?').run(randomUUID());
      expect(()=>verifyAntigravityCaller(root,id,tid)).toThrow('root Antigravity');
      index.exec("UPDATE conversation_summaries SET parent_conversation_id=''");
      const file=join(root,'conversations',id+'.db');
      rmSync(file);
      symlinkSync(join(root,'conversation_summaries.db'),file);
      expect(()=>verifyAntigravityCaller(root,id,tid)).toThrow('regular local files');
    }finally{index.close();}
  }finally{rmSync(root,{recursive:true,force:true});}
});
