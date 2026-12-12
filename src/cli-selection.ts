import {createInterface} from 'node:readline/promises';
import {cliRecentSelection,rememberCliRecent} from './cli-recent.ts';
import {isMainSession} from './cli-sessions.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,selectDiscovered,sessionList} from './session-discovery.ts';
import {worktreeRoots} from './worktree-roots.ts';
import type {Harness} from './types.ts';

interface Selection {
  workspace:string;
  constrainWorkspace:boolean;
  harness?:Harness;
  selector?:string;
  prompt?:boolean;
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
  console.error(sessionList(main));
  const reader=createInterface({input:process.stdin,output:process.stderr});
  try {
    const answer=(await reader.question('Session number or ID prefix: ')).trim();
    if(/^[1-9]\d*$/.test(answer) && Number(answer)>main.length)throw new Error('Choose a number shown in the list.');
    const selected=pickDiscovered(main,answer);
    assertSessionUnchanged(selected);
    return selected;
  }finally{reader.close();}
}
