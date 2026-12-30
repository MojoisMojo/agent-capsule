import {constants,copyFileSync,lstatSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {SessionChangedError,stamp} from '../session-io.ts';
import {openReadOnlyDatabase,type DatabaseSync} from '../sqlite.ts';

// Node 22.13 has node:sqlite but treats file: URIs as literal filenames.
// Probe once with an in-memory URI so errors opening a real store still surface.
let uriSupport:boolean|undefined;
function supportsImmutableUri(){
  if(uriSupport!==undefined)return uriSupport;
  try{
    const db=openReadOnlyDatabase('file::memory:?immutable=1');
    try{uriSupport=db.prepare('PRAGMA database_list').get()?.file==='';}
    finally{db.close();}
  }catch(error){
    if((error as {errcode?:number}).errcode!==14)throw error; // SQLITE_CANTOPEN
    uriSupport=false;
  }
  return uriSupport;
}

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
  let directory:string|undefined,db:DatabaseSync|undefined;
  try{
    if(wal)db=openReadOnlyDatabase(path);
    else if(supportsImmutableUri())db=openReadOnlyDatabase(pathToFileURL(path).href+'?immutable=1');
    else{
      // Keep any SQLite sidecars in a private directory. The revision and
      // before/after checks below always refer to the original store.
      directory=mkdtempSync(join(tmpdir(),'capsule-snapshot-'));
      const copy=join(directory,'snapshot.sqlite');
      copyFileSync(path,copy,constants.COPYFILE_FICLONE);
      db=openReadOnlyDatabase(copy);
    }
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=250; BEGIN');
    const result=read(db,[before.dev,before.ino].join(':'));
    db.exec('COMMIT');
    const after=stamp(path);
    if(before.dev!==after.dev || before.ino!==after.ino || wal!==sidecar('-wal') ||
       sidecar('-journal') || (wal ? !sidecar('-shm') : JSON.stringify(before)!==JSON.stringify(after)))
      throw new SessionChangedError();
    return result;
  }finally{
    try{db?.close();}
    finally{if(directory)rmSync(directory,{recursive:true,force:true,maxRetries:3});}
  }
}
