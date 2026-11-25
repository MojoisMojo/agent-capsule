// Local, disposable source observations. Only the CAS and published refs are authoritative.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, realpathSync, type BigIntStats } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from './sqlite.ts';
import type { Store } from './store.ts';
import type { FileNode } from './types.ts';

const filename = '.source-stat-cache-v1.sqlite';
const racyWindowNs = 1_000_000_000n;
// Bump when file sanitization, binary detection, Git-config scrubbing or CDC semantics change.
const captureRevision = 'file-capture-v1:gear-v1:utf8-v1:secrets-v1:git-config-v1';
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const columns = ['dev','ino','size','mtimeNs','ctimeNs','mode'] as const;
export const sameFileStat = (left: BigIntStats, right: BigIntStats): boolean =>
  columns.every(key => left[key] === right[key]);

export interface StatCacheStats {
  hits: number;
  misses: number;
  racy: number;
  sourceBytesRead: number;
  sourceBytesReused: number;
}
type CacheMode = 'save' | 'estimate' | 'off';
interface TreeKey { root: string; policy: string }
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

export class SourceStatCache {
  readonly stats: StatCacheStats = {hits:0, misses:0, racy:0, sourceBytesRead:0, sourceBytesReused:0};
  private readonly db?: DatabaseSync;
  private readonly lookup?: ReturnType<DatabaseSync['prepare']>;
  private readonly writes: Array<{key: TreeKey; path: string; state: BigIntStats; node: string; chunks: string; redactions: number; at: number}> = [];
  constructor(private readonly store: Store, private readonly mode: CacheMode) {
    if (mode === 'off') return;
    const path = join(store.root, filename);
    if (mode === 'estimate' && !existsSync(path)) return;
    if (mode === 'save') mkdirSync(store.root, {recursive:true, mode:0o700});
    const db = new DatabaseSync(path);
    try {
      db.exec('PRAGMA busy_timeout=30000');
      if (mode === 'save') db.exec(schema);
      else db.exec('PRAGMA query_only=ON');
      this.lookup = db.prepare('SELECT * FROM stat_cache WHERE root_id=? AND relative_path=?');
      this.db = db;
    } catch (error) { db.close(); throw error; }
  }

  tree(root: string, scope: string, policySources: readonly {path:string;sha256:string}[]): TreeKey {
    const absolute = realpathSync(root);
    const state = lstatSync(absolute, {bigint:true});
    return {
      root: hash(JSON.stringify([absolute, String(state.dev), String(state.ino), scope])),
      policy: hash(JSON.stringify([captureRevision, scope, policySources])),
    };
  }

  reuse(key: TreeKey, path: string, state: BigIntStats, report: {count: number}): string | undefined {
    const row = this.lookup?.get(key.root, path) as unknown as CacheRow | undefined;
    if (row && row.policy_fingerprint === key.policy && row.dev === String(state.dev) && row.ino === String(state.ino) &&
        row.size === String(state.size) && row.mtime_ns === String(state.mtimeNs) && row.ctime_ns === String(state.ctimeNs) &&
        row.mode === String(state.mode) && Number.isSafeInteger(row.observed_ms) && Number.isSafeInteger(row.redactions) &&
        row.redactions >= 0 && /^[a-f0-9]{64}$/.test(row.file_node_sha256) && /^[a-f0-9]{64}$/.test(row.chunk_ids_digest)) {
      // When an observation and a mutation fit into one timestamp tick, even ctime can collide.
      // A future-dated source or a backwards wall-clock step is equally ambiguous.
      const earliest = BigInt(row.observed_ms) * 1_000_000n - racyWindowNs;
      if (state.mtimeNs >= earliest || state.ctimeNs >= earliest || Date.now() < row.observed_ms) this.stats.racy++;
      else if (this.store.verifiedFile(row.file_node_sha256)) {
        report.count += row.redactions;
        this.stats.hits++;
        this.stats.sourceBytesReused += Number(state.size);
        return row.file_node_sha256;
      }
    }
    this.stats.misses++;
    return undefined;
  }

  captured(key: TreeKey, path: string, state: BigIntStats, node: string, file: FileNode, redactions: number, at: number) {
    if (this.mode !== 'save') return;
    this.store.rememberFile(node, file.chunks);
    this.writes.push({key, path, state, node, chunks:hash(file.chunks.join('\n')), redactions, at});
  }

  commit() {
    if (!this.db || !this.writes.length) return;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insert = this.db.prepare('INSERT OR REPLACE INTO stat_cache VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)');
      for (const w of this.writes) {
        insert.run(w.key.root,w.path,...columns.map(c=>String(w.state[c])),w.key.policy,w.node,w.chunks,w.redactions,w.at);
      }
      this.db.exec('COMMIT');
    } catch(error) { this.db.exec('ROLLBACK'); throw error; }
  }

  close() { this.db?.close(); }
}

export function withSourceStatCache<T>(store: Store, mode: CacheMode, operation: (cache: SourceStatCache) => T): T {
  const cache = new SourceStatCache(store, mode);
  try {
    const result = operation(cache);
    cache.commit();
    return result;
  } finally { cache.close(); }
}
