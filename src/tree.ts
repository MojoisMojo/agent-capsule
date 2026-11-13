import { execFileSync, type ExecFileSyncOptionsWithStringEncoding } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Store, assertName } from './store.ts';
import { assertContainedLink, inside, relocateText, scrubJson, scrubText } from './paths.ts';
import type { FileNode, TreeNode, Json } from './types.ts';

const CHUNK_BYTES = 1024 * 1024;
const excludedDirectories = new Set(['.git', 'node_modules', '.agenti', '__pycache__']);
const excludedFiles = new Set(['auth.json', 'credentials.json', '.DS_Store', 'session.lock']);

export function snapshotTree(store: Store, root: string, report: { count: number; excluded: string[] }, resources = false): string {
  const absoluteRoot = resolve(root);
  let selected: Set<string> | undefined;
  if (!resources) {
    try {
      const gitOptions: ExecFileSyncOptionsWithStringEncoding = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
      const repositoryRoot = execFileSync('git', ['-C', absoluteRoot, 'rev-parse', '--show-toplevel'], gitOptions).trim();
      if (realpathSync(repositoryRoot) === realpathSync(absoluteRoot)) {
        const output = execFileSync('git', ['-C', absoluteRoot, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], gitOptions);
        selected = new Set(output.split('\0').filter(Boolean));
        for (const file of [...selected]) {
          let directory = dirname(file);
          while (directory !== '.') { selected.add(directory); directory = dirname(directory); }
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('Git executable is required to detect workspace files');
    }
  }
  const hasSelected = (path: string) => !selected || selected.has(path);
  const visit = (directory: string): string => {
    const entries: TreeNode['entries'] = [];
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name);
      const local = relative(absoluteRoot, path).split('\\').join('/');
      const before = lstatSync(path);
      if (excludedDirectories.has(name) || (resources && name === 'sessions') || excludedFiles.has(name)
        || (name === '.env' || (name.startsWith('.env.') && name !== '.env.example'))) {
        report.excluded.push(local);
        continue;
      }
      if (!hasSelected(local)) continue;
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
          let sanitized = scrubText(text);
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
