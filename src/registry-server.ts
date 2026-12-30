import {listenHTTP} from './transport/http.ts';
import type {VerifiedGraph} from './storage/graph/types.ts';
import {withStoreActivity} from './store-activity.ts';
import {markTransfer,finishUpload} from './gc.ts';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Store } from './store.ts';
import { assertDistributionRef, hasVerified, incomingStore, publishIncoming, hasVerifiedGraph, verifiedGraph } from './distribution.ts';
import { batchSize, controlJson, defaultObjectBytes, maxControlBytes, objectBody, objectId, receiveObject, RegistryError } from './registry-wire.ts';

export interface RegistryServeOptions {
  hostname?: string;
  port?: number;
  readToken?: string;
  writeToken?: string;
  maxObjectBytes?: number;
}

const digest = (text: string) => createHash('sha256').update(text).digest();

export function serveRegistry(store: Store, options: RegistryServeOptions = {}) {
  const { hostname = '127.0.0.1', port = 8787, maxObjectBytes = defaultObjectBytes } = options;
  const readers = options.readToken ? digest('Bearer ' + options.readToken) : undefined;
  const writers = options.writeToken ? digest('Bearer ' + options.writeToken) : undefined;
  if (readers && writers && timingSafeEqual(readers, writers)) throw new Error('Read-only and write tokens must differ');
  if (!readers && !writers && !['127.0.0.1','::1','localhost'].includes(hostname)) {
    throw new Error('An externally bound registry requires a read or write token');
  }
  if (!Number.isSafeInteger(maxObjectBytes) || maxObjectBytes < 1) throw new Error('Invalid registry object size limit');
  const counters = { requests: 0, requestControlBytes: 0, responseControlBytes: 0,
    inventoryBytes: 0, uploadedObjectBytes: 0, downloadedObjectBytes: 0, uploadedObjects: 0, downloadedObjects: 0 };

  function authenticate(request: Request, write: boolean) {
    if (!readers && !writers && !write) return;
    const token = digest(request.headers.get('authorization') ?? '');
    if (writers && timingSafeEqual(token, writers)) return;
    if (readers && timingSafeEqual(token, readers)) {
      if (!write) return;
      throw new RegistryError(403, 'Write permission required');
    }
    if (write && !writers && !readers) throw new RegistryError(403, 'Registry is read-only');
    throw new RegistryError(401, 'Bearer authentication required');
  }

  // Pin recent, publicly reachable graphs so a reader can finish across a ref change.
  const pins = new Map<string, {expires: number; objects: VerifiedGraph}>();
  function publishedGraph(root: string): VerifiedGraph {
    const now = Date.now();
    for (const [id, pin] of pins) if (pin.expires <= now) pins.delete(id);
    const cached = pins.get(root);
    if (cached && hasVerifiedGraph(store,root)) {
      cached.expires = now + 600_000;
      pins.delete(root);
      pins.set(root, cached);
      markTransfer(store,root,'download');
      return verifiedGraph(store,root);
    }
    const refs = join(store.root,'refs');
    const visitedImages = new Set<string>();
    let published = false;
    for (const ref of existsSync(refs) ? readdirSync(refs) : []) {
      try { assertDistributionRef(ref); } catch { continue; }
      let head = store.readRef(ref);
      while (head && !visitedImages.has(head)) {
        if (head === root) { published = true; break; }
        visitedImages.add(head);
        store.verifiedPath(head);
        head = store.collection(head)?null:store.image(head).parent ?? null;
      }
      if (published) break;
    }
    if (!published) throw new RegistryError(404, 'Published image not found');
    const objects = verifiedGraph(store, root);
    if (pins.size >= 8) pins.delete(pins.keys().next().value!);
    pins.set(root, {objects, expires: now + 600_000});
    markTransfer(store,root,'download');
    return objects;
  }

  function json(data: unknown, status = 200) {
    const body = JSON.stringify(data);
    counters.responseControlBytes += Buffer.byteLength(body);
    const headers: Record<string,string> = {'Content-Type': 'application/json', 'Cache-Control': 'no-store'};
    if (status === 401) headers['WWW-Authenticate'] = 'Bearer realm="capsule"';
    return new Response(body, {status, headers});
  }

  const server = listenHTTP({hostname, port, maximum: Math.max(maxControlBytes, maxObjectBytes)}, async request => {
      return withStoreActivity(store.root,async()=>{
      counters.requests++;
      try {
        const { pathname, hostname: authority, searchParams } = new URL(request.url);
        if (!readers && !writers && !['localhost','127.0.0.1','[::1]'].includes(authority)) {
          throw new RegistryError(403,'Anonymous reads require a loopback authority');
        }
        const parts = pathname.split('/').slice(1).map(decodeURIComponent);
        if (parts[0] !== 'v1') throw new RegistryError(404, 'Unknown registry route');
        const [ , resource, key, sub, object] = parts;
        const method = request.method;
        authenticate(request, method !== 'GET');
        if (resource === 'refs' && parts.length === 3) {
          assertDistributionRef(key);
          if (method === 'GET') {
            const image = store.readRef(key);
            const confirm = searchParams.get('confirm');
            if (confirm !== null) {
              authenticate(request, true);
              if (objectId(confirm) === image && hasVerifiedGraph(store,image)) {
                return json({image, verified:true, confirmedCount:verifiedGraph(store,image).size});
              }
            }
            return json({image, verified: image ? hasVerifiedGraph(store,image) : false});
          }
          if (method === 'PUT') {
            const data = await controlJson(request, n => counters.requestControlBytes += n);
            const image = objectId(data.image);
            const expected = data.expected === null ? null : objectId(data.expected);
            if (store.readRef(key) !== expected) throw new RegistryError(409, 'Ref changed concurrently');
            const receipt=publishIncoming(store,image,key,expected);
            finishUpload(store,image);
            return json(receipt);
          }
        }
        if (resource === 'missing' && parts.length === 2 && method === 'POST') {
          const data = await controlJson(request, n => counters.requestControlBytes += n);
          const stage = incomingStore(store, objectId(data.image));
          if (!Array.isArray(data.objects) || data.objects.length > batchSize) throw new RegistryError(400, 'Invalid negotiation batch');
          const ids = data.objects.map(objectId);
          if (new Set(ids).size !== ids.length) throw new RegistryError(400, 'Duplicate negotiation ID');
          markTransfer(store,objectId(data.image),'upload');
          if (data.format === 'bitmap') {
            const bits = Buffer.alloc(Math.ceil(ids.length/8));
            ids.forEach((id,i)=>{ if (!hasVerified(store,id) && !hasVerified(stage,id)) bits[i>>3] |= 1<<(i%8); });
            return json({bitmap:bits.toString('base64')});
          }
          return json({missing: ids.filter(id => !hasVerified(store, id) && !hasVerified(stage, id))});
        }
        if (resource === 'incoming' && parts.length === 4 && method === 'PUT') {
          const stage = incomingStore(store, objectId(key));
          markTransfer(store,key,'upload');
          await receiveObject(stage, objectId(sub), request, maxObjectBytes, n => counters.uploadedObjectBytes += n);
          markTransfer(store,key,'upload');
          counters.uploadedObjects++;
          if (searchParams.get('ack') === 'empty') return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
          return json({stored: sub});
        }
        if (resource === 'graphs' && method === 'GET' && (parts.length === 3 || (parts.length === 5 && sub === 'objects'))) {
          const graph = publishedGraph(objectId(key));
          if (parts.length === 3) {
            // A client with a locally verified base root already has all its
            // children. Unknown bases fall back to the complete inventory.
            let base: VerifiedGraph | undefined;
            if (searchParams.has('have')) {
              const have = objectId(searchParams.get('have'));
              try { base = publishedGraph(have); }
              catch (error) { if (!(error instanceof RegistryError && error.status === 404)) throw error; }
            }
            const iterator = graph.ids(base?.root)[Symbol.iterator]();
            const body = new ReadableStream<Uint8Array>({
              pull(controller) {
                let page = '';
                for (let i = 0; i < batchSize; i++) {
                  const next = iterator.next();
                  if (next.done) break;
                  page += next.value + '\n';
                }
                if (page) {
                  counters.inventoryBytes += page.length;
                  controller.enqueue(Buffer.from(page, 'ascii'));
                } else controller.close();
              },
            });
            return new Response(body, {headers: {'Content-Type':'text/plain; charset=us-ascii'}});
          }
          objectId(object);
          if (!graph.has(object)) throw new RegistryError(404,'Object outside published graph');
          const path = store.verifiedPath(object);
          const file = statSync(path);
          counters.downloadedObjects++;
          const body = objectBody(path, n => counters.downloadedObjectBytes += n);
          return new Response(body, {headers: {'Content-Type':'application/octet-stream','Content-Length':String(file.size),'X-Capsule-Object-Size':String(file.size),'X-Agent-Go-Object-Size':String(file.size)}});
        }
        throw new RegistryError(404, 'Unknown registry route');
      } catch (error) {
        if (error instanceof RegistryError) return json({error: error.message}, error.status);
        if (error instanceof Error && /Ref changed concurrently/i.test(error.message)) return json({error:'Ref changed concurrently'}, 409);
        // Disk paths and submitted control data stay out of protocol errors.
        return json({error: 'Invalid object, graph or registry request'}, 400);
      }
      });
  });
  return {get url() { return server.url; }, ready: server.ready, counters, stop: server.stop};
}
