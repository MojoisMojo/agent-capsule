import { createRequire } from 'node:module';
import type { DatabaseSync as NativeDatabase } from 'node:sqlite';

const require = createRequire(import.meta.url);
type NativeSQLite = typeof import('node:sqlite');
type StoreDatabase = Pick<NativeDatabase, 'prepare' | 'exec' | 'close'>;
let native: NativeSQLite | undefined;
// Node schedules its experimental diagnostic during the synchronous builtin load.
const emitWarning=process.emitWarning;
try {
  process.emitWarning=function(message,...args){
    if(message==='SQLite is an experimental feature and might change at any time' && args[0]==='ExperimentalWarning')return;
    Reflect.apply(emitWarning,process,[message,...args]);
  } as typeof process.emitWarning;
  native = require('node:sqlite');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ERR_UNKNOWN_BUILTIN_MODULE') throw error;
} finally { process.emitWarning=emitWarning; }

// Early Node 22 releases either omit SQLite or lack streaming statement iterators.
// The fallback ships prebuilt N-API binaries and uses the same on-disk SQLite format.
export const sqliteBackend = typeof native?.StatementSync?.prototype.iterate === 'function'
  ? 'node:sqlite' : 'libsql-prebuilt';
export type DatabaseSync = StoreDatabase;
type DatabaseConstructor = new (path:string) => StoreDatabase;
// A standalone SSH reader has no installed packages. Defer the writable
// fallback until a caller actually opens a store, so an older Node can still
// collect file-backed sessions and report unsupported databases separately.
export const DatabaseSync:DatabaseConstructor = sqliteBackend === 'node:sqlite' ? native!.DatabaseSync :
  class {
    constructor(path:string){
      const Database:DatabaseConstructor=require('libsql');
      return new Database(path);
    }
  } as DatabaseConstructor;

// The libsql fallback opens writable handles even when passed readOnly.
export function openReadOnlyDatabase(path:string):StoreDatabase {
  if(sqliteBackend!=='node:sqlite')throw new Error('Read-only SQLite is unavailable');
  return new native!.DatabaseSync(path,{readOnly:true});
}

// node:sqlite exposes a typed view, while libsql's native reader returns the
// backing ArrayBuffer. Preserve the boundaries of any sliced typed views.
export function sqliteBlob(value:unknown):Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new TypeError('Expected a SQLite BLOB');
}
