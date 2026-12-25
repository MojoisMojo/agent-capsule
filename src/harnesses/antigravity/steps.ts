// The full mirror can append the result before the planner row that owns it.
// step_index is the logical sequence. Only spill when a row arrives early.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from '../../sqlite.ts';
import {peripheralMetadata} from '../../harness-compatibility.ts';
import type {RecordValue} from '../../types.ts';

// Only known gaps in mirror fidelity allow a second, text-only pass.
export class IncompleteMirror extends Error {}

export function* orderedAntigravitySteps(rows:Iterable<RecordValue>):Generator<RecordValue & {step_index:number}>{
  let next=0,pending=0,dir:string|undefined,db:InstanceType<typeof DatabaseSync>|undefined;
  try{
    for(const row of rows){
      if(!row||!Number.isSafeInteger(row.step_index)||Number(row.step_index)<next)
        throw new IncompleteMirror('Invalid Antigravity step index (duplicate, missing or out of range)');
      const idx=Number(row.step_index);
      if(idx>next){
        if(!db){
          dir=mkdtempSync(join(tmpdir(),'capsule-agy-order-'));
          db=new DatabaseSync(join(dir,'steps.db'));
          db.exec('PRAGMA journal_mode=OFF; PRAGMA cache_size=-1024; CREATE TABLE pending(idx INTEGER PRIMARY KEY,body TEXT NOT NULL)');
        }
        if(!db.prepare('INSERT OR IGNORE INTO pending VALUES(?,?)').run(idx,JSON.stringify(row)).changes)
          throw new Error('Antigravity transcript contains a duplicate step');
        pending++;
        continue;
      }
      yield row as RecordValue & {step_index:number};next++;
      while(db && pending){
        const item=db.prepare('SELECT body FROM pending WHERE idx=?').get(next);
        if(!item)break;
        db.prepare('DELETE FROM pending WHERE idx=?').run(next);pending--;
        yield JSON.parse(String(item.body));next++;
      }
    }
    if(pending)throw new Error('Antigravity transcript has a gap between indexed steps');
  }finally{try{db?.close();}finally{if(dir)rmSync(dir,{recursive:true,force:true});}}
}

// Seen in an SDK 0.1.24 native mirror. Other result kinds need an observed
// discriminator. Parallel generic receipts require native identity checks.
export function resultMatches(type:unknown,tool:string) {
  return type==='GENERIC' || type==='VIEW_FILE' && tool==='view_file'
    || type==='CODE_ACTION' && tool==='write_to_file'
    || type==='RUN_COMMAND' && tool==='run_command';
}
export const isResultType=(type:unknown)=>type==='GENERIC'||type==='VIEW_FILE'||type==='CODE_ACTION'||type==='RUN_COMMAND';

// Desktop can leave this mirror label stale after its native receipt completes.
// Capture must verify the matching native call before projecting it as DONE.
export const staleGenericStep=(row:RecordValue)=>row.source==='MODEL'&&row.type==='GENERIC'&&row.status==='RUNNING';

// SDK and CLI mirrors wrap the human request and additional metadata. CLI
// 1.5.20 can append a settings-change block on the first turn. Require the
// entire envelope so user-authored inline examples and trailing prose survive.
export function antigravityHumanBody(text:string){
  const requestTag='<USER_REQUEST>', endRequest='</USER_REQUEST>';
  const envelope=text.trim();
  if(!envelope.startsWith(requestTag))return text;
  const end=envelope.lastIndexOf(endRequest);
  if(end<requestTag.length)return text;
  let metadata=envelope.slice(end+endRequest.length).trimStart();
  for(const tag of ['ADDITIONAL_METADATA','USER_SETTINGS_CHANGE']){
    if(tag==='USER_SETTINGS_CHANGE' && !metadata)break;
    if(!metadata.startsWith('<'+tag+'>'))return text;
    const closing='</'+tag+'>',position=metadata.indexOf(closing);
    if(position<0)return text;
    metadata=metadata.slice(position+closing.length).trimStart();
  }
  return metadata?text:envelope.slice(requestTag.length,end).trim();
}

export function peripheralSystemStep(row:RecordValue):boolean {
  return row.source==='SYSTEM' && row.status==='DONE' && peripheralMetadata(row.type,row);
}

export function validateAntigravitySteps(rows:Iterable<RecordValue>){
  let previous:number|undefined;
  for(const row of orderedAntigravitySteps(rows)){
    if(!row || !Number.isSafeInteger(row.step_index) || row.step_index<0 ||
      previous!==undefined && row.step_index!==previous+1 ||
      typeof row.created_at!=='string' || !Number.isFinite(Date.parse(row.created_at)) ||
      // The source capture verifies stale labels against the local DB. The
      // immutable native archive retains the original mirror bytes offline.
      (row.status!=='DONE' && row.status!=='ERROR' && !staleGenericStep(row)) || !(
        row.source==='USER_EXPLICIT' && row.type==='USER_INPUT' ||
        row.source==='MODEL' && (row.type==='PLANNER_RESPONSE'||isResultType(row.type)) ||
        row.source==='SYSTEM' && (row.type==='SYSTEM_MESSAGE'||row.type==='ERROR_MESSAGE'||peripheralSystemStep(row))
      ))throw new Error('Invalid Antigravity native transcript record');
    previous=row.step_index;
  }
  if(previous===undefined)throw new Error('Missing Antigravity native transcript record');
}
