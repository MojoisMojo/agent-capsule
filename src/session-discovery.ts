// Worktree association, race checks and ordering are shared by all adapters.
import {savedBoundary} from './migration/capture/boundary.ts';
import {existsSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {sessionDirectory,worktreeRoots,workspaceMissing} from './worktree-roots.ts';
import {singleLine} from './display-text.ts';
import {progressTick} from './progress.ts';
import {assertStamp,prefixDigest,SessionChangedError,stamp,type SourceStamp} from './session-io.ts';
import type {IndexedSession,SessionRecord} from './harnesses/types.ts';
import {getHarnessAdapter} from './harnesses/registry.ts';
import {harnessHomes,usesMultipleStateDirs,registeredHarnesses,type Harness} from './harnesses/catalog.ts';

export interface DiscoveredSession {
  harness: Harness;
  session: string;
  record?: SessionRecord;
  nativeProvider?:'claude'|'codex';
  nativeId?:string;
  workspace: string;
  nativeCwd: string;
  completedAtMs: number;
  id: string;
  version?: string;
  /** Client-provided conversation title; never substituted for transcript text. */
  title?: string;
  firstMessage?: string;
  lastMessage?: string;
  /** An imported summary is useful context, never a submitted user prompt. */
  hasCompactionContext?: boolean;
  skipped?: string;
  workspaceMissing?: boolean;
  previousTurn?: boolean;
  questionsOnly?: boolean;
  unanswered?: boolean;
  updatedAtMs?: number;
  association?: 'history-only' | 'cwd' | 'worktree' | 'runtime_workspace_roots';
  /** Sessions a host explicitly marks as a subagent or sidebar helper. */
  kind?: 'subagent' | 'sidebar';
}

interface DiscoveryOptions {
  harness?: Harness;
  env?: NodeJS.ProcessEnv;
  home?: string;
  includeSkipped?: boolean;
  selectedPaths?: ReadonlySet<string>;
  onUnattributed?: (harness:Harness)=>void;
}
// Selected rows can cross separately bundled copies of the discovery module.
// A non-enumerable symbol travels with the row and never enters JSON output.
const fingerprint = Symbol.for('agent-capsule/discovered-session-stamp/v1');
const listedDigest=Symbol.for('agent-capsule/discovered-session-digest/v1');
export type SelectionStamp=SourceStamp|SessionRecord;
type Selected = DiscoveredSession & {[fingerprint]?: SelectionStamp;[listedDigest]?:string};

const dependencyFingerprint=Symbol.for('agent-capsule/session-dependencies/v1');
export interface SessionSelectionProof {version:1;files:{path:string;stamp:SelectionStamp;prefixBytes?:number;prefixHash?:string}[]}
export function freezeSessionSelection(candidate:DiscoveredSession):SessionSelectionProof {
  const before=(candidate as Selected)[fingerprint];
  if(!before)throw new Error('Session was not selected by discovery');
  const dependencies=(candidate as DiscoveredSession & {[dependencyFingerprint]?:SessionSelectionProof['files']})[dependencyFingerprint]??[];
  const digest=(candidate as Selected)[listedDigest];
  const files=[{path:candidate.session,stamp:before,...(digest && 'size' in before?{prefixHash:digest,prefixBytes:Number(before.size)}:{})},
    ...dependencies.filter(item=>item.path!==candidate.session)];
  return JSON.parse(JSON.stringify({version:1,files}));
}
export function assertSessionProofUnchanged(proof:SessionSelectionProof):void {
  if(proof.version!==1||!Array.isArray(proof.files)||!proof.files.length||proof.files.length>100000)throw new Error('Invalid session selection proof');
  for(const file of proof.files)assertSelectionStamp(file.path,file.stamp);
}

function assertSelectionStamp(path:string,before:SelectionStamp){
  if(!('revision' in before))return assertStamp(path,before);
  const verify=getHarnessAdapter(before.harness).assertRecord;
  if(!verify)throw new Error('Unsupported session record');
  verify(path,before);
}

export function assertSessionUnchanged(candidate: DiscoveredSession): void {
  // History-only Roam records use a portable placeholder. Their database
  // proof verifies the remote binding without probing a local namesake.
  if(candidate.association!=='history-only' && !!candidate.workspaceMissing!==workspaceMissing(candidate.workspace))
    throw new SessionChangedError();
  assertSessionProofUnchanged(freezeSessionSelection(candidate));
  if(!candidate.record)getHarnessAdapter(candidate.harness).assertSourceCurrent?.(candidate.session,candidate.id);
}

// A listed session or one of its ancestors may be rotated while other
// sessions are being scanned. Keep the row visible but never selectable.
export function markChangedDuringScan(row:DiscoveredSession,error:unknown) {
  if(!(error instanceof SessionChangedError) &&
    !['ENOENT','ENOTDIR','ESTALE'].includes((error as NodeJS.ErrnoException)?.code??''))throw error;
  row.skipped='changed during scan';
}

export function sessionSearchRoot(dir:string){
  const root=sessionDirectory(resolve(dir));
  if(!root)throw new Error('Session directory must identify a project directory');
  return root;
}

export function resolveWorkspace(explicit?: string, cwd = process.cwd()): {workspace: string; ascended: boolean} {
  const start = realpathSync(resolve(cwd, explicit ?? '.'));
  if (!statSync(start).isDirectory()) throw new Error('Workspace must be a directory');
  if (explicit !== undefined) return { workspace: start, ascended: false };
  let nearest: string | undefined;
  for (let path = start; ; path = dirname(path)) {
    if (existsSync(join(path, '.git'))) return { workspace: path, ascended: path !== start };
    if (!nearest && ['AGENTS.md', 'CLAUDE.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod']
      .some(marker => existsSync(join(path, marker)))) nearest = path;
    if (path === dirname(path)) break;
  }
  return { workspace: nearest ?? start, ascended: !!nearest && nearest !== start };
}

export function* nativeSessionFiles(harness:Harness,env:NodeJS.ProcessEnv,home:string,includeSkipped=false,workspace=process.cwd()):Iterable<string> {
  for(const source of nativeSessionSources(harness,env,home,includeSkipped,workspace))
    if(typeof source==='string')yield source;
}

function* nativeSessionSources(harness:Harness,env:NodeJS.ProcessEnv,home:string,includeSkipped:boolean,workspace:string,explicit=false) {
  const adapter=getHarnessAdapter(harness);
  for(const root of harnessHomes(harness,env,home))yield* adapter.files(root,includeSkipped,{env,userHome:home,workspace,explicit});
}

async function discoverSession(harness:Harness,source:string|IndexedSession,workspace:string|undefined,roots:Set<string>,includeSkipped:boolean) {
  const indexed=typeof source==='string'?undefined:source;
  const session=typeof source==='string'?source:source.session;
  const before=indexed?.record??stamp(session);
  const row=await getHarnessAdapter(harness).discover(session,workspace,roots,includeSkipped,indexed);
  if(row && indexed)Object.defineProperty(row,'record',{value:indexed.record});
  if(row && !row.skipped){
    try{
      // The host may keep appending while the rest of the workspace is
      // scanned. Bind the observed bytes before moving to another file.
      if(savedBoundary(row)!==undefined && 'size' in before)
        Object.defineProperty(row,listedDigest,{value:prefixDigest(session,Number(before.size))});
      assertSelectionStamp(session,before);
    }
    catch(error){
      if(!includeSkipped)throw error;
      markChangedDuringScan(row,error);
      return row;
    }
    Object.defineProperty(row,fingerprint,{value:Object.freeze(before)});
  }
  return row;
}

export async function discoverSessions(workspace: string|undefined, options: DiscoveryOptions = {}): Promise<DiscoveredSession[]> {
  const env = options.env ?? process.env;
  const home = options.home ?? env.HOME ?? homedir();
  const root = workspace===undefined?undefined:sessionSearchRoot(workspace);
  const related=root?worktreeRoots(root):new Set<string>();
  const result: DiscoveredSession[] = [];
  const harnesses = options.harness ? [options.harness] : registeredHarnesses;
  for (const harness of harnesses) {
    for (const path of nativeSessionSources(harness, env, home,!!options.includeSkipped,root??process.cwd(),!!options.harness)) {
      // Resolve list numbers only among files the host still enumerates.
      // Mirrored stores need the usual cross-profile duplicate check.
      if(options.selectedPaths && !usesMultipleStateDirs(harness) && !options.selectedPaths.has(typeof path==='string'?path:path.session))continue;
      try {
        const candidate = await discoverSession(harness, path, root, related, !!options.includeSkipped);
        if (candidate) result.push(candidate);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (['EACCES', 'EPERM', 'EIO', 'EMFILE', 'ENFILE'].includes(code ?? '')) throw error;
        // Headers can be unreadable before a workspace is known. Expose only an anonymous count.
        options.onUnattributed?.(harness);
      }
    }
  }
  const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
  const sorted=result.sort((a, b) => Number(!!a.skipped)-Number(!!b.skipped) || b.completedAtMs - a.completedAtMs || compare(a.harness, b.harness) ||
    compare(a.id, b.id) || compare(a.session, b.session));
  const seen=new Set<string>();
  return linkedSessions(sorted.filter(row=>remember(row,seen)));
}

// Collapse only the exact native file verified by the T3 bridge. Identical
// UUIDs in other profiles and unverified provider fragments remain selectable.
function linkedSessions(rows:DiscoveredSession[]){
  const linked=new Set(rows.flatMap(row=>!row.skipped&&row.record?.bridge?[row.record.bridge.session]:[]));
  return rows.filter(row=>row.harness==='t3code'||!linked.has(row.session));
}

// Mirrored Desktop/CLI copies of an ID in the same project refer to one
// conversation. Prefer the newest ready copy; separate workspaces keep theirs.
function remember(row:DiscoveredSession,seen:Set<string>){
  if(!usesMultipleStateDirs(row.harness))return true;
  const key=JSON.stringify([row.harness,row.workspace,row.id]);
  if(seen.has(key))return false;
  seen.add(key);
  return true;
}

/** Read newest candidates first and stop decoding histories when the chat list is full. */
export async function recentSessions(exclude?:{harness:Harness;id:string},limit=12,
  scope?:{workspace?:string;excludeHarness?:Harness;harness?:Harness},
  options:{includeSkipped?:boolean;onScanned?:()=>void}={}):Promise<DiscoveredSession[]> {
  const related=scope?.workspace?worktreeRoots(scope.workspace):new Set<string>();
  const files:{harness:Harness;file:string|IndexedSession;modified:number}[]=[];
  for(const harness of registeredHarnesses){
    if(harness===scope?.excludeHarness || scope?.harness && harness!==scope.harness)continue;
    try {
      for (const file of nativeSessionSources(harness, process.env, process.env.HOME ?? homedir(), !!options.includeSkipped,scope?.workspace??process.cwd(),!!scope?.harness)) {
        progressTick();
        if(typeof file!=='string'){files.push({harness,file,modified:file.modified});continue;}
        const info = statSync(file, {throwIfNoEntry: false});
        if (info?.isFile()) files.push({harness, file, modified: info.mtimeMs});
      }
    } catch (error) {
      // Desktop access controls can hide one application's library. Keep the
      // conversations already found and continue to the other applications.
      if (!['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
  const key=(file:string|IndexedSession)=>typeof file==='string'?file:file.record.id;
  files.sort((a,b)=>b.modified-a.modified || key(a.file).localeCompare(key(b.file)));
  const result:DiscoveredSession[]=[];
  const seen=new Set<string>();
  for(const {harness,file} of files){
    let session;
    try{ session=await discoverSession(harness,file,scope?.workspace,related,true); }
    catch(error){
      if(['EIO','EMFILE','ENFILE'].includes((error as NodeJS.ErrnoException).code??''))throw error;
      continue; // A missing, malformed or unreadable file cannot be selected.
    }finally{options.onScanned?.();}
    if(!session || session.skipped && !options.includeSkipped || harness===exclude?.harness && session.id===exclude.id)continue;
    if(!remember(session,seen))continue;
    result.push(session);
    if(result.length>=limit)break;
  }
  return linkedSessions(result);
}

export function selectDiscovered(sessions: DiscoveredSession[], strictSingle = false): DiscoveredSession {
  sessions=sessions.filter(row=>!row.skipped);
  if (!sessions.length) throw new Error('No completed session for this workspace. Finish a turn or use --session and --harness.');
  if (strictSingle && sessions.length !== 1) throw new Error('Multiple completed sessions. Use --pick or specify --harness and --session.');
  const first=sessions[0];
  if(first.unanswered && !first.completedAtMs){
    const ready=sessions.find(row=>row.harness===first.harness && row.id===first.id && row.workspace===first.workspace && !row.unanswered);
    if(ready)return ready;
  }
  return first;
}

export function pickDiscovered(rows:DiscoveredSession[],selector:string):DiscoveredSession {
  const matches=/^[1-9]\d*$/.test(selector)&&Number(selector)<=rows.length?[rows[Number(selector)-1]]:
    rows.filter(row=>selector && (row.id.startsWith(selector)||row.nativeId?.startsWith(selector)));
  if(matches.length!==1)throw new Error(matches.length?'Ambiguous session ID prefix':'No session matches selection');
  if(matches[0].skipped)throw new Error('Session skipped: '+matches[0].skipped);
  return matches[0];
}

export function sessionList(rows:DiscoveredSession[]):string {
  if(!rows.length)return 'No associated sessions found for this project.';
  const age = (ms:number) => {
    const minutes=Math.max(0,Math.floor((Date.now()-ms)/60000));
    return minutes<1?'now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':Math.floor(minutes/1440)+'d ago';
  };
  return rows.map((row,i)=>[
    '['+(i+1)+'] '+row.harness+' '+(row.version??'unknown version')+'  '+age(row.updatedAtMs??row.completedAtMs)+'  '+row.id,
    '   '+(row.skipped?'skipped ('+row.skipped+')':'ready')+'  '+'['+row.association+': '+row.workspace+']',
    '   '+(row.title??row.firstMessage??'—')+(row.lastMessage&&row.lastMessage!==row.firstMessage?' → '+row.lastMessage:''),
  ].map(singleLine).join('\n')).join('\n');
}
