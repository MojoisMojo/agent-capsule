import {MAX_SESSION_RECORD_BYTES} from '../../session-io.ts';
import {marker as importMarker} from '../../../integrations/pi-roam/history.ts';
import type {RecordValue} from '../../types.ts';
import {ancestry,check,decode,historyPath,id,object,type HistoryPath} from './durable.ts';
import type {Snapshot} from './chord.ts';

type Row=Record<string,unknown>;
const busy='worker has unfinished work';
const invalid='inconsistent worker records';

// Both documents checkpoint a fresh base on settling. A remaining delta
// can describe live progress, so never infer idle from an earlier base.
function idleDocuments({db,seq,next}:Snapshot,conversation:number){
  const query=db.prepare(`SELECT d.id,d.created_at,d.revision,d.version,d.history,r.version AS stored,r.kind,r.seq,r.content
    FROM chord_documents d JOIN chord_revisions r ON r.document_id=d.id
    JOIN "pi.harness.durable:record_ids" i ON i.id=d.id AND i.record_type='document' AND i."$v"=1
    WHERE d.owner='pi.harness.durable' AND d.namespace=? AND d.kind=? AND d.key=''
      AND d.retired_at IS NULL AND d.fingerprint='' AND r.seq=(SELECT max(seq) FROM chord_revisions WHERE document_id=d.id)`);
  function latest(kind:string,version:number){
    const rows=query.all('conversation:'+conversation,kind);
    const row=rows[0];
    check(rows.length===1 && id(row.id)<next && id(row.revision) && row.history==='latest' && row.version===version &&
      row.stored===version && id(row.created_at)<=id(row.seq) && id(row.seq)<=seq,'unsupported worker document');
    check(row.kind==='base',busy);
    return decode(row.content);
  }
  const live=latest('pi.live',4),inbox=latest('pi.inbox',1);
  check(!['run','generation','runFailure','tools','nestedTools','compactions'].some(field=>Object.hasOwn(live,field)) &&
    Array.isArray(inbox.items) && !inbox.items.length,busy);
}

function record(row:Row|undefined,version:number){
  check(row && row.$v===version && row['record$v']===1,'unsupported Durable row version');
  const value=decode(row.record);
  check(id(value.id)===row.id && row.conversation_id===value.conversationId,invalid);
  return value;
}

function idleWork({db,next}:Snapshot,main:number,entries:Map<number,string>,branch=false){
  // A pending approval or a background wake in this worker can still
  // change main. Never read task arguments, results or submission payloads.
  const tasks=db.prepare(`SELECT t.id,conversation_id,kind,status,background,abort_requested,t."$v","record$v",
    i.record_type,i."$v" AS claim,
    json_extract(record,'$.id') AS rid,json_extract(record,'$.conversationId') AS cid,
    json_extract(record,'$.kind') AS taskKind,json_extract(record,'$.state.status') AS state,
    json_extract(record,'$.background') AS bg,json_extract(record,'$.abortRequested') AS abort
    FROM "pi.harness.durable:tasks" t LEFT JOIN "pi.harness.durable:record_ids" i ON i.id=t.id`);
  // The first pass checked every task and submission in this same snapshot.
  // Each fork needs only its own submission-to-entry and answer checks.
  if(!branch)for(const task of tasks.iterate()){
    check(task.claim===1 && task.record_type==='task' && id(task.id)<next && task.$v===2 && task['record$v']===1 &&
      task.id===task.rid && task.cid===task.conversation_id &&
      task.taskKind===task.kind && task.bg===task.background && task.abort===task.abort_requested,invalid);
    check(task.status==='terminal' && task.state==='terminal',busy);
  }
  const submissions=db.prepare(`SELECT s.id,conversation_id,request_id,status,s."$v","record$v",i.record_type,i."$v" AS claim,
    json_extract(record,'$.id') AS rid,json_extract(record,'$.conversationId') AS cid,
    json_extract(record,'$.requestId') AS request,json_extract(record,'$.status') AS state,
    json_extract(record,'$.type') AS type,json_extract(record,'$.entry') AS entry,json_extract(record,'$.answer') AS answer
    FROM "pi.harness.durable:submissions" s LEFT JOIN "pi.harness.durable:record_ids" i ON i.id=s.id`+
    (branch?' WHERE s.conversation_id=?':''));
  for(const row of submissions.iterate(...(branch?[main]:[]))){
    check(row.claim===1 && row.record_type==='submission' && id(row.id)<next && row.$v===2 && row['record$v']===1 &&
      row.id===row.rid && row.cid===row.conversation_id && row.request_id===(row.request??'') && row.status===row.state,invalid);
    check(row.status==='done' || row.status==='unanswered' && row.conversation_id!==main,busy);
    if(row.conversation_id!==main)continue;
    check(['input','continue','write'].includes(String(row.type)),invalid);
    if(row.type!=='continue')check(entries.has(id(row.entry)),invalid);
    if(row.type!=='write')check(entries.get(id(row.answer))==='pi.assistant',invalid);
    if(row.type==='input')check(id(row.answer)>id(row.entry),invalid);
  }
}

interface HistoryScan {
  imported:Set<number>;
  lineage:Set<number>;
  budget:{count:number;bytes:number};
  family?:{root:number;allowed:Set<number>};
}

export function readWorker(source:Snapshot,main:number,history?:HistoryScan){
  const {db,seq,next}=source;
  idleDocuments(source,main);
  const conversation=db.prepare(`SELECT c.id,c.owner_conversation_id,c.owner_task_id,c."$v",c."record$v",c.record
    FROM "pi.harness.durable:conversations" c JOIN "pi.harness.durable:record_ids" i
    ON c.id=i.id AND i.record_type='conversation' AND i."$v"=1 WHERE c.id=?`);
  const segments=ancestry(main,key=>{
    const row=conversation.get(key);
    const value=record(row,1);
    const owner=value.owner===undefined?undefined:object(value.owner);
    if(history)check(!owner,'task-owned history');
    check(key<next && row?.owner_conversation_id===(owner?.conversationId??0) &&
      row?.owner_task_id===(owner?.taskId??0),invalid);
    return value;
  });
  if(history){
    const {family,lineage}=history;
    if(family)check(segments[0].conversation===family.root &&
      segments.every(s=>family.allowed.has(s.conversation)),'unrelated conversation');
    for(const segment of segments)lineage.add(segment.conversation);
  }
  const rows=db.prepare(`SELECT e.id,e.conversation_id,e.commit_seq,e."$v",e."record$v",
      CASE WHEN length(CAST(e.record AS BLOB))<=? THEN e.record END AS record,
      i.record_type,i."$v" AS claim
    FROM "pi.harness.durable:entries" e LEFT JOIN "pi.harness.durable:record_ids" i ON e.id=i.id
    WHERE e.conversation_id=? AND e.id<=? ORDER BY e.id`);
  const heads=db.prepare('SELECT id,"$v" FROM "pi.harness.durable:entry_heads" WHERE conversation_id=? AND id<=?');
  const selected:RecordValue[]=[],mainEntries=new Map<number,string>();
  let bytes=0,previous=0,importCommit:number|undefined;
  for(const {conversation,through} of segments){
    const markers=new Set<number>();
    for(const row of heads.iterate(conversation,through)){
      check(row.$v===1,invalid);
      markers.add(id(row.id));
    }
    for(const row of rows.iterate(MAX_SESSION_RECORD_BYTES,conversation,through)){
      check(typeof row.record==='string','conversation exceeds capture limit');
      const size=Buffer.byteLength(row.record);
      check((bytes+=size)<=2*MAX_SESSION_RECORD_BYTES && selected.length<100000,'conversation exceeds capture limit');
      const value=record(row,1),key=id(value.id),commit=id(row.commit_seq);
      check(row.record_type==='entry' && row.claim===1 && key<next && commit>=previous && commit<=seq &&
        markers.delete(key)===(value.head!==undefined),invalid);
      if(conversation===main)mainEntries.set(key,String(value.kind));
      // The marker and imported lines share one Durable commit. Their clock
      // records registration, not when the original messages were written.
      if(history){
        const budget=history.budget;
        budget.count++;
        budget.bytes+=size;
        check(budget.count<=100000 && budget.bytes<=2*MAX_SESSION_RECORD_BYTES,'history scan limit');
        if(value.kind===importMarker)importCommit=commit;
        if(commit===importCommit)history.imported.add(key);
      }
      previous=commit;
      selected.push(value);
    }
    check(!markers.size,'missing context marker');
    if(through!==Number.MAX_SAFE_INTEGER)check(selected.at(-1)?.id===through,'missing fork point');
  }
  idleWork(source,main,mainEntries,!!history?.family);
  return selected;
}

function mainHistory(source:Snapshot,main:number,authors?:Map<number,{person:string;name:unknown}>){
  const lineage=new Set<number>(),imported=new Set<number>();
  const entries=readWorker(source,main,{lineage,imported,budget:{count:0,bytes:0}});
  const current=historyPath(entries,imported,authors);
  return {current,lineage};
}

// Keep the identity lookup in memory and in the same worker snapshot.
export function readWorkerInputs(source:Snapshot,main:number){
  const authors=new Map<number,{person:string;name:unknown}>();
  const {current}=mainHistory(source,main,authors);
  const inputs=[];
  let unattributed=0;
  for(const line of current.lines){
    if(line.role!=='user')continue;
    const author=authors.get(line.entry);
    if(!author){unattributed++;continue;}
    const time=line.time;
    const date=typeof time==='number' && Number.isSafeInteger(time) && time>0 && time<=8.64e15
      ? 'message' as const : 'unknown' as const;
    inputs.push({line:{...line,date},...author});
  }
  return {inputs,unattributed,partial:current.partial};
}

// Use one worker snapshot for the complete family. Only the server can
// nominate conversations. Durable must independently prove the shared root.
export function readWorkerHistory(source:Snapshot,main:number,candidates:number[]){
  const {current,lineage}=mainHistory(source,main);
  const branches:{key:number;path:HistoryPath}[]=[];
  const mainIds=new Set(current.lines.map(line=>line.entry));
  // Roam 1.11 sets forked for subagent registrations. A top-level fork
  // selected via setMain has forked=0. Its Durable parent proves the link.
  const allowed=new Set([...lineage,...candidates]);
  const family={root:[...lineage][0],allowed};
  // Shared prefixes count against the aggregate alternate-path budget.
  const budget={count:0,bytes:0};
  let partial=false;
  for(const key of candidates){
    if(budget.count>=100000 || budget.bytes>=2*MAX_SESSION_RECORD_BYTES){partial=true;break;}
    try{
      const imported=new Set<number>();
      const rows=readWorker(source,key,{lineage:new Set(),imported,budget,family});
      // Never use a sibling that split before a main reset as a back door
      // to the discarded interval. An older copy of an edited prompt must
      // not reappear when the alternate lacks that edit.
      if(current.reset && !rows.some(row=>row.id===current.reset))continue;
      const path=historyPath(rows,imported);
      path.lines=path.lines.filter(({entry})=>!current.edits.has(entry) ||
        current.edits.get(entry)===path.edits.get(entry));
      if(path.lines.some(({entry})=>!mainIds.has(entry) || path.edits.get(entry)!==current.edits.get(entry)))
        branches.push({key,path});
    }catch{
      // A stale, unsupported or incomplete alternate cannot supply any
      // text. Keep the verified main and disclose the coverage gap.
      partial=true;
    }
  }
  return {current,branches,partial};
}
