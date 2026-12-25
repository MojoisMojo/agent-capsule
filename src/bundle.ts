import {requirePublicShare,type ShareOptions} from './share-audit.ts';
import {collectionSummary} from './types.ts';
import {unusedRef} from './capsule-paths.ts';
import {progress} from './progress.ts';
import {withStoreActivity} from './store-activity.ts';
import {randomUUID} from 'node:crypto';
import {closeSync, createReadStream, fsyncSync, linkSync, renameSync, openSync, unlinkSync} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import {countField, FrameReader, hashField, readObject, writeFrame, writeObject} from './binary-frames.ts';
import {assertDistributionRef, hasVerified, incomingGraph, incomingStore, publishIncoming, validateDistributionGraph} from './distribution.ts';
import {writeAll} from './session-io.ts';
import {Store} from './store.ts';

export const CAPSULE_MAGIC = Buffer.from('CAPSULE1', 'ascii');
export const LEGACY_AGB_MAGIC = Buffer.from('AGB1\r\n\x1a\n', 'ascii');
export type BundleFormat = 'capsule' | 'agb';

export async function createBundle(store: Store, imageOrRef: string, output: string, baseRef?: string, options:ShareOptions & {force?:boolean;public?:boolean;format?:BundleFormat}={}) {
  return withStoreActivity(store.root,()=> createBundleActive(store,imageOrRef,output,baseRef,options));
}

async function createBundleActive(store: Store, imageOrRef: string, output: string, baseRef?: string, options:ShareOptions & {force?:boolean;public?:boolean;format?:BundleFormat}={}) {
  progress('verify');
  const image = store.resolve(imageOrRef);
  if(options.public)requirePublicShare(store,image,options);
  const graph = validateDistributionGraph(store, image);
  const base = baseRef === undefined ? null : store.resolve(baseRef);
  const baseGraph = base ? validateDistributionGraph(store, base) : new Set<string>();
  const ids = [...graph].filter(id => !baseGraph.has(id)).sort();
  const format: BundleFormat = options.format ?? (output.toLowerCase().endsWith('.agb') ? 'agb' : 'capsule');
  const magic = format === 'agb' ? LEGACY_AGB_MAGIC : CAPSULE_MAGIC;
  const temp = join(dirname(output), `.capsule-${randomUUID()}.bundle.tmp`);
  const fd = openSync(temp, 'wx', 0o600);
  const write = (bytes: Buffer) => writeAll(fd, bytes);
  let transferredBytes = 0;
  try {
    write(magic);
    await writeFrame(write, {version:1, image, base, objects:ids.length});
    progress('export',0,0,ids.length);
    for (const [index,id] of ids.entries()) {
      transferredBytes += await writeObject(write, store, id);
      progress('export',index+1,transferredBytes,ids.length);
    }
    fsyncSync(fd);
    if(options.force)renameSync(temp,output);
    else linkSync(temp,output);
  } finally {
    closeSync(fd);
    try{unlinkSync(temp);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
  const collection=store.collection(image);
  return {image, base, format,...(collection?collectionSummary(collection):{}), transferredObjects:ids.length, transferredBytes, reachableObjects:graph.size};
}

interface UnbundleOptions {ref?:string;expected?:string|null;expectedImage?:string;autoRef?:boolean;force?:boolean}

export async function unbundle(store: Store, input: string, options: UnbundleOptions = {}) {
  return withStoreActivity(store.root,()=> unbundleActive(store,input,options));
}

async function unbundleActive(store: Store, input: string, options: UnbundleOptions) {
  progress('import');
  if (options.ref !== undefined) assertDistributionRef(options.ref);
  if (options.expected !== undefined && !options.ref) throw new Error('Expected version requires a target ref');
  let expected = options.expected !== undefined ? options.expected : options.ref ? store.readRef(options.ref) : undefined;
  const file = createReadStream(input, {highWaterMark:64 * 1024});
  const reader = new FrameReader(file);
  try {
    const signature = await reader.small(CAPSULE_MAGIC.length);
    const format: BundleFormat | undefined = signature.equals(CAPSULE_MAGIC)
      ? 'capsule' : signature.equals(LEGACY_AGB_MAGIC) ? 'agb' : undefined;
    if (!format) throw new Error('Unknown bundle format');
    const header = await reader.frame();
    if (header.version !== 1) throw new Error('Unknown bundle version');
    const image = hashField(header.image);
    if (options.expectedImage !== undefined && (image !== options.expectedImage || header.base !== null)) throw new Error('Static Hub requires a full bundle matching the advertised image');
    const base = header.base === null ? null : hashField(header.base);
    const count = countField(header.objects);
    const baseGraph = base ? validateDistributionGraph(store, base) : new Set<string>();
    const stage = incomingStore(store, image);
    const inventory = new Set<string>();
    let previous = '', transferredBytes = 0;
    progress('import',0,0,count);
    for (let n = 0; n < count; n++) {
      const frame = await reader.frame('object');
      const id = hashField(frame.id);
      const size = countField(frame.size);
      if (id <= previous || baseGraph.has(id)) throw new Error('Unexpected bundle inventory order or base object');
      previous = id;
      inventory.add(id);
      await readObject(reader, stage, id, size, hasVerified(store, id) || hasVerified(stage, id));
      transferredBytes += size;
      progress('import',n+1,transferredBytes,count);
    }
    await reader.end();
    progress('verify');
    const graph = incomingGraph(store, image);
    for (const id of graph) {
      if (!baseGraph.has(id) && !inventory.delete(id)) throw new Error('Incomplete bundle inventory');
    }
    if (inventory.size) throw new Error('Bundle contains objects outside its image');
    let ref = options.ref;
    if (ref === undefined && options.autoRef) {
      // Name explicit CLI imports only. Publish with the verified graph so GC
      // cannot race the import and a concurrent save cannot be overwritten.
      const stem = basename(input).replace(/\.(capsule|agb)$/i, '');
      const suffix = image.slice(0, 12);
      // Keep inferred names shorter than a full digest, which is reserved.
      ref = /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(stem) ? stem : 'import-' + suffix;
    }
    const requested=ref;
    if(options.autoRef && ref && options.expected===undefined){
      if(!options.force)ref=unusedRef(store,ref);
      expected=options.force?store.readRef(ref):null;
    }
    const result = publishIncoming(store, image, ref, expected);
    const collection=store.collection(image);
    return {...result,...(collection?collectionSummary(collection):{}), ...(options.autoRef ? {ref,...(requested!==ref?{renamedFrom:requested}:{})} : {}), format, base, transferredBytes, transferredObjects:count};
  } finally { file.destroy(); }
}
