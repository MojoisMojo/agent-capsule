import {createHash} from 'node:crypto';
import {lstatSync} from 'node:fs';
import {dirname,join,isAbsolute,resolve} from 'node:path';
import {openReadOnlyDatabase,type DatabaseSync} from '../../sqlite.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';
import {activityKinds,activityStatuses} from './format.ts';
import {SessionChangedError} from '../../session-io.ts';

export const databasePath=(home:string)=>join(home,'userdata','statev2.sqlite');
const prefix='orchestration_v2_projection_';
const required={
  projection_projects:'project_id workspace_root deleted_at',
  [prefix+'threads']:'thread_id project_id title active_provider_thread_id provider_instance_id updated_at deleted_at payload_json',
  [prefix+'runs']:'thread_id run_id ordinal status provider_thread_id provider_instance_id completed_at payload_json',
  [prefix+'provider_threads']:'thread_id provider_thread_id owner_node_id status driver provider_instance_id payload_json',
  [prefix+'provider_turns']:'thread_id provider_thread_id status completed_at payload_json',
  [prefix+'messages']:'thread_id message_id run_id role streaming created_at payload_json',
  [prefix+'turn_items']:'thread_id turn_item_id run_id ordinal type status payload_json',
};
const optional={
  [prefix+'metadata']:'projection_name schema_version',
  [prefix+'runtime_requests']:'thread_id status',
  orchestration_v2_turn_item_positions:'thread_id turn_item_id ordinal',
  task_folders:'root real_root repositories_json',
};
type Row=Record<string,unknown>;
function invalid(reason:string):never {throw new Error('T3 Code: '+reason);}
function checkSchema(db:DatabaseSync){
  const tables=new Map<string,Map<unknown,unknown>>();
  const integerColumns=new Set(['ordinal','streaming','schema_version']);
  for(const [name,fields] of Object.entries({...required,...optional})){
    const row=db.prepare('SELECT type,sql FROM sqlite_schema WHERE name=?').get(name);
    if(!row && Object.hasOwn(optional,name))continue;
    if(row?.type!=='table'||!/^CREATE TABLE\b/i.test(String(row.sql)))
      invalid('unsupported projection schema, expected table '+name);
    // Only compile names from the constant schema above. Reject generated columns.
    const columns=new Map(db.prepare('PRAGMA table_info('+name+')').all().map(col=>[col.name,col.type]));
    for(const field of fields.split(' ')){
      if(!columns.has(field))invalid('unsupported projection schema, missing '+name+'.'+field);
      const expected=integerColumns.has(field)?'INTEGER':'TEXT';
      if(String(columns.get(field)).toUpperCase()!==expected)invalid('unsupported column type for '+name+'.'+field);
    }
    tables.set(name,columns);
  }
  if(tables.has(prefix+'metadata')){
    const meta=db.prepare("SELECT schema_version FROM orchestration_v2_projection_metadata WHERE projection_name='thread-projections'").get();
    if(meta?.schema_version!==2)invalid('unsupported thread-projections version (expected 2)');
  }
  return tables;
}

function read<T>(path:string,fn:(db:DatabaseSync,tables:ReturnType<typeof checkSchema>)=>T):T {
  if(!lstatSync(dirname(path)).isDirectory()||!lstatSync(path).isFile())invalid('invalid database path');
  const db=openReadOnlyDatabase(path);
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250; BEGIN');
    return fn(db,checkSchema(db));
  }finally{db.close();} // Closing the read transaction also releases the WAL snapshot.
}

export function probeT3(path:string){
  try{read(path,()=>{});return {schema:'compatible'};}
  catch(error){return {schema:'unavailable',reason:error instanceof Error?error.message:'T3 Code database unavailable'};}
}

function object(value:unknown):value is Row{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function parse(value:unknown):unknown {
  if(typeof value==='string')try{return JSON.parse(value);}catch{/* do not print source text */}
  invalid('malformed projection JSON');
}
function payload(row:Row){
  const value=parse(row.payload_json);
  if(!object(value))invalid('expected a JSON object');
  return value;
}
function field(value:unknown){
  if(typeof value!=='string'||!value.trim()||value.includes('\0'))invalid('invalid projection string');
  return value;
}
const threadSQL=`SELECT t.thread_id,t.project_id,t.title,t.updated_at,t.active_provider_thread_id,t.provider_instance_id,t.payload_json,p.workspace_root
 FROM orchestration_v2_projection_threads t JOIN projection_projects p ON t.project_id=p.project_id
 WHERE t.deleted_at IS NULL AND p.deleted_at IS NULL`;

export function listT3(path:string){
  if(!lstatSync(path,{throwIfNoEntry:false}))return [];
  return read(path,db=>{
    const rows:{id:string;modified:number;cwd:string}[]=[];
    let malformed=false;
    for(const row of db.prepare(threadSQL).iterate()){
      try{
        const data=payload(row);
        const cwd=field(data.worktreePath??row.workspace_root);
        const modified=Date.parse(field(row.updated_at));
        if(!isAbsolute(cwd)||!Number.isFinite(modified))invalid('invalid thread header');
        rows.push({id:field(row.thread_id),modified,cwd});
      }catch{malformed=true;} // A bad header cannot be attributed to a project.
    }
    if(malformed&&!rows.length)invalid('no readable thread headers, check projection JSON and workspace paths');
    return rows;
  });
}

export interface Attachment {id:string;name:string;type:'file'|'image';mimeType:string;sizeBytes:number}
function media(item:unknown):Attachment {
  if(!object(item)||typeof item.id!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(item.id)||
    item.type!=='file'&&item.type!=='image'||typeof item.sizeBytes!=='number'||
    !Number.isSafeInteger(item.sizeBytes)||item.sizeBytes<0)invalid('invalid message attachment');
  return {id:item.id,name:field(item.name),mimeType:field(item.mimeType),type:item.type,sizeBytes:item.sizeBytes};
}
export interface Message {role:'user'|'assistant';text:string;attachments:Attachment[]}
export interface Activity {type:string;status:string;ordinal:number}
export interface NativeBinding {driver:string;harness:'claude'|'codex';id:string;instance:string}
const terminal=new Set(['completed','failed','cancelled','interrupted']);
function binding(thread:Row,data:Row,providers:Row[],runs:Row[],turns:Row[]):NativeBinding|undefined {
  if(providers.length!==1||data.handoff||data.delegatedFrom||data.historyOrigin&&data.historyOrigin!=='native')return;
  const provider=providers[0],pt=payload(provider),ref=pt.nativeThreadRef;
  const driver=provider.driver,instance=provider.provider_instance_id;
  if(typeof instance!=='string'||!instance.trim()||thread.provider_instance_id!==instance||
     data.activeProviderThreadId!==undefined&&data.activeProviderThreadId!==provider.provider_thread_id||
     pt.id!==undefined&&pt.id!==provider.provider_thread_id||pt.appThreadId!==undefined&&pt.appThreadId!==thread.thread_id||
     pt.driver!==undefined&&pt.driver!==driver||pt.ownerNodeId!=null)return;
  if(provider.owner_node_id!==null||provider.provider_thread_id!==thread.active_provider_thread_id||
     driver!=='claudeAgent'&&driver!=='claude'&&driver!=='codex'||
     !object(ref)||ref.strength!=='strong'||ref.driver!==driver||typeof ref.nativeId!=='string'||!ref.nativeId||
     pt.forkedFrom||pt.handoffIds!==undefined&&(!Array.isArray(pt.handoffIds)||pt.handoffIds.length)||
     pt.providerInstanceId!==undefined&&pt.providerInstanceId!==provider.provider_instance_id||
     data.providerInstanceId!==undefined&&data.providerInstanceId!==provider.provider_instance_id||
     runs.some(r=>r.provider_thread_id!==provider.provider_thread_id||r.provider_instance_id!==instance||r.status!=='completed'))return;
  for(const row of turns){
    const turn=payload(row),native=turn.nativeThreadRef;
    if(row.provider_thread_id!==provider.provider_thread_id||turn.promptDropped||
      turn.providerThreadId!==undefined&&turn.providerThreadId!==provider.provider_thread_id||
      native!==undefined&&(!object(native)||native.nativeId!==ref.nativeId||native.driver!==driver||native.strength!=='strong'))return;
  }
  return {driver,harness:driver==='codex'?'codex':'claude',id:ref.nativeId,instance};
}

// T3 also associates a checkout inside a task folder with its containing
// folder. Follow the same lookup for both the lexical and resolved path.
function taskFolder(db:DatabaseSync,cwd:string){
  const query=db.prepare('SELECT root,real_root,repositories_json FROM task_folders WHERE root=? OR real_root=?');
  const paths=new Set([resolve(cwd),canonicalDirectory(cwd)]);
  for(const start of paths){
    if(!start)continue;
    for(let path=start; ;path=dirname(path)){
      const folder=query.get(path,path);
      if(folder)return folder;
      if(path===dirname(path))break;
    }
  }
}

// Read one logical thread. No global DB mtime or event sequence is part of its
// revision: unrelated WAL commits must not invalidate a numbered selection.
export function readThread(path:string,id:string){
  return read(path,(db,tables)=>{
    const thread=db.prepare(threadSQL+' AND t.thread_id=?').get(id);
    if(!thread)throw new SessionChangedError();
    const data=payload(thread),cwd=field(data.worktreePath??thread.workspace_root);
    if(!isAbsolute(cwd)||data.id!==undefined&&data.id!==id||data.projectId!==undefined&&data.projectId!==thread.project_id)invalid('invalid thread identity or workspace');
    const lineage=data.lineage;
    if(lineage!==undefined&&!object(lineage))invalid('invalid lineage');
    if(data.historyOrigin!==undefined&&!['native','v1_import'].includes(field(data.historyOrigin)))invalid('unknown thread history origin');
    if(data.deletedAt||data.rollbackRequestId)invalid('active rollback or deleted thread');
    if(data.forkedFrom||lineage?.parentThreadId||lineage?.sideChatContextThreadId||lineage?.relationshipToParent||
      lineage?.sideChat||lineage?.workflowStep||lineage?.rootThreadId!==undefined&&lineage.rootThreadId!==id)
      invalid('inherited thread history is not supported');
    if(tables.get(prefix+'threads')?.has('fork_run_ids_json')){
      const membership=db.prepare('SELECT fork_run_ids_json FROM orchestration_v2_projection_threads WHERE thread_id=?').get(id);
      if(membership?.fork_run_ids_json!=null){
        const inherited=parse(membership.fork_run_ids_json);
        if(!Array.isArray(inherited)||inherited.length)invalid('inherited thread history is not supported');
      }
    }
    const digest=createHash('sha256');
    const add=(row:Row)=>digest.update(JSON.stringify(row)).update('\n');
    add(thread);
    let budget=32*1024*1024-Buffer.byteLength(String(thread.payload_json)),count=0;
    function* select(table:string,columns:string,order='rowid'){
      const sql='SELECT '+columns+' FROM '+prefix+table+' WHERE thread_id=? ORDER BY '+order;
      for(const row of db.prepare(sql).iterate(id)){
        budget-=Buffer.byteLength(String(row.payload_json??''));
        if(++count>100000||budget<0)invalid('projection exceeds capture limit');
        add(row);
        yield row;
      }
    }
    const runs=[...select('runs','run_id,ordinal,status,completed_at,provider_thread_id,provider_instance_id,payload_json','ordinal')];
    const statuses=new Map<string,string>();
    for(const run of runs){
      const status=field(run.status),r=payload(run);
      if(r.status!==undefined&&r.status!==status||r.threadId!==undefined&&r.threadId!==id||
         r.id!==undefined&&r.id!==run.run_id||r.providerInstanceId!==undefined&&r.providerInstanceId!==run.provider_instance_id||
         r.providerThreadId!==undefined&&r.providerThreadId!==run.provider_thread_id)invalid('inconsistent run payload');
      if(status!=='rolled_back'&&(!terminal.has(status)||typeof run.completed_at!=='string'||!run.completed_at||r.completedAt===null))invalid('active or unfinished run');
      statuses.set(field(run.run_id),status);
    }
    if(!runs.some(r=>terminal.has(String(r.status))))invalid('no completed run');
    const providers=[...select('provider_threads','provider_thread_id,owner_node_id,status,driver,provider_instance_id,payload_json','provider_thread_id')];
    for(const row of providers){
      const pt=payload(row);
      if(!['not_loaded','idle','archived','closed','error'].includes(field(row.status))||
        pt.status!==undefined&&pt.status!==row.status||
        pt.pendingBackgroundTasks!==undefined&&(!Array.isArray(pt.pendingBackgroundTasks)||pt.pendingBackgroundTasks.length))
        invalid('active provider thread');
    }
    const turns=[...select('provider_turns','provider_thread_id,status,completed_at,payload_json')];
    for(const row of turns){
      const turn=payload(row);
      if(!terminal.has(field(row.status))||typeof row.completed_at!=='string'||!row.completed_at||turn.completedAt===null||
         turn.status!==undefined&&turn.status!==row.status)
        invalid('unfinished provider turn');
    }
    if(tables.has(prefix+'runtime_requests'))for(const row of select('runtime_requests','status'))
      if(!['resolved','expired','cancelled'].includes(field(row.status)))invalid('pending runtime request');

    const messages:Message[]=[];
    const rolledBack=(row:Row)=>{
      if(row.run_id===null)return false;
      const status=statuses.get(field(row.run_id));
      if(!status)invalid('message or activity references missing run');
      return status==='rolled_back';
    };
    for(const row of select('messages','message_id,run_id,role,streaming,created_at,payload_json','created_at,message_id')){
      const m=payload(row);
      field(row.message_id);field(row.created_at);
      if(row.streaming!==0||m.streaming!==undefined&&m.streaming!==false)invalid('streaming message');
      if(rolledBack(row)||row.role==='system'||m.notification||m.delegatedCompletion||m.idleCompaction||m.workflowScript||m.hidden)continue;
      if(row.role!=='user'&&row.role!=='assistant'||typeof m.text!=='string'||m.role!==undefined&&m.role!==row.role||
        m.threadId!==undefined&&m.threadId!==id||m.id!==undefined&&m.id!==row.message_id||
        m.runId!==undefined&&m.runId!==row.run_id||
        m.attachments!==undefined&&!Array.isArray(m.attachments))invalid('invalid message payload');
      const attachments=(m.attachments??[]).map(media);
      if(m.text.trim()||attachments.length)messages.push({role:row.role,text:m.text,attachments});
    }
    if(messages[0]?.role!=='user'||messages.at(-1)?.role!=='assistant')invalid('no complete user/assistant history');
    const activities:Activity[]=[];
    const pos=tables.has('orchestration_v2_turn_item_positions')?
      'coalesce((SELECT p.ordinal FROM orchestration_v2_turn_item_positions p WHERE p.thread_id=orchestration_v2_projection_turn_items.thread_id AND p.turn_item_id=orchestration_v2_projection_turn_items.turn_item_id),ordinal)':'ordinal';
    for(const row of select('turn_items','turn_item_id,run_id,type,status,payload_json,'+pos+' AS position','position,turn_item_id')){
      const item=payload(row);
      if(rolledBack(row))continue;
      if(item.type!==undefined&&item.type!==row.type||item.status!==undefined&&item.status!==row.status||
        item.threadId!==undefined&&item.threadId!==id||item.id!==undefined&&item.id!==row.turn_item_id||
        typeof row.position!=='number'||!Number.isSafeInteger(row.position)||row.position<0)
        invalid('invalid turn item');
      // Never expose hidden reasoning, tool arguments or output as conversation text.
      const type=field(row.type),status=field(row.status);
      if(!activityStatuses.has(status))invalid('active or unknown turn item');
      if(activityKinds.has(type))activities.push({type,status,ordinal:row.position});
    }
    let historyOnly=false;
    if(tables.has('task_folders')){
      const folder=taskFolder(db,cwd);
      if(folder){
        const repositories=parse(folder.repositories_json);
        if(!Array.isArray(repositories)||!repositories.every(object))invalid('invalid task folder');
        historyOnly=true;
        add(folder);
      }
    }
    const native=historyOnly?undefined:binding(thread,data,providers,runs,turns);
    return {id,title:field(thread.title),cwd,modified:Date.parse(field(thread.updated_at)),historyOnly,native,
      imported:data.historyOrigin==='v1_import'||!!data.handoff,messages,activities,revision:digest.digest('hex')};
  });
}
export type Thread=ReturnType<typeof readThread>;
