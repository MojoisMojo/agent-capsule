// DSH rc.4, SQLite schema v3. Read the provider's resolved session view so
// a fork sees its own branch and exactly the inherited prefix of its parent.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import * as zlib from 'node:zlib';
import {isDeepStrictEqual} from 'node:util';
import {openReadOnlyDatabase,sqliteBlob,type DatabaseSync} from '../../sqlite.ts';
import {boundedJson,jsonLines,MAX_SESSION_RECORD_BYTES,SessionChangedError} from '../../session-io.ts';
import {assertDshRoute} from './storage.ts';
import {progressTick} from '../../progress.ts';
import type {IndexedSession,SessionRecord} from '../types.ts';

type Row=Record<string,unknown>;
const heads=`SELECT h.session_id,h.header,h.head_segment_uuid,h.inherited_count,h.event_count,
  c.archive,c.sha256,c.bytes,
  (SELECT time FROM events WHERE segment_id=h.head_segment_id AND seq=h.event_count-1) AS updated
  FROM session_heads h LEFT JOIN cold_segments c ON c.segment_id=h.head_segment_id`;

function open(path:string){
  if(!lstatSync(dirname(path)).isDirectory() || !lstatSync(path).isFile())throw new Error('Invalid DSH database path');
  const db=openReadOnlyDatabase(path);
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if(db.prepare('PRAGMA application_id').get()?.application_id!==0x44535043 ||
       db.prepare('PRAGMA user_version').get()?.user_version!==3)throw new Error('Unsupported DSH SQLite schema');
    return db;
  }catch(error){db.close();throw error;}
}

// DSH forbids rewriting events or ancestry. The segment UUID, immutable
// prefix length, header and archive locator change independently of other
// sessions, including while the newest commits are only in the WAL.
function revision(head:Row){
  return createHash('sha256').update(JSON.stringify(head)).digest('hex');
}

export function sqliteSessions(root:string,onError?:(error:unknown)=>void):IndexedSession[]{
  const session=join(root,'.segments','sessions.sqlite');
  const result:IndexedSession[]=[];
  let db:DatabaseSync|undefined;
  try{
    if(!lstatSync(session,{throwIfNoEntry:false}))return [];
    db=open(session);
    for(const head of db.prepare(heads).iterate()){
      if(typeof head.session_id!=='string'||!head.session_id)continue;
      const record:SessionRecord={harness:'dsh',id:head.session_id,revision:revision(head)};
      result.push({session,record,modified:typeof head.updated==='number'?head.updated:0});
    }
  }catch(error){
    if(onError){onError(error);return [];}
    if(['EACCES','EPERM','EIO','EMFILE','ENFILE'].includes((error as NodeJS.ErrnoException).code??''))throw error;
    // An unknown schema must never enable stale JSONL. The independent
    // routing check still runs on each legacy log, even without this index.
    return [];
  }finally{db?.close();}
  return result;
}

function selectedHead(db:DatabaseSync,record:SessionRecord){
  const row=db.prepare(heads+' WHERE h.session_id=?').get(record.id);
  if(!row || revision(row)!==record.revision)throw new SessionChangedError();
  return row;
}

export function assertSqliteSession(path:string,record:SessionRecord){
  try{
    const db=open(path);
    try{selectedHead(db,record);assertDshRoute(path,record.id);}finally{db.close();}
  }catch{throw new SessionChangedError();}
}

function decompress(bytes:Uint8Array,limit:number){
  if(typeof zlib.zstdDecompressSync!=='function')throw new Error('Reading compressed SQLite events requires Node with Zstandard support');
  const decoded=zlib.zstdDecompressSync(bytes,{maxOutputLength:limit});
  if(decoded.length>limit)throw new Error('DSH SQLite payload exceeds bound');
  return decoded;
}

function inlineEvent(row:Row){
  let text:string;
  if(row.codec===0 && typeof row.data==='string')text=row.data;
  else if(row.codec===1)text=decompress(sqliteBlob(row.data),MAX_SESSION_RECORD_BYTES).toString('utf8');
  else throw new Error('Unreadable DSH SQLite event');
  if(typeof row.type!=='string'||!Number.isSafeInteger(row.time)||
    row.ignorable!==null && row.ignorable!==1||
    row.surface_op!==null && typeof row.surface_op!=='string'||
    row.source_seqs!==null && typeof row.source_seqs!=='string')throw new Error('Invalid DSH SQLite event');
  const surface=row.surface_op;
  const sources=row.source_seqs===null?undefined:JSON.parse(row.source_seqs);
  if(sources!==undefined && (!Array.isArray(sources)||!sources.every(Number.isSafeInteger)))
    throw new Error('Invalid DSH SQLite source coordinates');
  return {type:row.type,seq:row.seq,time:row.time,data:JSON.parse(text),
    ...(row.ignorable===1?{ignorable:true}:{}),
    ...(surface===null?{}:{surfaceOp:surface.startsWith('{')?JSON.parse(surface):surface}),
    ...(sources===undefined?{}:{sourceEventSeqs:sources})};
}

function* inlineRows(db:DatabaseSync,id:string){
  // Order only small coordinates. Sorting payloads could spool an entire
  // conversation, including compressed attachments, into SQLite temp files.
  const order=db.prepare('SELECT event_no FROM session_events WHERE session_id=? ORDER BY seq');
  const event=db.prepare(`SELECT seq,type,time,surface_op,source_seqs,ignorable,codec,
    CASE WHEN length(CAST(data AS BLOB))<=? THEN data END AS data FROM events WHERE event_no=?`);
  for(const {event_no} of order.iterate(id)){
    const row=event.get(MAX_SESSION_RECORD_BYTES,event_no);
    if(!row)throw new Error('Missing DSH SQLite event');
    yield inlineEvent(row);
  }
}

function* coldRows(path:string,head:Row,header:Row){
  const limit=256*1024*1024;
  const directory=path+'.cold';
  if(typeof head.archive!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(head.archive)||
      !lstatSync(directory).isDirectory())throw new Error('Invalid DSH cold archive');
  const file=join(directory,head.archive+'.jsonl.zst');
  const info=lstatSync(file);
  if(!info.isFile()||info.size!==head.bytes||info.size>limit+1024*1024)throw new Error('Invalid DSH cold archive size');
  const bytes=readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==head.sha256)throw new Error('Damaged DSH cold archive');
  const data=decompress(bytes,limit);
  function* chunks(){
    for(let i=0;i<data.length;i+=65536)yield data.subarray(i,i+65536);
  }
  const rows=jsonLines(chunks());
  const first=rows.next().value;
  if(!isDeepStrictEqual(first,{...header,...(header.isSeeded?{inheritedEventCount:head.inherited_count}:{})}))
    throw new Error('Mismatched DSH cold archive header');
  yield* rows;
}

export function* sqliteRows(path:string,record:SessionRecord){
  const db=open(path);
  try{
    const head=selectedHead(db,record);
    const header=JSON.parse(String(head.header));
    if(!head.head_segment_uuid||header?.version!==4||header.id!==record.id||typeof header.isSeeded!=='boolean'||
      !Number.isSafeInteger(head.event_count)||!Number.isSafeInteger(head.inherited_count))
      throw new Error('Invalid DSH SQLite header');
    yield {...header,type:'session'};
    assertDshRoute(path,record.id);
    const events=head.archive===null?inlineRows(db,record.id):coldRows(path,head,header);
    let count=0,inherited:number|undefined;
    for(const event of events){
      progressTick();
      if(event?.seq!==count)throw new Error('DSH SQLite event sequence changed or has gaps');
      if(event.type==='session/end-seed' && event.data?.inherited===true)inherited=event.seq;
      boundedJson(event,'DSH SQLite event');
      yield event;
      count++;
    }
    if(count!==head.event_count || header.isSeeded!==(inherited!==undefined) || (inherited??0)!==head.inherited_count)
      throw new Error('Incomplete DSH SQLite history');
  }finally{db.close();}
}
