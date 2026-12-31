import {createHash} from 'node:crypto';
import {chmodSync,lstatSync,realpathSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from '../sqlite.ts';
import {isOfficeClient} from './clients.ts';
import type {Entry} from './collect.ts';
import {digest,historyTitle,type Message} from './messages.ts';
import {HistoryFileChanged,lineReader,type HistoryLine} from './lines.ts';
import {webCoverage} from './web-coverage.ts';

export const indexName='index.sqlite';
export const sessionPath=(source:string,harness:string,profile:string,id:string)=>
  ['sessions',digest(source),harness,digest(profile,id)+'.jsonl'].join('/');
export const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/ς/g,'σ');
const lineProof=(line:string)=>createHash('sha256').update(line).digest('hex');

// Overlapping pairs cover two-character Chinese queries and substrings of
// Latin identifiers equally. Punctuation-only queries use the same exact
// verifier without a candidate filter. N-grams never decide a match alone.
export function terms(value:string,limit=Infinity){
  const result=new Set<string>();
  for(const [word] of normalize(value).matchAll(/[\p{L}\p{N}]{2,}/gu)){
    let last='';
    for(const ch of word){
      if(last)result.add(last+ch);
      if(result.size>=limit)return [...result];
      last=ch;
    }
  }
  return [...result];
}

export function epoch(time:Message['time']){
  if(!time)return null;
  const ms=typeof time==='number'?(time<1e11?time*1000:time):Date.parse(time);
  return ms>0 && ms<=8640000000000000?Math.trunc(ms):null;
}

export function checkedIndex(root:string,create=false,missing?:string){
  const file=join(root,indexName);
  if(create && !lstatSync(file,{throwIfNoEntry:false}))writeFileSync(file,'',{flag:'wx',mode:0o600});
  const stat=lstatSync(file,{throwIfNoEntry:false});
  if(!stat)throw new Error(missing??'No history index yet. Run cap recall --local for this device, or cap recall --list-hosts to see SSH choices.');
  if(!stat.isFile() || stat.nlink!==1 || (process.getuid && stat.uid!==process.getuid()))
    throw new Error('Unsafe history index');
  if(create && process.platform!=='win32' && stat.mode&0o077)chmodSync(file,0o600);
  return file;
}

// Older v1 writers insert all columns of sessions positionally. Keep titles
// optional and bind them to a specific transcript even across downgrades.
export function sessionTitles(db:DatabaseSync){
  const query=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='session_titles'").get()?
    db.prepare('SELECT title FROM session_titles WHERE sid=? AND sha=?'):undefined;
  return (id:string,sha:string)=>historyTitle(query?.get(id,sha)?.title);
}

// contentless_delete requires SQLite 3.43 and an FTS5-enabled build.
export function supportsPairs(db:DatabaseSync){
  const row=db.prepare("SELECT sqlite_version() AS version FROM pragma_module_list WHERE name='fts5'").get();
  if(!row)return false;
  const [major,minor]=String(row.version).split('.').map(Number);
  return major>3 || major===3 && minor>=43;
}

function rebuildPairs(db:DatabaseSync,root:string){
  const reader=lineReader(realpathSync(root));
  try{
    const rows=db.prepare('SELECT s.id,s.path,s.source,s.harness,m.rowid,m.start,m.size,m.proof '+
      'FROM messages m JOIN sessions s ON s.id=m.sid ORDER BY m.sid,m.line');
    const insert=db.prepare('INSERT INTO pairs(rowid,token) VALUES (?,?)');
    for(const row of rows.iterate() as unknown as Iterable<HistoryLine & {rowid:number}>){
      let message:Message;
      try{message=reader.read(row);}
      catch(error){
        // An unavailable retained source must not roll back a local refresh.
        if(error instanceof HistoryFileChanged ||
          ['ENOENT','ENOTDIR','EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code??''))return false;
        throw error;
      }
      insert.run(row.rowid,terms(message.text).join(' '));
    }
    return true;
  }finally{reader.close();}
}

// One profile, null for every profile, or the single profile found absent.
export type Refreshed=string|{absent:string}|null;
interface Scan {
  finished:string;
  status:string;
  // Source -> client -> profiles a refresh may retire.
  refreshed:ReadonlyMap<string,ReadonlyMap<string,Refreshed>>;
  retained?:ReadonlySet<string>;
}

// The index is disposable. JSONL remains the only copy of message text.
// A row points to one UTF-8 line, never an arbitrary path supplied by a host.
export function beginIndex(root:string,run:string){
  const db=new DatabaseSync(checkedIndex(root,true));
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    db.exec('CREATE TABLE IF NOT EXISTS state (version INTEGER PRIMARY KEY,run TEXT,fts INTEGER);'+
      'CREATE TABLE IF NOT EXISTS office_profiles (sid TEXT PRIMARY KEY,profile TEXT,native_id TEXT);'+
      'CREATE TABLE IF NOT EXISTS session_titles (sid TEXT PRIMARY KEY,sha TEXT,title TEXT);'+
      'CREATE TABLE IF NOT EXISTS history_links (child TEXT PRIMARY KEY,parent TEXT);'+
      'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, source TEXT, harness TEXT, project TEXT, '+
      'agent INTEGER,path TEXT UNIQUE,sha TEXT,seen TEXT,gaps TEXT);'+
      'CREATE INDEX IF NOT EXISTS content ON sessions(harness,sha);'+
      'CREATE TABLE IF NOT EXISTS messages (sid TEXT,line INTEGER,role TEXT,at INTEGER,start INTEGER,size INTEGER,'+
      'proof TEXT,identity TEXT,side INTEGER, UNIQUE(sid,line));'+
      'CREATE INDEX IF NOT EXISTS chronology ON messages(at DESC);');
    const previous=db.prepare('SELECT * FROM state').get();
    if(previous && previous.version!==1)throw new Error('Unsupported history index version');
    // seen doubles as a scan identifier. Two fast local runs can share a
    // clock tick, especially when only a handful of sessions have changed.
    if(typeof previous?.run==='string' && previous.run>=run){
      const last=Date.parse(previous.run);
      if(Number.isFinite(last) && last<8.64e15)run=new Date(last+1).toISOString();
    }
    // A writer without FTS commits fts=0 with its changes. Until a capable
    // writer rebuilds all retained sources, readers must ignore old postings.
    const fts=supportsPairs(db);
    const rebuild=fts && !!previous && previous.fts!==1;
    if(fts && (!previous || rebuild)){
      if(rebuild)db.exec('DROP TABLE IF EXISTS pairs');
      db.exec("CREATE VIRTUAL TABLE pairs USING fts5(token,tokenize='ascii',content='',contentless_delete=1,detail=none)");
    }
    const insertSession=db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET '+
      'project=excluded.project,agent=excluded.agent,sha=excluded.sha,seen=excluded.seen,gaps=excluded.gaps');
    const insert=db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?)');
    const post=fts&&!rebuild?db.prepare('INSERT INTO pairs(rowid,token) VALUES (?,?)'):undefined;
    const exists=db.prepare('SELECT sha FROM sessions WHERE id=?');
    const dropPairs=fts&&!rebuild?db.prepare('DELETE FROM pairs WHERE rowid IN (SELECT rowid FROM messages WHERE sid=?)'):undefined;
    const dropRows=db.prepare('DELETE FROM messages WHERE sid=?');
    const link=db.prepare('INSERT OR REPLACE INTO history_links VALUES(?,?)');
    const profile=db.prepare('INSERT OR REPLACE INTO office_profiles VALUES(?,?,?)');
    const dropProfile=db.prepare('DELETE FROM office_profiles WHERE sid=?');
    const unlink=db.prepare('DELETE FROM history_links WHERE child=?');
    const setTitle=db.prepare('INSERT OR REPLACE INTO session_titles VALUES(?,?,?)');
    const dropTitle=db.prepare('DELETE FROM session_titles WHERE sid=?');
    const dropSession=db.prepare('DELETE FROM sessions WHERE id=?');
    // FTS5 deletion can leave a 64-bit internal rowid on the connection.
    // node:sqlite reports lastInsertRowid even on subsequent DELETEs.
    for(const stmt of [dropPairs,dropRows,dropProfile,unlink,dropTitle,dropSession])stmt?.setReadBigInts?.(true);
    const clear=(id:string)=>{dropPairs?.run(id);dropRows.run(id);};
    const add=(entry:Entry,messages:Message[])=>{
      const id=digest(entry.path);
      const old=exists.get(id);
      if(entry.linkedParent)link.run(id,digest(sessionPath(entry.source,entry.harness,entry.profile,entry.linkedParent)));
      else if(old)unlink.run(id);
      insertSession.run(id,entry.source,entry.harness,entry.project??null,Number(!!entry.subagent),entry.path,
        entry.sha256,run,JSON.stringify(entry.gaps));
      // The existing profile table also scopes a refresh to one Roam instance.
      if(isOfficeClient(entry.harness)||entry.harness==='pi-roam')profile.run(id,entry.profile,entry.id);
      const title=historyTitle(entry.title);
      if(title)setTitle.run(id,entry.sha256,title);
      else if(old)dropTitle.run(id);
      if(old?.sha===entry.sha256)return;
      if(old)clear(id);
      let start=0;
      for(const [i,message] of messages.entries()){
        const line=JSON.stringify(message)+'\n',size=Buffer.byteLength(line);
        const proof=lineProof(line);
        const at=epoch(message.time);
        // An inherited Codex event has the original timestamp, role and
        // body. Never merge undated repetitions or repeated turns in one log.
        const identity=entry.harness==='codex' && at?digest(entry.source,String(at),message.role,message.text):digest(id,String(i));
        const row=insert.run(id,i+1,message.role,at,start,size,proof,identity,Number(!!message.sidechain));
        post?.run(row.lastInsertRowid,terms(message.text).join(' '));
        start+=size;
      }
    };
    const same=db.prepare('SELECT 1 FROM sessions WHERE harness=? AND sha=? LIMIT 1');
    function coversWindow(sid:string,messages:Message[]){
      // Browser message IDs encode the conversation and original position.
      // The line proof also checks the role, text, timestamp and time basis.
      const expected=messages.map(message=>lineProof(JSON.stringify(message)+'\n'));
      const rows=db.prepare('SELECT proof FROM messages WHERE sid=? ORDER BY line');
      let next=0;
      for(const row of rows.iterate(sid)){
        if(row.proof!==expected[next])continue;
        if(++next===expected.length)return true;
      }
      return false;
    }
    function refreshDuplicate(entry:Entry,messages:Message[]){
      const {source,harness,profile,id,sha256}=entry;
      const title=historyTitle(entry.title);
      // A rolling year can drop older turns. Apply a rename to the original
      // transcript before a matching, hidden subset can claim the title.
      if(title && source==='import:browser' && entry.gaps.includes('date-filtered')){
        const sid=digest(entry.path),original=exists.get(sid)?.sha;
        if(original && original!==sha256 && coversWindow(sid,messages)){
          setTitle.run(sid,original,title);
          return true;
        }
      }
      if(!same.get(harness,sha256))return false;
      // A duplicate body from another account cannot rename this chat.
      // A prior --keep-both import may have used a version-specific path.
      if(title){
        for(const path of [entry.path,sessionPath(source,harness,profile,digest(id,sha256))]){
          const sid=digest(path);
          if(exists.get(sid)?.sha===sha256){setTitle.run(sid,sha256,title);break;}
        }
      }
      return true;
    }
    return {run,add,db,web:()=>webCoverage(db),refreshDuplicate,
      existing:(entry:Entry)=>exists.get(digest(entry.path))?.sha,
      close:()=>db.close(),finish(scan?:Scan){
      for(const [source,clients] of scan?.refreshed??[]){
        const stale=db.prepare('SELECT s.id,s.harness,p.profile,l.parent FROM sessions s LEFT JOIN office_profiles p ON s.id=p.sid '+
          'LEFT JOIN history_links l ON s.id=l.child WHERE source=? AND seen<>?');
        for(const row of stale.all(source,run)){
          const owner=clients.get(String(row.harness));
          if(owner && typeof owner==='object'){if(owner.absent!==row.profile)continue;}
          else if(owner===undefined || owner!==null && owner!==row.profile)continue;
          if(scan?.retained?.has(String(row.parent??row.id)))continue;
          if(row.profile)dropProfile.run(row.id);
          clear(String(row.id));
          unlink.run(row.id);
          dropTitle.run(row.id);
          dropSession.run(row.id);
        }
      }
      // Imports share this index. Only an actual local collection can refresh
      // its date. Keep this small receipt in the same transaction as the rows.
      if(scan){
        db.exec('CREATE TABLE IF NOT EXISTS local_scan (id INTEGER PRIMARY KEY,run TEXT,finished TEXT,status TEXT)');
        db.prepare('INSERT OR REPLACE INTO local_scan VALUES (1,?,?,?)').run(run,scan.finished,scan.status);
      }
      const deferred=rebuild && !rebuildPairs(db,root);
      if(deferred)db.exec('DROP TABLE pairs');
      db.prepare('INSERT OR REPLACE INTO state VALUES (1,?,?)').run(scan?run:previous?.run??run,Number(fts && !deferred));
      db.exec('COMMIT');
      return deferred;
    }};
  }catch(error){db.close();throw error;}
}
