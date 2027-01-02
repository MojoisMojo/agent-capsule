import type {DatabaseSync} from '../sqlite.ts';
import {webClients,type WebClient} from './clients.ts';
import {digest,type Message} from './messages.ts';
import type {Session} from './read.ts';

type Position={sid:string;line:number;at:number|null;day:number;activity:number};
type Prefix=Position & {next:Map<string,Prefix[]>};

// Browser message IDs are derived from the conversation and ordinal, and
// survive a transfer even when the local session ID changes. Walk each
// version from the start. An edit or conflicting clock forks the path:
// later identical words in two branches do not imply a shared reply.
function mergePreviews(db:DatabaseSync){
  const groups=db.prepare(`
    WITH shared AS (
      SELECT token FROM web_preview_lines WHERE line=1 GROUP BY token HAVING count(*)>1
    )
    SELECT f.token AS thread,f.sid,count(*) AS total,count(m.at) AS dated
    FROM shared JOIN web_preview_lines f ON f.token=shared.token AND f.line=1
    JOIN messages m ON m.sid=f.sid JOIN sessions s ON s.id=f.sid
    WHERE instr(s.gaps,'"date-filtered"')=0
    GROUP BY f.sid ORDER BY f.token,total DESC,dated DESC,s.sha`);
  const lines=db.prepare(`SELECT l.line,l.token,l.day,l.activity,m.at FROM web_preview_lines l
    JOIN messages m ON m.sid=l.sid AND m.line=l.line WHERE l.sid=? ORDER BY l.line`);
  const hide=db.prepare('INSERT INTO web_dates(sid,line,hidden) VALUES(?,?,1)');
  const supply=db.prepare('INSERT INTO web_dates(sid,line,at,hidden,activity) VALUES(?,?,?,0,?)');
  const calendar=db.prepare('UPDATE web_preview_lines SET inheritedDay=1 WHERE sid=? AND line=?');
  const root=new Map<string,Prefix[]>();
  let thread;
  for(const group of groups.iterate()){
    if(thread!==group.thread){thread=group.thread;root.clear();}
    let level=root;
    for(const row of lines.iterate(group.sid) as unknown as Iterable<Omit<Position,'sid'> & {token:string}>){
      const branches=level.get(row.token)??[];
      const match=branches.find(p=>p.at===null || row.at===null || p.at===row.at && p.day===row.day);
      if(match){
        hide.run(group.sid,row.line);
        if(match.at===null && row.at!==null){
          supply.run(match.sid,match.line,row.at,row.activity);
          if(row.day)calendar.run(match.sid,match.line);
          match.at=row.at;
          match.day=row.day;
        }
        level=match.next;
      }else{
        const position:Prefix={...row,sid:String(group.sid),next:new Map()};
        branches.push(position);
        level.set(row.token,branches);
        level=position.next;
      }
    }
  }
}

// A rolling window can lose its first turn or skip an undated message in
// the middle. Its retained tokens still bind site, conversation, original
// ordinal, role and text. Prefer an exact dated match in a full snapshot.
// Never collapse two divergent full versions just because a reply recurs.
function mergeWindowedPreviews(db:DatabaseSync){
  if(!db.prepare(`SELECT 1 FROM sessions WHERE instr(gaps,'"date-filtered"')>0 LIMIT 1`).get())return;
  // A partial retry can supply a missing date on the original, but only
  // with one matching full message and unanimous dated copies. Recompute
  // on every import so that later conflicting clocks cancel the match.
  const fill=db.prepare(`
    WITH visible AS (
      SELECT p.sid,p.line,p.token,p.day,p.activity,coalesce(d.at,m.at) AS stamp,
        instr(s.gaps,'"date-filtered"')>0 AS clipped
      FROM web_preview_lines p JOIN sessions s ON s.id=p.sid
      JOIN messages m ON m.sid=p.sid AND m.line=p.line
      LEFT JOIN web_dates d ON d.sid=p.sid AND d.line=p.line
      WHERE coalesce(d.hidden,0)=0
    )
    SELECT max(CASE WHEN NOT clipped THEN sid END) AS sid,
      max(CASE WHEN NOT clipped THEN line END) AS line,
      max(stamp) AS stamp,max(day) AS day,max(activity) AS activity
    FROM visible GROUP BY token HAVING sum(NOT clipped)=1 AND sum(clipped)>0
      AND max(CASE WHEN NOT clipped THEN stamp END) IS NULL
      AND min(stamp)=max(stamp) AND min(CASE WHEN clipped THEN day END)=max(day)`);
  const supply=db.prepare('INSERT INTO web_dates(sid,line,at,hidden,activity) VALUES(?,?,?,0,?)');
  const calendar=db.prepare('UPDATE web_preview_lines SET inheritedDay=1 WHERE sid=? AND line=?');
  for(const row of fill.iterate()){
    supply.run(row.sid,row.line,row.stamp,row.activity);
    if(row.day)calendar.run(row.sid,row.line);
  }
  db.exec(`
    WITH candidates AS (
      SELECT p.sid,p.line,p.token,coalesce(d.at,m.at) AS stamp,coalesce(p.inheritedDay,p.day) AS day,
        instr(s.gaps,'"date-filtered"')>0 AS clipped,count(*) OVER (PARTITION BY p.sid) AS size,s.sha
      FROM web_preview_lines p JOIN sessions s ON s.id=p.sid
      JOIN messages m ON m.sid=p.sid AND m.line=p.line
      LEFT JOIN web_dates d ON d.sid=p.sid AND d.line=p.line
      WHERE coalesce(d.hidden,0)=0
    ), ranked AS (
      SELECT sid,line,clipped,row_number() OVER (
        PARTITION BY token,stamp,day ORDER BY clipped,size DESC,sha,sid
      ) AS priority FROM candidates WHERE stamp IS NOT NULL
    )
    INSERT INTO web_dates(sid,line,hidden)
    SELECT sid,line,1 FROM ranked WHERE clipped AND priority>1;
  `);
}

export const takeoutHtmlPromptId=digest('gemini-takeout-html-prompt');

// Only JSON supplies precise instants, including a genuine .000. A bare
// HTML card must not make an otherwise unique JSON match ambiguous.
// Prefer a reply, then a precise prompt, then a second-resolution prompt.
function mergeTakeout(db:DatabaseSync){
  db.exec(`
    WITH candidates AS (
      SELECT a.sid,a.answered,a.rounded,
        row_number() OVER (PARTITION BY a.prompt,m.at ORDER BY a.answered DESC,a.rounded,a.sid) AS priority,
        sum(a.answered) OVER w AS answers,
        min(m.at) FILTER (WHERE a.rounded=0) OVER w AS firstPrompt,
        max(m.at) FILTER (WHERE a.rounded=0) OVER w AS lastPrompt
      FROM gemini_activities a JOIN messages m ON m.sid=a.sid AND m.line=1
      WHERE a.prompt IS NOT NULL AND m.at IS NOT NULL
      WINDOW w AS (PARTITION BY a.prompt,m.at/1000)
    )
    INSERT INTO web_dates(sid,line,hidden)
    SELECT sid,1,1 FROM candidates WHERE answered=0
      AND (priority>1 OR ((answers=1 OR rounded=1) AND firstPrompt=lastPrompt));
  `);
}

// Linking a browser preview to an export requires a complete, unique
// question AND answer from the same service, even for Takeout activities.
// Keep originals untouched so later imports can invalidate ambiguous pairs.
export function webDateIndex(db:DatabaseSync,existing:(clients:WebClient[])=>Iterable<Session>){
  const migrate=missingWebIndexes(db);
  db.exec('CREATE TABLE IF NOT EXISTS web_turns (sid TEXT,line INTEGER,pair TEXT,preview INTEGER,PRIMARY KEY(sid,line));'+
    'CREATE INDEX IF NOT EXISTS web_pair ON web_turns(pair);'+
    'CREATE TABLE IF NOT EXISTS gemini_activities (sid TEXT PRIMARY KEY,prompt TEXT,answered INTEGER,rounded INTEGER);'+
    'CREATE TABLE IF NOT EXISTS web_preview_lines (sid TEXT,line INTEGER,token TEXT,day INTEGER,activity INTEGER,inheritedDay INTEGER,PRIMARY KEY(sid,line));'+
    'CREATE INDEX IF NOT EXISTS preview_start ON web_preview_lines(token) WHERE line=1;'+
    'CREATE TABLE IF NOT EXISTS web_dates (sid TEXT,line INTEGER,at INTEGER,hidden INTEGER,activity INTEGER,PRIMARY KEY(sid,line));');
  if(!db.prepare('PRAGMA table_info(web_dates)').all().some(row=>row.name==='activity'))
    db.exec('ALTER TABLE web_dates ADD COLUMN activity INTEGER');
  // Older bare prompts have no format marker. Treat them as precise so
  // an actual JSON repeat at the start of a second is never discarded.
  if(!db.prepare('PRAGMA table_info(gemini_activities)').all().some(row=>row.name==='rounded'))
    db.exec('ALTER TABLE gemini_activities ADD COLUMN rounded INTEGER; UPDATE gemini_activities SET rounded=answered');
  const insert=db.prepare('INSERT OR IGNORE INTO web_turns VALUES(?,?,?,?)');
  const snapshot=db.prepare('INSERT OR IGNORE INTO web_preview_lines(sid,line,token,day,activity) VALUES(?,?,?,?,?)');
  const activity=db.prepare('INSERT OR IGNORE INTO gemini_activities VALUES(?,?,?,?)');
  const complementary=db.prepare('SELECT 1 FROM gemini_activities WHERE sid=? AND prompt IS NOT NULL AND answered<>?');
  const replies=db.prepare(`SELECT s.path,s.sha FROM messages m JOIN sessions s ON s.id=m.sid
    WHERE m.at=(SELECT at FROM messages WHERE sid=? AND line=1) AND m.line=2 AND s.source='import:gemini'`);
  function complementsTakeout(sid:string,answered:boolean,versionPath:(sha:string)=>string){
    if(!complementary.get(sid,Number(answered)))return false;
    // Older keep-both imports saved the reply under a version of the prompt.
    // Leave edits on the original conflict path when that exact version exists.
    if(answered)for(const {path,sha} of replies.iterate(sid)){
      if(path===versionPath(String(sha)))return false;
    }
    return true;
  }
  function add(sid:string,harness:string,flags:readonly string[],messages:Message[]){
    const preview=Number(flags.includes('visible-only'));
    if(harness==='gemini' && !preview && (flags.includes('single-turn') || flags.includes('prompt-only'))){
      const [question,answer]=messages;
      const valid=question?.role==='user' && !question.sidechain &&
        (messages.length===1 && flags.includes('prompt-only') ||
         messages.length===2 && flags.includes('single-turn') && answer.role==='assistant' &&
         !answer.sidechain && answer.time===question.time);
      activity.run(sid,valid?digest(question.text.trim().replace(/\r\n?/g,'\n')):null,Number(!!answer),
        Number(!!answer || question?.id===takeoutHtmlPromptId));
    }
    if(preview)for(const [i,m] of messages.entries()){
      snapshot.run(sid,i+1,digest(harness,m.id,m.role,m.text),
        Number(typeof m.time==='string' && m.time.length===10),Number(m.timeBasis==='activity'));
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
  if(migrate)for(const session of existing(migrate))add(session.id,session.harness,session.gaps,session.messages);
  function reconcile(){
    db.exec('DELETE FROM web_dates; UPDATE web_preview_lines SET inheritedDay=NULL WHERE inheritedDay=1');
    mergePreviews(db);
    mergeWindowedPreviews(db);
    mergeTakeout(db);
    db.exec(`
      WITH visible AS (
        SELECT t.* FROM web_turns t WHERE NOT EXISTS (
          SELECT 1 FROM web_dates h WHERE h.sid=t.sid AND h.line IN (t.line,t.line+1) AND h.hidden=1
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
        LEFT JOIN web_dates dx ON dx.sid=x.sid AND dx.line=x.line
        LEFT JOIN web_dates dy ON dy.sid=y.sid AND dy.line=y.line
        WHERE q.at IS NOT NULL AND a.at IS NOT NULL AND q.at<=a.at
          AND coalesce(x.at,dx.at,q.at)=q.at AND coalesce(y.at,dy.at,a.at)=a.at
      )
      INSERT OR IGNORE INTO web_dates(sid,line,at,hidden,activity)
      SELECT ps,pl,asked,0,activity FROM matches UNION ALL SELECT ps,pl+1,answered,0,activity FROM matches
      UNION ALL SELECT ds,dl,asked,1,activity FROM matches UNION ALL SELECT ds,dl+1,answered,1,activity FROM matches;
    `);
  }
  return {add,reconcile,complementsTakeout};
}

// A previous release can still be in use on this machine and append new
// snapshots. Backfill their hashes before the next web collection.
export function missingWebIndexes(db:DatabaseSync):WebClient[]|undefined{
  if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='web_preview_lines'").get() ||
    db.prepare(`SELECT 1 FROM sessions s WHERE s.harness IN (${webClients.map(()=>'?').join(',')})
      AND instr(s.gaps,'"visible-only"')>0 AND NOT EXISTS (
        SELECT 1 FROM web_preview_lines l WHERE l.sid=s.id AND l.line=1
      ) LIMIT 1`).get(...webClients))return webClients;
  const indexed=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gemini_activities'").get();
  if(db.prepare(`SELECT 1 FROM sessions s WHERE s.harness='gemini' AND instr(s.gaps,'"visible-only"')=0
    AND (instr(s.gaps,'"prompt-only"')>0 OR instr(s.gaps,'"single-turn"')>0)
    ${indexed?'AND NOT EXISTS (SELECT 1 FROM gemini_activities a WHERE a.sid=s.id)':''} LIMIT 1`).get())return ['gemini'];
}

// Source-specific and explicit-session reads still expose the originals.
export function historyMessages(db:DatabaseSync,showCopies=false){
  const fields=db.prepare('PRAGMA table_info(web_dates)').all();
  if(!fields.length)return 'messages';
  const activity=fields.some(row=>row.name==='activity')?'d.activity':'NULL';
  const previews=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='web_preview_lines'").get();
  return '(SELECT m.rowid AS rowid,m.sid,m.line,m.role,coalesce(d.at,m.at) AS at,m.start,m.size,m.proof,m.identity,m.side,'+
    activity+' AS activity,'+(previews?'p.inheritedDay':'NULL')+' AS day '+
    'FROM messages m LEFT JOIN web_dates d ON d.sid=m.sid AND d.line=m.line'+
    (previews?' LEFT JOIN web_preview_lines p ON p.sid=d.sid AND p.line=d.line':'')+
    (showCopies?'':' WHERE coalesce(d.hidden,0)=0')+')';
}
