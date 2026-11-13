import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { Image, FileNode, TreeNode } from './types.ts';

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${Array.from(value, canonical).join(',')}]`;
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Object contains a non-finite number');
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('Object contains a non-JSON value');
  return result;
}

export function assertHash(id: string): void {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid object id');
}

export function assertName(name: string): void {
  if (!name || name === '.' || name === '..' || /[/\\\x00-\x1f]/.test(name)) {
    throw new Error('Invalid path component');
  }
}

export class Store {
  readonly root: string;
  constructor(root: string) { this.root = resolve(root); }

  objectPath(id: string): string {
    assertHash(id);
    return join(this.root, 'objects', id.slice(0, 2), id.slice(2));
  }

  put(bytes: Uint8Array): string {
    const id = createHash('sha256').update(bytes).digest('hex');
    const path = this.objectPath(id);
    if (existsSync(path)) { this.get(id); return id; }
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    try {
      try { linkSync(temp, path); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        this.get(id);
      }
    } finally { unlinkSync(temp); }
    return id;
  }

  putJson(value: unknown): string { return this.put(Buffer.from(canonical(value))); }

  get(id: string): Buffer {
    const bytes = readFileSync(this.objectPath(id));
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (id !== actual) throw new Error(`Corrupt object ${id}`);
    return bytes;
  }

  json<T>(id: string): T { return JSON.parse(this.get(id).toString('utf8')) as T; }

  resolve(imageOrRef: string): string {
    if (/^[a-f0-9]{64}$/.test(imageOrRef)) return imageOrRef;
    assertName(imageOrRef);
    const id = readFileSync(join(this.root, 'refs', imageOrRef), 'utf8').trim();
    assertHash(id);
    return id;
  }

  readRef(name: string): string | null {
    assertName(name);
    if (!existsSync(join(this.root, 'refs', name))) return null;
    return this.resolve(name);
  }

  publish(name: string, id: string, expected?: string | null): void {
    assertName(name);
    this.reachable(id);
    const directory = join(this.root, 'refs');
    mkdirSync(directory, { recursive: true });
    const lock = join(directory, `${name}.lock`);
    writeFileSync(lock, '', { flag: 'wx', mode: 0o600 });
    const temp = join(directory, `${name}.${randomUUID()}.tmp`);
    try {
      if (expected !== undefined && this.readRef(name) !== expected) throw new Error('Ref changed concurrently');
      writeFileSync(temp, `${id}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(temp, join(directory, name));
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
      unlinkSync(lock);
    }
  }

  image(id: string): Image {
    const image = this.json<Image>(id);
    if (image.kind !== 'image' || image.version !== 1 || !['pi', 'dsh'].includes(image.harness)
      || typeof image.cwd !== 'string' || !Array.isArray(image.native) || !image.view
      || !Array.isArray(image.view.messages)) throw new Error('Unsupported image format');
    return image;
  }

  reachable(root: string): Set<string> {
    const seen = new Set<string>();
    const visit = (id: string, type: 'image' | 'tree' | 'file' | 'blob', ancestry: Set<string>) => {
      assertHash(id);
      if (ancestry.has(id)) throw new Error('Cyclic image graph');
      if (seen.has(`${type}:${id}`)) return;
      const next = new Set(ancestry).add(id);
      this.get(id);
      seen.add(`${type}:${id}`);
      if (type === 'image') {
        const image = this.image(id);
        visit(image.workspace, 'tree', next);
        if (image.resources) visit(image.resources, 'tree', next);
        if (image.git) visit(image.git, 'tree', next);
        for (const chunk of image.native) visit(chunk, 'blob', next);
        visit(image.view.header, 'blob', next);
        visit(image.view.model, 'blob', next);
        for (const message of image.view.messages) visit(message, 'blob', next);
        if (image.parent) visit(image.parent, 'image', next);
      } else if (type === 'tree') {
        const tree = this.json<TreeNode>(id);
        if (tree.kind !== 'tree' || !Array.isArray(tree.entries)) throw new Error('Invalid tree');
        const names = new Set<string>();
        for (const entry of tree.entries) {
          assertName(entry.name);
          if (names.has(entry.name)) throw new Error('Duplicate tree entry');
          names.add(entry.name);
          if (entry.kind === 'link') {
            if (typeof entry.target !== 'string') throw new Error('Invalid symbolic link');
          } else if (entry.kind === 'file' || entry.kind === 'tree') {
            if (!entry.id) throw new Error('Missing tree object');
            visit(entry.id, entry.kind, next);
          } else throw new Error('Unknown tree entry kind');
        }
      } else if (type === 'file') {
        const file = this.json<FileNode>(id);
        if (file.kind !== 'file' || !Array.isArray(file.chunks) || !Number.isInteger(file.mode)
          || file.mode < 0 || file.mode > 0o777) throw new Error('Invalid file');
        for (const chunk of file.chunks) visit(chunk, 'blob', next);
      }
    };
    visit(root, 'image', new Set());
    return new Set([...seen].map(value => value.slice(value.indexOf(':') + 1)));
  }
}

export function sync(source: Store, target: Store, imageOrRef: string, ref?: string) {
  const expected = ref ? target.readRef(ref) : undefined;
  const id = source.resolve(imageOrRef);
  const objects = source.reachable(id);
  let transferredObjects = 0;
  let transferredBytes = 0;
  for (const object of objects) {
    if (existsSync(target.objectPath(object))) { target.get(object); continue; }
    const bytes = source.get(object);
    target.put(bytes);
    transferredObjects++;
    transferredBytes += bytes.length;
  }
  target.reachable(id);
  if (ref) target.publish(ref, id, expected);
  return { image: id, transferredObjects, transferredBytes, reachableObjects: objects.size };
}
