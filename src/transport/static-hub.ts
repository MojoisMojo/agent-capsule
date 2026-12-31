// A static origin serves immutable .capsule bundles directly or via two GETs (descriptor + bundle).
import {createHash} from 'node:crypto';
import {chmodSync, closeSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {createBundle, unbundle} from '../bundle.ts';
import {assertDistributionRef} from '../distribution.ts';
import {hashFile} from '../workspace/file-stream.ts';
import {defaultObjectBytes} from '../registry-wire.ts';
import {writeAll} from '../session-io.ts';
import {progress} from '../progress.ts';
import {withStoreActivity} from '../store-activity.ts';
import {assertHash} from '../object-format.ts';
import type {Store} from '../store.ts';

const format = 'capsule/static-hub/1';
const legacyFormat = 'agent-go/static-hub/1';
const acceptedFormats = new Set([format, legacyFormat]);
interface Entry {
  format: string;
  name: string;
  image: string;
  sha256: string;
  bytes: number;
}

function entry(value: Entry, name: string): Entry {
  if (!value || !acceptedFormats.has(value.format) || value.name !== name) throw new Error('Invalid static Hub ref');
  assertDistributionRef(name);
  assertHash(value.image);
  assertHash(value.sha256);
  if (!Number.isSafeInteger(value.bytes) || value.bytes <= 0) throw new Error('Invalid static bundle length');
  return value;
}

function directory(path: string) {
  mkdirSync(path, {recursive:true});
  if (!lstatSync(path).isDirectory()) throw new Error('Expected a real Hub directory');
}

function writeJson(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', {flag:'wx',mode:0o644});
}

export async function buildHub(store: Store, output: string, refs?: string[], denyTerms?: string[]) {
  return withStoreActivity(store.root, async () => {
    const names = (refs?.length ? [...refs] : readdirSync(join(store.root, 'refs'), {withFileTypes:true})
      .filter(f => f.isFile() && !/\.(?:lock|tmp)$/.test(f.name)).map(f => f.name)).sort();
    if (!names.length || new Set(names).size !== names.length) throw new Error('Select one or more distinct Hub refs');
    for (const name of names) assertDistributionRef(name);
    const dest = resolve(output);
    directory(dirname(dest));
    const stage = mkdtempSync(join(dirname(dest), '.capsule-hub-'));
    try {
      const entries: Entry[] = [];
      const built = new Map<string, {sha256:string;bytes:number}>();
      for (const name of names) {
        const image = store.resolve(name);
        let archive = built.get(image);
        if (!archive) {
          const file = join(stage, image + '.capsule');
          await createBundle(store, image, file, undefined, {public:true,format:'capsule',denyTerms});
          archive = {sha256:hashFile(file),bytes:statSync(file).size};
          built.set(image, archive);
        }
        entries.push({format,name,image,...archive});
      }
      const catalog = {format,refs:entries};
      writeJson(join(stage, 'index.json'), catalog);
      // Finish every privacy audit before exposing even the first ref. Readers
      // fetching an old descriptor may still download its immutable bundle.
      directory(dest);
      const lock = join(dest, '.build.lock');
      const fd = openSync(lock, 'wx', 0o600);
      try {
        const indexFile = join(dest, 'index.json');
        let old: Entry[] = [];
        if (existsSync(indexFile)) {
          if (!lstatSync(indexFile).isFile()) throw new Error('Invalid existing Hub index');
          const catalog = JSON.parse(readFileSync(indexFile,'utf8'));
          if (!acceptedFormats.has(catalog.format) || !Array.isArray(catalog.refs)) throw new Error('Output contains an unrelated index');
          old = catalog.refs.map((v: Entry) => entry(v,v.name));
        } else if (readdirSync(dest).some(name => name !== basename(lock))) {
          throw new Error('Select an empty output directory or an existing archive catalog');
        }
        directory(join(dest,'bundles'));
        directory(join(dest,'refs'));
        for (const [image, archive] of built) {
          const file = join(dest, 'bundles', archive.sha256 + '.capsule');
          const source = join(stage, image + '.capsule');
          chmodSync(source,0o644);
          if (existsSync(file)) {
            if (!lstatSync(file).isFile() || hashFile(file) !== archive.sha256) throw new Error('Existing Hub bundle failed verification');
          } else {
            linkSync(source,file);
          }
        }
        for (const ref of entries) {
          const bundleFile = join(dest, 'bundles', ref.sha256 + '.capsule');
          const namedCapsule = join(stage, ref.name + '.capsule');
          linkSync(bundleFile, namedCapsule);
          renameSync(namedCapsule, join(dest, ref.name + '.capsule'));
          const file = join(stage, 'ref.json');
          writeJson(file, ref);
          renameSync(file,join(dest,'refs',ref.name + '.json'));
        }
        renameSync(join(stage,'index.json'),indexFile);
        const current = new Set(names);
        for (const ref of old) if (!current.has(ref.name)) {
          rmSync(join(dest,'refs',ref.name + '.json'),{force:true});
          rmSync(join(dest,ref.name + '.capsule'),{force:true});
        }
        return catalog;
      } finally {
        closeSync(fd);
        rmSync(lock);
      }
    } finally { rmSync(stage,{recursive:true,force:true}); }
  });
}

async function getResponse(url: URL) {
  const res = await fetch(url, {redirect:'error'});
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new Error('Static Hub GET failed: HTTP ' + res.status);
  }
  return res;
}

async function get(url: URL) {
  return (await getResponse(url)).body!;
}

export async function pullHub(store: Store, address: string, ref?: string, expected?: string|null) {
  progress('download');
  const url = new URL(address);
  if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new Error('Expected a public HTTP(S) Hub URL ending in a ref or .capsule name');
  const tail = url.pathname.split('/').pop()!;
  if (/\.(?:capsule|agb)$/i.test(tail)) {
    const stem = tail.replace(/\.(?:capsule|agb)$/i, '');
    const target = ref ?? stem;
    assertDistributionRef(target);
    const previous = expected === undefined ? store.readRef(target) : expected;
    const temp = mkdtempSync(join(tmpdir(),'capsule-hub-'));
    try {
      const res = await getResponse(url);
      const declared = res.headers.get('content-length');
      const limit = declared !== null ? Number(declared) : defaultObjectBytes;
      if (!Number.isSafeInteger(limit) || limit <= 0 || limit > defaultObjectBytes) throw new Error('Invalid static bundle length');
      const file = join(temp, tail);
      const fd = openSync(file, 'wx', 0o600);
      const hash = createHash('sha256');
      let bytes = 0;
      try {
        for await (const chunk of res.body!) {
          bytes += chunk.length;
          if (bytes > limit) throw new Error('Static Hub bundle exceeds declared size');
          hash.update(chunk);
          writeAll(fd,chunk);
          progress('download',undefined,bytes,declared===null?undefined:limit);
        }
      } finally { closeSync(fd); }
      if (declared !== null && bytes !== limit) throw new Error('Static Hub bundle digest or length mismatch');
      const digest = hash.digest('hex');
      const received = await unbundle(store,file,{ref:target,expected:previous});
      return {...received,ref:target,archiveSha256:digest,downloadBytes:bytes};
    } finally { rmSync(temp,{recursive:true,force:true}); }
  }
  const name = tail;
  assertDistributionRef(name);
  const target = ref ?? name;
  assertDistributionRef(target);
  const previous = expected === undefined ? store.readRef(target) : expected;
  const root = new URL('./', url);
  const chunks: Uint8Array[] = [];
  let metadataSize = 0;
  for await (const chunk of await get(new URL('refs/' + name + '.json', root))) {
    metadataSize += chunk.length;
    if (metadataSize > 8192) throw new Error('Static Hub ref is too large');
    chunks.push(chunk);
  }
  const descriptor = entry(JSON.parse(Buffer.concat(chunks).toString('utf8')),name);
  const ext = descriptor.format === legacyFormat ? '.agb' : '.capsule';
  const temp = mkdtempSync(join(tmpdir(),'capsule-hub-'));
  try {
    const file = join(temp, 'download' + ext);
    const fd = openSync(file, 'wx', 0o600);
    const hash = createHash('sha256');
    let bytes = 0;
    try {
      for await (const chunk of await get(new URL('bundles/' + descriptor.sha256 + ext, root))) {
        bytes += chunk.length;
        if (bytes > descriptor.bytes) throw new Error('Static Hub bundle exceeds declared size');
        hash.update(chunk);
        writeAll(fd,chunk);
        progress('download',undefined,bytes,descriptor.bytes);
      }
    } finally { closeSync(fd); }
    if (bytes !== descriptor.bytes || hash.digest('hex') !== descriptor.sha256) throw new Error('Static Hub bundle digest or length mismatch');
    const received = await unbundle(store,file,{ref:target,expected:previous,expectedImage:descriptor.image});
    return {...received,ref:target,archiveSha256:descriptor.sha256,downloadBytes:bytes};
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
