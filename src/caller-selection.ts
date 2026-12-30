import {codexCallerLeaf} from './codex-lineage.ts';
import {homedir} from 'node:os';
import {getHarnessAdapter,registeredHarnesses} from './harnesses/registry.ts';
import type {NativeCaller} from './harnesses/types.ts';
import type {CallerCapture} from './sessions/caller/checkpoint.ts';
import {nativeSessionFiles} from './session-discovery.ts';
import {rowsFromFile} from './session-io.ts';
import type {Harness} from './types.ts';
import {canonicalDirectory, worktreeRoots} from './worktree-roots.ts';

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const ambiguous = 'Cannot uniquely locate the caller: multiple candidates. 找到多个候选会话或分段。';
const noMatch = 'Cannot uniquely locate the caller in its native session pool. Run this request in the source chat, or pass its session UUID with --caller-id. 无法唯一确认当前会话，请在源会话中执行，或指定该会话的 UUID。';

interface SelectedCaller {
  harness: Harness;
  session: string;
  workspace: string;
  workspaceAlias?: string;
  caller: CallerCapture;
}

// Read only the native header until the project matches. An ID-bearing
// invocation never opens histories belonging to another session.
function projectCaller(host:Harness, adapter:NativeCaller, file:string, id:string, roots:Set<string>, workspace:string, args:string[]):SelectedCaller|undefined {
  for (const row of rowsFromFile(file)) {
    const header=adapter.header(row,file);
    if(!header)continue;
    if(header.id!==id)throw new Error('Caller session identity changed');
    const nativeCwd=header.cwd;
    const native = canonicalDirectory(nativeCwd);
    if (native && roots.has(native)) {
      return {harness:host, session:file, workspace:native, workspaceAlias:nativeCwd !== native ? nativeCwd : undefined,
        caller:{id, nativeCwd, workspace:native, args}};
    }
    if (Array.isArray(header.roots) &&
      header.roots.some((root:unknown) => canonicalDirectory(root) === workspace)) {
      return {harness:host, session:file, workspace, caller:{id, nativeCwd, workspace, args}};
    }
    return;
  }
}

export function selectCaller(harness:Harness|undefined, suppliedId:string|undefined, workspace:string, args:string[]):SelectedCaller {
  const available=registeredHarnesses.filter(id=>getHarnessAdapter(id).caller);
  if(harness && !available.includes(harness))throw new Error('Self-capture needs --harness '+available.join(' or '));
  const hosts=harness ? [harness] : available;
  const nativeIds=Object.fromEntries(hosts.map(id=>[id,getHarnessAdapter(id).caller!.nativeId(process.env)]));
  const explicit = suppliedId?.trim();
  const identified = hosts.filter(host => nativeIds[host]);
  if (!harness && identified.length > 1 && !explicit) throw new Error('Multiple hosts supplied a session ID. Choose --harness '+identified.join(' or ')+'.');
  const search = identified.length ? identified : hosts;
  const id = explicit || nativeIds[search[0]];
  const validId=(host:Harness,value:string)=>getHarnessAdapter(host).caller!.validId?.(value) ?? uuid.test(value);
  if (id && (!search.some(host=>validId(host,id)) || (identified.length && !identified.some(host => nativeIds[host] === id))))
    throw new Error('Self-capture needs the current host session UUID');

  const roots = worktreeRoots(workspace);
  let selected:SelectedCaller|undefined;
  let matchingFiles = 0;
  for (const host of search) {
    if (id && nativeIds[host] && nativeIds[host] !== id) continue;
    const adapter=getHarnessAdapter(host).caller!;
    const groups=new Map<string,string[]>();
    for (const file of nativeSessionFiles(host,process.env,homedir())) {
      const fileId = adapter.fileId(file);
      if (!fileId || !validId(host,fileId) || (id && fileId !== id)) continue;
      const key=host==='codex'?fileId:file;
      const group=groups.get(key)??[];
      group.push(file);groups.set(key,group);
    }
    for(const files of groups.values()){
      const fileId=adapter.fileId(files[0])!;
      const file=files.length===1?files[0]:host==='codex'?codexCallerLeaf(files):undefined;
      if(!file)throw new Error(ambiguous);
      if (id) {
        matchingFiles++;
        if (matchingFiles > 1) throw new Error(ambiguous);
      }
      const candidate = projectCaller(host,adapter,file,fileId,roots,workspace,args);
      if (!candidate) continue;
      if (!id) {
        const tail = adapter.inspect(file,candidate.caller);
        // Two active matches in this file are also two candidates globally.
        // Skipping the whole file would misattribute the capture to a sibling.
        if (tail.ambiguous) throw new Error(ambiguous);
        if (!tail.open || !tail.pendingCallId) continue;
        // The capture pass rechecks this same call before sealing its prefix.
        candidate.caller.expectedCallId = tail.pendingCallId;
      }
      if (selected) throw new Error(ambiguous);
      selected = candidate;
    }
  }
  if (selected) return selected;
  if (matchingFiles) throw new Error('Caller session does not belong to the current workspace');
  throw new Error(noMatch);
}
