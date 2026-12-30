import {createHash} from 'node:crypto';
import {rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {yearStart,localDay} from '../../integrations/browser/calendar.js';
import {cooldown} from '../../integrations/browser/limits.js';
import {sitePace} from '../../integrations/browser/pacing.js';
import {checkpointKey,checkpoint,scopeFilter,savePartial,commitCheckpoint,type Item,type StorageLike} from '../../integrations/browser/scope.js';
import {capsuleHome} from '../capsule-paths.ts';
import {read,writeAtomic} from '../integration-files.ts';
import {browserRoot,type WebRange} from './browser-launch.ts';
import {browserChats} from './browser.ts';
import {historyTitle} from './messages.ts';
import {historyStatus} from './status.ts';
import {importBrowserChats,upgradeBrowserHistory} from './transfer.ts';
import {safariSite,safariWindow,runAppleScript,type RunScript,type Delay} from './safari-automation.ts';
import {webNames,chineseUI} from './web-coverage.ts';
import type {SafariClient} from './clients.ts';

// This store belongs to Cap. Nothing is persisted in a website's storage.
function safariStorage(home:string):StorageLike{
  const root=browserRoot(home);
  const file=(key:string)=>join(root,'safari-'+key+'.json');
  return {
    getItem:key=>read(file(key))??null,
    setItem:(key,value)=>writeAtomic(file(key),value),
    removeItem:key=>rmSync(file(key),{force:true}),
  };
}

// Treat everything returned by the page as untrusted. Only canonical saved
// routes for this site may reach a navigation or supply a conversation ID.
function sidebarItems(site:SafariClient,raw:unknown){
  if(!Array.isArray(raw) || raw.length>2000)return [];
  const route=site==='chatgpt'?/^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})$/:
    /^\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]{1,64})\/([\w-]{1,128})$/;
  const result=new Map<string,Item & {conversation:string}>();
  for(const row of raw){
    const url=row?.url;
    if(typeof url!=='string' || url.length>512 || !url.startsWith(safariSite[site]+'/'))return [];
    const id=route.exec(url.slice(safariSite[site].length))?.[1];
    if(!id)return [];
    const revision=typeof row.revision==='string'?row.revision:undefined;
    result.set(url,{url,revision,title:historyTitle(row.title),conversation:createHash('sha256').update(site+':'+id).digest('hex')});
  }
  return [...result.values()];
}

function complete(data:Record<string,unknown>,site:SafariClient,item:{conversation:string}){
  const coverage=data.coverage as {reason?:string}|undefined;
  if(data.format!=='capsule.browser.v1' || data.client!==site || data.conversation!==item.conversation || data.positions!==undefined ||
      (coverage?.reason!=='settled' && coverage?.reason!=='no-scroll'))return false;
  try{return !!browserChats(Buffer.from(JSON.stringify(data))).next().value;}
  catch{return false;}
}

type Options={
  home?:string;execute?:RunScript;delay?:Delay;now?:()=>number;
  signal?:AbortSignal;notify?:(text:string)=>void;
};
export async function collectSafari(sites:SafariClient[],range:WebRange,options:Options={}){
  const {home=capsuleHome(),execute=runAppleScript,now=Date.now,signal=new AbortController().signal,
    notify=()=>{},delay=(ms:number)=>sleep(ms,undefined,{signal})}=options;
  signal.throwIfAborted();
  const t=(en:string,zh:string)=>chineseUI()?zh:en;
  const storage=safariStorage(home);
  await upgradeBrowserHistory(home);
  const {web}=historyStatus(home);
  const at=now(),start=yearStart(at);
  const window=range==='year'?{from:start,to:at,first:localDay(start),last:localDay(at)}:undefined;
  const jobs=sites.map(site=>{
    const key=checkpointKey(site,'import',range);
    const full=checkpointKey(site,'import');
    if(!web[site]?.messages){
      for(const base of [full,checkpointKey(site,'import','year')]){
        storage.removeItem(base);
        storage.removeItem(base+'.partial');
      }
    }
    const previous=checkpoint(key,storage),partial=checkpoint(key+'.partial',storage);
    const mode=range==='since' && !previous && !partial?'all':range;
    const filter=scopeFilter(mode,at,previous,checkpoint(full,storage),partial);
    const counts={site,read:0,unchanged:0,imported:0,messages:0,duplicates:0,failed:0,undated:0,outside:0,
      status:'pending',retryAt:0};
    return {site,key,filter,counts,pace:sitePace(storage),done:new Set<string>(),until:0};
  });

  async function visit(job:typeof jobs[number]){
    const {site,filter,pace,key,counts,done}=job;
    function pause(block:{clock?:string;until?:number}){
      const until=pace.retry(site,block,now());
      counts.retryAt=until??cooldown(site,now(),storage)?.until??0;
      counts.status=until?'waiting':'rateLimited';
      job.until=until??0;
      notify(webNames[site]+t(' · Site paused until ',' · 网站要求暂停至 ')+new Date(counts.retryAt).toLocaleString()+
        (until?t('. Will resume automatically.','，稍后自动续收。'):t('. Run again later.','，请稍后重试。')));
    }
    const blocked=cooldown(site,now(),storage);
    if(blocked)return pause(blocked);
    function limited(data:Record<string,unknown>){
      if(data.error!=='rateLimited')return false;
      pause({clock:typeof data.clock==='string'?data.clock:undefined});
      return true;
    }
    counts.retryAt=0;
    const tab=safariWindow(site,execute,delay);
    notify(webNames[site]+t(' · Keep the Safari window open. Sign in or complete verification there if asked.',
      ' · 请保持 Safari 收集窗口打开，按提示登录或完成网站验证。'));
    try{
      await tab.open();
      signal.throwIfAborted();
      const scan=await tab.sidebar();
      signal.throwIfAborted();
      if(limited(scan))return;
      const items=sidebarItems(site,scan.items);
      if(!items.length){
        counts.status='unavailable';
        notify(webNames[site]+t(' · Check sign-in and expand the sidebar, then retry.',' · 请确认已登录、展开侧栏后重试。'));
        return;
      }
      let failures=0;
      for(const [i,item] of items.entries()){
        signal.throwIfAborted();
        if(done.has(item.url))continue;
        if(await filter.skip(item)){counts.unchanged++;done.add(item.url);continue;}
        const wait=pace.readyAt()-now();
        if(wait>0)await delay(wait);
        signal.throwIfAborted();
        const block=cooldown(site,now(),storage);
        if(block)return pause(block);
        notify(webNames[site]+' · '+(i+1)+' / '+items.length);
        const before=now();
        const data=await tab.read(item.url);
        signal.throwIfAborted();
        const ok=complete(data,site,item);
        pace.record(before,now(),ok);
        if(limited(data))return;
        if(!ok){
          counts.failed++;
          if(data.error==='login'){
            notify(webNames[site]+t(' · Check your account and complete verification, then retry.',
              ' · 请核对登录账号并完成验证后重试。'));
            break;
          }
          if(++failures===3)break;
          continue;
        }
        failures=0;
        const selected=await filter.select({...data,title:item.title},item);
        counts.read++;
        done.add(item.url);
        if(selected){
          const result=await importBrowserChats(Buffer.from(JSON.stringify(selected)),true,home,site,window);
          if(result.imported+result.duplicates!==1)throw new Error('Safari import not confirmed.');
          counts.imported+=result.imported;
          counts.messages+=result.messages;
          counts.duplicates+=result.duplicates;
        }
        // Only confirmed writes (or verifiably out-of-scope reads) may be skipped.
        savePartial(key,filter.point,storage);
      }
      const settled=scan.reason==='settled' && !counts.failed && items.every(item=>done.has(item.url));
      counts.status=settled?'complete':'partial';
      if(settled)commitCheckpoint(key,filter.point,storage);
    }finally{await tab.close();}
  }

  const queue=[...jobs];
  while(queue.length){
    signal.throwIfAborted();
    const job=queue.sort((a,b)=>a.until-b.until).shift()!;
    if(job.until>now())await delay(job.until-now());
    signal.throwIfAborted();
    job.until=0;
    await visit(job);
    if(job.until)queue.push(job);
  }
  const results=jobs.map(({counts,filter})=>({...counts,...filter.counts,unchanged:counts.unchanged+filter.counts.unchanged}));
  return {browser:'safari',range,sites:results,complete:results.every(row=>row.status==='complete')};
}

export function safariReceipt(result:Awaited<ReturnType<typeof collectSafari>>){
  const zh=chineseUI();
  const summary=result.sites.map(row=>webNames[row.site]+' · '+(zh?
    `新增 ${row.imported} 个会话，${row.messages} 条消息，未变化或重复 ${row.unchanged+row.duplicates}，失败 ${row.failed}，范围外 ${row.outside}，缺日期排除 ${row.undated}`:
    `${row.imported} new chats, ${row.messages} messages, ${row.unchanged+row.duplicates} unchanged or duplicate, ${row.failed} failed, ${row.outside} outside range, ${row.undated} undated excluded`));
  if(!result.complete)summary.push(zh?'未收齐。已导入的记录保留，请稍后用相同范围重试。':
    'Collection incomplete. Imported chats are saved. Retry later with the same range.');
  summary.push(zh?'运行 cap history --status 查看日期覆盖情况。':'Check date coverage with cap history --status.');
  return summary.join('\n');
}
