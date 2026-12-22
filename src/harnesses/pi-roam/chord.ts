import {lstatSync,realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {openReadOnlyDatabase,type DatabaseSync} from '../../sqlite.ts';
import {stamp,SessionChangedError} from '../../session-io.ts';
import {check,decode,object} from './durable.ts';

// Roam 1.11 reset manifest. Owner names are part of the on-disk identity.
// SQL identifiers come only from this allowlist, never from chord_tables.
export const serverTables={
  'pi.sessions.store:pi.sessions.agents':'761a8c18dce8985f',
  'pi.sessions.store:pi.sessions.conversations':'094e2ed4f66148e9',
  'pi.sessions.store:pi.sessions.settings':'adb6bce1d54b1ada',
  'pi.things.store:pi.things.things':'5a0117d080443469',
};
export const workerTables={
  'pi.harness.durable:conversations':'1fc99af4a75bcba7',
  'pi.harness.durable:entries':'850d7550058d07c9',
  'pi.harness.durable:entry_heads':'bea63f09dcc0fb58',
  'pi.harness.durable:tasks':'ab39659b5022fe84',
  'pi.harness.durable:submissions':'e00c49ecc0a71f7b',
  'pi.harness.durable:record_ids':'3b12a004f5e9f237',
};

const schemaError='unsupported Chord schema or table definition';
const sorted=(value:unknown)=>Object.fromEntries(Object.entries(object(value)).sort(([a],[b])=>a<b?-1:a>b?1:0));

// Chord table form v1 sorts column and index names, preserving the order
// within column descriptors. Recompute it so a stale label cannot hide drift.
function fingerprint(columns:unknown,key:unknown,indexes:unknown){
  const value={columns:sorted(columns),key,indexes:sorted(indexes)};
  let a=0xcbf29ce4,b=0x811c9dc5;
  for(const byte of Buffer.from(JSON.stringify({tableFormVersion:1,value}))){
    a=Math.imul(a^byte,0x01000197);
    b=Math.imul(b^byte,0x01000193);
  }
  return [a,b].map(word=>(word>>>0).toString(16).padStart(8,'0')).join('');
}

function physical(db:DatabaseSync,name:string,columns:Record<string,string>,key:string[]){
  check(db.prepare("SELECT type FROM pragma_table_list WHERE schema='main' AND name=?").get(name)?.type==='table',schemaError);
  const rows=db.prepare('SELECT name,type,pk,hidden FROM pragma_table_xinfo(?)').all(name);
  check(rows.length===Object.keys(columns).length && rows.every(row=>{
    const field=String(row.name);
    return row.hidden===0 && columns[field]===row.type && row.pk===key.indexOf(field)+1;
  }),schemaError);
}

function validate(db:DatabaseSync,tables:typeof serverTables|typeof workerTables){
  const int='INTEGER',str='TEXT';
  physical(db,'chord_store_schema',{singleton:int,version:int},['singleton']);
  physical(db,'chord_meta',{singleton:int,last_seq:int,next_id:int,outbox:int,outbox_floor:int},['singleton']);
  physical(db,'chord_tables',{name:str,definition:str},['name']);
  check(db.prepare('PRAGMA encoding').get()?.encoding==='UTF-8' &&
    db.prepare('SELECT version FROM chord_store_schema WHERE singleton=1').get()?.version===4,schemaError);
  const meta=db.prepare('SELECT last_seq,next_id FROM chord_meta WHERE singleton=1').get();
  check(meta && typeof meta.last_seq==='number' && Number.isSafeInteger(meta.last_seq) && meta.last_seq>=0 &&
    typeof meta.next_id==='number' && Number.isSafeInteger(meta.next_id) && meta.next_id>=2,schemaError);

  if(tables===workerTables){
    physical(db,'chord_documents',{id:int,owner:str,namespace:str,kind:str,key:str,history:str,created_at:int,
      retired_at:int,meta:str,revision:int,version:int,fingerprint:str,host:str},['id']);
    physical(db,'chord_revisions',{document_id:int,seq:int,kind:str,version:int,content:str},['document_id','seq']);
  }
  const lookup=db.prepare('SELECT definition FROM chord_tables WHERE name=?');
  for(const [name,expected] of Object.entries(tables)){
    const row=lookup.get(name);
    check(row,schemaError);
    const def=decode(row.definition);
    const version=name.endsWith(':tasks') || name.endsWith(':submissions')?2:1;
    check(def.table===name && def.state==='ready' && def.version===version && def.fingerprint===expected &&
      fingerprint(def.columns,def.key,def.indexes)===expected && Array.isArray(def.key),schemaError);
    const columns:Record<string,string>={$v:int};
    for(const [field,spec] of Object.entries(object(def.columns))){
      const {type}=object(spec);
      columns[field]=type==='str'||type==='json'?str:int;
      if(type==='json')columns[field+'$v']=int;
    }
    physical(db,name,columns,def.key as string[]);
  }
  return {seq:meta.last_seq,next:meta.next_id};
}

export type Snapshot={db:DatabaseSync;seq:number;next:number;identity:string};

export function snapshot<T>(path:string,tables:typeof serverTables|typeof workerTables,read:(snapshot:Snapshot)=>T):T {
  check(realpathSync(path)===path && lstatSync(path).isFile(),'invalid database path');
  const sidecar=(suffix:string)=>{
    const file=lstatSync(path+suffix,{throwIfNoEntry:false});
    check(!file || file.isFile(),'invalid database sidecar');
    return !!file;
  };
  const before=stamp(path),wal=sidecar('-wal');
  check(!sidecar('-journal') && (!wal || sidecar('-shm')),'database recovery required');
  // Opening a checkpointed WAL database normally can create WAL/SHM files
  // even on a read-only handle. Never use immutable while a WAL is present.
  const file=wal?path:pathToFileURL(path).href+'?immutable=1';
  const db=openReadOnlyDatabase(file);
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=200; BEGIN');
    const meta=validate(db,tables);
    const identity=[before.dev,before.ino,meta.seq,meta.next].join(':');
    const result=read({db,...meta,identity});
    db.exec('COMMIT');
    const after=stamp(path);
    if(before.dev!==after.dev || before.ino!==after.ino || wal!==sidecar('-wal') ||
       !wal && (sidecar('-journal') || JSON.stringify(before)!==JSON.stringify(after)))throw new SessionChangedError();
    return result;
  }finally{db.close();}
}
