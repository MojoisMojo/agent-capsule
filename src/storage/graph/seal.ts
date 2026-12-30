import {syncDirectory} from '../../platform/fs.ts';
// The seal is an independently readable copy of verified content. A loose file
// can change in place without changing its directory timestamp. A root-only
// "verified" bit would consequently be insufficient for publishing that root.
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, constants, fstatSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readSync,
  renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {appendJournal,createJournal,flushJournal,journalPath,journalStillEndsAt,readJournal,type Journal} from './journal.ts';
import {encodeTail, loadTail, tailName, TailReader, writeTail, type Tail} from './tail.ts';
import {statForHandle} from '../../session-io.ts';
import { DatabaseSync, sqliteBlob } from '../../sqlite.ts';
import {onStoreIdle} from '../../store-activity.ts';
import type {GraphDelta, SealReader, VerifiedGraph} from './types.ts';

function fileStamp(path: string, byHandle=false): string {
  const s = byHandle ? statForHandle(path) : statSync(path, { bigint: true });
  return [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs, s.mode].join('/');
}
const database = (root: string) => join(root, '.graph-v1.sqlite');
// On Windows Server 2025, Node 22.13 stat(path).dev can disagree with Bun.
// Both runtimes report the same volume ID for an open handle.
const databaseStamp = (root:string) => fileStamp(database(root),true);
const marker = (root: string) => join(root, '.graph-v1.stamp');
type CachedReader = SealReader & { close():void };
type ReadSql = <T>(query:(reader:SqlSealReader)=>T)=>T;
const connections = new Map<string, { stamp:string; baseStamp:string; sql:CachedReader; revision:string; view:SealReader; journal?:Journal }>();
const localFlushes = new Map<string,{epoch:string; digest:string}>();
function rememberFlush(root:string, epoch:string, digest:string) {
  if (localFlushes.size>=16) localFlushes.delete(localFlushes.keys().next().value!);
  localFlushes.set(root,{epoch,digest});
}
const hierarchy = 'WITH RECURSIVE chain(id) AS (SELECT ? UNION ALL SELECT g.base FROM roots g JOIN chain c ON c.id=g.id WHERE g.base IS NOT NULL)';
// POSIX iterators can keep using an unlinked database. Windows graph views
// borrow a connection per page, so eviction can release the handle immediately.
function evict(root:string,exclusive=false) {
  if (exclusive || process.platform==='win32') connections.get(root)?.sql.close();
  connections.delete(root);
}
export function closeGraphSeal(root: string) {
  evict(root,true);
  localFlushes.delete(root);
}
function tailFiles(root:string):string[] {
  try { return readdirSync(root).filter(name=>/^\.graph-v1\.tail\.[a-f0-9]{64}(?:\.[a-f0-9-]{36}\.tmp)?$/.test(name) || /^\.graph-v1\.journal\.[a-f0-9]{32}$/.test(name)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code==='ENOENT') return []; throw error; }
}
export function graphSealBytes(root: string) {
  let size=0;
  for (const path of [database(root),...tailFiles(root).map(file=>join(root,file))]) {
    try { size+=statSync(path).size; }
    catch(error) { if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error; }
  }
  return size;
}
export function discardGraphSeal(root: string, exclusive=false) {
  evict(root,exclusive);
  localFlushes.delete(root);
  rmSync(marker(root), { force: true });
  for (const file of tailFiles(root)) rmSync(join(root,file),{force:true});
  for (const suffix of ['', '-journal', '-shm', '-wal']) rmSync(database(root) + suffix, { force: true });
}

class SqlSealReader implements SealReader {
  private readonly size;
  private readonly member;
  private readonly roleIn;
  private readonly page;
  private readonly lineage;
  private readonly ancestor;

  private readonly file;
  private readonly blob;
  private readonly blobIds;
  private readonly parts;
  close(){this.db.close();}
  constructor(private db: DatabaseSync) {
    this.size = db.prepare('SELECT count FROM roots WHERE id=?');
    this.member = db.prepare(hierarchy + ' SELECT 1 FROM members m JOIN chain c ON c.id=m.root WHERE m.id=? LIMIT 1');
    this.roleIn = db.prepare(hierarchy + ' SELECT value FROM roles r JOIN chain c ON c.id=r.root WHERE r.role=? AND r.id=? LIMIT 1');
    this.ancestor = db.prepare(hierarchy + ' SELECT 1 FROM chain WHERE id=? LIMIT 1');
    this.page = db.prepare('SELECT id FROM members WHERE root=? AND id>? ORDER BY id LIMIT 256');
    this.lineage = db.prepare('SELECT base FROM roots WHERE id=?');
    this.file = db.prepare("SELECT 1 FROM roles WHERE role='file' AND id=? LIMIT 1");
    this.blob = db.prepare('SELECT stamp FROM blobs WHERE id=?');
    this.blobIds = db.prepare('SELECT id FROM blobs');
    this.parts = db.prepare('SELECT data FROM bytes WHERE id=? ORDER BY n');
  }
  hasCopy(id: string) { return !!this.blob.get(id); }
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
  graph(root: string, read:ReadSql=query=>query(this)): VerifiedGraph | undefined {
    const result = this.size.get(root);
    if (!result) return;
    return { root, size: Number(result.count), has(id) { return read(r=>!!r.member.get(root,id)); },
      *ids(base) {
        if (base === root) return;
        const exclude = base && read(r=>!r.ancestor.get(root,base) && r.size.get(base)) ? base : undefined;
        let current: string | undefined = root;
        while (current && current !== base) {
          const head:string=current;
          let cursor = '';
          while (true) {
            // Finish all SQL work for a page before yielding to the network.
            const page = read(r=>{
              const rows=r.page.all(head,cursor);
              const ids:string[]=[];
              for (const row of rows) {
                cursor=String(row.id);
                if (!exclude || !r.member.get(exclude,cursor)) ids.push(cursor);
              }
              return {ids,more:rows.length===256};
            });
            yield* page.ids;
            if (!page.more) break;
          }
          current = read(r=>r.lineage.get(head)?.base as string | undefined);
        }
      } };
  }
  audit() {
    const errors: string[] = [];
    let objects = 0;
    // Node 22.13 iterators do not retain their StatementSync. Keep both
    // statements on the reader while hashing the nested byte streams.
    for (const obj of this.blobIds.iterate()) {
      const id = String(obj.id), hash = createHash('sha256');
      for (const row of this.parts.iterate(id)) hash.update(sqliteBlob(row.data));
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
        const data = sqliteBlob(row.data);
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

function openSql(root:string,expectedStamp?:string) {
  const db=new DatabaseSync(database(root));
  try {
    db.exec('PRAGMA busy_timeout=30000; PRAGMA query_only=ON');
    if (expectedStamp && databaseStamp(root)!==expectedStamp) throw new Error('Graph seal changed during read');
    return new SqlSealReader(db);
  } catch(error) {db.close();throw error;}
}

// A graph or a capture predicate can outlive its store operation. Cache the
// view, but only keep the Windows SQLite handle while an operation owns it.
function windowsReader(root:string, stamp:string):CachedReader {
  let active:SqlSealReader|undefined, unsubscribe:(()=>void)|undefined;
  function close() {
    unsubscribe?.();
    unsubscribe=undefined;
    const reader=active;
    active=undefined;
    reader?.close();
  }
  function read<T>(query:(reader:SqlSealReader)=>T):T {
    if (active) return query(active);
    const current=databaseStamp(root);
    if (current!==stamp) {
      // Consolidation can append to the same database between pages. Only
      // resume if its new stamp is authenticated and the file identity agrees.
      const [dev,ino]=stamp.split('/');
      if (!current.startsWith(dev+'/'+ino+'/') || !readSeal(root) || connections.get(root)?.stamp!==current)
        throw new Error('Graph seal changed during read');
    }
    const reader=openSql(root,current);
    // An evicted view must not pin a handle that discardGraphSeal cannot find.
    if (connections.get(root)?.sql===view && (unsubscribe=onStoreIdle(root,close))) {
      active=reader;
      return query(reader);
    }
    try {return query(reader);}
    finally {reader.close();}
  }
  const view:CachedReader={close,
    graph:id=>read(r=>r.graph(id,read)),
    hasCopy:id=>read(r=>r.hasCopy(id)),
    fileVerified:id=>read(r=>r.fileVerified(id)),
    filesVerified:ids=>read(r=>r.filesVerified(ids)),
    role:(base,kind,id)=>read(r=>r.role(base,kind,id)),
    inheritedRoleIds:(base,kind,ids)=>read(r=>r.inheritedRoleIds(base,kind,ids)),
    path:(id,loose)=>read(r=>r.path(id,loose)),
    audit:()=>read(r=>r.audit()),
  };
  return view;
}

function stream(path: string, consume: (part: Buffer) => void) {
  const fd = openSync(path, 'r');
  try {
    const before = fstatSync(fd, { bigint: true });
    const buffer = Buffer.allocUnsafe(256 * 1024);
    for (let n; (n = readSync(fd, buffer, 0, buffer.length, null)) !== 0;) consume(buffer.subarray(0, n));
    const after = statForHandle(path);
    if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeNs !== after.ctimeNs || before.size !== after.size)
      throw new Error('CAS object changed during sealing');
  } finally { closeSync(fd); }
}
function hashFile(path: string) {
  const sum = createHash('sha256'); stream(path, part => { sum.update(part); }); return sum.digest('hex');
}

export function readSeal(root: string): SealReader | undefined {
  try {
    const stamp=databaseStamp(root);
    const view=readStampedSeal(root,stamp,stamp);
    if (view || process.platform!=='win32') return view;
    // Accept an older path-based marker only if it matches the complete
    // legacy stat and the handle agrees on every field except the volume ID.
    const legacy=fileStamp(database(root));
    if (legacy!==stamp && legacy.slice(legacy.indexOf('/'))===stamp.slice(stamp.indexOf('/')))
      return readStampedSeal(root,stamp,legacy);
  } catch(error) {
    if ((error as NodeJS.ErrnoException).code!=='ENOENT') throw error;
  }
}

function readStampedSeal(root:string,stamp:string,baseStamp:string):SealReader|undefined {
  try {
    let digest:string|undefined, epoch:string|undefined;
    const fd=openSync(marker(root),constants.O_RDONLY|(constants.O_NOFOLLOW ?? 0));
    try {
      const st=fstatSync(fd,{bigint:true});
      if (!st.isFile()) return;
      // Legacy markers contain the SQLite stamp (optionally a tail digest).
      // A new marker is a second hard link to the already-synced proof. Its
      // independently named inode authenticates the digest in the first line.
      const linked=st.size>256n;
      const prefix=Buffer.alloc(linked?65:Number(st.size));
      let at=0;
      while (at<prefix.length) {
        const count=readSync(fd,prefix,at,prefix.length-at,null);
        if (!count) return;
        at+=count;
      }
      if (linked) {
        digest=prefix.toString('ascii',0,64);
        if (prefix[64]!==10 || !/^[a-f0-9]{64}$/.test(digest)) return;
        const alias=statForHandle(join(root,tailName+'.'+digest));
        if (alias.dev!==st.dev || alias.ino!==st.ino) return;
      } else {
        const [expected, legacyDigest, extra]=prefix.toString('utf8').split('\n');
        if (expected!==baseStamp || extra!==undefined) return;
        if (legacyDigest?.startsWith('journal1/')) {
          epoch=legacyDigest.slice(9);
          if (!/^[a-f0-9]{32}$/.test(epoch)) return;
        } else {
          if (legacyDigest!==undefined && !/^[a-f0-9]{64}$/.test(legacyDigest)) return;
          digest=legacyDigest;
        }
      }
    } finally {closeSync(fd);}
    const file=epoch ? journalPath(root,epoch) : digest ? join(root,tailName+'.'+digest) : undefined;
    const key=baseStamp+'/'+(epoch ?? digest)+'/';
    const revision=file ? key+fileStamp(file) : baseStamp;
    const cached=connections.get(root);
    if (cached?.stamp===stamp && cached.revision===revision && (!cached.journal || journalStillEndsAt(root,cached.journal))) return cached.view;
    const journal=epoch ? readJournal(root,epoch,baseStamp) : undefined;
    const tail=journal ? journal.tail : file ? loadTail(file,baseStamp,digest!) : undefined;
    if (file && revision!==key+fileStamp(file)) return;
    let sql=cached?.stamp===stamp ? cached.sql : undefined;
    if (!sql) {
      if (cached) evict(root);
      sql=process.platform==='win32' ? windowsReader(root,stamp) : openSql(root);
    }
    const view=tail ? new TailReader(sql,tail,(journal?.digest ?? digest)!,fileStamp) : sql;
    if (!cached && connections.size>=16) evict(connections.keys().next().value!);
    connections.set(root,{stamp,baseStamp,revision,sql,view,journal});
    return view;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code==='ENOENT' || (error instanceof Error && /^(Graph tail|Invalid graph tail)/.test(error.message))) return;
    throw error;
  }
}
export function confirmJournalRef(root:string, image:string) {
  const proof=readSeal(root);
  const state=connections.get(root)?.journal;
  if (!(proof instanceof TailReader) || !state?.tail || !state.digest ||
      !state.tail.graphs.some(graph=>graph.root===image)) return;
  const local=localFlushes.get(root);
  if (local?.epoch===state.epoch && local.digest===state.digest) return;
  flushJournal(root,state.epoch);
  rememberFlush(root,state.epoch,state.digest);
}

export function inspectGraphSeal(root: string) {
  try {
    statSync(database(root));
    const bytes = graphSealBytes(root);
    const proof = readSeal(root);
    if (!proof) return {status:'changed',bytes,objects:0,errors:['Verified graph seal changed; revalidate the store']};
    const result = proof.audit();
    if (connections.get(root)?.journal?.damaged) result.errors.push('Damaged graph journal frame');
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

function publishStamp(root:string, value:string, durable:boolean, tailFile?:string) {
  const temp=marker(root)+'.'+randomUUID()+'.tmp';
  try {
    if (tailFile) {
      // Both names refer to the immutable bytes writeTail already flushed.
      // One directory flush then persists the alias and the pointer switch.
      linkSync(tailFile,temp);
    } else {
      const fd=openSync(temp,'wx',0o600);
      try {
        writeFileSync(fd,value);
        if (durable) fsyncSync(fd);
      } finally {closeSync(fd);}
    }
    renameSync(temp,marker(root));
    if(durable)syncDirectory(root);
  } finally {rmSync(temp,{force:true});}
}

/** The independent tail packs owned by older readers remain readable in memory.
 * Consolidate every admitted branch, typed role and backup byte before retiring it. */
function consolidate(db:DatabaseSync,tail:Tail) {
  const root=db.prepare('INSERT INTO roots VALUES(?,?,?)'), member=db.prepare('INSERT INTO members VALUES(?,?)');
  const role=db.prepare('INSERT INTO roles VALUES(?,?,?,?)'), blob=db.prepare('INSERT INTO blobs VALUES(?,?)');
  const part=db.prepare('INSERT INTO bytes VALUES(?,0,?)');
  for (const obj of tail.objects) {
    const bytes=Buffer.from(obj.data,'base64');
    if (createHash('sha256').update(bytes).digest('hex')!==obj.id) throw new Error('Corrupt sealed object '+obj.id);
    blob.run(obj.id,obj.stamp);
    if (bytes.length) part.run(obj.id,bytes);
  }
  for (const g of tail.graphs) {
    root.run(g.root,g.base,g.size);
    for (const id of g.added) member.run(g.root,id);
    for (const [kind, entries] of g.roles) for (const [id,value] of entries) role.run(g.root,kind,id,value);
  }
}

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
    const tail=valid instanceof TailReader ? valid.tail : undefined;
    const journal=valid ? connections.get(root)?.journal : undefined;
    const previous=!journal && valid instanceof TailReader ? valid.digest : undefined;
    if (valid && delta.base) {
      // Keep a journal's original base stamp until consolidation replaces its marker.
      const stamp=journal ? connections.get(root)!.baseStamp : databaseStamp(root);
      const body=encodeTail(stamp,tail,delta,source,fileStamp,id=>valid.hasCopy(id));
      if (body && journal && appendJournal(root,journal,body)) {
        rememberFlush(root,journal.epoch,createHash('sha256').update(body).digest('hex'));
        return;
      }
      if (body && !journal) {
        const digest=writeTail(root,body);
        publishStamp(root,stamp,true,join(root,tailName+'.'+digest));
        if (previous && previous!==digest) rmSync(join(root,tailName+'.'+previous),{force:true});
        return;
      }
    }
    if (!valid) discardGraphSeal(root);
    const db = new DatabaseSync(database(root));
    try {
      if (!valid) chmodSync(database(root), 0o600);
      db.exec('PRAGMA busy_timeout=30000; PRAGMA cache_size=-4096; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;' + schema);
      if (tail) consolidate(db,tail);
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
    const stamp=databaseStamp(root);
    // Bound the two-MiB reservation to at most 1/16 of the verified database.
    const epoch=statSync(database(root)).size>=32*1024*1024 ? createJournal(root) : undefined;
    publishStamp(root,epoch ? stamp+'\njournal1/'+epoch : stamp,!!(epoch || tail || journal));
    if (journal) rmSync(journalPath(root,journal.epoch),{force:true});
    if (previous) rmSync(join(root,tailName+'.'+previous),{force:true});
  } finally { guard.close(); }
}
