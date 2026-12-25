import {rmSync} from 'node:fs';
import {captureSessionSpool} from './adapter.ts';
import {rowsFromFile} from './session-io.ts';
import {referenceMessages,selectedMessages} from './save-chat.ts';
import {usedWorkspacePaths} from './tool-paths.ts';
import {basename} from 'node:path';
import {clip,displayText,width,type Display} from './cli-ui.ts';
import {promptChoice,terminalAnswer} from './cli-confirm.ts';
import {cliRecentSelection,cliRecentSelections,rememberCliRecent} from './cli-recent.ts';
import {ageText,isMainSession,sessionPrefixes,sessionTitle} from './cli-sessions.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,selectDiscovered,sessionList} from './session-discovery.ts';
import {worktreeRoots} from './worktree-roots.ts';
import {harnessCatalog,harnessId,restorableHarnesses,type Harness} from './harnesses/catalog.ts';
import {hostLocation} from './host-locations.ts';
import type {DiscoveredSession} from './session-discovery.ts';
import type {Collection} from './types.ts';
import type {SaveOptions} from './image.ts';
import {planWorkspace} from './plan.ts';
import {byteSize} from './cli-progress.ts';
import {defaultWorkspaceMode,chatModes,fileModes,pathModes,skillModes} from './save-options.ts';
import {deltaInventory,isProjectMetadata,workspaceFilter} from './workspace-mode.ts';
import {assertDistributionRef} from './distribution.ts';
import {remoteSetupNotice,incompleteHosts,selectHostNumbers,type HostList} from './history/hosts.ts';
import {rowNumbers} from './row-numbers.ts';
export {rowNumbers};

export async function selectRecallHosts({hosts,incomplete}:HostList,view:Display){
  const output=process.stderr;
  if(incomplete)output.write(incompleteHosts+'\n');
  if(!hosts.length)return [];
  output.write(remoteSetupNotice+'\n');
  if(view.rich && (view.columns??0)>=40){
    const {autocompleteMultiselect}=await import('@clack/prompts');
    return promptChoice<string[]>(signal=>autocompleteMultiselect<string>({
      message:'Add SSH hosts to this computer (Tab to toggle, Enter with none for local only)',
      placeholder:'Search aliases',output,signal,maxItems:10,initialValues:[],required:false,
      options:hosts.map(value=>({value,label:value})),
    }));
  }
  output.write(hosts.map((host,i)=>(i+1)+'  '+host).join('\n')+'\n');
  const answer=await terminalAnswer('Add SSH hosts by number (1,3-5) or press Enter for this computer only: ');
  return answer?selectHostNumbers(hosts,answer):[];
}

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
  const globalRoam=!options.constrainWorkspace && (harness==='pi-roam' || !harness && selector && /@[^@]+:[1-9]\d*$/.test(selector));
  const rows=await discoverSessions(globalRoam?undefined:workspace,{harness:globalRoam?'pi-roam':harness,includeSkipped:true});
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
  if(options.view?.rich && output.columns>=40){
    const {autocomplete}=await import('@clack/prompts');
    const {choices,filter}=pickerOptions(main,output.columns);
    const choice=await promptChoice(signal=>autocomplete<number>({
      message:'Select a session',output,signal,options:choices,initialValue:first+1,maxItems:8,
      placeholder:'Number, ID, title, or @harness',
      filter,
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

const harnessAliases:Record<Harness,readonly string[]>={
  pi:['pi'],
  'pi-roam':['pi-roam'],
  dsh:['dsh','deepseek-harness'],
  codex:['codex'],
  claude:['claude','claude-code'],
  t3code:['t3code'],
  antigravity:['antigravity','ag'],
};

export function pickerOptions(rows:DiscoveredSession[],columns:number){
  const prefixes=sessionPrefixes(rows);
  const normalize=(value:string)=>value.normalize('NFKC').trim().toLowerCase();
  const terms=rows.map(row=>normalize([row.harness,harnessCatalog[row.harness].displayName,
    basename(row.workspace),row.id,row.nativeId,row.title,row.firstMessage].join(' ')));
  const choices=rows.map((row,i)=>{
    const id=displayText(prefixes.get(row.id)??row.id);
    const start=[(i+1)+'  '+row.harness,id,ageText(row.updatedAtMs??row.completedAtMs)].join(' · ');
    const budget=columns-7;
    const title=clip(row.skipped?'skipped: '+displayText(row.skipped):sessionTitle(row),budget-width(start)-3);
    const label=title?start+' · '+title:clip((i+1)+'  '+row.harness+' · '+id,budget);
    return {value:i+1,label,disabled:!!row.skipped,hint:displayText(basename(row.workspace))};
  });
  function filter(query:string,option:{value:number}){
    const words=normalize(query);
    if(!words)return true;
    if(/^[1-9]\d*$/.test(words))return Number(words)===option.value;
    const row=rows[option.value-1];
    return words.split(/\s+/).filter(Boolean).every(word=>{
      if(word.startsWith('@')&&word.length>1){
        const raw=word.slice(1);
        const exact=harnessId(raw);
        if(exact)return row.harness===exact;
        return harnessAliases[row.harness].some(alias=>alias.startsWith(raw))||
          normalize(harnessCatalog[row.harness].displayName).startsWith(raw);
      }
      return terms[option.value-1].includes(word);
    });
  }
  return {choices,filter};
}

export async function filterByHarnessPrompt(rows:DiscoveredSession[],view?:Display){
  const counts=new Map<Harness,number>();
  for(const row of rows)counts.set(row.harness,(counts.get(row.harness)??0)+1);
  if(counts.size<2||!view?.rich)return rows;
  const {select}=await import('@clack/prompts');
  const chosen=await promptChoice<Harness|'all'>(signal=>select<Harness|'all'>({
    message:'Filter harness',
    output:process.stderr,
    signal,
    initialValue:'all',
    options:[
      {value:'all',label:`All (${rows.length})`},
      ...[...counts.entries()].map(([value,count])=>({
        value,
        label:`${harnessCatalog[value].displayName} (${count})`,
        hint:value,
      })),
    ],
  }));
  return chosen==='all'?rows:rows.filter(row=>row.harness===chosen);
}

export async function chooseReceiver(origin:Harness,interactive:boolean,rich=false){
  const installed=restorableHarnesses.filter(name=>hostLocation(name).detected);
  const options=installed.map(value=>({value,label:harnessCatalog[value].displayName}));
  const same=installed.find(id=>id===origin);
  if(same)return same;
  if(installed.length && interactive){
    if(rich){
      const {select}=await import('@clack/prompts');
      return promptChoice<Harness>(signal=>select({message:'Choose a receiving harness',options,output:process.stderr,signal}));
    }
    const answer=await terminalAnswer('Receiving harness ('+installed.join(', ')+'): ');
    const target=installed.find(name=>name===harnessId(answer));
    if(target)return target;
  }else if(installed.length===1)return installed[0];
  throw new Error('Choose a receiving harness with cap load <name> <harness>. Installed: '+
    (installed.join(', ')||'none')+'. Supported: '+restorableHarnesses.join(', ')+'.');
}

export async function selectMany(options:Selection,limit?:number,recent?:number){
  if(limit||options.selector){
    const rows=await cliRecentSelections(rowNumbers(options.selector??'1-'+limit));
    const scope=options.constrainWorkspace?worktreeRoots(options.workspace):undefined;
    if(rows.some(row=>options.harness && row.harness!==options.harness || scope && !scope.has(row.workspace)))
      throw new Error('Selected rows do not match the requested project or harness');
    return rows;
  }
  let main=(await discoverSessions(options.workspace,{harness:options.harness,includeSkipped:true}))
    .filter(isMainSession).sort((a,b)=>(recent?b.completedAtMs-a.completedAtMs:0) ||
      (b.updatedAtMs??b.completedAtMs)-(a.updatedAtMs??a.completedAtMs));
  if(options.prompt){
    const output=process.stderr;
    if(!options.view?.rich)throw new Error('-i requires a rich terminal. Use --pick with a number or ID.');
    if(!options.harness)main=await filterByHarnessPrompt(main,options.view);
    const ready=main.map((row,i)=>row.skipped?0:i+1).filter(Boolean);
    if(!ready.length)throw new Error(sessionList(main));
    rememberCliRecent(main);
    const {autocompleteMultiselect}=await import('@clack/prompts');
    const {choices,filter}=pickerOptions(main,output.columns);
    const selected=await promptChoice<number[]>(signal=>autocompleteMultiselect<number>({
      message:'Select sessions (Tab or arrows + Space, Enter to continue)',output,signal,options:choices,filter,
      placeholder:'Title, project, ID, or @harness',
      initialValues:recent?ready.slice(0,recent):[],required:true,maxItems:8,
    }));
    return selected.map(index=>{
      const row=main[index-1];
      if(!row || row.skipped)throw new Error('Choose a ready session');
      assertSessionUnchanged(row);
      return row;
    });
  }
  const ready=main.map((row,i)=>row.skipped?0:i+1).filter(Boolean);
  if(!ready.length)throw new Error(sessionList(main));
  const selected=ready.slice(0,recent);
  return selected.map(index=>{
    const row=main[index-1];
    if(!row || row.skipped)throw new Error('Choose a ready session');
    assertSessionUnchanged(row);
    return row;
  });
}

export function previewUsedPaths(sessions:SaveOptions[]){
  const paths=new Set<string>();
  for(const options of sessions){
    options.verifySelection?.();
    const bridge=options.record?.bridge;
    const spool=captureSessionSpool(bridge?.harness??options.harness,options.runtime,bridge?.session??options.session,
      options.leaf,undefined,bridge?undefined:options.record);
    try{
      for(const path of usedWorkspacePaths(options.workspace,spool.workspaceReferences
        ?referenceMessages(spool.workspaceReferences,options.content?.turns)
        :selectedMessages(rowsFromFile(spool.messagesPath),options.content?.turns),options.workspaceAlias))paths.add(path);
    }finally{rmSync(spool.directory,{force:true,recursive:true});}
    options.verifySelection?.();
  }
  return [...paths];
}

export async function customizeCapture(options:SaveOptions, sessions:SaveOptions[]){
  const {select,autocompleteMultiselect}=await import('@clack/prompts');
  const output=process.stderr;
  const choose=async <T extends string>(message:string,modes:readonly T[],initialValue:T)=>
    promptChoice<string>(signal=>select<string>({message,signal,output,initialValue,
      options:modes.map(value=>({value,label:value,disabled:value==='git'&&defaultWorkspaceMode(options.workspace)!=='git'})),
    })) as Promise<T>;
  const content=options.content!;
  const textOnly=sessions.some(item=>item.harness==='pi-roam'||(item.harness==='t3code'&&!item.record?.bridge));
  const historyOnly=options.workspaceMissing || sessions.some(item=>item.record?.historyOnly);
  content.chat=textOnly?'text':await choose('Chat depth',chatModes,content.chat);
  options.workspaceMode=historyOnly?'none':await choose('Workspace mode',fileModes,options.workspaceMode as typeof fileModes[number]);
  content.skills=historyOnly?'none':await choose('Skills and rules',skillModes,content.skills);
  content.paths=await choose('Personal paths',pathModes,content.paths);
  if(options.workspaceMode!=='none'){
    if(options.workspaceMode==='used')options.include=[...options.include??[],...previewUsedPaths(sessions)];
    const all=planWorkspace({...options,workspaceMode:'full'}).workspace;
    const inventory=options.workspaceMode==='git'?deltaInventory(options.workspace,options.includeEphemeral):undefined;
    const filter=workspaceFilter(options.workspaceMode,options.include,options.exclude,inventory,true);
    const paths=all.decisions.filter(d=>d.action==='keep'&&!isProjectMetadata(d.path)).map(d=>d.path);
    if(paths.length){
      const initialValues=paths.filter(filter);
      const chosen=new Set(await promptChoice<string[]>(signal=>autocompleteMultiselect<string>({
        message:'Workspace paths (uncheck directories to omit subtrees)',output,signal,maxItems:8,
        options:paths.map(value=>({value,label:displayText(value)})),initialValues,
      })));
      options.exclude=[...options.exclude??[],...initialValues.filter(p=>!chosen.has(p))];
      options.include=[...options.include??[],...[...chosen].filter(p=>!filter(p))];
    }
  }
  if(options.newRef){
    const {text}=await import('@clack/prompts');
    const fallback=options.ref??'';
    const entered=await promptChoice<string>(signal=>text({
      message:'Image name / tag (Enter for default)',
      output,
      signal,
      placeholder:fallback,
      defaultValue:fallback,
      validate:value=>{
        const trimmed=(value??'').trim();
        if(!trimmed||trimmed===fallback)return undefined;
        try{assertDistributionRef(trimmed);return undefined;}
        catch{return 'Use letters, numbers, ".", "_" or "-" (max 128 chars; not a 64-hex hash or .lock/.tmp)';}
      },
    }));
    const trimmed=entered.trim();
    if(trimmed&&trimmed!==fallback){
      options.ref=trimmed;
      options.newRef=false;
      for(const item of sessions){item.ref=trimmed;item.newRef=false;}
    }
  }
  for(const item of sessions){
    item.content=content;
    item.workspaceMode=options.workspaceMode;
  }
  if(options.workspaceMissing)return 'Original project missing. Saving conversation history only.';
  if(historyOnly)return 'T3 Code task folder · conversation only';
  const plan=planWorkspace({...options,estimateCAS:true,statCache:false});
  return sessions.length+' session(s) · '+byteSize(plan.workspace.selectedBytes)+' workspace · '+
    plan.workspace.excluded.length+' paths omitted · '+plan.redactions+' secrets redacted';
}

export async function browseSessionsInteractive(rows:DiscoveredSession[],view:Display){
  const output=process.stderr;
  if(!view.rich)throw new Error('-i requires a rich terminal.');
  const filtered=await filterByHarnessPrompt(rows,view);
  rememberCliRecent(filtered);
  if(!filtered.some(row=>!row.skipped))return {filtered,selected:[]};
  const {autocompleteMultiselect}=await import('@clack/prompts');
  const {choices,filter}=pickerOptions(filtered,output.columns);
  const selected=await promptChoice<number[]>(signal=>autocompleteMultiselect<number>({
    message:'Select sessions (Tab or arrows + Space, Enter to continue)',
    output,
    signal,
    options:choices,
    filter,
    placeholder:'Title, project, ID, or @harness',
    required:true,
    maxItems:8,
  }));
  return {filtered,selected:selected.map(index=>({index,row:filtered[index-1]}))};
}

export async function selectMembers(collection:Collection,selector:string|undefined,view:Display){
  const {members}=collection;
  if(selector!==undefined){
    const selected=[];
    for(const n of rowNumbers(selector)){
      if(!members[n-1])throw new Error('Choose a member shown by cap inspect');
      selected.push(members[n-1]);
    }
    return selected;
  }
  const choices=members.map(({title,harness},i)=>({value:i+1,label:(i+1)+'  '+harness+' · '+displayText(title)}));
  if(!view.rich){
    process.stderr.write(choices.map(row=>row.label).join('\n')+'\n');
    return selectMembers(collection,await terminalAnswer('Member numbers or ranges: '),view);
  }
  const {autocompleteMultiselect}=await import('@clack/prompts');
  const selected=await promptChoice<number[]>(signal=>autocompleteMultiselect<number>({
    message:'Select sessions to restore',output:process.stderr,signal,options:choices,required:true,maxItems:8,
  }));
  return selected.map(index=>members[index-1]);
}
