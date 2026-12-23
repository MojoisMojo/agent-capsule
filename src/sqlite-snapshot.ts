import {lstatSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {SessionChangedError,stamp} from './session-io.ts';
import {openReadOnlyDatabase,type DatabaseSync} from './sqlite.ts';

// A normal read-only connection to a checkpointed WAL database can still create
// sidecars or fail on macOS. Immutable mode must never hide uncheckpointed rows.
export function readSnapshot<T>(path:string,read:(db:DatabaseSync,identity:string)=>T):T {
  const sidecar=(suffix:string)=>{
    const file=lstatSync(path+suffix,{throwIfNoEntry:false});
    if(file && !file.isFile())throw new Error('Invalid database sidecar');
    return !!file;
  };
  const before=stamp(path),wal=sidecar('-wal');
  if(sidecar('-journal') || wal && !sidecar('-shm'))throw new Error('Database recovery required');
  const db=openReadOnlyDatabase(wal?path:pathToFileURL(path).href+'?immutable=1');
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250; BEGIN');
    const result=read(db,[before.dev,before.ino].join(':'));
    db.exec('COMMIT');
    const after=stamp(path);
    if(before.dev!==after.dev || before.ino!==after.ino || wal!==sidecar('-wal') ||
       sidecar('-journal') || (wal ? !sidecar('-shm') : JSON.stringify(before)!==JSON.stringify(after)))
      throw new SessionChangedError();
    return result;
  }finally{db.close();}
}
