import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {readObservation} from '../../observation-file.ts';
import {openReadOnlyDatabase} from '../../sqlite.ts';

function routePath(segments:string,id:string){
  return join(segments,createHash('sha256').update(id).digest('hex')+'.json');
}

// A database commit may precede its marker. Once present, the marker must
// agree with DSH's configured store. Never open a path supplied by a marker.
export function assertDshRoute(database:string,id:string){
  const path=routePath(dirname(database),id);
  if(!lstatSync(path,{throwIfNoEntry:false}))return;
  try{
    const bytes=readObservation(path,64*1024);
    const route=bytes && JSON.parse(bytes.toString('utf8'));
    if(route?.id===id && route.database===database && Object.keys(route).length===2)return;
  }catch{/* Do not expose malformed routing data in diagnostics. */}
  throw new Error('DSH SQLite routing record does not match this session and database');
}

// DSH keeps the old log after migration. Its database commit can be visible
// before the per-session routing record, and the record survives a missing DB.
export function assertDshJsonlCurrent(session:string,id?:string) {
  const resolved=realpathSync(session);
  if(basename(resolved)==='sessions.sqlite' && basename(dirname(resolved))==='.segments')
    throw new Error('Select a SQLite chat by ID or number from cap sessions --harness dsh.');
  const directory=dirname(resolved);
  const bucket=dirname(directory);
  if(!/^--.*--$/.test(basename(bucket)) && basename(bucket)!=='_no-cwd')return;
  const segments=join(dirname(bucket),'.segments');
  const hint='Open this chat in DSH and run /cap save.';
  let migrated=false;
  try {
    const root=lstatSync(segments,{throwIfNoEntry:false});
    if(!root)return;
    if(!root.isDirectory())throw new Error();
    // Explicit --session and cached saves may have no discovery row.
    id??=basename(directory).replace(/~([0-9A-F]{4})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
    const route=routePath(segments,id);
    migrated=!!lstatSync(route,{throwIfNoEntry:false});
    if(!migrated){
      const database=join(segments,'sessions.sqlite');
      const file=lstatSync(database,{throwIfNoEntry:false});
      if(!file)return;
      if(!file.isFile())throw new Error();
      const db=openReadOnlyDatabase(database);
      try { migrated=!!db.prepare('SELECT 1 FROM sessions WHERE session_id = ?').get(id); }
      finally { db.close(); }
    }
  } catch {
    throw new Error('Cannot verify DSH SQLite storage. '+hint);
  }
  if(migrated)throw new Error('DSH switched this session to SQLite. Select its ID from cap sessions --harness dsh. '+hint);
}
