import type {DatabaseSync} from '../sqlite.ts';
import {digest,type Message} from './messages.ts';
import type {Session} from './read.ts';

// A title, a prompt alone, or the position in a sidebar is insufficient.
// Match a complete, unique question AND answer from the same service.
// Keep originals untouched so later imports can invalidate ambiguous pairs.
export function webDateIndex(db:DatabaseSync,existing:()=>Iterable<Session>){
  const migrate=!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='web_previews'").get();
  db.exec('CREATE TABLE IF NOT EXISTS web_turns (sid TEXT,line INTEGER,pair TEXT,preview INTEGER,PRIMARY KEY(sid,line));'+
    'CREATE INDEX IF NOT EXISTS web_pair ON web_turns(pair);'+
    'CREATE TABLE IF NOT EXISTS web_previews (sid TEXT PRIMARY KEY,body TEXT,dated INTEGER);'+
    'CREATE INDEX IF NOT EXISTS preview_body ON web_previews(body,dated);'+
    'CREATE TABLE IF NOT EXISTS web_dates (sid TEXT,line INTEGER,at INTEGER,hidden INTEGER,activity INTEGER,PRIMARY KEY(sid,line));');
  if(!db.prepare('PRAGMA table_info(web_dates)').all().some(row=>row.name==='activity'))
    db.exec('ALTER TABLE web_dates ADD COLUMN activity INTEGER');
  const insert=db.prepare('INSERT OR IGNORE INTO web_turns VALUES(?,?,?,?)');
  const snapshot=db.prepare('INSERT INTO web_previews VALUES(?,?,?)');
  function add(sid:string,harness:string,flags:readonly string[],messages:Message[]){
    const preview=Number(flags.includes('visible-only'));
    // Browser message IDs include the conversation and position. Never
    // collapse repeated text from different chats or actual edits.
    if(preview){
      const body=digest(harness,...messages.map(m=>digest(m.id,m.role,m.text)));
      snapshot.run(sid,body,messages.filter(m=>m.time!==null).length);
    }
    for(let i=1;i<messages.length;i++){
      const a=messages[i-1],b=messages[i];
      if(a.role!=='user'||b.role!=='assistant'||a.sidechain||b.sidechain)continue;
      const question=a.text.trim(),answer=b.text.trim();
      // Short exchanges are especially prone to accidental matches.
      if(!question||!answer||question.length+answer.length<32)continue;
      insert.run(sid,i,digest(harness,question,answer),preview);
    }
  }
  if(migrate)for(const session of existing())add(session.id,session.harness,session.gaps,session.messages);
  function reconcile(){
    db.exec(`
      DELETE FROM web_dates;
      -- A later capture may fill missing dates. Hide the weaker copy only
      -- when the better one agrees with every previously known timestamp.
      INSERT INTO web_dates
      SELECT m.sid,m.line,NULL,1,0 FROM messages m WHERE m.sid IN (
        SELECT p.sid FROM web_previews p JOIN web_previews n ON p.body=n.body AND n.dated>p.dated
        WHERE NOT EXISTS (
          SELECT 1 FROM messages a LEFT JOIN messages b ON b.sid=n.sid AND b.line=a.line
          WHERE a.sid=p.sid AND a.at IS NOT NULL AND a.at IS NOT b.at
        )
      );
      WITH visible AS (
        SELECT t.* FROM web_turns t WHERE NOT EXISTS (
          SELECT 1 FROM web_dates h WHERE h.sid=t.sid AND h.line=t.line AND h.hidden=1
        )
      ), unique_pairs AS (
        SELECT pair FROM visible GROUP BY pair HAVING count(*)=2 AND sum(preview)=1
      ), matches AS (
        SELECT p.sid AS ps,p.line AS pl,d.sid AS ds,d.line AS dl,q.at AS asked,a.at AS answered,
          s.harness='gemini' AND instr(s.gaps,'"single-turn"')>0 AS activity
        FROM unique_pairs u
        JOIN visible p ON p.pair=u.pair AND p.preview=1
        JOIN visible d ON d.pair=u.pair AND d.preview=0
        JOIN sessions s ON s.id=d.sid
        JOIN messages q ON q.sid=d.sid AND q.line=d.line
        JOIN messages a ON a.sid=d.sid AND a.line=d.line+1
        JOIN messages x ON x.sid=p.sid AND x.line=p.line
        JOIN messages y ON y.sid=p.sid AND y.line=p.line+1
        WHERE q.at IS NOT NULL AND a.at IS NOT NULL AND q.at<=a.at
          AND (x.at IS NULL OR x.at=q.at) AND (y.at IS NULL OR y.at=a.at)
      )
      INSERT INTO web_dates
      SELECT ps,pl,asked,0,activity FROM matches UNION ALL SELECT ps,pl+1,answered,0,activity FROM matches
      UNION ALL SELECT ds,dl,asked,1,activity FROM matches UNION ALL SELECT ds,dl+1,answered,1,activity FROM matches;
    `);
  }
  return {add,reconcile};
}

// Source-specific and explicit-session reads still expose the originals.
export function historyMessages(db:DatabaseSync,showCopies=false){
  const fields=db.prepare('PRAGMA table_info(web_dates)').all();
  if(!fields.length)return 'messages';
  const activity=fields.some(row=>row.name==='activity')?'d.activity':'NULL';
  return '(SELECT m.rowid AS rowid,m.sid,m.line,m.role,coalesce(d.at,m.at) AS at,m.start,m.size,m.proof,m.identity,m.side,'+
    activity+' AS activity '+
    'FROM messages m LEFT JOIN web_dates d ON d.sid=m.sid AND d.line=m.line'+
    (showCopies?'':' WHERE coalesce(d.hidden,0)=0')+')';
}
