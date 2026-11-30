import {homedir} from 'node:os';
import {basename} from 'node:path';
import {inspectCallerTail, type CallerCapture} from './caller-checkpoint.ts';
import {nativeSessionFiles} from './session-discovery.ts';
import {rowsFromFile} from './session-io.ts';
import type {Harness} from './types.ts';
import {canonicalDirectory, worktreeRoots} from './worktree-roots.ts';

type Host = 'codex' | 'claude';
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const noMatch = 'Cannot uniquely locate the caller in its native session pool. Run this request in the source chat, or pass its session UUID with --caller-id. 无法唯一确认当前会话，请在源会话中执行，或指定该会话的 UUID。';

interface SelectedCaller {
  harness: Host;
  session: string;
  workspace: string;
  workspaceAlias?: string;
  caller: CallerCapture;
}

function sessionId(host:Host, file:string) {
  const stem = basename(file, '.jsonl');
  const id = host === 'codex' ? stem.slice(-36) : stem;
  if (host === 'codex' && !stem.endsWith('-'+id)) return;
  return uuid.test(id) ? id : undefined;
}

// Read only the native header until the project matches. An ID-bearing
// invocation never opens histories belonging to another session.
function projectCaller(host:Host, file:string, id:string, roots:Set<string>, workspace:string, args:string[]):SelectedCaller|undefined {
  for (const row of rowsFromFile(file)) {
    if (host === 'claude' && !row.cwd) continue;
    const header = host === 'codex' ? row.payload : row;
    if ((host === 'codex' && row.type !== 'session_meta') || !header ||
      (host === 'codex' ? header.id : header.sessionId) !== id) throw new Error('Caller session identity changed');
    const nativeCwd = header.cwd;
    const native = canonicalDirectory(nativeCwd);
    if (native && roots.has(native)) {
      return {harness:host, session:file, workspace:native, workspaceAlias:nativeCwd !== native ? nativeCwd : undefined,
        caller:{id, nativeCwd, workspace:native, args}};
    }
    if (typeof nativeCwd === 'string' && host === 'codex' && Array.isArray(header.runtime_workspace_roots) &&
      header.runtime_workspace_roots.some((root:unknown) => canonicalDirectory(root) === workspace)) {
      return {harness:host, session:file, workspace, caller:{id, nativeCwd, workspace, args}};
    }
    return;
  }
}

export function selectCaller(harness:Harness|undefined, suppliedId:string|undefined, workspace:string, args:string[]):SelectedCaller {
  if (harness && harness !== 'codex' && harness !== 'claude') throw new Error('Self-capture needs --harness codex or claude');
  const nativeIds = {
    codex:process.env.CODEX_THREAD_ID?.trim(),
    claude:process.env.CLAUDE_CODE_SESSION_ID?.trim() || process.env.CLAUDE_SESSION_ID?.trim(),
  };
  const explicit = suppliedId?.trim();
  const hosts:Host[] = harness ? [harness] : ['codex','claude'];
  const identified = hosts.filter(host => nativeIds[host]);
  if (!harness && identified.length > 1 && !explicit) throw new Error('Both hosts supplied a session ID. Choose --harness codex or claude.');
  const search = identified.length ? identified : hosts;
  const id = explicit || nativeIds[search[0]];
  if (id && (!uuid.test(id) || (identified.length && !identified.some(host => nativeIds[host] === id))))
    throw new Error('Self-capture needs the current host session UUID');

  const roots = worktreeRoots(workspace);
  let selected:SelectedCaller|undefined;
  let matchingFiles = 0;
  for (const host of search) {
    if (id && nativeIds[host] && nativeIds[host] !== id) continue;
    for (const file of nativeSessionFiles(host,process.env,homedir())) {
      const fileId = sessionId(host,file);
      if (!fileId || (id && fileId !== id)) continue;
      if (id) {
        matchingFiles++;
        if (matchingFiles > 1) throw new Error(noMatch);
      }
      const candidate = projectCaller(host,file,fileId,roots,workspace,args);
      if (!candidate) continue;
      if (!id) {
        const tail = inspectCallerTail(host,file,candidate.caller);
        // Two active matches in this file are also two candidates globally.
        // Skipping the whole file would misattribute the capture to a sibling.
        if (tail.ambiguous) throw new Error(noMatch);
        if (!tail.open || !tail.pendingCallId) continue;
        // The capture pass rechecks this same call before sealing its prefix.
        candidate.caller.expectedCallId = tail.pendingCallId;
      }
      if (selected) throw new Error(noMatch);
      selected = candidate;
    }
  }
  if (selected) return selected;
  if (matchingFiles) throw new Error('Caller session does not belong to the current workspace');
  throw new Error(noMatch);
}
