import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {readObservation} from '../observation-file.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../sqlite.ts';
import {checkedIndex,indexName} from './index.ts';
import {chineseUI,webCoverage,webDateHelp,webLines,webSource,type WebCoverage} from './web-coverage.ts';
import {historyMessages} from './web-dates.ts';
import {isWebHistoryClient,isHistoryClient,isProfileClient,officeName,type HistoryClient} from './clients.ts';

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
    if(manifest?.version===1 && manifest.started===run && manifest.sources?.[0]?.source==='local'){
      const status=manifest.sources[0].status;
      return {finished:manifest.finished,status:manifest.selected && status==='complete'?'scoped':status};
    }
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
      FROM sessions s JOIN ${historyMessages(db)} m ON m.sid=s.id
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
  let web:WebCoverage={};
  const annual:YearSummary|undefined=year?{year,clients:{}}:undefined;
  const result=(status:Status)=>({status,today,lastLocalScanAt,hasHistory,hasLocalHistory,needsRecall:status!=='current',web,
    ...(annual?{annual}:{})});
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
    web=webCoverage(db);
    if(annual)countYear(db,annual);
    const scan=localReceipt(db,root,state.run);
    if(typeof scan?.finished==='string' && Number.isFinite(Date.parse(scan.finished)))
      lastLocalScanAt=new Date(scan.finished).toISOString();
    if(scan?.status==='failed'||scan?.status==='partial'||scan?.status==='scoped')return result(scan.status);
    if(!hasLocalHistory)return result('empty');
    if(!lastLocalScanAt||scan?.status!=='complete')return result('unknown');
    return result(localDay(new Date(lastLocalScanAt))===today?'current':'stale');
  }finally{db.close();}
}

export function historyStatusText(info:ReturnType<typeof historyStatus>,command='cap'){
  const chinese=chineseUI();
  const labels=chinese?{
    missing:'尚未建立历史索引。',empty:info.hasHistory?'已有导入或远程聊天可供检索。':'暂无可检索的聊天。',
    scoped:'上次只收集了选中的本机客户端。',unknown:'无法核实上次本机收集。',failed:'上次本机收集失败。',
    partial:'上次本机收集存在缺口。',stale:'今天尚未刷新本机聊天。',current:'今天已收集本机聊天。',
  }:{
    missing:'No history index yet.',empty:info.hasHistory?'Imported or remote chats are available.':'No searchable chats yet.',
    scoped:'Last scan covered only the selected local clients.',
    unknown:'Last local collection could not be verified.',failed:'Last local collection failed.',
    partial:'Last local collection had gaps.',stale:'Local chats have not been refreshed today.',
    current:'Local chats were collected today.',
  };
  const chat=command==='/cap';
  const annual=info.annual;
  const counts=annual?Object.entries(annual.clients).map(([client,row])=>{
    const name=isWebHistoryClient(client)?webSource(client,chinese):isProfileClient(client)?officeName(client,chinese):client;
    return name+' · '+(chinese?row.sessions+' 个会话 · '+row.messages+' 条消息 · 提问 '+row.user+' · 回复 '+row.assistant:
      row.sessions+' sessions · '+row.messages+' messages · '+row.user+' user · '+row.assistant+' assistant');
  }):[];
  const search=chat?
    (chinese?'可以直接问我之前聊过什么。':'Ask me about earlier chats.'):
    (chinese?'使用 '+command+' history 检索已有记录。':'Search existing history with '+command+' history.');
  const refresh=chat?
    (chinese?'告诉我只汇总这台电脑，还是也要选几台 SSH 主机。':'Ask me to collect chats on this computer or include selected SSH hosts.'):
    (chinese?'使用 '+command+' recall --local 刷新本机，或用 '+command+' recall --list-hosts 查看 SSH 主机。':
      'Refresh this computer with '+command+' recall --local or see SSH choices with '+command+' recall --list-hosts.');
  return [labels[info.status],...(info.lastLocalScanAt?[(chinese?'上次本机收集 · ':'Last local scan · ')+info.lastLocalScanAt]:[]),
    ...(annual?[annual.year+(chinese?' 年 · 按消息日期统计（UTC）':' · Messages by date (UTC)'),
      ...(counts.length?counts:[chinese?'该年没有带日期的消息。':'No dated messages this year.']),
      ...(Object.keys(info.web).length?[chinese?'网页端 · 全部年份':'Web · All years']:[])]:[]),
    ...webLines(info.web),...webDateHelp(command,info.web),
    ...(info.hasHistory?[search]:[]),
    ...(info.needsRecall && info.status!=='scoped' && !(info.status==='empty' && info.hasHistory)?[refresh]:[]),
  ].join('\n');
}
