import {mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {snapshot} from '../src/harnesses/t3code/adapter.ts';
import {DatabaseSync} from '../src/sqlite.ts';

export const projection='orchestration_v2_projection_';
export function t3Fixture(root=realpathSync(mkdtempSync(join(tmpdir(),'capsule-t3-'))),cwd=join(root,'project')){
  const home=join(root,'profile'),directory=join(home,'userdata');
  mkdirSync(cwd,{recursive:true});mkdirSync(directory,{recursive:true});
  const session=join(directory,'statev2.sqlite'),db=new DatabaseSync(session);
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE projection_projects(project_id TEXT PRIMARY KEY,workspace_root TEXT,deleted_at TEXT);
    CREATE TABLE orchestration_v2_projection_metadata(projection_name TEXT,schema_version INTEGER);
    INSERT INTO orchestration_v2_projection_metadata VALUES('thread-projections',2);
    CREATE TABLE orchestration_v2_projection_threads(thread_id TEXT PRIMARY KEY,project_id TEXT,title TEXT,active_provider_thread_id TEXT,provider_instance_id TEXT,updated_at TEXT,deleted_at TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runs(thread_id TEXT,run_id TEXT,ordinal INTEGER,status TEXT,provider_thread_id TEXT,provider_instance_id TEXT,completed_at TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_provider_threads(thread_id TEXT,provider_thread_id TEXT,owner_node_id TEXT,status TEXT,driver TEXT,provider_instance_id TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_provider_turns(thread_id TEXT,provider_thread_id TEXT,status TEXT,completed_at TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages(thread_id TEXT,message_id TEXT,run_id TEXT,role TEXT,streaming INTEGER,created_at TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_turn_items(thread_id TEXT,turn_item_id TEXT,run_id TEXT,ordinal INTEGER,type TEXT,status TEXT,payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runtime_requests(thread_id TEXT,status TEXT);
    CREATE TABLE task_folders(root TEXT,real_root TEXT,repositories_json TEXT);
    CREATE TABLE orchestration_v2_turn_item_positions(thread_id TEXT,turn_item_id TEXT,ordinal INTEGER);`);
  db.prepare('INSERT INTO projection_projects VALUES(?,?,NULL)').run('demo',cwd);
  const at='2026-01-01T00:00:00.000Z';
  function add(id='thread-a',info:object={},texts=['A question','An answer']){
    const provider=id+'-provider',run=id+'-run';
    db.prepare('INSERT INTO '+projection+'threads VALUES(?,?,?,?,?,?,NULL,?)')
      .run(id,'demo','Demo',provider,'codex',at,JSON.stringify({worktreePath:null,...info}));
    db.prepare('INSERT INTO '+projection+'runs VALUES(?,?,1,?,?,?,?,?)').run(id,run,'completed',provider,'codex',at,'{}');
    db.prepare('INSERT INTO '+projection+'provider_threads VALUES(?,?,NULL,?,?,?,?)').run(id,provider,'idle','codex','codex','{}');
    db.prepare('INSERT INTO '+projection+'provider_turns VALUES(?,?,?,?,?)').run(id,provider,'completed',at,'{}');
    for(const [i,text] of texts.entries()){
      db.prepare('INSERT INTO '+projection+'messages VALUES(?,?,?,?,0,?,?)')
        .run(id,id+'-m'+i,run,i%2?'assistant':'user',new Date(Date.parse(at)+i).toISOString(),JSON.stringify({text,attachments:[]}));
    }
  }
  const env={HOME:root,T3CODE_HOME:home,CAPSULE_HOME:join(root,'capsule')};
  return {root,cwd,session,home,directory,db,env,add,close(){db.close();rmSync(root,{recursive:true,force:true});}};
}

// For cross-harness matrices that start from a concrete source on disk.
export function t3Input(root:string,cwd:string,texts?:string[]){
  const f=t3Fixture(root,cwd);
  try{f.add('thread-a',{},texts);}finally{f.db.close();}
  const {id,revision}=snapshot(f.session,'thread-a');
  return {session:f.session,record:{harness:'t3code' as const,id,revision}};
}
