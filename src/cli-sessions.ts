import {clip,displayText,table,theme,wrap,type Display} from './cli-ui.ts';
import {basename} from 'node:path';
import type {Harness} from './types.ts';
import {recentSessions,type DiscoveredSession} from './session-discovery.ts';

export interface SessionFilter {grep?: string}

/** Main conversations remain visible even if the current checkpoint is blocked. */
export function isMainSession(row: DiscoveredSession): boolean {
  return !row.kind && Boolean(row.firstMessage || row.title || row.hasCompactionContext);
}

export function filterSessions(rows: DiscoveredSession[], filter: SessionFilter, includeInternal = false): DiscoveredSession[] {
  const grep = filter.grep?.toLowerCase();
  const matched = rows.filter(row => {
    if (grep !== undefined) {
      const haystack = [row.title, row.firstMessage, row.lastMessage, row.id, row.nativeId, basename(row.workspace), row.workspace, row.harness]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(grep)) return false;
    }
    return true;
  });
  return includeInternal ? matched : matched.filter(isMainSession);
}

// Keep the original discovery rows (including their selection proofs) until
// the caller has bound the displayed numbers to its own terminal or chat.
export async function querySessions(options:{
  targets:string[]; harness?:Harness; grep?:string; limit?:string; includeInternal?:boolean;
},onScanned?:()=>void){
  const {targets,harness:harnessFilter}=options;
  const all=!targets.length;
  const limit=options.limit===undefined?(all?20:10):Number(options.limit);
  if(!Number.isInteger(limit)||limit<1)throw new Error('-n count must be a positive integer');
  // Scan newest files first and stop after a bounded number of valid rows.
  // This keeps a large native history directory responsive.
  const scanCap=500;
  const scope=(workspace:string)=>({workspace,...(harnessFilter?{harness:harnessFilter}:{})});
  const scanOptions={includeSkipped:true,onScanned};
  let candidates:DiscoveredSession[];
  let scanLimited=false;
  if(all){
    candidates=await recentSessions(undefined,scanCap,harnessFilter?{harness:harnessFilter}:undefined,scanOptions);
    scanLimited=candidates.length===scanCap;
  }else{
    const batches=await Promise.all(targets.map(workspace=>recentSessions(undefined,scanCap,scope(workspace),scanOptions)));
    scanLimited=batches.some(batch=>batch.length===scanCap);
    // Files arrive newest first. A newer, unfinished copy must not
    // hide a ready checkpoint of the same thread in the same project.
    const quality=(row:DiscoveredSession)=>row.skipped?0:row.unanswered && !row.completedAtMs?1:2;
    const threads=new Map<string,DiscoveredSession>();
    for(const batch of batches)for(const row of batch){
      const key=JSON.stringify([row.harness,row.workspace,row.id]);
      const current=threads.get(key);
      if(!current || quality(row)>quality(current))threads.set(key,row);
    }
    candidates=[...threads.values()].sort((a,b)=>(b.updatedAtMs??b.completedAtMs)-(a.updatedAtMs??a.completedAtMs));
  }
  const includeInternal=!!options.includeInternal;
  const rows=filterSessions(candidates,{grep:options.grep},includeInternal);
  const shown=rows.slice(0,limit);
  return {shown,candidates,limit,includeInternal,total:rows.length,truncated:rows.length>shown.length||scanLimited,scanLimited};
}

export function ageText(ms: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return minutes + 'm ago';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h ago';
  return Math.floor(minutes / 1440) + 'd ago';
}

export function sessionTitle(row:DiscoveredSession){
  const text=row.title??row.firstMessage??(row.hasCompactionContext?'Imported context':'');
  const title=displayText(text).replace(/\s+/gu,' ').trim()||'—';
  return [row.workspaceMissing?'project missing':'',row.questionsOnly?'Q&A only':'',row.unanswered?'unanswered question':'',row.previousTurn?'last completed turn':'',title].filter(Boolean).join(' · ');
}

export interface SessionListOptions {
  all: boolean;
  /** ID selection also matches rows hidden by filters or pagination. */
  candidates?: DiscoveredSession[];
  /** Number of matching main sessions found in the scan window. */
  total: number;
  /** True when only the first page is printed. */
  truncated: boolean;
  /** True when the scan stopped at its candidate cap, so total is a lower bound. */
  scanLimited: boolean;
  listOnly?: boolean;
}

export function sessionPrefixes(candidates:DiscoveredSession[]){
  // In lexical order, only the two neighbours can share the longest prefix.
  const ids=candidates.flatMap(row=>row.nativeId?[row.id,row.nativeId]:[row.id]).sort();
  const prefixes=new Map<string,string>();
  for(const [index,id] of ids.entries()){
    let length=6;
    for(const other of [ids[index-1],ids[index+1]]){
      if(!other)continue;
      let common=0;
      while(common<id.length && id[common]===other[common])common++;
      length=Math.max(length,common+1);
    }
    // Positive decimal selectors are reserved for list numbers.
    const digits=id.match(/^[1-9]\d*/)?.[0].length??0;
    prefixes.set(id,id.slice(0,Math.max(length,digits+1)));
  }
  // A Roam session ID alone cannot select an instance and its current main.
  for(const row of candidates)if(row.harness==='pi-roam')prefixes.set(row.id,row.id);
  return prefixes;
}

function sessionRowsTable(entries:{index:number;row:DiscoveredSession}[],candidates:DiscoveredSession[],view:Display){
  const prefixes=sessionPrefixes(candidates);
  const t=theme(view.color);
  const dimSkipped=(text:string,i:number)=>entries[i].row.skipped?t.dim(text):text;
  const values=entries.map(({index,row})=>{
    const id=displayText(prefixes.get(row.id)??row.id);
    const title=clip(sessionTitle(row),view.columns??64);
    const reason=row.skipped?'skipped ('+displayText(row.skipped)+')':'';
    const summary=!reason?title:view.columns?reason+' · '+title:title+'  '+reason;
    return [String(index),id,row.harness,ageText(row.updatedAtMs??row.completedAtMs),displayText(basename(row.workspace)),summary];
  });
  return table([
    {label:'#',min:2,style:(text,i)=>entries[i].row.skipped?t.dim(text):t.heading(text)},
    {label:'ID',style:t.dim},
    {label:'HARNESS',style:dimSkipped},
    {label:'UPDATED',style:t.dim},
    {label:'PROJECT',max:16,style:dimSkipped},
    {label:'SUMMARY',max:view.columns??Infinity,style:dimSkipped},
  ],values,view);
}

export function sessionsText(rows:DiscoveredSession[], options:SessionListOptions, view:Display={}):string {
  if(!rows.length){
    if(!options.scanLimited)return options.all?'No recent main sessions found across workspaces.':'No recent main sessions found in this workspace.';
    const count=options.candidates?.length;
    const scope=count?`the ${count} sessions checked`:'the sessions checked';
    return wrap(`No matches among ${scope}. Scan limit reached. Older sessions may be missing. Narrow the search with --dir or --harness.`,view.columns??Infinity).join('\n');
  }
  const t=theme(view.color);
  const entries=rows.map((row,index)=>({index:index+1,row}));
  const lines=sessionRowsTable(entries,options.candidates??rows,view);
  if(options.truncated){
    const total=options.scanLimited?'at least '+options.total:String(options.total);
    const message=`Showing ${rows.length} of ${total} recent sessions${options.all?' across workspaces':' in this workspace'}. Use --dir, --grep, or -n to narrow.`;
    lines.push('',...wrap(message,view.columns??Infinity).map(t.dim));
  }
  const first=rows.findIndex(row=>!row.skipped)+1;
  if(view.columns && first && !options.listOnly){
    lines.push('',...wrap(`Tip: cap save ${first} -t <name>  or  cap mv ${first} <harness>`,view.columns).map(line=>line.replace('Tip:',t.dim('Tip:'))));
  }
  return lines.join('\n');
}

export function selectedSessionsText(selected:{index:number;row:DiscoveredSession}[],candidates:DiscoveredSession[],view:Display={}):string {
  const t=theme(view.color);
  const lines=sessionRowsTable(selected,candidates,view);
  // A collection shares one workspace. Keep the row numbers from this terminal's list.
  const groups=new Map<string,number[]>();
  for(const {index,row} of selected){
    const indices=groups.get(row.workspace);
    if(indices)indices.push(index);
    else groups.set(row.workspace,[index]);
  }
  lines.push('');
  if(groups.size>1)lines.push('Save each project separately:');
  for(const indices of groups.values()){
    const numbers=indices.join(',');
    const tag=groups.size===1?' -t <name>':'';
    const move=selected.length===1?'  or  cap mv '+numbers+' <harness>':'';
    lines.push(t.status('→ cap save '+numbers+tag+move));
  }
  return lines.join('\n');
}
