import {existsSync,linkSync,mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {assertHash} from './object-format.ts';
import {Store} from './store.ts';
import {withStoreActivity} from './store-activity.ts';
import {readSeal,sealDelta} from './graph-seal.ts';
import {examineGraph,hasVerifiedGraph,validateDistributionGraph} from './graph-admission.ts';
export {hasVerifiedGraph,validateDistributionGraph,verifiedGraph} from './graph-admission.ts';
export type {VerifiedGraph} from './graph-seal.ts';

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
  const delta = known ? undefined : examineGraph(union,root,seal);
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
