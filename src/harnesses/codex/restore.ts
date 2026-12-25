import {join,relative} from 'node:path';
import {restoreCodexLineage} from '../../codex-lineage.ts';
import {codexReceiverMetadata,codexReceiverRows,repairCodexReasoningRows} from '../../codex-receiver.ts';
import {insertCodexReceiverContext,validateCodexRow,type CodexReceiverCheckpoint} from '../../codex-rollout.ts';
import {humanInput} from '../../desktop-text.ts';
import type {Store} from '../../store.ts';
import type {Image,Json,RecordValue} from '../../types.ts';

export function* codexSourceRows(rows:Iterable<RecordValue>,cwd:string,inherited:boolean,sameHost:boolean,relatedRoots?:Json){
  let first=true,declaredDesktopCwd:string|undefined;
  for(const row of rows){
    const payload=validateCodexRow(row,first,inherited);
    // Desktop can record a separate controller cwd. When the captured project
    // is explicitly a runtime root, bind the resumed host's cwd to that root.
    if(first && payload.cwd!==cwd && Array.isArray(payload.runtime_workspace_roots)
      && payload.runtime_workspace_roots.includes(cwd) && typeof payload.cwd==='string')declaredDesktopCwd=payload.cwd;
    if(sameHost && (first||row.type==='turn_context') && Array.isArray(payload.runtime_workspace_roots)
      && Array.isArray(relatedRoots)){
      const related=new Set(relatedRoots);
      payload.runtime_workspace_roots=[...new Set(payload.runtime_workspace_roots.map(path=>related.has(path)?cwd:path))];
    }
    if(sameHost && declaredDesktopCwd && payload.cwd===declaredDesktopCwd && (first||row.type==='turn_context'))
      payload.cwd=cwd;
    first=false;
    yield row;
  }
}

// Probe the immutable View before projection mutates the handoff collectors.
export function codexImportFlags(messages:Iterable<RecordValue>){
  let summary=false,human=false;
  for(const message of messages)if(message.role==='user'){
    if(message.capsuleCompactionContext===true)summary=true;
    else if(humanInput(message.content)){human=true;break;}
  }
  return {codexImportedContextOnly:summary&&!human,codexGeneratedCheckpoint:summary||human};
}

export function codexOutput(rows:Iterable<RecordValue>,changes:string[],home:string|undefined,
  context:((rows:Iterable<RecordValue>)=>Iterable<RecordValue>)|undefined,
  checkpoint:CodexReceiverCheckpoint|undefined,generated:boolean){
  // Insert before expanding display events. Expansion changes row positions.
  const contextual=!context ? rows : checkpoint||generated
    ? insertCodexReceiverContext(rows,context([]),checkpoint) : context(rows);
  const repaired=repairCodexReasoningRows(contextual,changes);
  return home===undefined?repaired:codexReceiverRows(repaired,home,changes);
}

export function stageCodexLineage(store:Store,image:Image,paths:{
  staging:string;into:string;stagedSession:string;sessionId:string;mappings:[string,string][];home?:string;
},changes:string[],hasContext:boolean){
  const {staging,into,stagedSession,sessionId,mappings,home}=paths;
  const dependencies=restoreCodexLineage(store,image,join(staging,'state','codex'),stagedSession,sessionId,mappings,
    home===undefined?undefined:row=>codexReceiverMetadata(row,home,changes),changes);
  if(hasContext)changes.push('Preserved paginated rollout ordinals; receiver context remains in recovery notes.');
  return dependencies.map(source=>({...source,source:join(into,relative(staging,source.source))}));
}
