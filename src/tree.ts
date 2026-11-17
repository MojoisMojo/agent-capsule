import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Store, assertName } from './store.ts';
import { assertContainedLink, inside, relocateText, scrubJson, scrubText } from './paths.ts';
import type { FileNode, TreeNode, Json } from './types.ts';

const CHUNK_BYTES = 1024 * 1024;
const excludedDirectories = new Set(['.git', 'node_modules', '.agenti', '__pycache__']);
const excludedFiles = new Set(['auth.json', 'credentials.json', '.DS_Store', 'session.lock']);

type TreeScope = 'workspace' | 'resources' | 'git';

function selectedPaths(absoluteRoot: string, scope: TreeScope): Set<string> | undefined {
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

function exclusionReason(name: string, scope: TreeScope): string | undefined {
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
  let directories = 0;
  let links = 0;
  const visit = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      const reason = exclusionReason(name, scope) ?? (selected && !selected.has(local) ? 'git-selection' : undefined);
      if (reason) { excluded.push({path: local, reason}); continue; }
      assertName(name);
      const state = lstatSync(path);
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
    directories, links, excluded, largeFiles: files.filter(file => file.bytes >= largeFileBytes)};
}

export function snapshotTree(store: Store, root: string, report: { count: number; excluded: string[] }, scope: TreeScope = 'workspace'): string {
  const absoluteRoot = resolve(root);
  const selected = selectedPaths(absoluteRoot, scope);
  const visit = (directory: string): string => {
    const entries: TreeNode['entries'] = [];
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      const before = lstatSync(path);
      if (exclusionReason(name, scope)) {
        report.excluded.push(local);
        continue;
      }
      if (selected && !selected.has(local)) continue;
      assertName(name);
      if (before.isSymbolicLink()) {
        const target = readlinkSync(path);
        if (!inside(absoluteRoot, resolve(dirname(path), target))) throw new Error(`External symbolic link ${local}`);
        assertContainedLink(absoluteRoot, path, target);
        entries.push({ name, kind: 'link', target: target.startsWith('/') ? relative(dirname(path), target) : target });
      } else if (before.isDirectory()) {
        entries.push({ name, kind: 'tree', id: visit(path) });
      } else if (before.isFile()) {
        let bytes = readFileSync(path);
        const after = statSync(path);
        if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) {
          throw new Error(`File changed during capture ${local}`);
        }
        const text = bytes.toString('utf8');
        if (!bytes.includes(0) && Buffer.from(text).equals(bytes)) {
          let sanitized = scope === 'git' && name.startsWith('config') ? scrubGitConfig(text) : scrubText(text);
          if (basename(path).endsWith('.json')) {
            try {
              const result = scrubJson(JSON.parse(text) as Json);
              if (result.count) sanitized = { text: `${JSON.stringify(result.value, null, 2)}\n`, count: result.count };
            } catch { /* Ordinary text scanning still applies to non-JSON content. */ }
          }
          report.count += sanitized.count;
          bytes = Buffer.from(sanitized.text);
        }
        const chunks: string[] = [];
        for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) chunks.push(store.put(bytes.subarray(offset, offset + CHUNK_BYTES)));
        entries.push({ name, kind: 'file', id: store.putJson({ kind: 'file', mode: before.mode & 0o777, chunks } satisfies FileNode) });
      } else throw new Error(`Unsupported file type ${local}`);
    }
    return store.putJson({ kind: 'tree', entries } satisfies TreeNode);
  };
  return visit(absoluteRoot);
}

function scrubGitConfig(text: string): { text: string; count: number } {
  let count = 0;
  let credentialSection = false;
  const lines = text.split('\n').filter(line => {
    const section = line.match(/^\s*\[([^\]]+)\]/);
    if (section) credentialSection = /^credential(?:\s|$)/i.test(section[1]);
    if (credentialSection || /^\s*(extraheader|sshcommand|password|token|apikey)\s*=/i.test(line)) {
      count++;
      return false;
    }
    return true;
  });
  const urls = lines.join('\n').replace(/(https?:\/\/)[^\s/@]+@/g, (_match, protocol) => { count++; return protocol; });
  const result = scrubText(urls);
  return { text: result.text, count: count + result.count };
}

export function snapshotGit(store: Store, workspace: string, report: { count: number; excluded: string[] }): string | undefined {
  if (!existsSync(join(workspace, '.git'))) return undefined;
  const gitOptions: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  const git = (...args: string[]) => execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', workspace, ...args], gitOptions).trim();
  const directory = git('rev-parse', '--absolute-git-dir');
  const common = resolve(workspace, git('rev-parse', '--git-common-dir'));
  if (existsSync(join(common, 'objects/info/alternates'))) throw new Error('Git alternate object stores must be made self-contained before capture');
  const first = snapshotTree(store, common, report, 'git');
  if (realpathSync(common) === realpathSync(directory)) return first;
  const local = snapshotTree(store, directory, report, 'git');
  const merged = new Map(store.json<TreeNode>(first).entries.map(entry => [entry.name, entry]));
  for (const entry of store.json<TreeNode>(local).entries) merged.set(entry.name, entry);
  return store.putJson({ kind: 'tree', entries: [...merged.values()].sort((a, b) => a.name.localeCompare(b.name, 'en')) } satisfies TreeNode);
}

export function restoreTree(store: Store, treeId: string, root: string, mappings: [string, string][] = []): void {
  const links: { path: string; target: string }[] = [];
  const visit = (id: string, directory: string) => {
    mkdirSync(directory, { recursive: true });
    const tree = store.json<TreeNode>(id);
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
        let bytes = Buffer.concat(file.chunks.map(chunk => store.get(chunk)));
        if (mappings.length && !bytes.includes(0) && Buffer.from(bytes.toString('utf8')).equals(bytes)) {
          bytes = Buffer.from(relocateText(bytes.toString('utf8'), mappings));
        }
        writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
        chmodSync(path, file.mode);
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
}
