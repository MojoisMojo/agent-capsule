import { createHash } from 'node:crypto';
import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Store, assertName, canonical } from './store.ts';
import { assertContainedLink, inside, relocateText, scrubJson, scrubText } from './paths.ts';
import type { FileNode, TreeNode } from './types.ts';
import { snapshotFile, restoreFile } from './file-stream.ts';
import { sameFileStat, type SourceStatCache } from './stat-cache.ts';
import { loadPolicy, createPolicyManifest, pathAllocation, type PolicyDecision, type PolicyManifest, type PolicyKind, type PathAllocation } from './policy.ts';

const excludedDirectories = new Set(['.git', 'node_modules', '.agenti', '__pycache__']);
const excludedFiles = new Set(['auth.json', 'credentials.json', '.DS_Store', 'session.lock']);

export type TreeScope = 'workspace' | 'resources' | 'git';

interface GitLayout { root: string; directory: string; common: string }
const gitOptions: ExecFileSyncOptionsWithStringEncoding = {encoding:'utf8',stdio:['ignore','pipe','ignore']};

export function workspaceGit(workspace: string): GitLayout | null {
  if (!existsSync(join(workspace,'.git')) && !process.env.GIT_DIR && !process.env.GIT_WORK_TREE) return null;
  const query = (...args:string[]) => execFileSync('git',['-c','core.fsmonitor=false','-C',workspace,'rev-parse',...args],gitOptions).replace(/\n$/,'');
  try {
    const fields = ['--show-toplevel','--absolute-git-dir','--git-common-dir'];
    let paths = query(...fields).split('\n');
    // A repository path may itself contain a newline; keep its exact spelling.
    if (paths.length !== fields.length) paths = fields.map(field => query(field));
    const [root,directory,common] = paths;
    return {root:realpathSync(root),directory:realpathSync(directory),common:realpathSync(resolve(workspace,common))};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Git executable or repository path is unavailable');
    if (existsSync(join(workspace,'.git'))) throw new Error('Unable to read workspace Git metadata');
    return null;
  }
}

export function readGitSelection(root:string):Buffer {
  return execFileSync('git',['-c','core.fsmonitor=false','-C',root,
    'ls-files','-t','--stage','--cached','--others','--exclude-standard','-z'],
  {stdio:['ignore','pipe','ignore'],maxBuffer:256*1024**2});
}

export function selectedPaths(absoluteRoot: string, scope: TreeScope, layout?: GitLayout | null, observed?:Buffer): Set<string> | undefined {
  if (scope !== 'workspace') return;
  const git = layout === undefined ? workspaceGit(absoluteRoot) : layout;
  if (!git || git.root !== realpathSync(absoluteRoot)) return;
  const output = (observed ?? readGitSelection(absoluteRoot)).toString('utf8');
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
    for (let dir = dirname(file); dir !== '.' && !selected.has(dir); dir = dirname(dir)) selected.add(dir);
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

export function planTree(root: string, largeFileBytes: number, scope: 'workspace' | 'resources') {
  const absoluteRoot = resolve(root);
  const selected = selectedPaths(absoluteRoot, scope);
  const files: {path: string; bytes: number}[] = [];
  const excluded: {path: string; reason: string}[] = [];
  const policy = scope === 'workspace' ? loadPolicy(absoluteRoot) : undefined;
  const decisions: (PolicyDecision & {logicalBytes:number;physicalBytes:number;files:number})[] = [];
  let directories = 0;
  let links = 0;
  const visit = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      const state = lstatSync(path);
      const kind: PolicyKind = state.isSymbolicLink()?'link':state.isDirectory()?'directory':state.isFile()?'file':'special';
      const reason = exclusionReason(name, scope) ?? (selected && !selected.has(local) ? 'git-selection' : undefined);
      const decision: PolicyDecision = policy?.decide(local,kind,reason) ?? {
        path:local, kind, action:reason?'omit':'keep', explicit:false,
        source:{file:'built-in',rule:0,pattern:name}, reason:reason??'default-keep',
      };
      const allocation=pathAllocation(absoluteRoot,local,decision.action!=='omit');
      decisions.push({...decision,...allocation});
      if(decision.action!=='keep'){excluded.push({path:local,reason:decision.reason});continue;}
      assertName(name);
      if (state.isSymbolicLink()) {
        const target = readlinkSync(path);
        assertContainedLink(absoluteRoot, path, target);
        links++;
      } else if (state.isDirectory()) {
        directories++;
        visit(path);
      } else if (state.isFile()) {
        files.push({path: local, bytes: state.size});
      } else throw new Error(`Unsupported file type ${local}`);
    }
  };
  visit(absoluteRoot);
  return {root: absoluteRoot, scope, selectedBytes: files.reduce((sum, file) => sum + file.bytes, 0), files,
    directories, links, excluded, decisions, selectedPhysicalBytes:decisions.filter(entry=>entry.action==='keep'&&entry.kind==='file').reduce((sum,entry)=>sum+entry.physicalBytes,0),
    largeFiles: files.filter(file => file.bytes >= largeFileBytes)};
}

export function snapshotTree(store: Store, root: string, report: { count: number; excluded: string[]; policyManifest?:PolicyManifest }, scope: TreeScope = 'workspace', include?: (path:string)=>boolean, cache?: SourceStatCache, git?: GitLayout | null, selection?:Buffer): string {
  const absoluteRoot = resolve(root);
  const selected = selectedPaths(absoluteRoot, scope, git, selection);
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
    const names = readdirSync(directory).sort();
    cache?.witness?.directory(directory,directoryStat,names);
    for (const name of names) {
      const path = join(directory, name);
      const local = (prefix ? prefix + '/' + name : name).replaceAll('\\','/');
      if (include && !include(local)) continue;
      const before = lstatSync(path, {bigint:true});
      if (allocations && before.isFile()) {
        account(local,{logicalBytes:Number(before.size),physicalBytes:Number(before.blocks)*512,files:1});
      }
      const reason=exclusionReason(name,scope)??(selected&&!selected.has(local)?'git-selection':undefined);
      if(policy){
        const kind:PolicyKind=before.isSymbolicLink()?'link':before.isDirectory()?'directory':before.isFile()?'file':'special';
        const decision=policy.decide(local,kind,reason);
        decisions.push(decision);
        if(decision.action!=='keep'){
          if (allocations && !before.isFile()) account(local,pathAllocation(absoluteRoot,local,decision.action!=='omit'));
          report.excluded.push(local);continue;
        }
      } else if(reason){if(exclusionReason(name,scope))report.excluded.push(local);continue;}
      assertName(name);
      if (before.isSymbolicLink()) {
        const target = readlinkSync(path);
        if (!inside(absoluteRoot, resolve(dirname(path), target))) throw new Error(`External symbolic link ${local}`);
        assertContainedLink(absoluteRoot, path, target);
        if (allocations) account(local,{logicalBytes:0,physicalBytes:0,files:0});
        entries.push({ name, kind: 'link', target: target.startsWith('/') ? relative(dirname(path), target) : target });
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

export function snapshotGit(store: Store, workspace: string, report: { count: number; excluded: string[] }, cache?:SourceStatCache, layout?:GitLayout|null): string | undefined {
  if (!existsSync(join(workspace, '.git'))) return undefined;
  const decision=loadPolicy(workspace).decide('.git','directory','git-metadata-separate');
  if(decision.explicit&&decision.action==='omit')return undefined;
  const git = layout === undefined ? workspaceGit(workspace) : layout;
  if (!git) throw new Error('Unable to read workspace Git metadata');
  const {directory,common} = git;
  if (existsSync(join(common, 'objects/info/alternates'))) throw new Error('Git alternate object stores must be made self-contained before capture');
  const first = snapshotTree(store, common, report, 'git', undefined, cache);
  if (common === directory) return first;
  const local = snapshotTree(store, directory, report, 'git', undefined, cache);
  const merged = new Map(store.json<TreeNode>(first).entries.map(entry => [entry.name, entry]));
  for (const entry of store.json<TreeNode>(local).entries) merged.set(entry.name, entry);
  return store.putJson({ kind: 'tree', mode:statSync(directory).mode & 0o777, entries: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'en')) } satisfies TreeNode);
}

export function restoreTree(store: Store, treeId: string, root: string, mappings: [string, string][] = [], deferredModes?: [string,number][], relocateFile?: (path: string) => boolean): void {
  const modes = deferredModes ?? [];
  const links: { path: string; target: string }[] = [];
  const visit = (id: string, directory: string) => {
    mkdirSync(directory);
    const tree = store.json<TreeNode>(id);
    if (tree.mode !== undefined) {
      if (!Number.isInteger(tree.mode) || tree.mode < 0 || tree.mode > 0o777) throw new Error('Invalid directory mode');
      modes.push([directory,tree.mode]);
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
        restoreFile(store, file, path, !relocateFile || relocateFile(relative(root, path)) ? mappings : []);
      }
    }
  };
  visit(treeId, root);
  // All regular files exist before links become visible.
  for (const link of links) {
    if (existsSync(link.path)) throw new Error('Duplicate symbolic link');
    symlinkSync(link.target, link.path);
  }
  for (const link of links) assertContainedLink(root, link.path, link.target);
  if (!deferredModes) for (const [path,mode] of modes.reverse()) chmodSync(path,mode);
}
