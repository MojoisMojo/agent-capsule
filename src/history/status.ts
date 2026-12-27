import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {readObservation} from '../observation-file.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../sqlite.ts';
import {isHistoryClient,type HistoryClient} from './options.ts';
import {checkedIndex,indexName} from './index.ts';

// Use the calendar of the machine running Capsule, including across DST.
function localDay(date:Date){
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
}

// Existing 1.3.0 indexes have only a manifest. Trust a local receipt from
// that exact run, never a file timestamp or a newer imported conversation.
function localReceipt(db:DatabaseSync,root:string,run:string){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_scan'").get()){
    const row=db.prepare('SELECT finished,status FROM local_scan WHERE id=1 AND run=?').get(run);
    if(row)return row;
  }
  try{
    const data=readObservation(join(root,'manifest.json'),32*1024*1024);
    const manifest=data && JSON.parse(data.toString('utf8'));
    if(manifest?.version===1 && manifest.started===run && manifest.sources?.[0]?.source==='local')
      return {finished:manifest.finished,status:manifest.sources[0].status};
  }catch{/* An import-only index or an interrupted scan may have no receipt. */}
}

type Status='missing'|'empty'|'unknown'|'failed'|'partial'|'scoped'|'stale'|'current';

type Counts={sessions:number;messages:number;user:number;assistant:number};
type YearSummary={year:number;clients:Partial<Record<HistoryClient,Counts>>};

// Only index metadata is needed to compare coverage before and after a
// transfer. Exclude internal work and inherited copies as in default search.
function countYear(db:DatabaseSync,summary:YearSummary){
  const {year,clients}=summary;
  const rows=db.prepare(`
    WITH visible AS (
      SELECT s.harness,s.id,m.role,min(s.id) OVER (PARTITION BY m.identity) AS original
      FROM sessions s JOIN messages m ON m.sid=s.id
      WHERE s.agent=0 AND m.side=0 AND m.at>=? AND m.at<?
    )
    SELECT harness,count(DISTINCT id) sessions,count(*) messages,
      sum(role='user') prompts,sum(role='assistant') replies
    FROM visible WHERE id=original GROUP BY harness ORDER BY harness`).all(Date.UTC(year,0),Date.UTC(year+1,0));
  for(const row of rows)if(isHistoryClient(row.harness)){
    clients[row.harness]={sessions:Number(row.sessions),messages:Number(row.messages),
      user:Number(row.prompts),assistant:Number(row.replies)};
  }
}

export function historyStatus(home=capsuleHome(),now=new Date(),year?:number){
  const today=localDay(now);
  let hasHistory=false,hasLocalHistory=false,lastLocalScanAt:string|null=null;
  const annual:YearSummary|undefined=year?{year,clients:{}}:undefined;
  const coverage:Partial<Record<HistoryClient,{undatedUser:number;undatedAssistant:number;partialSessions:number}>>={};
  const result=(status:Status)=>({status,today,lastLocalScanAt,hasHistory,hasLocalHistory,needsRecall:status!=='current',...(annual?{annual,coverage}:{})});
  const path=join(home,'history');
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir)return result('missing');
  if(!dir.isDirectory() || (process.getuid && process.getuid()!==dir.uid))throw new Error('Unsafe history directory');
  const root=realpathSync(path);
  if(!lstatSync(join(root,indexName),{throwIfNoEntry:false}))return result('missing');
  const file=checkedIndex(root);
  const db=sqliteBackend==='node:sqlite'?openReadOnlyDatabase(file):new DatabaseSync(file);
  try{
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state'").get())return result('empty');
    const state=db.prepare('SELECT version,run FROM state').get();
    if(!state)return result('empty');
    if(state.version!==1 || typeof state.run!=='string')throw new Error('Unsupported history index version');
    // Match normal lookup visibility without opening transcripts or returning
    // messages, project names, host aliases or even session IDs.
    const visible='SELECT 1 FROM sessions s WHERE s.agent=0 AND EXISTS (SELECT 1 FROM messages m WHERE m.sid=s.id AND m.side=0)';
    hasLocalHistory=!!db.prepare(visible+" AND s.source='local' LIMIT 1").get();
    hasHistory=hasLocalHistory || !!db.prepare(visible+' LIMIT 1').get();
    if(annual){
      countYear(db,annual);
      const rows=db.prepare(`SELECT s.harness,
          sum(m.at IS NULL AND m.role='user') prompts,sum(m.at IS NULL AND m.role='assistant') replies,
          count(DISTINCT CASE WHEN s.gaps<>'[]' THEN s.id END) partial
        FROM sessions s JOIN messages m ON s.id=m.sid
        WHERE s.agent=0 AND m.side=0 GROUP BY s.harness ORDER BY s.harness`).all();
      for(const row of rows)if(isHistoryClient(row.harness))coverage[row.harness]={
        undatedUser:Number(row.prompts),undatedAssistant:Number(row.replies),partialSessions:Number(row.partial)};
    }
    const scan=localReceipt(db,root,state.run);
    if(typeof scan?.finished==='string' && Number.isFinite(Date.parse(scan.finished)))
      lastLocalScanAt=new Date(scan.finished).toISOString();
    if(scan?.status==='failed'||scan?.status==='partial')return result(scan.status);
    if(scan?.status==='scoped')return result('scoped');
    if(!hasLocalHistory)return result('empty');
    if(!lastLocalScanAt||scan?.status!=='complete')return result('unknown');
    return result(localDay(new Date(lastLocalScanAt))===today?'current':'stale');
  }finally{db.close();}
}

export function historyStatusText(info:ReturnType<typeof historyStatus>,command='cap'){
  const labels={
    missing:'No history index yet.',empty:'No searchable chats from this computer.',
    unknown:'Last local collection could not be verified.',failed:'Last local collection failed.',
    scoped:'Only selected clients were collected.',
    partial:'Last local collection had gaps.',stale:'Local chats have not been refreshed today.',
    current:'Local chats were collected today.',
  };
  const counts=Object.entries(info.annual?.clients??{}).map(([client,row])=>
    client+' · '+row.sessions+' sessions · '+row.messages+' messages · '+row.user+' user · '+row.assistant+' assistant');
  const missing=Object.entries(info.coverage??{}).flatMap(([client,row])=>row.undatedUser || row.undatedAssistant?
    [client+' · Undated across all years · '+row.undatedUser+' user · '+row.undatedAssistant+' assistant']:[]);
  return [labels[info.status],...(info.lastLocalScanAt?['Last local scan · '+info.lastLocalScanAt]:[]),
    ...(info.annual?[info.annual.year+' · Messages by date (UTC)',
      ...(counts.length?counts:['No dated messages this year.']),...missing]:[]),
    ...(info.hasHistory?['Search existing history with '+command+' history.']:[]),
    ...(info.needsRecall && info.status!=='scoped' && !(info.hasHistory && info.status==='empty')?['Refresh this computer with '+command+' recall --local or see SSH choices with '+command+' recall --list-hosts.']:[]),
  ].join('\n');
}
