import {basename} from 'node:path';
import {clip,displayText,width,type Display} from './cli-ui.ts';
import {promptChoice,terminalAnswer} from './cli-confirm.ts';
import {cliRecentSelection,rememberCliRecent} from './cli-recent.ts';
import {ageText,isMainSession,sessionPrefixes,sessionTitle} from './cli-sessions.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,selectDiscovered,sessionList} from './session-discovery.ts';
import {worktreeRoots} from './worktree-roots.ts';
import type {Harness} from './types.ts';

interface Selection {
  workspace:string;
  constrainWorkspace:boolean;
  harness?:Harness;
  selector?:string;
  prompt?:boolean;
  view?:Display;
  strictSingle?:boolean;
}

// A number always belongs to the last list displayed in this terminal. An
// explicit scope can reject that row, but must never renumber a filtered list.
export async function selectCliSession(options:Selection) {
  const {workspace,harness,selector,prompt,strictSingle}=options;
  if(selector!==undefined && /^[1-9]\d*$/.test(selector)){
    const selected=await cliRecentSelection(Number(selector));
    if(harness && selected.harness!==harness)throw new Error('Selected session does not match --harness');
    if(options.constrainWorkspace && !worktreeRoots(workspace).has(selected.workspace))
      throw new Error('Selected session does not belong to the requested project');
    return selected;
  }
  const rows=await discoverSessions(workspace,{harness,includeSkipped:true});
  // Explicit IDs can also select diagnostic rows shown by --include-internal.
  if(selector!==undefined)return pickDiscovered(rows,selector);
  const main=rows.filter(isMainSession).sort((a,b)=>(b.updatedAtMs??b.completedAtMs)-(a.updatedAtMs??a.completedAtMs));
  if(!prompt){
    if(main.length && main.every(row=>row.skipped))throw new Error(sessionList(main));
    return selectDiscovered(main,strictSingle);
  }
  if(!process.stdin.isTTY || !process.stderr.isTTY)throw new Error('--pick needs an interactive terminal');
  rememberCliRecent(main);
  const first=main.findIndex(row=>!row.skipped);
  if(first<0)throw new Error(sessionList(main));
  let answer:string;
  const output=process.stderr;
  if(options.view?.color && output.columns>=40){
    const {autocomplete}=await import('@clack/prompts');
    const prefixes=sessionPrefixes(rows);
    const titles=main.map(sessionTitle);
    const choices=main.map((row,i)=>{
      const id=displayText(prefixes.get(row.id)??row.id);
      const start=`${i+1}  ${row.harness} · ${id} · ${ageText(row.updatedAtMs??row.completedAtMs)} · `;
      const title=row.skipped?'skipped: '+displayText(row.skipped):titles[i];
      const label=start+clip(title,output.columns-width(start)-7);
      return {value:i+1,label,disabled:!!row.skipped,hint:displayText(basename(row.workspace))};
    });
    const choice=await promptChoice(signal=>autocomplete<number>({
      message:'Select a session',output,signal,options:choices,initialValue:first+1,maxItems:8,
      placeholder:'Number, ID prefix or title',
      filter:(query,option)=>{
        if(/^[1-9]\d*$/.test(query))return Number(query)===option.value;
        const row=main[option.value-1];
        return row.id.startsWith(query) || titles[option.value-1].toLowerCase().includes(query.toLowerCase());
      },
      validate:value=>typeof value==='number' && !main[value-1]?.skipped?undefined:'Choose a ready session.',
    }));
    answer=String(choice);
  }else{
    output.write(sessionList(main).split('\n').map(displayText).join('\n')+'\n');
    answer=await terminalAnswer('Session number or ID prefix: ');
  }
  if(/^[1-9]\d*$/.test(answer) && Number(answer)>main.length)throw new Error('Choose a number shown in the list.');
  const selected=pickDiscovered(main,answer);
  assertSessionUnchanged(selected);
  return selected;
}
