import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Store, assertName } from './store.ts';
import { assertContainedLink, inside, relocateText, scrubJson, scrubText } from './paths.ts';
import type { FileNode, TreeNode } from './types.ts';
import { snapshotFile, restoreFile } from './file-stream.ts';
import { sameFileStat, type SourceStatCache } from './stat-cache.ts';
import { loadPolicy, createPolicyManifest, pathAllocation, type PolicyDecision, type PolicyManifest, type PolicyKind, type PathAllocation } from './policy.ts';

const excludedDirectories = new Set(['.git', 'node_modules', '.agenti', '__pycache__']);
const excludedFiles = new Set(['auth.json', 'credentials.json', '.DS_Store', 'session.lock']);

export type TreeScope = 'workspace' | 'resources' | 'git';

export function selectedPaths(absoluteRoot: string, scope: TreeScope): Set<string> | undefined {
  let selected: Set<string> | undefined;
  if (scope === 'workspace') {
    const gitOptions: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    let repositoryRoot: string | undefined;
    try {
      repositoryRoot = execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', absoluteRoot, 'rev-parse', '--show-toplevel'], gitOptions).trim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Git executable is required to detect workspace files');
      if (existsSync(join(absoluteRoot, '.git'))) throw new Error('Unable to read workspace Git metadata');
    }
    if (repositoryRoot && realpathSync(repositoryRoot) === realpathSync(absoluteRoot)) {
        const output = execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', absoluteRoot, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], gitOptions);
        const staged = execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', absoluteRoot, 'ls-files', '--stage'], gitOptions);
        if (staged.split('\n').some(line => line.startsWith('160000 '))) throw new Error('Git submodules require their own agent image capture');
        selected = new Set(output.split('\0').filter(Boolean));
        for (const file of [...selected]) {
          let directory = dirname(file);
          while (directory !== '.') { selected.add(directory); directory = dirname(directory); }
        }
    }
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

export function snapshotTree(store: Store, root: string, report: { count: number; excluded: string[]; policyManifest?:PolicyManifest }, scope: TreeScope = 'workspace', include?: (path:string)=>boolean, cache?: SourceStatCache): string {
  const absoluteRoot = resolve(root);
  const selected = selectedPaths(absoluteRoot, scope);
  const policy=scope==='workspace'?loadPolicy(absoluteRoot):undefined;
  const decisions:PolicyDecision[]=[];
  const key = cache?.tree(absoluteRoot,scope,policy?.sources ?? []);
  const allocations = policy && !include ? new Map<string, PathAllocation>() : undefined;
  const visit = (directory: string): string => {
    const entries: TreeNode['entries'] = [];
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      if (include && !include(local)) continue;
      const before = lstatSync(path, {bigint:true});
      if (allocations && before.isFile()) {
        allocations.set(local,{logicalBytes:Number(before.size),physicalBytes:Number(before.blocks)*512,files:1});
      }
      const reason=exclusionReason(name,scope)??(selected&&!selected.has(local)?'git-selection':undefined);
      if(policy){
        const kind:PolicyKind=before.isSymbolicLink()?'link':before.isDirectory()?'directory':before.isFile()?'file':'special';
        const decision=policy.decide(local,kind,reason);
        decisions.push(decision);
        if(decision.action!=='keep'){report.excluded.push(local);continue;}
      } else if(reason){if(exclusionReason(name,scope))report.excluded.push(local);continue;}
      assertName(name);
      if (before.isSymbolicLink()) {
        const target = readlinkSync(path);
        if (!inside(absoluteRoot, resolve(dirname(path), target))) throw new Error(`External symbolic link ${local}`);
        assertContainedLink(absoluteRoot, path, target);
        entries.push({ name, kind: 'link', target: target.startsWith('/') ? relative(dirname(path), target) : target });
      } else if (before.isDirectory()) {
        entries.push({ name, kind: 'tree', id: visit(path) });
      } else if (before.isFile()) {
        let id = key && cache?.reuse(key,local,before,report);
        if (id) {
          if (!sameFileStat(before,lstatSync(path,{bigint:true}))) throw new Error(`File changed during capture ${path}`);
        } else {
          const observed = Date.now();
          const prior = report.count;
          const file = snapshotFile(store, path, report, {json: /\.(json|jsonl|ndjson)$/i.test(name),
            gitConfig: scope === 'git' && name.startsWith('config'), expected:before, io:cache?.stats});
          id = store.putJson(file);
          if (key) cache?.captured(key,local,before,id,file,report.count-prior,observed);
        }
        entries.push({name, kind:'file', id});
      } else throw new Error(`Unsupported file type ${local}`);
    }
    return store.putJson({ kind: 'tree', mode:statSync(directory).mode & 0o777, entries } satisfies TreeNode);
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

export function snapshotGit(store: Store, workspace: string, report: { count: number; excluded: string[] }, cache?: SourceStatCache): string | undefined {
  if (!existsSync(join(workspace, '.git'))) return undefined;
  const decision=loadPolicy(workspace).decide('.git','directory','git-metadata-separate');
  if(decision.explicit&&decision.action==='omit')return undefined;
  const gitOptions: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', workspace, ...args], gitOptions).trim();
  const directory = git('rev-parse', '--absolute-git-dir');
  const common = resolve(workspace, git('rev-parse', '--git-common-dir'));
  if (existsSync(join(common, 'objects/info/alternates'))) throw new Error('Git alternate object stores must be made self-contained before capture');
  const first = snapshotTree(store, common, report, 'git', undefined, cache);
  if (realpathSync(common) === realpathSync(directory)) return first;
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
