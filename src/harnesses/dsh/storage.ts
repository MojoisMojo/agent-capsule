import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {openReadOnlyDatabase} from '../../sqlite.ts';

// DSH keeps the old log after migration. Its database commit can be visible
// before the per-session routing record, and the record survives a missing DB.
export function assertDshJsonlCurrent(session:string,id?:string) {
  const directory=dirname(realpathSync(session));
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
    const route=join(segments,createHash('sha256').update(id).digest('hex')+'.json');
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
  if(migrated)throw new Error('DSH switched this session to SQLite. '+hint);
}
