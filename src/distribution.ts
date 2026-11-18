import {withStoreActivity} from './store-activity.ts';
import {validateExternalServices} from './external-services.ts';
// Distribution admission is shared by HTTP, SSH and offline packages.
import {existsSync, linkSync, mkdirSync, statSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {Store, assertHash, assertName} from './store.ts';
import {validatePolicyManifest} from './policy.ts';
import {validateViewStream,validateNativeStream} from './json-admission.ts';
import {fileBuffers, MAX_SESSION_RECORD_BYTES} from './session-io.ts';
import type {TreeNode, FileNode, Image} from './types.ts';

export function assertDistributionRef(name: string): void {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)
      || /^[a-f0-9]{64}$/.test(name) || /\.(?:lock|tmp)$/i.test(name)) throw new Error('Invalid distribution ref');
}

export function incomingStore(target: Store, root: string): Store {
  assertHash(root);
  return new Store(join(target.root, 'incoming', root));
}

export function hasVerified(store: Store, id: string): boolean {
  if (!existsSync(store.objectPath(id))) return false;
  store.verify(id);
  return true;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Check links from their actual occurrence in the tree, including intermediate links. */
function validateLinks(links: Map<string, string>): void {
  for (const [path, target] of links) {
    const components = path.split('/').slice(0, -1);
    let pending = target.split('/');
    let expansions = 0;
    while (pending.length) {
      const component = pending.shift()!;
      if (!component || component === '.') continue;
      if (component === '..') {
        if (!components.length) throw new Error('Symbolic link escapes tree');
        components.pop();
        continue;
      }
      components.push(component);
      const nested = links.get(components.join('/'));
      if (nested !== undefined) {
        if (++expansions > 40) throw new Error('Cyclic or excessively nested symbolic link');
        components.pop();
        pending = nested.split('/').concat(pending);
      }
    }
  }
}

export function validateDistributionGraph(store: Store, root: string): Set<string> {
  assertHash(root);
  const objects = new Set<string>();
  const files = new Set<string>();
  const planes = new Set<string>();
  const views = new Set<string>();
  const images = new Set<string>();
  const verified = (id: string) => {
    assertHash(id);
    if (!objects.has(id)) {
      store.verify(id);
      objects.add(id);
    }
  };
  const json = <T>(id: string): T => {
    assertHash(id);
    if (statSync(store.objectPath(id)).size > MAX_SESSION_RECORD_BYTES) throw new Error('Distribution JSON object exceeds 64 MiB');
    objects.add(id);
    return store.json<T>(id);
  };
  const view = (id: string) => {
    if (!views.has(id)) {
      verified(id);
      validateViewStream(fileBuffers(store.objectPath(id)));
      views.add(id);
    }
  };
  const plane = (tree: string, workspace: boolean) => {
    const key = (workspace ? 'workspace:' : 'plane:') + tree;
    if (planes.has(key)) return;
    const links = new Map<string,string>();
    let entries = 0;
    const walk = (id: string, parent: string, depth: number) => {
      if (depth > 256) throw new Error('Tree exceeds distribution depth limit');
      const node = json<TreeNode>(id);
      if (node?.kind !== 'tree' || !Array.isArray(node.entries)) throw new Error('Invalid tree');
      if (node.mode !== undefined && (!Number.isInteger(node.mode) || node.mode < 0 || node.mode > 0o777)) throw new Error('Invalid directory mode');
      const names = new Set<string>();
      for (const entry of node.entries) {
        if (++entries > 1_000_000) throw new Error('Tree exceeds distribution entry limit');
        assertName(entry.name);
        if (names.has(entry.name)) throw new Error('Duplicate tree entry');
        if (workspace && !parent && entry.name.toLowerCase() === '.git') throw new Error('Git metadata belongs in the separate Git plane');
        names.add(entry.name);
        const path = parent ? parent + '/' + entry.name : entry.name;
        if (entry.kind === 'tree') walk(entry.id!, path, depth+1);
        else if (entry.kind === 'link') {
          if (typeof entry.target !== 'string' || !entry.target || entry.target.startsWith('/')
              || /[\\\0]/.test(entry.target) || /^[a-z]:/i.test(entry.target) || Buffer.byteLength(entry.target)>4096) throw new Error('Invalid symbolic link target');
          links.set(path, entry.target);
        } else if (entry.kind === 'file') {
          assertHash(entry.id!);
          if (files.has(entry.id!)) continue;
          const file = json<FileNode>(entry.id!);
          if (file?.kind !== 'file' || !Array.isArray(file.chunks) || !Number.isInteger(file.mode)
              || file.mode < 0 || file.mode > 0o777) throw new Error('Invalid file');
          for (const chunk of file.chunks) verified(chunk);
          files.add(entry.id!);
        } else throw new Error('Unknown tree entry kind');
      }
    };
    walk(tree, '', 0);
    validateLinks(links);
    planes.add(key);
  };
  // Parent links can be very long. Walk history iteratively without using the JS stack.
  for (let id: string | undefined = root; id !== undefined;) {
    assertHash(id);
    if (images.has(id)) throw new Error('Cyclic image history');
    images.add(id);
    const image: Image = json<Image>(id);
    if (image?.kind !== 'image' || image.version !== 1 || !['pi','dsh','codex'].includes(image.harness)
        || typeof image.harnessVersion !== 'string' || typeof image.cwd !== 'string' || !image.cwd
        || !Array.isArray(image.native) || !image.native.length || !record(image.view) || !Array.isArray(image.view.messages)
        || !Array.isArray(image.notes) || !image.notes.every(note=>typeof note==='string')
        || !image.redactions || !Number.isSafeInteger(image.redactions.count) || image.redactions.count<0 || !Array.isArray(image.redactions.excluded))
      throw new Error('Invalid distribution image');
    if (image.externalServices !== undefined) validateExternalServices(image.externalServices);
    if (image.platform !== undefined && (!record(image.platform)
        || ![image.platform.os,image.platform.arch].every(value=>typeof value==='string' && /^[a-z0-9_]{1,24}$/.test(value)))) throw new Error('Invalid source platform');
    if (!image.redactions.excluded.every(path=>typeof path==='string') || image.leafId !== undefined && typeof image.leafId !== 'string') throw new Error('Invalid image metadata');
    if (image.resources !== undefined && typeof image.resourceRoot !== 'string') throw new Error('Invalid resource root');
    if (image.branch !== undefined && (typeof image.branch !== 'string' || !image.branch)) throw new Error('Invalid image branch');
    plane(image.workspace, true);
    if (image.resources !== undefined) plane(image.resources, false);
    if (image.git !== undefined) plane(image.git, false);
    if (image.policy !== undefined) validatePolicyManifest(json(image.policy));
    view(image.view.header);
    view(image.view.model);
    for (const message of image.view.messages) view(message);
    const native = function* () {
      for (const segment of image.native) {
        verified(segment);
        yield* fileBuffers(store.objectPath(segment));
      }
    };
    validateNativeStream(native(),image.harness);
    id = image.parent;
  }
  return objects;
}

function incomingView(target: Store, root: string): Store {
  const incoming = incomingStore(target, root);
  return new class extends Store {
    override objectPath(id: string): string {
      const path = target.objectPath(id);
      return existsSync(path) ? path : incoming.objectPath(id);
    }
  }(target.root);
}

export function incomingGraph(target: Store, root: string): Set<string> {
  return validateDistributionGraph(incomingView(target, root), root);
}

export function publishIncoming(target: Store, root: string, ref?: string, expected?: string|null) {
  return withStoreActivity(target.root,()=> publishIncomingActive(target,root,ref,expected));
}

function publishIncomingActive(target: Store, root: string, ref?: string, expected?: string|null) {
  if (expected !== undefined && ref === undefined) throw new Error('Expected version requires a target ref');
  if (ref !== undefined) assertDistributionRef(ref);
  if (expected !== undefined && expected !== null) assertHash(expected);
  const incoming = incomingStore(target, root);
  const graph = incomingGraph(target, root);
  target.commitGraph(root, ref, expected, () => {
    for (const id of graph) {
      const path = target.objectPath(id);
      if (existsSync(path)) continue;
      mkdirSync(dirname(path), {recursive:true});
      try { linkSync(incoming.objectPath(id), path); }
      catch (error: any) { if (error.code !== 'EEXIST') throw error; target.verify(id); }
    }
  });
  return {image:root, reachableObjects:graph.size};
}
