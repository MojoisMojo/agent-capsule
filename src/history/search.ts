import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {displayText} from '../presentation/format.ts';
import {graphemes} from '../display-text.ts';
import {isWebHistoryClient,doubaoClients,isHistorySelector,isProfileClient,officeName} from './clients.ts';
import {chineseUI} from './web-coverage.ts';
import {historyMessages} from './web-dates.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../sqlite.ts';
import {checkedIndex,normalize,sessionTitles,terms,supportsPairs} from './index.ts';
import {lineReader} from './lines.ts';
import {historyStatus,historyStatusText} from './status.ts';

type Options=Record<string,unknown>;

function calendarYear(opts:Options){
  if(opts.year===undefined)return;
  if(typeof opts.year!=='string'||!/^\d{4}$/.test(opts.year)||+opts.year<1000||+opts.year>9998)
    throw new Error('Use a four-digit calendar year for --year.');
  if(opts.since!==undefined||opts.until!==undefined)throw new Error('Use --year alone or a --since/--until range.');
  return Number(opts.year);
}

export function historyOutput(args:string[],opts:Options,command='cap'){
  if(opts.status){
    if(args.length || Object.keys(opts).some(key=>!['status','json','year'].includes(key)))
      throw new Error('Use '+command+' history --status [--year YYYY] without search terms or other filters.');
    const info=historyStatus(undefined,undefined,calendarYear(opts));
    return opts.json?JSON.stringify(info):historyStatusText(info,command);
  }
  const result=searchHistory(args,opts,undefined,command==='/cap');
  return opts.json?JSON.stringify(result):searchText(result,command);
}

function integer(input:unknown,fallback:number,min:number,max:number,flag:string){
  if(input===undefined)return fallback;
  if(!/^\d+$/.test(String(input)) || Number(input)<min || Number(input)>max)
    throw new Error('Use --'+flag+' between '+min+' and '+max+'.');
  return Number(input);
}

function day(input:unknown,flag:string){
  if(input===undefined)return;
  if(typeof input==='string' && /^\d{4}-\d\d-\d\d$/.test(input) && Number.isFinite(Date.parse(input)) &&
     new Date(input).toISOString().slice(0,10)===input)return Date.parse(input);
  throw new Error('Use a valid YYYY-MM-DD date for --'+flag+'.');
}

type Row={id:string;sha:string;path:string;seen:string;gaps:string;agent:number;project:string|null;harness:string;source:string;
  start:number;size:number;line:number;role:string;at:number|null;activity?:number;day?:number;identity:string;proof:string;first:number|null;last:number|null;count:number};

const iso=(time:number|null)=>time===null?null:new Date(time).toISOString();
function excerpt(text:string,match:number,query:string,max:number){
  if(text.length<=max)return text;
  let end=match+query.length;
  // NFKC and lowercasing can change the length of both the prefix and the
  // match. Only walk graphemes when the original offsets don't fit.
  if(query && normalize(text.slice(match,end))!==query){
    let offset=0;
    const first=match,target=end;
    for(const {segment,index} of graphemes.segment(text)){
      const next=offset+normalize(segment).length;
      if(offset<=first && first<next)match=index;
      if(next>=target){end=index+segment.length;break;}
      offset=next;
    }
  }
  const context=Math.max(0,Math.min(60,max-(end-match)));
  let start=Math.max(0,Math.min(match-context,text.length-max));
  if(start && /[\uDC00-\uDFFF]/.test(text[start]))start--;
  let stop=start+max;
  if(/[\uD800-\uDBFF]/.test(text[stop-1]))stop--;
  return (start?'…':'')+text.slice(start,stop)+(stop<text.length?'…':'');
}

export function searchHistory(args:string[],opts:Options={},home=capsuleHome(),chat=false){
  if(args.length>1 || args[0]!==undefined && (!args[0].trim() || args[0].length>1024))
    throw new Error('Use one quoted search phrase of up to 1024 characters.');
  const query=normalize(args[0]??'');
  const year=calendarYear(opts);
  const since=year?Date.UTC(year,0):day(opts.since,'since'),until=year?Date.UTC(year+1,0):day(opts.until,'until');
  if(since!==undefined && until!==undefined && since>=until)throw new Error('--until must be after --since.');
  const limit=integer(opts.limit,20,1,100,'limit'),offset=integer(opts.offset,0,0,1e8,'offset');
  if(opts.harness!==undefined && !isHistorySelector(opts.harness))throw new Error('Unknown history client.');
  if(opts.role!==undefined && opts.role!=='user' && opts.role!=='assistant')throw new Error('Use --role user or --role assistant.');
  if(opts.session!==undefined && opts.branches!==undefined)throw new Error('Choose --session or --branches.');
  const lookup=opts.branches??opts.session;
  if(lookup!==undefined && !/^[a-f0-9]{8,64}$/.test(String(lookup)))throw new Error('Use a session ID from cap history.');
  const path=join(home,'history');
  const missing=chat?'No local history yet. Ask me to collect chats on this computer.':'No local history yet. Run cap recall --local for this device, or cap recall --list-hosts to see SSH choices.';
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir)throw new Error(missing);
  if(!dir.isDirectory() || (process.getuid && process.getuid()!==dir.uid))throw new Error('Unsafe history directory');
  const root=realpathSync(path),file=checkedIndex(root,false,chat?missing:undefined);
  const db=sqliteBackend==='node:sqlite'?openReadOnlyDatabase(file):new DatabaseSync(file);
  const reader=lineReader(root);
  try{
    db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    const state=db.prepare('SELECT * FROM state').get();
    if(!state || state.version!==1)throw new Error(missing);
    const filters:string[]=[],params:(number|string)[]=[];
    function where(test:string,value:string|number){filters.push(test);params.push(value);}
    const hasLinks=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='history_links'").get();
    if(lookup){
      const found=db.prepare('SELECT id,harness,source FROM sessions WHERE id GLOB ? LIMIT 2').all(String(lookup)+'*');
      if(found.length!==1)throw new Error(found.length?'Ambiguous session ID. Use a longer prefix.':'Session not found. Run cap history to list local IDs.');
      const owner=found[0];
      if(opts.branches){
        const main=db.prepare('SELECT 1 FROM messages WHERE sid=? AND side=0 LIMIT 1').get(owner.id);
        const emptyParent=!main && owner.harness==='pi-roam' && owner.source==='local' && hasLinks &&
          db.prepare(`SELECT 1 FROM history_links l JOIN sessions c ON c.id=l.child
            JOIN office_profiles p ON p.sid=l.parent JOIN office_profiles q ON q.sid=l.child AND q.profile=p.profile
            WHERE l.parent=? AND c.source='local' AND c.harness='pi-roam' AND c.agent=0
            AND NOT EXISTS (SELECT 1 FROM messages WHERE sid=l.parent)
            AND EXISTS (SELECT 1 FROM messages WHERE sid=l.child AND side=1) LIMIT 1`).get(owner.id);
        if(owner.harness!=='pi' && owner.harness!=='pi-roam' || opts.harness && opts.harness!==owner.harness ||
           !main && !emptyParent)
          throw new Error('Use --branches with the main History ID of a Pi or Pi Roam conversation.');
        if(!hasLinks)throw new Error('Refresh branches with cap recall --local --harness '+owner.harness+'.');
        where('s.harness=?',owner.harness);
        filters.push('m.side=1');
        where('s.source=?',String(owner.source));
        where('s.id IN (SELECT child FROM history_links WHERE parent=?)',String(owner.id));
      }else where('s.id=?',String(owner.id));
    }else if(!opts['include-internal'])filters.push('s.agent=0 AND m.side=0');
    if(opts.harness){
      const clients=opts.harness==='doubao'?doubaoClients:[opts.harness];
      filters.push('s.harness IN ('+clients.map(()=>'?').join(',')+')');
      params.push(...clients);
    }
    if(opts.role)where('m.role=?',String(opts.role));
    if(opts.project)where('instr(lower(s.project),lower(?))>0',String(opts.project));
    if(opts.source){
      const source=String(opts.source);
      where('s.source=?',source==='local'||source.startsWith('ssh:')||source.startsWith('import:')?source:'ssh:'+source);
    }
    if(since!==undefined)where('m.at>=?',since);
    if(until!==undefined)where('m.at<?',until);
    const keys=query && state.fts && supportsPairs(db)?terms(query,16):[];
    if(keys.length)where('m.rowid IN (SELECT rowid FROM pairs WHERE pairs MATCH ?)',keys.map(k=>'"'+k+'"').join(' AND '));
    const mode=opts.session?'session':query || opts.role?'messages':'sessions';
    const table=historyMessages(db,!!opts.source||!!lookup);
    const from=' FROM '+table+' m JOIN sessions s ON s.id=m.sid '+(filters.length?' WHERE '+filters.join(' AND '):'');
    // Choose a representative user line inside the time window. Do not
    // classify an entire multiyear session using its latest timestamp.
    // Siblings often share the opening prompt. Preview their last user turn.
    const pick=opts.branches?'max':'min';
    const sql=mode==='sessions'?
      `WITH picks AS (SELECT m.sid,coalesce(${pick}(CASE WHEN m.role='user' THEN m.line END),${pick}(m.line)) AS pick,`+
      'min(m.at) AS first,max(m.at) AS last,count(*) AS count'+from+' GROUP BY m.sid) '+
      'SELECT s.*,m.*,p.first,p.last,p.count FROM picks p JOIN sessions s ON p.sid=s.id '+
      'JOIN '+table+' m ON m.sid=p.sid AND m.line=p.pick ORDER BY p.last DESC,s.id':
      'SELECT s.*,m.*'+from+(opts.session?' ORDER BY m.line':' ORDER BY m.at DESC,s.id,m.line');
    const parent=hasLinks?
      db.prepare('SELECT s.id FROM history_links l JOIN sessions s ON s.id=l.parent WHERE l.child=? AND s.source=?'):undefined;
    const getTitle=sessionTitles(db);
    const seen=new Map<string,string>(),items=[];
    let skipped=0,more=false;
    // Early node:sqlite iterators do not keep their StatementSync alive.
    const statement=db.prepare(sql);
    for(const row of statement.iterate(...params) as unknown as Iterable<Row>){
      const identity=mode==='sessions'?row.sha:row.identity;
      if(!lookup && seen.has(identity) && seen.get(identity)!==row.id)continue;
      const message=reader.read(row);
      const match=query?normalize(message.text).indexOf(query):0;
      if(match<0)continue;
      seen.set(identity,row.id);
      if(skipped<offset){skipped++;continue;}
      if(items.length===limit){more=true;break;}
      const text=excerpt(message.text,match,query,opts.session?8192:240);
      // Browser date labels can identify a day without an instant.
      const time=isWebHistoryClient(row.harness) && typeof message.time==='string' && /^\d{4}-\d\d-\d\d$/.test(message.time)?
        message.time:row.day===1?iso(row.at)?.slice(0,10):iso(row.at);
      const piBranch=(row.harness==='pi' || row.harness==='pi-roam') && message.sidechain;
      const parentId=row.harness==='antigravity'||piBranch?parent?.get(row.id,row.source)?.id:undefined;
      // Takeout labels one activity, not the individual send times of its
      // prompt and response. Preserve that distinction on the matched copy.
      const activity=row.harness==='gemini' && time && (message.timeBasis==='activity' || row.gaps.includes('"single-turn"') ||
        row.gaps.includes('"prompt-only"') || message.time===null && row.activity===1);
      const title=getTitle(row.id,row.sha);
      items.push({id:row.id.slice(0,16),...(title?{title}:{}),source:row.source,harness:row.harness,project:row.project,path:row.path,
        ...(typeof parentId==='string' && piBranch?{mainId:parentId.slice(0,16)}:{}),
        ...(typeof parentId==='string' && !piBranch?{parentId:parentId.slice(0,16)}:{}),
        ...(row.agent?{subagent:true}:{}),...(message.sidechain?{sidechain:true}:{}),
        ...(row.source.startsWith('import:')?{importedAt:row.seen}:{}),
        ...(row.source.startsWith('import:')||row.seen===state.run?{}:{retained:true,lastSeen:row.seen}),
        ...(row.gaps==='[]'?{}:{gaps:JSON.parse(row.gaps)}),
        ...(mode==='sessions'?{first:iso(row.first),last:iso(row.last),count:row.count}:{}),
        ...(message.time===null && time?{dateSource:'matched-turn' as const}:{}),
        ...(activity?{timeBasis:'activity' as const}:{}),
        line:row.line,time,role:message.role,text,truncated:text!==message.text});
    }
    return {directory:root,mode,indexedAt:state.run,items,nextOffset:more?offset+items.length:null};
  }finally{reader.close();db.close();}
}

export function searchText(result:ReturnType<typeof searchHistory>,command='cap'){
  const chat=command==='/cap',chinese=chineseUI();
  const lines=['Local history · '+result.mode+' · '+result.directory];
  for(const item of result.items){
    const client=isProfileClient(item.harness)?officeName(item.harness,chinese):item.harness;
    lines.push([result.mode!=='session' || item===result.items[0]?item.title:'',item.id,item.source,client,item.project,item.last??item.time??'undated',
      item.timeBasis?'activity time':'',item.dateSource?'matched turn':'',
      item.retained?'previous scan':'',item.subagent?'subagent':'',item.gaps?'partial':'',
      item.harness==='pi' && item.sidechain?'Pi branch':'',
      item.harness==='pi-roam' && item.sidechain?'Pi Roam branch':'',item.mainId?'main '+item.mainId:'',
      item.parentId?'parent '+item.parentId:''].filter(Boolean).map(v=>displayText(String(v))).join(' · '),
      '  '+item.line+'  '+item.role+'  '+displayText(item.text));
  }
  if(chat){
    if(!result.items.length)lines.push(chinese?'没找到匹配的聊天。可以换个关键词，或让我刷新本机记录。':
      'No matching chats. Try another phrase or ask me to refresh local history.');
    if(result.nextOffset!==null)lines.push(chinese?'还有更多结果，可以让我继续翻页。':'Ask me for the next page to see more.');
    if(result.items.length && result.mode!=='session')lines.push(chinese?'告诉我想看哪条对话，我可以找出上下文。':
      'Tell me which conversation to read for context.');
    return lines.join('\n');
  }
  if(!result.items.length)lines.push('No matches in this local index. Check the filters or run '+command+' recall to refresh.');
  if(result.nextOffset!==null)lines.push('More results available. Repeat with --offset '+result.nextOffset+'.');
  if(result.items.length && result.mode!=='session')lines.push('Read a conversation with '+command+' history --session <id>.');
  return lines.join('\n');
}
