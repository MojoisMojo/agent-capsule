import {requirePublicShare,type ShareOptions} from './share-audit.ts';
import {withStoreActivity} from './store-activity.ts';
import { statSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { assertDistributionRef, hasVerified, incomingStore, publishIncoming, hasVerifiedGraph, verifiedGraph } from './distribution.ts';
import { Store } from './store.ts';
import { batchSize, controlJson, defaultObjectBytes, readControlBody, objectBody, objectId, receiveObject, RegistryError } from './registry-wire.ts';
export { serveRegistry, type RegistryServeOptions } from './registry-server.ts';

export interface RegistryClientOptions extends ShareOptions {
  public?:boolean;
  token?: string;
  /** null means the destination ref must be absent. By default read it before copying. */
  expected?: string | null;
  maxObjectBytes?: number;
}

function client(url: string, token?: string) {
  const endpoint = new URL(url);
  if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Expected an HTTP(S) registry base URL');
  }
  const prefix = endpoint.href.replace(/\/+$/, '') + '/v1';
  const request = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (token) headers.set('authorization','Bearer ' + token);
    const response = await fetch(prefix + path, {...init, headers, redirect: 'error',
      ...(init.body instanceof ReadableStream ? {duplex: 'half' as const} : {})});
    if (!response.ok) {
      await response.body?.cancel();
      throw new RegistryError(response.status, response.status === 409 ? 'Ref changed concurrently' : `Registry returned HTTP ${response.status}`);
    }
    return response;
  };
  // The local Registry commonly receives a single request per CLI process.
  // Core HTTP can read the bounded control frame without starting a Fetch stack.
  async function control(path: string, method = 'GET', data?: unknown) {
    if (typeof Bun !== 'undefined' || endpoint.protocol !== 'http:' ||
        !['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)) {
      return controlJson(await request(path, data === undefined ? {method} : jsonBody(method, data)));
    }
    const body = data === undefined ? undefined : JSON.stringify(data);
    const headers:Record<string,string> = {};
    if (token) headers.authorization = 'Bearer ' + token;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = String(Buffer.byteLength(body));
    }
    return new Promise<Record<string,unknown>>((resolve,reject) => {
      const outgoing = httpRequest(prefix+path, {method, headers}, async response => {
        try {
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) throw new RegistryError(status, status === 409 ? 'Ref changed concurrently' : 'Registry returned HTTP '+status);
          resolve(await readControlBody(response, response.headers['content-length'] ?? null));
        } catch (error) {
          response.destroy();
          reject(error);
        }
      });
      outgoing.on('error',reject);
      outgoing.setTimeout(300_000, () => outgoing.destroy(new Error('Registry control request timed out')));
      outgoing.end(body);
    });
  }
  return {request, control};
}

type Requester = ReturnType<typeof client>;

async function remoteState(client: Requester, name: string, confirm?: string) {
  assertDistributionRef(name);
  const path = '/refs/' + encodeURIComponent(name) + (confirm ? '?confirm=' + confirm : '');
  const data = await client.control(path);
  return {image:data.image === null ? null : objectId(data.image), verified:data.verified === true, confirmedCount:data.confirmedCount};
}

function jsonBody(method: string, data: unknown): RequestInit {
  return {method, headers:{'content-type':'application/json'}, body:JSON.stringify(data)};
}

export async function pushRegistry(store: Store, imageOrRef: string, url: string, ref: string, options: RegistryClientOptions = {}) {
  return withStoreActivity(store.root,()=> pushRegistryActive(store,imageOrRef,url,ref,options));
}

async function pushRegistryActive(store: Store, imageOrRef: string, url: string, ref: string, options: RegistryClientOptions = {}) {
  assertDistributionRef(ref);
  const image = objectId(store.resolve(imageOrRef));
  if(options.public)requirePublicShare(store,image,options);
  const objects = verifiedGraph(store, image);
  const registry = client(url, options.token);
  const {request} = registry;
  const remote = await remoteState(registry, ref, image);
  const before = remote.image;
  const expected = options.expected === undefined ? before : options.expected;
  if (expected !== before) throw new RegistryError(409, 'Ref changed concurrently');
  // An upgraded registry can confirm an existing publication in the same
  // authenticated read. Legacy servers simply return the normal ref response.
  if (before === image && remote.verified && remote.confirmedCount === objects.size) {
    return {image, reachableObjects:objects.size, transferredObjects:0, transferredBytes:0};
  }
  // A committed root implies possession of its complete closure. Other roots,
  // including partial uploads from previous attempts, go through negotiation.
  const known = remote.verified && before && hasVerifiedGraph(store,before) ? before : undefined;
  let transferredBytes = 0, transferredObjects = 0;
  const staged: string[] = [];
  async function sendBatch() {
    const offered = staged.splice(0);
    const response = await registry.control('/missing', 'POST', { image, objects: offered, format:'bitmap' });
    let missing: unknown = response.missing;
    if (typeof response.bitmap === 'string') {
      const bits = Buffer.from(response.bitmap,'base64');
      if (bits.length !== Math.ceil(offered.length/8) || bits.toString('base64') !== response.bitmap
        || (offered.length % 8 && bits[bits.length-1] >> (offered.length%8))) throw new Error('Invalid registry missing bitmap');
      missing = offered.filter((_,i)=>(bits[i>>3] & (1<<(i%8)))!==0);
    }
    if (!Array.isArray(missing) || missing.length > offered.length) throw new Error('Invalid registry missing list');
    const allowed = new Set(offered);
    const ids = missing.map(objectId);
    for (const id of ids) {
      if (!allowed.delete(id)) throw new Error('Registry requested an object outside the offered batch');
    }
    async function upload(id: string) {
      const path = store.verifiedPath(id);
      const file = statSync(path);
      const ack = await request('/incoming/' + image + '/' + id + '?ack=empty', {
        method:'PUT', body:objectBody(path), headers:{'content-type':'application/octet-stream','content-length':String(file.size)},
      });
      if (ack.status !== 204 && (await controlJson(ack)).stored !== id) throw new Error('Invalid object acknowledgement');
      transferredObjects++;
      transferredBytes += file.size;
    }
    // Each object has an independent immutable destination. Drain the complete
    // window, even on failure, before releasing the source Store activity lock.
    const window = 4;
    for (let offset = 0; offset < ids.length; offset += window) {
      const results = await Promise.allSettled(ids.slice(offset, offset + window).map(upload));
      for (const result of results) if (result.status === 'rejected') throw result.reason;
    }
  }
  for (const id of objects.ids(known)) {
    staged.push(id);
    if (staged.length === batchSize) await sendBatch();
  }
  if (staged.length) await sendBatch();
  const result = await registry.control('/refs/' + encodeURIComponent(ref),'PUT',{image,expected});
  if (result.image !== image || result.reachableObjects !== objects.size) throw new Error('Invalid ref acknowledgement');
  return {image, reachableObjects:objects.size, transferredObjects, transferredBytes};
}

async function* inventory(response: Response) {
  if (!response.body) throw new Error('Empty registry inventory');
  // Each line has exactly 64 lowercase ASCII hex digits and a newline. A UTF-8
  // decoder in fatal mode also rejects non-ASCII byte sequences as invalid IDs.
  const decoder = new TextDecoder('utf-8', {fatal:true});
  let tail = '';
  for await (const part of response.body) {
    const text = tail + decoder.decode(part, {stream:true});
    let offset = 0;
    for (let newline = text.indexOf('\n'); newline >= 0; newline = text.indexOf('\n', offset)) {
      yield objectId(text.slice(offset, newline));
      offset = newline + 1;
    }
    tail = text.slice(offset);
    if (tail.length > 64) throw new Error('Invalid registry inventory line');
  }
  if (tail + decoder.decode()) throw new Error('Truncated registry inventory');
}

export async function pullRegistry(store: Store, remoteRefOrImage: string, url: string, localRef: string, options: RegistryClientOptions = {}) {
  return withStoreActivity(store.root,()=> pullRegistryActive(store,remoteRefOrImage,url,localRef,options));
}

async function pullRegistryActive(store: Store, remoteRefOrImage: string, url: string, localRef: string, options: RegistryClientOptions = {}) {
  assertDistributionRef(localRef);
  const before = store.readRef(localRef);
  const expected = options.expected === undefined ? before : options.expected;
  if (expected !== before) throw new RegistryError(409, 'Ref changed concurrently');
  const registry = client(url, options.token);
  const {request} = registry;
  const image = /^[a-f0-9]{64}$/.test(remoteRefOrImage) ? remoteRefOrImage : (await remoteState(registry, remoteRefOrImage)).image;
  if (!image) throw new RegistryError(404, 'Remote ref not found');
  const stage = incomingStore(store, image);
  let transferredObjects = 0, transferredBytes = 0;
  if (before) verifiedGraph(store, before);
  const response = await request('/graphs/' + image + (before ? '?have=' + before : ''));
  for await (const id of inventory(response)) {
    if (hasVerified(store, id) || hasVerified(stage, id)) continue;
    const downloaded = await request('/graphs/' + image + '/objects/' + id);
    const bytes = await receiveObject(stage, id, downloaded, options.maxObjectBytes ?? defaultObjectBytes);
    transferredObjects++;
    transferredBytes += bytes;
  }
  const result = publishIncoming(store, image, localRef, expected);
  return {...result, transferredObjects, transferredBytes};
}
