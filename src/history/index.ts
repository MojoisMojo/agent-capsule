import {createHash} from 'node:crypto';
import {chmodSync,lstatSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from '../sqlite.ts';
import {isOfficeClient} from './options.ts';
import type {Entry} from './collect.ts';
import {digest,type Message} from './messages.ts';

export const indexName='index.sqlite';
export const sessionPath=(source:string,harness:string,profile:string,id:string)=>
  ['sessions',digest(source),harness,digest(profile,id)+'.jsonl'].join('/');
export const normalize=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/ς/g,'σ');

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

export function checkedIndex(root:string,create=false){
  const file=join(root,indexName);
  if(create && !lstatSync(file,{throwIfNoEntry:false}))writeFileSync(file,'',{flag:'wx',mode:0o600});
  const stat=lstatSync(file,{throwIfNoEntry:false});
  if(!stat)throw new Error('No history index yet. Run cap recall --local for this device, or cap recall --list-hosts to see SSH choices.');
  if(!stat.isFile() || stat.nlink!==1 || (process.getuid && stat.uid!==process.getuid()))
    throw new Error('Unsafe history index');
  if(create && process.platform!=='win32' && stat.mode&0o077)chmodSync(file,0o600);
  return file;
}

// The index is disposable. JSONL remains the only copy of message text.
// A row points to one UTF-8 line, never an arbitrary path supplied by a host.
export function beginIndex(root:string,run:string){
  const db=new DatabaseSync(checkedIndex(root,true));
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    db.exec('CREATE TABLE IF NOT EXISTS state (version INTEGER PRIMARY KEY,run TEXT,fts INTEGER);'+
      'CREATE TABLE IF NOT EXISTS office_profiles (sid TEXT PRIMARY KEY,profile TEXT,native_id TEXT);'+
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
    let fts=previous?.fts===1;
    if(!previous){
      try{
        db.exec("CREATE VIRTUAL TABLE pairs USING fts5(token,tokenize='ascii',content='',contentless_delete=1,detail=none)");
        fts=true;
      }catch{/* Older SQLite releases can search the same JSONL offsets directly. */}
    }
    const insertSession=db.prepare('INSERT INTO sessions VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET '+
      'project=excluded.project,agent=excluded.agent,sha=excluded.sha,seen=excluded.seen,gaps=excluded.gaps');
    const insert=db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?)');
    const post=fts?db.prepare('INSERT INTO pairs(rowid,token) VALUES (?,?)'):undefined;
    const exists=db.prepare('SELECT sha FROM sessions WHERE id=?');
    const dropPairs=fts?db.prepare('DELETE FROM pairs WHERE rowid IN (SELECT rowid FROM messages WHERE sid=?)'):undefined;
    const dropRows=db.prepare('DELETE FROM messages WHERE sid=?');
    const link=db.prepare('INSERT OR REPLACE INTO history_links VALUES(?,?)');
    const profile=db.prepare('INSERT OR REPLACE INTO office_profiles VALUES(?,?,?)');
    const unlink=db.prepare('DELETE FROM history_links WHERE child=?');
    const clear=(id:string)=>{dropPairs?.run(id);dropRows.run(id);};
    const add=(entry:Entry,messages:Message[])=>{
      const id=digest(entry.path);
      const old=exists.get(id);
      if(entry.linkedParent)link.run(id,digest(sessionPath(entry.source,entry.harness,entry.profile,entry.linkedParent)));
      else if(old)unlink.run(id);
      insertSession.run(id,entry.source,entry.harness,entry.project??null,Number(!!entry.subagent),entry.path,
        entry.sha256,run,JSON.stringify(entry.gaps));
      if(isOfficeClient(entry.harness))profile.run(id,entry.profile,entry.id);
      if(old?.sha===entry.sha256)return;
      if(old)clear(id);
      let start=0;
      for(const [i,message] of messages.entries()){
        const line=JSON.stringify(message)+'\n',size=Buffer.byteLength(line);
        const proof=createHash('sha256').update(line).digest('hex');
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
    return {run,add,has:(entry:Entry)=>!!same.get(entry.harness,entry.sha256),
      existing:(entry:Entry)=>exists.get(digest(entry.path))?.sha,
      close:()=>db.close(),finish(completeSources?:string[],local?:{finished:string;status:string;office?:Map<string,string>}){
      // Keep the last successful snapshot of offline or unselected hosts.
      // A successful rescan retires conversations no longer in that source.
      for(const source of completeSources??[]){
        const stale=db.prepare('SELECT s.id,s.harness,p.profile FROM sessions s LEFT JOIN office_profiles p ON s.id=p.sid WHERE source=? AND seen<>?');
        for(const row of stale.all(source,run)){
          // A native scan never owns opt-in history. An office refresh owns
          // just the selected profiles, even if a different account was seen last.
          if(source==='local' && (local?.office?
            !local.office.has(String(row.harness)) || local.office.get(String(row.harness))!==row.profile:
            isOfficeClient(row.harness)))continue;
          if(row.profile)db.prepare('DELETE FROM office_profiles WHERE sid=?').run(row.id);
          clear(String(row.id));
          unlink.run(row.id);
          db.prepare('DELETE FROM sessions WHERE id=?').run(row.id);
        }
      }
      // Imports share this index. Only an actual local collection can refresh
      // its date. Keep this small receipt in the same transaction as the rows.
      if(local){
        db.exec('CREATE TABLE IF NOT EXISTS local_scan (id INTEGER PRIMARY KEY,run TEXT,finished TEXT,status TEXT)');
        db.prepare('INSERT OR REPLACE INTO local_scan VALUES (1,?,?,?)').run(run,local.finished,local.status);
      }
      db.prepare('INSERT OR REPLACE INTO state VALUES (1,?,?)').run(completeSources?run:previous?.run??run,Number(fts));
      db.exec('COMMIT');
    }};
  }catch(error){db.close();throw error;}
}
