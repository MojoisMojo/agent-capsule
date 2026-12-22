import {getHarnessAdapter} from './harnesses/registry.ts';
import {t3Format,validateT3Stream} from './harnesses/t3code/format.ts';
import {validateRoam} from './harnesses/pi-roam/archive.ts';
import {isHarness} from './harnesses/catalog.ts';
import {nativeExtensions} from './harness-compatibility.ts';
import {withStoreActivity} from './store-activity.ts';
import {validateExternalServices} from './external-services.ts';
// Distribution admission is shared by HTTP, SSH and offline packages.
import {closeSync, existsSync, linkSync, mkdirSync, openSync, readSync, statSync} from 'node:fs';
import {readSeal, sealDelta, type GraphDelta, type RoleDetails, type SealReader, type VerifiedGraph} from './graph-seal.ts';
export type {VerifiedGraph} from './graph-seal.ts';
import {dirname, join} from 'node:path';
import {Store, assertHash, assertName} from './store.ts';
import {validatePolicyManifest} from './policy.ts';
import {validateViewStream,validateNativeStream} from './json-admission.ts';
import {fileBuffers, MAX_SESSION_RECORD_BYTES} from './session-io.ts';
import type {TreeNode, FileNode, Image, RecordValue} from './types.ts';
import {validateGitState,validateHiddenUserRows} from './types.ts';
import {codexLineageDescriptor,validateCodexLineageArchive} from './codex-lineage.ts';

export function assertDistributionRef(name: string): void {
  if (typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(name)
      || /^[a-f0-9]{64}$/.test(name) || /\.(?:lock|tmp)$/i.test(name)) throw new Error('Invalid distribution ref');
}

export function incomingStore(target: Store, root: string): Store {
  assertHash(root);
  return new Store(join(target.root, 'incoming', root));
}

export function hasVerified(store: Store, id: string): boolean {
  try { store.verifiedPath(id); return true; }
  catch (error:any) { if (error.code === 'ENOENT') return false; throw error; }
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

/** Optional base provides positively admitted typed nodes, including sufficient
 * subtree context to recheck new link chains, traversal depth and entry limits. */
function examine(store: Store, root: string, seal?: SealReader): GraphDelta {
  assertHash(root);
  const collection=store.collection(root);
  const parent = seal && !collection ? store.image(root).parent : undefined;
  const base = parent ? seal?.graph(parent) : undefined;
  const roles: RoleDetails = new Map();
  const objects = new Set<string>();
  const checked = new Set<string>();
  const images = new Set<string>();
  function known(role: string, id: string) {
    return roles.get(role)?.get(id) ?? seal?.role(base?.root, role, id);
  }
  function remember(role: string, id: string, value = '') {
    let group = roles.get(role);
    if (!group) roles.set(role, group = new Map());
    group.set(id, value);
  }
  function add(id: string) {
    if (!base?.has(id)) objects.add(id);
  }
  const verified = (id: string) => {
    assertHash(id);
    if (checked.has(id) || base?.has(id)) return;
    store.verify(id);
    checked.add(id);
    objects.add(id);
  };
  const json = <T>(id: string): T => {
    assertHash(id);
    if (statSync(store.objectPath(id)).size > MAX_SESSION_RECORD_BYTES) throw new Error('Distribution JSON object exceeds 64 MiB');
    add(id);
    return store.json<T>(id);
  };
  const view = (id: string, inherited?: ReadonlySet<string>) => {
    if (inherited ? inherited.has(id) || roles.get('view')?.has(id) : known('view', id) !== undefined) return;
    verified(id);
    validateViewStream(fileBuffers(store.objectPath(id)));
    remember('view', id);
  };
  const plane = (tree: string, workspace: boolean) => {
    const planeRole = workspace ? 'workspace' : 'plane';
    if (known(planeRole, tree) !== undefined) return;
    const links = new Map<string,string>();
    let entries = 0;
    interface Summary { count: number; depth: number; git: boolean; links: [string,string][]; overflow?: boolean }
    const walk = (id: string, parent: string, depth: number): Summary => {
      if (depth > 256) throw new Error('Tree exceeds distribution depth limit');
      const saved = known('tree', id);
      if (saved !== undefined) {
        const summary: Summary = JSON.parse(saved);
        if (depth + summary.depth > 256) throw new Error('Tree exceeds distribution depth limit');
        if (!parent && workspace && summary.git) throw new Error('Git metadata belongs in the separate Git plane');
        entries += summary.count;
        if (entries > 1_000_000) throw new Error('Tree exceeds distribution entry limit');
        for (const [path, target] of summary.links) links.set(parent ? parent + '/' + path : path, target);
        return summary;
      }
      const node = json<TreeNode>(id);
      if (node?.kind !== 'tree' || !Array.isArray(node.entries)) throw new Error('Invalid tree');
      if (node.mode !== undefined && (!Number.isInteger(node.mode) || node.mode < 0 || node.mode > 0o777)) throw new Error('Invalid directory mode');
      const names = new Set<string>();
      const summary: Summary = { count:node.entries.length, depth:0, git:false, links:[] };
      for (const entry of node.entries) {
        if (++entries > 1_000_000) throw new Error('Tree exceeds distribution entry limit');
        assertName(entry.name);
        if (names.has(entry.name)) throw new Error('Duplicate tree entry');
        names.add(entry.name);
        if (entry.name.toLowerCase() === '.git') {
          summary.git = true;
          if (workspace && !parent) throw new Error('Git metadata belongs in the separate Git plane');
        }
        const path = parent ? parent + '/' + entry.name : entry.name;
        if (entry.kind === 'tree') {
          const child = walk(entry.id!, path, depth+1);
          summary.count += child.count;
          summary.depth = Math.max(summary.depth, child.depth+1);
          if (child.overflow || summary.links.length + child.links.length > 1024) summary.overflow = true;
          if (!summary.overflow)
            for (const [local, target] of child.links) summary.links.push([entry.name+'/'+local, target]);
        } else if (entry.kind === 'link') {
          if (typeof entry.target !== 'string' || !entry.target || entry.target.startsWith('/')
              || /[\\\0]/.test(entry.target) || /^[a-z]:/i.test(entry.target) || Buffer.byteLength(entry.target)>4096) throw new Error('Invalid symbolic link target');
          links.set(path, entry.target);
          if (summary.links.length<1024) summary.links.push([entry.name,entry.target]); else summary.overflow=true;
        } else if (entry.kind === 'file') {
          assertHash(entry.id!);
          if (known('file', entry.id!) !== undefined) continue;
          const file = json<FileNode>(entry.id!);
          if (file?.kind !== 'file' || !Array.isArray(file.chunks) || !Number.isInteger(file.mode)
              || file.mode < 0 || file.mode > 0o777) throw new Error('Invalid file');
          for (const chunk of file.chunks) verified(chunk);
          remember('file', entry.id!);
        } else throw new Error('Unknown tree entry kind');
      }
      if (!summary.overflow) remember('tree', id, JSON.stringify(summary));
      return summary;
    };
    walk(tree, '', 0);
    validateLinks(links);
    remember(planeRole,tree);
  };
  // Parent links can be very long. Walk history iteratively without using the JS stack.
  if(collection)verified(root);
  const heads=collection?.members.map(member=>member.image)??[root];
  for(const head of heads)for (let id: string | undefined = head; id !== undefined && id !== base?.root;) {
    assertHash(id);
    if (images.has(id)) break; // Members may share a previously admitted parent.
    images.add(id);
    const image: Image = json<Image>(id);
    if (image?.kind !== 'image' || image.version !== 1 || !isHarness(image.harness)
        || (image.nativeExtensions!==undefined && (!Array.isArray(image.nativeExtensions)
          || image.nativeExtensions.length>nativeExtensions.length || !image.nativeExtensions.every(x=>nativeExtensions.includes(x))))
        || typeof image.harnessVersion !== 'string' || typeof image.cwd !== 'string' || !image.cwd
        || !Array.isArray(image.native) || !image.native.length || !record(image.view) || !Array.isArray(image.view.messages)
        || !Array.isArray(image.notes) || !image.notes.every(note=>typeof note==='string')
        || !image.redactions || !Number.isSafeInteger(image.redactions.count) || image.redactions.count<0 || !Array.isArray(image.redactions.excluded))
      throw new Error('Invalid distribution image');
    if(image.harness==='t3code'&&(image.harnessVersion!==t3Format||image.content?.chat!=='text'||
      image.view.hiddenUserRows!==undefined||image.view.summaryRows!==undefined||image.leafId!==undefined))
      throw new Error('Unsupported T3 Code projection format');
    validateGitState(image);
    validateHiddenUserRows(image.view);
    if (image.externalServices !== undefined) validateExternalServices(image.externalServices);
    if (image.platform !== undefined && (!record(image.platform)
        || ![image.platform.os,image.platform.arch].every(value=>typeof value==='string' && /^[a-z0-9_]{1,24}$/.test(value)))) throw new Error('Invalid source platform');
    if (!image.redactions.excluded.every(path=>typeof path==='string') || image.leafId !== undefined && typeof image.leafId !== 'string') throw new Error('Invalid image metadata');
    if (image.resources !== undefined && typeof image.resourceRoot !== 'string') throw new Error('Invalid resource root');
    if (image.branch !== undefined && (typeof image.branch !== 'string' || !image.branch)) throw new Error('Invalid image branch');
    plane(image.workspace, true);
    if (image.artifacts !== undefined) plane(image.artifacts, false);
    if (image.resources !== undefined) plane(image.resources, false);
    if (image.git !== undefined) plane(image.git, false);
    if (image.policy !== undefined && known('policy', image.policy) === undefined) {
      validatePolicyManifest(json(image.policy)); remember('policy', image.policy);
    }
    view(image.view.header);
    view(image.view.model);
    // An unmodified prefix of a long conversation often consists entirely of
    // typed view objects inherited from the parent. Resolve each bounded page
    // against that parent's lineage, then validate new entries individually.
    for (let i = 0; i < image.view.messages.length; i += 512) {
      const page = image.view.messages.slice(i, i + 512);
      for (const id of page) assertHash(id);
      const inherited = base && seal?.inheritedRoleIds(base.root, 'view', page);
      for (const id of page) view(id, inherited);
    }
    const native = function* () {
      for (const segment of image.native) { verified(segment); yield* fileBuffers(store.objectPath(segment)); }
    };
    if(image.harness==='t3code'){
      const messages=function*(){for(const message of image.view.messages)yield json<RecordValue>(message);};
      validateT3Stream(native(),messages());
      id=image.parent;
      continue;
    }
    if(image.harness==='pi-roam'){
      validateRoam(native(),false,{store,image});
      id=image.parent;
      continue;
    }
    if(codexLineageDescriptor(store.json(image.view.header))){
      for(const segment of image.native)verified(segment);
      validateCodexLineageArchive(store,image);
      id=image.parent;
      continue;
    }
    // v1 also admits segments split inside a JSON row. Those require the
    // original continuous decoder; newly emitted segments end on a record.
    const nativeRoles = image.native.map((_,i) => image.harness + (i ? '-tail' : '-head'));
    const framed = image.native.every((segment,i) => {
      if (known(nativeRoles[i],segment) !== undefined) return true;
      const path = store.objectPath(segment), size = statSync(path).size;
      if (!size) return false;
      const fd = openSync(path, 'r'), end = Buffer.alloc(1);
      try { return readSync(fd,end,0,1,size-1) === 1 && end[0] === 10; } finally { closeSync(fd); }
    });
    let individuallyAdmitted = false;
    // One Antigravity planner and its results may be appended out of order
    // across segment boundaries. Verify their logical coordinates together.
    if (framed && getHarnessAdapter(image.harness).admission==='segment') {
      try {
        for (let i=0; i<image.native.length; i++) {
          const segment = image.native[i], role=nativeRoles[i];
          if (known(role,segment) !== undefined) continue;
          verified(segment);
          validateNativeStream(fileBuffers(store.objectPath(segment)),image.harness,i>0);
          remember(role,segment);
        }
        individuallyAdmitted = true;
      } catch (error) {
        if (image.native.length === 1) throw error;
        // Old writers could cut after whitespace inside a multiline native row.
        // The original continuous decoder is the compatibility oracle.
      }
    }
    if (!individuallyAdmitted) validateNativeStream(native(),image.harness);
    id = image.parent;
  }
  return { root, base:base?.root, size: (base?.size ?? 0) + objects.size, added:objects, roles };
}

/** Full admission for independent audits and existing callers that need a materialized inventory. */
export function validateDistributionGraph(store: Store, root: string): Set<string> {
  return examine(store,root).added;
}

export function hasVerifiedGraph(store: Store, root: string): boolean {
  assertHash(root);
  return !!readSeal(store.root)?.graph(root);
}

export function verifiedGraph(store: Store, root: string): VerifiedGraph {
  assertHash(root);
  const seal = readSeal(store.root);
  const known = seal?.graph(root);
  if (known) return known;
  const delta = examine(store,root,seal);
  sealDelta(store.root,delta,id=>store.objectPath(id));
  const graph = readSeal(store.root)?.graph(root);
  if (!graph) throw new Error('Graph proof changed during publication; retry');
  return graph;
}

function incomingView(target: Store, root: string): Store {
  const incoming = incomingStore(target, root);
  const proof = readSeal(target.root);
  return new class extends Store {
    override objectPath(id: string): string {
      const path = target.objectPath(id);
      return proof?.path(id,path) ?? (existsSync(path) ? path : incoming.objectPath(id));
    }
  }(target.root);
}

export function incomingGraph(target: Store, root: string): Set<string> {
  return validateDistributionGraph(incomingView(target, root), root);
}

export interface OfferedInventory { base?: string; offered: Set<string>; count: number }
export function publishIncoming(target: Store, root: string, ref?: string, expected?: string|null, inventory?: OfferedInventory) {
  return withStoreActivity(target.root,()=> publishIncomingActive(target,root,ref,expected,inventory));
}

function publishIncomingActive(target: Store, root: string, ref?: string, expected?: string|null, inventory?: OfferedInventory) {
  if (expected !== undefined && ref === undefined) throw new Error('Expected version requires a target ref');
  if (ref !== undefined) assertDistributionRef(ref);
  if (expected !== undefined && expected !== null) assertHash(expected);
  const union = incomingView(target,root);
  const seal = readSeal(target.root);
  const known = seal?.graph(root);
  const delta = known ? undefined : examine(union,root,seal);
  const size = known?.size ?? delta!.size;
  if (inventory) {
    if (inventory.count !== size) throw new Error('Offered graph count differs from admitted graph');
    const prior = inventory.base ? seal?.graph(inventory.base) : undefined;
    if (inventory.base && !prior) throw new Error('Offered graph base was not confirmed');
    const expectedIds = known ? known.ids(inventory.base) : (function* () {
      for (const id of delta!.added) if (!prior?.has(id)) yield id;
      if (delta!.base) yield* seal!.graph(delta!.base)!.ids(inventory.base);
    })();
    let count = 0;
    for (const id of expectedIds) {
      if (!inventory.offered.has(id)) throw new Error('Missing object in offered inventory');
      count++;
    }
    if (count !== inventory.offered.size) throw new Error('Unexpected object in offered inventory');
  }
  target.commitGraph(root,ref,expected,()=>{
    if (delta) {
      const incoming = incomingStore(target,root);
      for (const id of delta.added) {
        const path = target.objectPath(id);
        if (existsSync(path)) continue;
        mkdirSync(dirname(path), {recursive:true});
        try { linkSync(incoming.objectPath(id),path); }
        catch (error:any) { if (error.code!=='EEXIST') throw error; target.verify(id); }
      }
      sealDelta(target.root,delta,id=>target.objectPath(id));
    }
    if (!hasVerifiedGraph(target,root)) throw new Error('Verified graph changed before publication');
  });
  return {image:root, reachableObjects:size};
}
