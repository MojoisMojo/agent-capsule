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
  status?:unknown;
  not_fully_idle?:unknown;
  killed?:unknown;
}
interface Index {
  root:string;
  signature:string;
  rows:Map<string, Summary | Error>;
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
    !(activePrefix && summary.status==='CASCADE_RUN_STATUS_BUSY'))
    throw new Error('Antigravity has an unfinished or unrecognized run status');
}

let last:Index|undefined;
export function readSummary(root:string,id:string):Summary{
  root=realpathSync(root);
  const dbPath=join(root,'conversation_summaries.db'),files=[dbPath,dbPath+'-wal'];
  const before=signature(files);
  if(!last || last.root!==root || before!==last.signature){
    const stage=mkdtempSync(join(tmpdir(),'capsule-agy-index-')),copy=join(stage,'index.db');
    try{
      copyFileSync(dbPath,copy,constants.COPYFILE_FICLONE);
      if(existsSync(files[1]))copyFileSync(files[1],copy+'-wal',constants.COPYFILE_FICLONE);
      if(signature(files)!==before)throw new Error('Antigravity index changed during capture, retry after flush');
      const db=new DatabaseSync(copy);
      try{
        db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
        if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_summaries'").get())
          throw new Error('Missing Antigravity conversation index table');
        const rows=new Map<string, Summary|Error>();
        const columns=new Set(db.prepare('PRAGMA table_info(conversation_summaries)').all().map(r=>r.name));
        const lifecycle=['status','not_fully_idle','killed'].filter(name=>columns.has(name));
        for(const record of db.prepare(`SELECT conversation_id, step_count,
          CASE WHEN typeof(workspace_uris)='text' AND length(workspace_uris)<=65536 THEN workspace_uris END AS uris
          ${lifecycle.map(name=>', '+name).join('')}
          FROM conversation_summaries`).iterate()){
          const id=record.conversation_id;
          if(typeof id!=='string'||!conversationIdPattern.test(id))continue;
          try{
            if(!Number.isSafeInteger(record.step_count)||Number(record.step_count)<0)
              throw new Error('Invalid Antigravity index step count');
            rows.set(id,{workspace:workspaceUri(record.uris),count:Number(record.step_count),
              status:record.status,not_fully_idle:record.not_fully_idle,killed:record.killed});
          }catch(error){rows.set(id,error as Error);}
        }
        last={root,signature:before,rows};
      }finally{db.close();}
    }finally{rmSync(stage,{recursive:true,force:true});}
  }
  const row=last.rows.get(id);
  if(row instanceof Error)throw row;
  if(!row)throw new Error('Antigravity transcript has no corresponding workspace index row');
  return row;
}

export function recheckAntigravitySummary(root:string,id:string,previous:Summary,prefixCount?:number){
  const current=readSummary(root,id);
  assertAntigravityCaptureState(current,prefixCount!==undefined);
  if(current.workspace!==previous.workspace ||
    (prefixCount===undefined?current.count!==previous.count:current.count<prefixCount))
    throw new Error('Antigravity index changed during capture, retry after flush');
}
