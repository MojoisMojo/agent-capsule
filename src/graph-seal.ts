// The seal is an independently readable copy of verified content. A loose file
// can change in place without changing its directory timestamp. A root-only
// "verified" bit would consequently be insufficient for publishing that root.
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, fstatSync, mkdirSync, openSync, readFileSync, readSync,
  renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from './sqlite.ts';

export interface VerifiedGraph {
  readonly root: string;
  readonly size: number;
  has(id: string): boolean;
  ids(base?: string | null): Iterable<string>;
}
export type RoleDetails = Map<string, Map<string, string>>;
export interface GraphDelta {
  root: string; base?: string; size: number; added: Set<string>; roles: RoleDetails;
}
type Stamp = ReturnType<typeof fileStamp>;
function fileStamp(path: string): string {
  const s = statSync(path, { bigint: true });
  return [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs, s.mode].join('/');
}
const database = (root: string) => join(root, '.graph-v1.sqlite');
const marker = (root: string) => join(root, '.graph-v1.stamp');
const connections = new Map<string, { db: DatabaseSync; stamp: Stamp; view: SealReader }>();
const hierarchy = 'WITH RECURSIVE chain(id) AS (SELECT ? UNION ALL SELECT g.base FROM roots g JOIN chain c ON c.id=g.id WHERE g.base IS NOT NULL)';
function forget(root: string) {
  const existing = connections.get(root);
  // Graph iterators can outlive an individual request (streaming downloads).
  // SQLite closes the old read-only handle at GC once all live readers finish.
  if (existing) connections.delete(root);
}
export function graphSealBytes(root: string) {
  try { return statSync(database(root)).size; }
  catch (error: any) { if (error.code === 'ENOENT') return 0; throw error; }
}
export function discardGraphSeal(root: string) {
  forget(root);
  rmSync(marker(root), { force: true });
  for (const suffix of ['', '-journal', '-shm', '-wal']) rmSync(database(root) + suffix, { force: true });
}

export class SealReader {
  private readonly size;
  private readonly member;
  private readonly roleIn;
  private readonly page;
  private readonly lineage;
  private readonly ancestor;

  private readonly file;
  private readonly blob;
  private readonly parts;
  constructor(private db: DatabaseSync) {
    this.size = db.prepare('SELECT count FROM roots WHERE id=?');
    this.member = db.prepare(hierarchy + ' SELECT 1 FROM members m JOIN chain c ON c.id=m.root WHERE m.id=? LIMIT 1');
    this.roleIn = db.prepare(hierarchy + ' SELECT value FROM roles r JOIN chain c ON c.id=r.root WHERE r.role=? AND r.id=? LIMIT 1');
    this.ancestor = db.prepare(hierarchy + ' SELECT 1 FROM chain WHERE id=? LIMIT 1');
    this.page = db.prepare('SELECT id FROM members WHERE root=? AND id>? ORDER BY id LIMIT 256');
    this.lineage = db.prepare('SELECT base FROM roots WHERE id=?');
    this.file = db.prepare("SELECT 1 FROM roles WHERE role='file' AND id=? LIMIT 1");
    this.blob = db.prepare('SELECT stamp FROM blobs WHERE id=?');
    this.parts = db.prepare('SELECT data FROM bytes WHERE id=? ORDER BY n');
  }
  fileVerified(id: string) { return !!this.file.get(id); }
  filesVerified(ids: Iterable<string>): Set<string> {
    const result = new Set<string>(), page: string[] = [];
    const query = () => {
      if (!page.length) return;
      const statement = this.db.prepare("SELECT DISTINCT id FROM roles WHERE role='file' AND id IN (" +
        page.map(()=>'?').join(',') + ')');
      for (const row of statement.all(...page)) result.add(String(row.id));
      page.length=0;
    };
    for (const id of ids) { page.push(id); if (page.length === 512) query(); }
    query();
    return result;
  }
  role(base: string | undefined, kind: string, id: string): string | undefined {
    return base ? this.roleIn.get(base, kind, id)?.value as string | undefined : undefined;
  }
  /** An admitted role belongs to a particular image ancestry. A file or a
   * message validated on another branch cannot stand in for this lookup. */
  inheritedRoleIds(base: string, kind: string, ids: readonly string[]): Set<string> {
    const result = new Set<string>();
    // The caller bounds each page. Keep the query below SQLite's minimum
    // supported parameter limit, including base and kind.
    if (ids.length > 512) throw new Error('Graph role lookup exceeds page size');
    if (!ids.length) return result;
    const placeholders = ids.map(() => '?').join(',');
    const query = this.db.prepare(hierarchy + ' SELECT r.id FROM chain c JOIN roles r ON r.root=c.id' +
      ' WHERE r.role=? AND r.id IN (' + placeholders + ')');
    for (const row of query.all(base, kind, ...ids)) result.add(String(row.id));
    return result;
  }
  graph(root: string): VerifiedGraph | undefined {
    const result = this.size.get(root);
    if (!result) return;
    const reader = this;
    return { root, size: Number(result.count), has(id) { return !!reader.member.get(root,id); },
      *ids(base) {
        if (base === root) return;
        const inherited = base && reader.ancestor.get(root, base);
        const other = !inherited && base ? reader.graph(base) : undefined;
        let current: string | undefined = root;
        while (current && current !== base) {
          let cursor = '';
          while (true) {
            // End the SQLite statement before yielding network backpressure.
            const page = reader.page.all(current,cursor);
            if (!page.length) break;
            for (const row of page) {
              cursor=String(row.id);
              if (!other?.has(cursor)) yield cursor;
            }
            if (page.length < 256) break;
          }
          current = reader.lineage.get(current)?.base as string | undefined;
        }
      } };
  }
  audit() {
    const errors: string[] = [];
    let objects = 0;
    for (const obj of this.db.prepare('SELECT id FROM blobs').iterate()) {
      const id = String(obj.id), hash = createHash('sha256');
      for (const row of this.parts.iterate(id)) hash.update(row.data as Uint8Array);
      if (hash.digest('hex') !== id) errors.push('Corrupt sealed object ' + id);
      objects++;
    }
    return { objects, errors };
  }
  /** Repair a missing or modified loose replica before transmitting it. */
  path(id: string, loose: string): string | undefined {
    const blob = this.blob.get(id);
    if (!blob) return;
    let current: string | undefined;
    try { current = fileStamp(loose); } catch (e: any) { if (e.code !== 'ENOENT') throw e; }
    if (current === blob.stamp) return loose;
    // A restored inode legitimately has a new stamp. Hash it before deciding
    // whether to reconstruct; incomplete writes are never exposed to readers.
    if (current && hashFile(loose) === id) return loose;
    mkdirSync(dirname(loose), { recursive: true });
    const temp = loose + '.' + randomUUID() + '.tmp';
    const fd = openSync(temp, 'wx', 0o600);
    try {
      const digest = createHash('sha256');
      for (const row of this.parts.iterate(id)) {
        const data = row.data as Uint8Array;
        digest.update(data);
        let at = 0;
        while (at < data.length) at += writeSync(fd, data, at, data.length - at);
      }
      if (digest.digest('hex') !== id) throw new Error('Corrupt sealed object ' + id);
      renameSync(temp, loose);
    } finally { closeSync(fd); rmSync(temp, { force:true }); }
    return loose;
  }
}

function stream(path: string, consume: (part: Buffer) => void) {
  const fd = openSync(path, 'r');
  try {
    const before = fstatSync(fd, { bigint: true });
    const buffer = Buffer.allocUnsafe(256 * 1024);
    for (let n; (n = readSync(fd, buffer, 0, buffer.length, null)) !== 0;) consume(buffer.subarray(0, n));
    const after = statSync(path, { bigint:true });
    if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeNs !== after.ctimeNs || before.size !== after.size)
      throw new Error('CAS object changed during sealing');
  } finally { closeSync(fd); }
}
function hashFile(path: string) {
  const sum = createHash('sha256'); stream(path, part => { sum.update(part); }); return sum.digest('hex');
}

export function readSeal(root: string): SealReader | undefined {
  let stamp: string, signature: string;
  try { stamp = fileStamp(database(root)); signature = readFileSync(marker(root), 'utf8'); }
  catch (error: any) { if (error.code === 'ENOENT') return; throw error; }
  // Deleting an individual loose file or rewriting its bytes cannot invalidate
  // the independently sealed copy. Any write to the authority itself does.
  if (stamp !== signature) return;
  const cached = connections.get(root);
  if (cached && (cached.stamp === stamp || cached.stamp.split('/',2).join('/') === stamp.split('/',2).join('/'))) {
    cached.stamp = stamp;
    return cached.view;
  }
  forget(root);
  if (connections.size >= 16) forget(connections.keys().next().value!);
  const db = new DatabaseSync(database(root));
  try {
    db.exec('PRAGMA busy_timeout=30000; PRAGMA query_only=ON');
    const view = new SealReader(db);
    connections.set(root, { db, stamp, view });
    return view;
  } catch (error) { db.close(); throw error; }
}
export function inspectGraphSeal(root: string) {
  try {
    const bytes = statSync(database(root)).size;
    const proof = readSeal(root);
    if (!proof) return {status:'changed',bytes,objects:0,errors:['Verified graph seal changed; revalidate the store']};
    const result = proof.audit();
    return { status:result.errors.length?'corrupt':'verified', bytes, ...result };
  } catch (error:any) {
    if (error.code==='ENOENT') return {status:'absent',bytes:0,objects:0,errors:[]};
    return {status:'invalid',bytes:0,objects:0,errors:[String(error)]};
  }
}
// Keep chunk payloads in an append-ordered rowid table. The separate compact
// (id,n) index supplies lookup order without interleaving new BLOB pages with
// the payloads of unrelated old objects. Legacy WITHOUT ROWID stores accept
// the same queries and retain their existing layout.
const schema = `
  CREATE TABLE IF NOT EXISTS roots(id TEXT PRIMARY KEY,base TEXT,count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS members(root TEXT,id TEXT,PRIMARY KEY(root,id)) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS roles(root TEXT,role TEXT,id TEXT,value TEXT,PRIMARY KEY(root,role,id)) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS role_id ON roles(role,id);
  CREATE TABLE IF NOT EXISTS blobs(id TEXT PRIMARY KEY,stamp TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS bytes(id TEXT,n INTEGER,data BLOB NOT NULL,PRIMARY KEY(id,n));`;

/** Serialized independently of ref CAS. A crash between SQLite commit and the
 * stamp rename leaves an unusable proof; the next call revalidates loose data. */
export function sealDelta(root: string, delta: GraphDelta, source: (id: string)=>string) {
  mkdirSync(root, { recursive:true, mode:0o700 });
  const guard = new DatabaseSync(join(root, '.graph-guard.sqlite'));
  try {
    guard.exec('PRAGMA busy_timeout=30000; BEGIN IMMEDIATE');
    const valid = readSeal(root);
    if (valid?.graph(delta.root)) return;
    if (delta.base && !valid?.graph(delta.base)) throw new Error('Verified graph base changed, retry the operation');
    if (!valid) discardGraphSeal(root);
    const db = new DatabaseSync(database(root));
    try {
      if (!valid) chmodSync(database(root), 0o600);
      db.exec('PRAGMA busy_timeout=30000; PRAGMA cache_size=-4096; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;' + schema);
      const member = db.prepare('INSERT INTO members VALUES(?,?)');
      const add = db.prepare('INSERT INTO blobs VALUES(?,?)'), exists = db.prepare('SELECT 1 FROM blobs WHERE id=?');
      const part = db.prepare('INSERT INTO bytes VALUES(?,?,?)');
      const role = db.prepare('INSERT INTO roles VALUES(?,?,?,?)');
      for (const id of delta.added) {
        member.run(delta.root,id);
        if (exists.get(id)) continue;
        const path=source(id), digest=createHash('sha256');
        let n=0;
        const stamp=fileStamp(path);
        stream(path, bytes=>{ digest.update(bytes); part.run(id,n++,bytes); });
        if (digest.digest('hex')!==id || stamp!==fileStamp(path)) throw new Error('Corrupt object '+id);
        add.run(id,stamp);
      }
      for (const [kind, values] of delta.roles)
        for (const [id, value] of values) role.run(delta.root,kind,id,value);
      db.prepare('INSERT INTO roots VALUES(?,?,?)').run(delta.root,delta.base??null,delta.size);
      db.exec('COMMIT');
    } finally { db.close(); }
    const temp = marker(root) + '.' + randomUUID() + '.tmp';
    try { writeFileSync(temp,fileStamp(database(root)),{flag:'wx', mode:0o600}); renameSync(temp,marker(root)); }
    finally { rmSync(temp,{force:true}); }
  } finally { guard.close(); }
}
