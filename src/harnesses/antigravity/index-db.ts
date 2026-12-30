// The host owns the live SQLite database and its WAL. Open a stable private
// snapshot so SQLite's recovery or shared-memory setup cannot write there.
import {constants,copyFileSync,existsSync,lstatSync,mkdtempSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from '../../sqlite.ts';
import {stamp} from '../../session-io.ts';

export const conversationIdPattern = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32})$/i;

interface Summary {
  workspace: string;
  count: number;
  title?: string;
  status?:unknown;
  not_fully_idle?:unknown;
  killed?:unknown;
  parent_conversation_id?:unknown;
  nesting_depth?:unknown;
}
interface Index {
  root:string;
  signature:string;
  rows:Map<string, Summary | Error>;
  history:Map<string,{title?:string;count?:number;parent?:string;subagent?:boolean}>;
}

function signature(paths:string[]):string{
  return JSON.stringify(paths.map(path=>{
    try{
      if(!lstatSync(path).isFile())throw new Error('Antigravity index files must be regular local files');
      return stamp(path);
    }catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')return null;
      throw error;
    }
  }));
}

function workspaceUri(input:unknown):string{
  // A single explicit local file URI is unambiguous in either representation.
  // Never interpret a project label or remote authority as a local directory.
  if(typeof input!=='string')throw new Error('Unsupported Antigravity workspace URI encoding');
  let value:unknown=input;
  if(input.startsWith('[')){
    try{value=JSON.parse(input);}catch{throw new Error('Invalid Antigravity workspace URI list');}
    if(!Array.isArray(value) || value.length!==1)throw new Error('Antigravity session needs one indexed workspace');
    value=value[0];
  }
  if(typeof value!=='string' || !value.startsWith('file://'))
    throw new Error('Antigravity index does not identify a local workspace');
  const url=new URL(value);
  if(url.host && url.host!=='localhost' || url.search || url.hash)throw new Error('Antigravity workspace is not a local file URI');
  return fileURLToPath(url);
}

// Older summary schemas lack these columns. When the host does publish them,
// both an ordinary capture and an active caller must respect its lifecycle.
export function assertAntigravityCaptureState(summary:Summary,activePrefix:boolean){
  if(summary.killed!==undefined && summary.killed!==0)
    throw new Error('Antigravity reports a killed session or an unknown termination flag');
  if(summary.not_fully_idle!==undefined && summary.not_fully_idle!==0 &&
    !(activePrefix && summary.not_fully_idle===1))
    throw new Error('Antigravity is not fully idle; finish the session before capturing it');
  if(summary.status!==undefined && summary.status!=='CASCADE_RUN_STATUS_IDLE' &&
    !(activePrefix && (summary.status==='CASCADE_RUN_STATUS_BUSY' || summary.status==='CASCADE_RUN_STATUS_RUNNING')))
    throw new Error('Antigravity has an unfinished or unrecognized run status');
}

// SQLite may create shared-memory sidecars when opening a live WAL. Give it
// private, generation-checked copies of the main file and committed WAL.
function openSnapshot(path:string){
  const files=[path,path+'-wal'],before=signature(files);
  const stage=mkdtempSync(join(tmpdir(),'capsule-agy-db-')),copy=join(stage,'snapshot.db');
  let handle:InstanceType<typeof DatabaseSync>|undefined;
  const close=()=>{try{handle?.close();}finally{rmSync(stage,{recursive:true,force:true});}};
  const verify=()=>{
    if(signature(files)!==before)throw new Error('Antigravity database changed during capture, retry after flush');
  };
  try{
    copyFileSync(path,copy,constants.COPYFILE_FICLONE);
    if(existsSync(files[1]))copyFileSync(files[1],copy+'-wal',constants.COPYFILE_FICLONE);
    verify();
    const db=new DatabaseSync(copy);
    handle=db;
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    return {db,verify,close,files:files.filter(existsSync).map(path=>({path,stamp:stamp(path)}))};
  }catch(error){close();throw error;}
}

function withSnapshot<T>(path:string,read:(db:InstanceType<typeof DatabaseSync>)=>T):T{
  const snapshot=openSnapshot(path);
  try{return read(snapshot.db);}finally{snapshot.close();}
}

export function openAntigravityTrajectory(root:string,id:string){
  const dir=join(realpathSync(root),'conversations');
  if(!conversationIdPattern.test(id)||!lstatSync(dir).isDirectory())throw new Error('Invalid Antigravity trajectory path');
  const snapshot=openSnapshot(join(dir,id+'.db'));
  try{
    const rows=snapshot.db.prepare('SELECT cascade_id,trajectory_type FROM trajectory_meta LIMIT 2').all();
    if(rows.length!==1 || rows[0].cascade_id!==id || rows[0].trajectory_type!==4)
      throw new Error('Antigravity trajectory does not match the conversation');
    return snapshot;
  }catch(error){snapshot.close();throw error;}
}

let last:Index|undefined;
function summaryIndex(root:string):Index{
  root=realpathSync(root);
  const dbPath=join(root,'conversation_summaries.db'),files=[dbPath,dbPath+'-wal'];
  const before=signature(files);
  if(!last || last.root!==root || before!==last.signature){
    const history:Index['history']=new Map();
    const rows=withSnapshot(dbPath,db=>{
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_summaries'").get())
        throw new Error('Missing Antigravity conversation index table');
      const rows=new Map<string, Summary|Error>();
      const columns=new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(r=>r.name));
      const hasTitle=columns.has('title');
      const lifecycle=['status','not_fully_idle','killed','parent_conversation_id','nesting_depth'].filter(name=>columns.has(name));
      for(const record of db.prepare(`SELECT conversation_id, step_count,
        CASE WHEN typeof(workspace_uris)='text' AND length(workspace_uris)<=65536 THEN workspace_uris END AS uris
        ${hasTitle?", CASE WHEN typeof(title)='text' AND length(title)<=4096 THEN title END AS title":''}
        ${lifecycle.map(name=>', '+name).join('')}
        FROM conversation_summaries`).iterate()){
        const id=record.conversation_id;
        if(typeof id!=='string'||!conversationIdPattern.test(id))continue;
        try{
          if(!Number.isSafeInteger(record.step_count)||Number(record.step_count)<0)
            throw new Error('Invalid Antigravity index step count');
          // A chat can legitimately have no workspace. Capture still
          // requires a verified workspace. History only needs the count.
          const title=typeof record.title==='string'?record.title.replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu,' ').trim():'';
          if(record.uris==='' || record.uris==='[]' || record.uris===null)
            history.set(id,{title,count:Number(record.step_count),subagent:!!record.parent_conversation_id || Number(record.nesting_depth)>0});
          rows.set(id,{workspace:workspaceUri(record.uris),count:Number(record.step_count),
            ...(title?{title}:{}),
            status:record.status,not_fully_idle:record.not_fully_idle,killed:record.killed,
            parent_conversation_id:record.parent_conversation_id,nesting_depth:record.nesting_depth});
        }catch(error){rows.set(id,error as Error);}
      }
      if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_parents'").get()){
        try{
          for(const row of db.prepare('SELECT conversation_id,parent_id FROM conversation_parents').iterate()){
            const id=row.conversation_id,parent=row.parent_id;
            if(typeof id==='string' && typeof parent==='string' && conversationIdPattern.test(id) &&
                id!==parent && !rows.has(id) && rows.has(parent))history.set(id,{parent});
          }
        }catch{/* An unknown optional link schema must never prevent ordinary capture. */}
      }
      return rows;
    });
    if(signature(files)!==before)throw new Error('Antigravity index changed during capture, retry after flush');
    last={root,signature:before,rows,history};
  }
  return last;
}

export function readHistorySummary(root:string,id:string):{workspace?:string;title?:string;count?:number;parent?:string;subagent?:boolean}{
  const index=summaryIndex(root);
  const linked=index.history.get(id);
  if(linked)return linked;
  const row=index.rows.get(id);
  if(!row || row instanceof Error)throw new Error('Missing Antigravity history metadata');
  return {workspace:row.workspace,title:row.title,count:row.count,subagent:!!row.parent_conversation_id || Number(row.nesting_depth)>0};
}

export function readSummary(root:string,id:string):Summary{
  const row=summaryIndex(root).rows.get(id);
  if(row instanceof Error)throw row;
  if(!row)throw new Error('Antigravity transcript has no corresponding workspace index row');
  return row;
}

export function recheckAntigravitySummary(root:string,id:string,previous:Summary,prefixCount?:number,questionsOnly=false){
  const current=readSummary(root,id);
  assertAntigravityCaptureState(current,questionsOnly||prefixCount!==undefined);
  if(current.workspace!==previous.workspace ||
    (prefixCount===undefined?current.count!==previous.count:current.count<prefixCount))
    throw new Error('Antigravity index changed during capture, retry after flush');
}


// SDK tools share one conversation/trajectory ID. CLI 1.5.20 exports a
// separate native trajectory ID even for an ordinary, unbranched root chat.
export function verifyAntigravityCaller(root:string,id:string,trajectory:string|undefined){
  const summary=readSummary(root,id);
  const nested=()=>new Error('Capture the root Antigravity conversation after its subagent finishes');
  if(summary.nesting_depth!==undefined && summary.nesting_depth!==0 ||
    summary.parent_conversation_id!=null && summary.parent_conversation_id!=='')throw nested();
  if(!trajectory || trajectory===id)return summary;
  if(!conversationIdPattern.test(trajectory) || summary.nesting_depth!==0 ||
    summary.parent_conversation_id===undefined)throw nested();
  const dir=join(realpathSync(root),'conversations');
  if(!lstatSync(dir).isDirectory())throw nested();
  const matched=withSnapshot(join(dir,id+'.db'),db=>{
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='trajectory_meta'").get())return false;
    const rows=db.prepare('SELECT trajectory_id,cascade_id,trajectory_type FROM trajectory_meta LIMIT 2').all();
    return rows.length===1 && rows[0].cascade_id===id && rows[0].trajectory_id===trajectory && rows[0].trajectory_type===4;
  });
  if(!matched)throw nested();
  return summary;
}
