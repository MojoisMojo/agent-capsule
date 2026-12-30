import {applyDirectoryMode,createPortableSymlink,linkSpelling,physicalBytes} from './platform/fs.ts';
import { createHash } from 'node:crypto';
import {progress,progressTick} from './progress.ts';
import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, posix, join, relative, resolve } from 'node:path';
import {assertName,canonical} from './object-format.ts';
import type {Store} from './store.ts';
import { assertContainedLink, containedLink, portableLinkTarget, inside, relocateText, scrubJson, scrubText } from './paths.ts';
import type { FileNode, TreeNode } from './types.ts';
import { snapshotFile, restoreFile } from './workspace/file-stream.ts';
import { sameFileStat, type SourceStatCache } from './workspace/stat-cache.ts';
import { loadPolicy, createPolicyManifest, pathAllocation, type PolicyDecision, type PolicyManifest, type PolicyKind, type PathAllocation } from './workspace/policy.ts';

export const ephemeralDirectories = new Set([
  '.venv', 'venv', 'node_modules', '__pycache__', '.pytest_cache', '.mypy_cache',
  '.ruff_cache', '.tox', '.next', '.nuxt', 'dist', 'build', 'target',
]);
const excludedDirectories = new Set(['.git', '.agenti']);
export interface TreeOptions {includeEphemeral?: boolean; strictSymlinks?: boolean}
export interface TreeReport extends TreeOptions {
  count:number; excluded:string[]; skippedExternalSymlinks?:string[]; policyManifest?:PolicyManifest;
}
const excludedFiles = new Set(['auth.json', 'credentials.json', '.DS_Store', 'session.lock']);

export type TreeScope = 'workspace' | 'resources' | 'git';

interface GitLayout { root: string; directory: string; common: string }
const gitOptions: ExecFileSyncOptionsWithStringEncoding = {encoding:'utf8',stdio:['ignore','pipe','ignore']};

// Git for Windows can expand an 8.3 name or return a different case. Preserve
// the caller's spelling only when both paths identify the same directory.
function gitRoot(workspace:string,topLevel:string){
  const root=realpathSync(topLevel);
  if(process.platform!=='win32'||root===workspace)return root;
  const requested=realpathSync(workspace);
  if(root===requested)return root;
  const a=statSync(root,{bigint:true}),b=statSync(requested,{bigint:true});
  return a.ino!==0n && a.dev===b.dev && a.ino===b.ino ? requested : root;
}

export function workspaceGit(workspace: string): GitLayout | null {
  if (!existsSync(join(workspace,'.git')) && !process.env.GIT_DIR && !process.env.GIT_WORK_TREE) return null;
  const query = (...args:string[]) => execFileSync('git',['-c','core.fsmonitor=false','-C',workspace,'rev-parse',...args],gitOptions).replace(/\r?\n$/,'');
  try {
    const fields = ['--show-toplevel','--absolute-git-dir','--git-common-dir'];
    let paths = query(...fields).split(/\r?\n/);
    // A repository path may itself contain a newline; keep its exact spelling.
    if (paths.length !== fields.length) paths = fields.map(field => query(field));
    const [root,directory,common] = paths;
    return {root:gitRoot(workspace,root),directory:realpathSync(directory),common:realpathSync(resolve(workspace,common))};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Git executable or repository path is unavailable. Fix Git access or use cap save -w none to keep the session.');
    if (existsSync(join(workspace,'.git'))) throw new Error('Unable to read workspace Git metadata. Fix Git access or use cap save -w none to keep the session.');
    return null;
  }
}

export function readGitSelection(root:string, includeEphemeral = false):Buffer {
  return execFileSync('git',['-c','core.fsmonitor=false','-C',root,
    'ls-files','-t','--stage','--cached','--others','--exclude-standard',
    ...(includeEphemeral ? [] : [...ephemeralDirectories].map(name=>'--exclude='+name+'/')), '-z'],
  {stdio:['ignore','pipe','ignore'],maxBuffer:256*1024**2});
}

export function selectedPaths(absoluteRoot: string, scope: TreeScope, layout?: GitLayout | null, observed?:Buffer, includeEphemeral = false): Set<string> | undefined {
  if (scope !== 'workspace') return;
  const git = layout === undefined ? workspaceGit(absoluteRoot) : layout;
  if (!git || git.root !== realpathSync(absoluteRoot)) return;
  const output = (observed ?? readGitSelection(absoluteRoot,includeEphemeral)).toString('utf8');
  const selected = new Set<string>();
  for (const record of output.split('\0')) {
    if (!record) continue;
    let file: string;
    if (record.startsWith('? ')) file = record.slice(2);
    else {
      const separator = record.indexOf('\t');
      if (separator < 0) throw new Error('Unexpected Git index record');
      if (record.slice(2,8) === '160000') throw new Error('Git submodules require their own agent image capture');
      file = record.slice(separator+1);
    }
    selected.add(file);
    for (let dir = posix.dirname(file); dir !== '.' && !selected.has(dir); dir = posix.dirname(dir)) selected.add(dir);
  }
  return selected;
}

export function exclusionReason(name: string, scope: TreeScope): string | undefined {
  if (excludedDirectories.has(name)) return name === '.git' && scope === 'workspace' ? 'git-metadata-separate' : 'built-in-directory';
  if (scope === 'resources' && name === 'sessions') return 'resource-sessions';
  if (name === '.env' || (name.startsWith('.env.') && name !== '.env.example') || name === 'auth.json' || name === 'credentials.json') return 'credential-file';
  if (excludedFiles.has(name)) return 'built-in-file';
  if (scope === 'git' && (['worktrees', 'gitdir', 'commondir'].includes(name) || name.endsWith('.lock') || name.endsWith('.sample'))) return 'git-runtime-file';
}

function treeReason(local:string, kind:PolicyKind, scope:TreeScope, selected:Set<string>|undefined, options:TreeOptions) {
  const name=basename(local);
  const protectedReason=exclusionReason(name,scope);
  if(protectedReason)return protectedReason;
  if(scope!=='git' && !options.includeEphemeral && !selected?.has(local)){
    const parts=local.split('/');
    if(kind!=='directory')parts.pop();
    if(parts.some(part=>ephemeralDirectories.has(part)))return 'ephemeral-directory';
  }
  if(selected && !selected.has(local))return 'git-selection';
}

// Only inspect the link text and components inside the workspace. Keep cycle
// and filesystem errors visible; the opt-out is specifically for external links.
function selectedLink(root:string, path:string, local:string, options:TreeOptions){
  const target=readlinkSync(path);
  if(containedLink(root,path,target))return portableLinkTarget(root,path,target);
  if(options.strictSymlinks)throw new Error('External symbolic link '+local+' (Symbolic link escapes destination)');
  return undefined;
}

const omittedLink = (local:string):PolicyDecision => ({path:local,kind:'link',action:'omit',explicit:false,
  source:{file:'built-in',rule:0,pattern:'*'},reason:'external-symlink'});

function omittedAllocation(root:string,decision:PolicyDecision,options:TreeOptions){
  if(decision.reason==='ephemeral-directory' && decision.kind==='directory')
    return {logicalBytes:0,physicalBytes:0,files:0,allocationIncomplete:true};
  return pathAllocation(root,decision.path,false,undefined,decision.action==='omit' ?
    path=>basename(path)==='.git' || !options.includeEphemeral && ephemeralDirectories.has(basename(path)) : undefined);
}

// A history directory can be below a custom CAPSULE_HOME in a project.
// Keep it out even when a policy explicitly includes the enclosing folder.
function historyRoot(path:string){
  return basename(path)==='history' && !!lstatSync(join(path,'.capsule-history'),{throwIfNoEntry:false}) ||
    basename(path)==='browser' && !!lstatSync(join(path,'.capsule-browser'),{throwIfNoEntry:false});
}

function checkCaptureRoot(root:string){
  let path=realpathSync(root);
  for(;;){
    if(historyRoot(path))throw new Error('Cannot package private Capsule history');
    if(dirname(path)===path)return;
    path=dirname(path);
  }
}

export function planTree(root: string, largeFileBytes: number, scope: 'workspace' | 'resources', options: TreeOptions = {},
  include?: (path:string)=>boolean, skip=false, selection?:Buffer) {
  const absoluteRoot = resolve(root);
  if(!skip)checkCaptureRoot(absoluteRoot);
  const selected = skip?undefined:selectedPaths(absoluteRoot, scope, undefined, selection, options.includeEphemeral);
  const files: {path: string; bytes: number}[] = [];
  const excluded: {path: string; reason: string}[] = [];
  const policy = !skip && scope === 'workspace' ? loadPolicy(absoluteRoot) : undefined;
  const decisions: (PolicyDecision & {logicalBytes:number;physicalBytes:number;files:number})[] = [];
  const skippedExternalSymlinks:string[]=[];
  let directories = 0;
  let links = 0;
  const visit = (directory: string): PathAllocation => {
    const total: PathAllocation = {logicalBytes:0,physicalBytes:0,files:0};
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      if(include && !include(local))continue;
      const state = lstatSync(path);
      const kind: PolicyKind = state.isSymbolicLink()?'link':state.isDirectory()?'directory':state.isFile()?'file':'special';
      if(kind==='directory' && historyRoot(path) || /\.(?:hcapsule|capchat)$/i.test(name)){
        excluded.push({path:local,reason:'private-history'});continue;
      }
      const reason = treeReason(local,kind,scope,selected,options);
      let decision: PolicyDecision = policy?.decide(local,kind,reason) ?? {
        path:local, kind, action:reason?'omit':'keep', explicit:false,
        source:{file:'built-in',rule:0,pattern:name}, reason:reason??'default-keep',
      };
      if(decision.action==='keep' && kind==='link' && selectedLink(absoluteRoot,path,local,options)===undefined){
        decision=omittedLink(local); skippedExternalSymlinks.push(local);
      }
      const row={...decision,logicalBytes:0,physicalBytes:0,files:0};
      decisions.push(row);
      let allocation:PathAllocation;
      if(decision.action!=='keep'){
        excluded.push({path:local,reason:decision.reason});
        allocation=omittedAllocation(absoluteRoot,decision,options);
      }else{
        assertName(name);
        if (kind==='directory') {
          directories++; allocation=visit(path);
        } else if (kind==='file') {
          files.push({path:local,bytes:state.size});
          allocation={logicalBytes:state.size,physicalBytes:physicalBytes(state),files:1};
        } else if (kind==='link') {
          links++; allocation={logicalBytes:0,physicalBytes:0,files:0};
        } else throw new Error(`Unsupported file type ${local}`);
      }
      Object.assign(row,allocation);
      total.logicalBytes+=allocation.logicalBytes; total.physicalBytes+=allocation.physicalBytes;
      total.files+=allocation.files;
      if(allocation.allocationIncomplete)total.allocationIncomplete=true;
    }
    return total;
  };
  if(!skip)visit(absoluteRoot);
  return {root: absoluteRoot, scope, selectedBytes: files.reduce((sum, file) => sum + file.bytes, 0), files,
    directories, links, excluded, decisions, skippedExternalSymlinks, selectedPhysicalBytes:decisions.filter(entry=>entry.action==='keep'&&entry.kind==='file').reduce((sum,entry)=>sum+entry.physicalBytes,0),
    largeFiles: files.filter(file => file.bytes >= largeFileBytes)};
}

export function snapshotTree(store: Store, root: string, report: TreeReport, scope: TreeScope = 'workspace', include?: (path:string)=>boolean, cache?: SourceStatCache, git?: GitLayout | null, selection?:Buffer, children?:(prefix:string)=>string[]|undefined, separate?:(path:string)=>boolean): string {
  let files=0,bytes=0;
  progress(scope);
  const absoluteRoot = resolve(root);
  checkCaptureRoot(absoluteRoot);
  const selected = selectedPaths(absoluteRoot, scope, git, selection,report.includeEphemeral);
  const policy=scope==='workspace'?loadPolicy(absoluteRoot):undefined;
  const decisions:PolicyDecision[]=[];
  const key = cache?.tree(absoluteRoot,scope,policy?.sources ?? []);
  const allocations = policy && !include ? new Map<string, PathAllocation>() : undefined;
  const visit = (directory: string, prefix = '', directoryStat = statSync(directory,{bigint:true})): string => {
    const total: PathAllocation = {logicalBytes:0,physicalBytes:0,files:0};
    const account = (path: string, allocation: PathAllocation) => {
      allocations!.set(path,allocation);
      total.logicalBytes += allocation.logicalBytes;
      total.physicalBytes += allocation.physicalBytes;
      total.files += allocation.files;
      if (allocation.allocationIncomplete) total.allocationIncomplete = true;
    };
    const entries: TreeNode['entries'] = [];
    const known = children?.(prefix);
    const names = (known ? known.filter(name=>lstatSync(join(directory,name),{throwIfNoEntry:false})) : readdirSync(directory)).sort();
    cache?.witness?.directory(directory,directoryStat,names);
    for (const name of names) {
      progressTick();
      const path = join(directory, name);
      const local = (prefix ? prefix + '/' + name : name).replaceAll('\\','/');
      if (separate?.(local) || include && !include(local)) continue;
      const before = lstatSync(path, {bigint:true});
      if (allocations && before.isFile()) {
        account(local,{logicalBytes:Number(before.size),physicalBytes:physicalBytes(before),files:1});
      }
      const kind:PolicyKind=before.isSymbolicLink()?'link':before.isDirectory()?'directory':before.isFile()?'file':'special';
      if(kind==='directory' && historyRoot(path) || /\.(?:hcapsule|capchat)$/i.test(name)){report.excluded.push(local);continue;}
      const reason=treeReason(local,kind,scope,selected,report);
      if(policy){
        const decision=policy.decide(local,kind,reason);
        decisions.push(decision);
        if(decision.action!=='keep'){
          if (allocations && !before.isFile()) account(local,omittedAllocation(absoluteRoot,decision,report));
          report.excluded.push(local);continue;
        }
      } else if(reason){report.excluded.push(local);continue;}
      assertName(name);
      if (before.isSymbolicLink()) {
        const target=selectedLink(absoluteRoot,path,local,report);
        if(target===undefined){
          const label=scope==='workspace'?local:scope==='git'?'.git/'+local:'resources/'+local;
          (report.skippedExternalSymlinks ??= []).push(label);
          report.excluded.push(local);
          if(policy)decisions[decisions.length-1]=omittedLink(local);
          if(allocations)account(local,{logicalBytes:0,physicalBytes:0,files:0});
          continue;
        }
        if (allocations) account(local,{logicalBytes:0,physicalBytes:0,files:0});
        entries.push({ name, kind: 'link', target });
      } else if (before.isDirectory()) {
        entries.push({ name, kind: 'tree', id: visit(path,local,before) });
        if (allocations) account(local,allocations.get(local)!);
      } else if (before.isFile()) {
        const json = /\.(json|jsonl|ndjson)$/i.test(name);
        const gitConfig = scope === 'git' && name.startsWith('config');
        const transform = Number(json) + 2 * Number(gitConfig);
        const prior = report.count;
        let id = key && cache?.reuse(key,local,before,transform,report);
        // On a hit the atomic lstat above is the snapshot observation. All membership
        // proofs were obtained before the walk; no file contents are consumed here.
        if (!id) {
          const observed = Date.now();
          const witness=cache?.witness?.source(path,before);
          const sourceWitness:{sha256?:string}|undefined=witness ? {} : undefined;
          const file = snapshotFile(store, path, report, {json,gitConfig,expected:before,io:cache?.stats,sourceWitness});
          id = store.putJson(file);
          if (sourceWitness?.sha256 && id===createHash('sha256').update(canonical(file)).digest('hex')) {
            witness!(sourceWitness.sha256);
          }
          if (key) cache?.captured(key,local,before,transform,id,file,report.count-prior,observed);
        }
        entries.push({name, kind:'file', id});
        files++;
        bytes+=Number(before.size);
        progress(scope,files,bytes);
      } else throw new Error(`Unsupported file type ${local}`);
    }
    const after = prefix ? lstatSync(directory,{bigint:true}) : statSync(directory,{bigint:true});
    if (!after.isDirectory() || !sameFileStat(directoryStat,after)) throw new Error(`Directory changed during capture ${directory}`);
    if (prefix) allocations?.set(prefix,total);
    return store.putJson({kind:'tree', mode:Number(directoryStat.mode & 0o777n), entries} satisfies TreeNode);
  };
  const tree=visit(absoluteRoot);
  if(policy && !include){
    const manifest=createPolicyManifest(absoluteRoot,decisions,policy,allocations);
    for(const contract of manifest.rebuilds)for(const lock of contract.locks){
      const decision=decisions.find(entry=>entry.path===lock.path);
      if(!decision||decision.action!=='keep')throw new Error(`Rebuild lock must be kept in the image ${lock.path}`);
    }
    report.policyManifest=manifest;
  }
  return tree;
}

export function snapshotGit(store: Store, workspace: string, report: TreeReport, cache?:SourceStatCache, layout?:GitLayout|null): string | undefined {
  if (!existsSync(join(workspace, '.git'))) return undefined;
  const decision=loadPolicy(workspace).decide('.git','directory','git-metadata-separate');
  if(decision.explicit&&decision.action==='omit')return undefined;
  const git = layout === undefined ? workspaceGit(workspace) : layout;
  if (!git) throw new Error('Unable to read workspace Git metadata');
  const {directory,common} = git;
  if (existsSync(join(common, 'objects/info/alternates'))) throw new Error('Git alternate object stores must be made self-contained before capture');
  if (common === directory) return snapshotTree(store, common, report, 'git', undefined, cache);

  // Git shares branch refs and their reflogs. HEAD and these three ref
  // namespaces belong to the individual worktree (git-worktree, "REFS").
  const privateRef = /^(?:logs\/)?refs\/(?:bisect|worktree|rewritten)(?:\/|$)/;
  const shared = snapshotTree(store, common, report, 'git',
    path => path !== 'logs/HEAD' && !privateRef.test(path), cache);
  const local = snapshotTree(store, directory, report, 'git', undefined, cache);
  function overlay(sharedId: string, localId: string, prefix: string): string {
    const base = store.json<TreeNode>(sharedId);
    const current = store.json<TreeNode>(localId);
    const merged = new Map(base.entries.map(entry => [entry.name, entry]));
    for (const entry of current.entries) {
      const path = prefix + entry.name;
      const previous = merged.get(entry.name);
      if (previous?.kind === 'tree' && entry.kind === 'tree' && ['refs','logs','logs/refs'].includes(path)) {
        merged.set(entry.name, {...entry, id:overlay(previous.id!, entry.id!, path + '/')});
      } else {
        merged.set(entry.name, entry);
      }
    }
    return store.putJson({...current, entries:[...merged.values()].sort((a,b) => a.name.localeCompare(b.name,'en'))});
  }
  return overlay(shared, local, '');
}

export function restoreTree(store: Store, treeId: string, root: string, mappings: [string, string][] = [], deferredModes?: [string,number][],
  options:{sourceOS?:string;relocateFile?:(path:string)=>boolean}={}): void {
  // Windows mode bits carry a read-only flag, but no POSIX access policy.
  // Use private, traversable directories and never infer executable files.
  const fromWindows=options.sourceOS==='win32' && process.platform!=='win32';
  let files=0;
  progress('restore');
  const modes = deferredModes ?? [];
  const links: { path: string; target: string }[] = [];
  const visit = (id: string, directory: string) => {
    mkdirSync(directory);
    const tree = store.json<TreeNode>(id);
    if (tree.mode !== undefined) {
      if (!Number.isInteger(tree.mode) || tree.mode < 0 || tree.mode > 0o777) throw new Error('Invalid directory mode');
      modes.push([directory,fromWindows?0o700:tree.mode]);
    }
    for (const entry of tree.entries) {
      assertName(entry.name);
      const path = join(directory, entry.name);
      if (!inside(root, path)) throw new Error('Tree path escapes destination');
      if (entry.kind === 'tree') visit(entry.id!, path);
      else if (entry.kind === 'link') {
        if (!entry.target || !inside(root, resolve(dirname(path), entry.target))) throw new Error('Symbolic link escapes destination');
        links.push({ path, target: entry.target });
      } else {
        const file = store.json<FileNode>(entry.id!);
        const local=fromWindows?{...file,mode:file.mode&0o200?0o600:0o400}:file;
        restoreFile(store, local, path, options.relocateFile?.(linkSpelling(relative(root,path)))===false ? [] : mappings);
        progress('restore',++files);
      }
    }
  };
  visit(treeId, root);
  // All regular files exist before links become visible.
  for (const link of links) {
    if (existsSync(link.path)) throw new Error('Duplicate symbolic link');
    createPortableSymlink(link.target, link.path);
  }
  for (const link of links) assertContainedLink(root, link.path, link.target);
  if (!deferredModes) for (const [path,mode] of modes.reverse()) applyDirectoryMode(path,mode);
}
