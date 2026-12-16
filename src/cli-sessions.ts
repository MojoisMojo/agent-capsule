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
      const haystack = [row.title, row.firstMessage, row.lastMessage, row.id, basename(row.workspace), row.workspace, row.harness]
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
  targets:string[]; harness?:Harness; recent?:boolean; grep?:string; limit?:string; includeInternal?:boolean;
},onScanned?:()=>void){
  const {targets,harness:harnessFilter,recent=false}=options;
  const all=!targets.length;
  const limit=options.limit===undefined?(recent?12:all?20:10):Number(options.limit);
  if(!Number.isInteger(limit)||limit<1)throw new Error('-n count must be a positive integer');
  // Scan newest files first and stop after a bounded number of valid rows.
  // This keeps a large native history directory responsive.
  const scanCap=recent&&!options.grep?Math.min(limit,500):500;
  const scope=(workspace:string)=>({workspace,...(harnessFilter?{harness:harnessFilter}:{})});
  const scanOptions={includeSkipped:!recent,onScanned};
  let candidates:DiscoveredSession[];
  let scanLimited=false;
  if(all){
    candidates=await recentSessions(undefined,scanCap,harnessFilter?{harness:harnessFilter}:undefined,scanOptions);
    scanLimited=candidates.length===scanCap;
  }else{
    const batches=await Promise.all(targets.map(workspace=>recentSessions(undefined,scanCap,scope(workspace),scanOptions)));
    scanLimited=batches.some(batch=>batch.length===scanCap);
    const seen=new Set<string>();
    candidates=batches.flat().filter(row=>{
      const key=JSON.stringify([row.harness,row.workspace,row.id]);
      if(seen.has(key))return false;
      seen.add(key);
      return true;
    }).sort((a,b)=>(b.updatedAtMs??b.completedAtMs)-(a.updatedAtMs??a.completedAtMs));
  }
  const includeInternal=recent||!!options.includeInternal;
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

function title(row: DiscoveredSession): string {
  const text = (row.title ?? row.firstMessage ?? (row.hasCompactionContext?'Imported context':'')).replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu, ' ').trim();
  const points = Array.from(text);
  return points.length > 64 ? points.slice(0, 63).join('') + '…' : text || '—';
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
}

function sessionPrefixes(candidates:DiscoveredSession[]){
  // In lexical order, only the two neighbours can share the longest prefix.
  const ids=candidates.map(row=>row.id).sort();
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
  return prefixes;
}

export function sessionsText(rows: DiscoveredSession[], options: SessionListOptions): string {
  if (!rows.length) return options.all ? 'No recent main sessions found across workspaces.' : 'No recent main sessions found in this workspace.';
  const prefixes=sessionPrefixes(options.candidates??rows);
  const ids=rows.map(row=>prefixes.get(row.id)??row.id);
  const width=ids.reduce((width,id)=>Math.max(width,id.length+2),8);
  const clientWidth=rows.reduce((width,row)=>Math.max(width,row.harness.length+2),9);
  const lines = [
    '#   '+'ID'.padEnd(width)+'CLIENT'.padEnd(clientWidth)+'UPDATED   PROJECT        SUMMARY',
    ...rows.map((row, index) => [
      String(index + 1).padEnd(4),
      ids[index].padEnd(width),
      row.harness.padEnd(clientWidth),
      ageText(row.updatedAtMs ?? row.completedAtMs).padEnd(10),
      basename(row.workspace).slice(0, 14).padEnd(15),
      title(row),
      row.skipped?'  skipped ('+row.skipped.replace(/[\p{Cc}\p{Cf}]/gu,' ')+')':'',
    ].join('')),
  ];
  if (options.truncated) {
    const total = options.scanLimited ? 'at least ' + options.total : String(options.total);
    lines.push('', `Showing ${rows.length} of ${total} recent sessions${options.all ? ' across workspaces' : ' in this workspace'}. Use --workspace, --grep, or -n to narrow.`);
  }
  return lines.join('\n');
}
