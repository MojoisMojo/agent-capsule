// Local, disposable source observations. Only the CAS and published refs are authoritative.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, realpathSync, type BigIntStats } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from '../sqlite.ts';
import { withStoreActivity } from '../store-activity.ts';
import type { Store } from '../store.ts';
import type { FileNode } from '../types.ts';

const filename = '.source-stat-cache-v1.sqlite';
const racyWindowNs = 1_000_000_000n;
// The regression suite binds this fingerprint to the shipped sanitizer, CDC and policy sources.
export const fileCaptureRevision = '6f5ec20fdc175cc086d18d24ab9b5fc38ed4746b93ac71ebc141ec17d324642e';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const columns = ['dev','ino','size','mtimeNs','ctimeNs','mode'] as const;
export const sameFileStat = (left: BigIntStats, right: BigIntStats): boolean =>
  columns.every(key => left[key] === right[key]);

export interface StatCacheStats {
  hits: number;
  /** Kept files reread while repairing a verified workspace tree. */
  patchedFiles?: number;
  misses: number;
  racy: number;
  /** Positive payload reads for kept source files, including UTF-8 classification; excludes policy declarations. */
  sourceBytesRead: number;
  sourceBytesReused: number;
  /** Logical bytes across kept source file occurrences, including misses. */
  sourceLogicalBytes: number;
  unavailable?: 'index-read' | 'index-write';
}
type CacheMode = 'save' | 'estimate' | 'off';
interface TreeKey { root: string; policies: string[]; rows: Map<string, CacheRow>; verified?: (id:string) => boolean }
interface CacheRow {
  relative_path: string;
  dev: string; ino: string; size: string; mtime_ns: string; ctime_ns: string; mode: string;
  policy_fingerprint: string; file_node_sha256: string; chunk_ids_digest: string;
  redactions: number; observed_ms: number;
}
const schema = `CREATE TABLE IF NOT EXISTS stat_cache (
  root_id TEXT NOT NULL, relative_path TEXT NOT NULL,
  dev TEXT NOT NULL, ino TEXT NOT NULL, size TEXT NOT NULL, mtime_ns TEXT NOT NULL, ctime_ns TEXT NOT NULL, mode TEXT NOT NULL,
  policy_fingerprint TEXT NOT NULL, file_node_sha256 TEXT NOT NULL, chunk_ids_digest TEXT NOT NULL,
  redactions INTEGER NOT NULL, observed_ms INTEGER NOT NULL,
  PRIMARY KEY(root_id, relative_path)
) WITHOUT ROWID`;

function sqliteFailure(error: unknown): boolean {
  const code = (error as {code?:string})?.code;
  return typeof code === 'string' && (code.startsWith('SQLITE_') || code.startsWith('ERR_SQLITE'));
}

export interface CaptureWitness {
  directory(path: string, state: BigIntStats, names: string[]): void;
  source(path:string, state:BigIntStats): ((digest:string)=>void)|undefined;
}

export class SourceStatCache {
  witness?: CaptureWitness;
  readonly stats: StatCacheStats = {hits:0, misses:0, racy:0, sourceBytesRead:0, sourceBytesReused:0, sourceLogicalBytes:0};
  private opened=false;
  private db?: DatabaseSync;
  private lookup?: ReturnType<DatabaseSync['prepare']>;
  private readonly writes: Array<{root: string; policy: string; path: string; state: BigIntStats; node: string; chunks: string; redactions: number; at: number}> = [];
  constructor(private readonly store: Store, private readonly mode: CacheMode) {}

  private openForTree() {
    if (this.opened) return;
    this.opened=true;
    const {store,mode}=this;
    if (mode === 'off') return;
    const path = join(store.root, filename);
    if (mode === 'estimate' && !existsSync(path)) return;
    if (mode === 'save') {
      mkdirSync(store.root, {recursive:true, mode:0o700});
      try { closeSync(openSync(path,'wx',0o600)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
    }
    if (!lstatSync(path).isFile()) throw new Error('Source stat index must be a regular file');
    let db: DatabaseSync | undefined;
    try {
      db = new DatabaseSync(path);
      db.exec('PRAGMA busy_timeout=30000');
      if (mode === 'save') db.exec(schema);
      else db.exec('PRAGMA query_only=ON');
      this.lookup = db.prepare('SELECT * FROM stat_cache WHERE root_id=? AND policy_fingerprint IN (?,?,?,?)');
      this.db = db;
    } catch (error) {
      db?.close();
      if (!sqliteFailure(error)) throw error;
      this.stats.unavailable = 'index-read';
    }
  }

  tree(root: string, scope: string, policySources: readonly {path:string;sha256:string}[]): TreeKey {
    // A verified whole-workspace checkpoint does not consult the path index.
    // Only a real tree walk or estimate needs a connection and prepared query.
    this.openForTree();
    const absolute = realpathSync(root);
    const state = lstatSync(absolute, {bigint:true});
    const rootId = hash(JSON.stringify([absolute,String(state.dev),String(state.ino),scope]));
    const policies = [0,1,2,3].map(transform => hash(JSON.stringify([fileCaptureRevision,scope,policySources,transform])));
    // One short SQLite read transaction per tree; no shared lock is held while payloads are captured.
    const rows = new Map<string, CacheRow>();
    if (this.lookup && !this.stats.unavailable) try {
      for (const record of this.lookup.iterate(rootId,...policies)) {
        const row = record as unknown as CacheRow;
        rows.set(row.relative_path,row);
      }
    } catch (error) {
      if (!sqliteFailure(error)) throw error;
      rows.clear();
      this.stats.unavailable = 'index-read';
    }
    const ids = new Set<string>();
    for (const row of rows.values()) if (typeof row.file_node_sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.file_node_sha256))
      ids.add(row.file_node_sha256);
    const verified = ids.size ? this.store.verifiedFilesForCapture(ids) : undefined;
    return {root: rootId, policies, rows, verified};
  }

  reuse(key: TreeKey, path: string, state: BigIntStats, transform: number, report: {count: number}): string | undefined {
    this.stats.sourceLogicalBytes += Number(state.size);
    const row = key.rows.get(path);
    if (row && row.policy_fingerprint === key.policies[transform] && row.dev === String(state.dev) && row.ino === String(state.ino) &&
        row.size === String(state.size) && row.mtime_ns === String(state.mtimeNs) && row.ctime_ns === String(state.ctimeNs) &&
        row.mode === String(state.mode) && Number.isSafeInteger(row.observed_ms) && Number.isSafeInteger(row.redactions) &&
        row.redactions >= 0 && /^[a-f0-9]{64}$/.test(row.file_node_sha256) && /^[a-f0-9]{64}$/.test(row.chunk_ids_digest)) {
      // When an observation and a mutation fit into one timestamp tick, even ctime can collide.
      // A future-dated source or a backwards wall-clock step is equally ambiguous.
      const earliest = BigInt(row.observed_ms) * 1_000_000n - racyWindowNs;
      if (state.mtimeNs >= earliest || state.ctimeNs >= earliest || Date.now() < row.observed_ms) this.stats.racy++;
      else if (key.verified?.(row.file_node_sha256)) {
        report.count += row.redactions;
        this.stats.hits++;
        this.stats.sourceBytesReused += Number(state.size);
        return row.file_node_sha256;
      }
    }
    this.stats.misses++;
    return undefined;
  }

  captured(key: TreeKey, path: string, state: BigIntStats, transform: number, node: string, file: FileNode, redactions: number, at: number) {
    if (!this.db || this.mode !== 'save' || this.stats.unavailable) return;
    // reuse() can never admit this tuple: its source timestamp stays in
    // the original capture window even after the wall clock advances.
    // A later stable read can install a usable row for the same path.
    const earliest = BigInt(at) * 1_000_000n - racyWindowNs;
    if (state.mtimeNs >= earliest || state.ctimeNs >= earliest) return;
    this.writes.push({root:key.root, policy:key.policies[transform], path, state, node, chunks:hash(file.chunks.join('\n')), redactions, at});
  }

  commit() {
    if (!this.db || !this.writes.length || this.stats.unavailable) return;
    let transaction = false;
    try {
      this.db.exec('BEGIN IMMEDIATE');
      transaction = true;
      const insert = this.db.prepare('INSERT OR REPLACE INTO stat_cache VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const w of this.writes) {
        insert.run(w.root,w.path,...columns.map(c=>String(w.state[c])),w.policy,w.node,w.chunks,w.redactions,w.at);
      }
      this.db.exec('COMMIT');
    } catch(error) {
      if (transaction) this.db.exec('ROLLBACK');
      if (!sqliteFailure(error)) throw error;
      // The named image may already be published. A lost optimization must not turn it into a failed save.
      this.stats.unavailable = 'index-write';
    }
  }

  close() { this.db?.close(); }
}

export function withSourceStatCache<T>(store: Store, mode: CacheMode, operation: (cache: SourceStatCache) => T): T {
  const run = (selected: CacheMode) => {
    const cache = new SourceStatCache(store, selected);
    try {
      const result = operation(cache);
      cache.commit();
      return result;
    } finally { cache.close(); }
  };
  // An estimate never initializes an empty or legacy Store. Reusing live proofs
  // takes the existing shared maintenance lock so a GC cannot invalidate them mid-scan.
  if (mode === 'estimate') return existsSync(join(store.root,'.gc-guard.sqlite'))
    ? withStoreActivity(store.root, () => run('estimate')) : run('off');
  return run(mode);
}
