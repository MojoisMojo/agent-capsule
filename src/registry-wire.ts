import { closeSync, createReadStream, linkSync, mkdirSync, openSync, rmSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { withStoreActivity } from './store-activity.ts';
import { fileBuffers, writeAll } from './session-io.ts';
import {assertHash} from './object-format.ts';
import type {Store} from './store.ts';

export const batchSize = 512;
export const maxControlBytes = 128 * 1024;
export const defaultObjectBytes = 512 * 1024 ** 2;

export class RegistryError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function objectId(value: unknown): string {
  if (typeof value !== 'string') throw new RegistryError(400, 'Expected an object ID');
  assertHash(value);
  return value;
}

export function contentLength(headers: Headers, maximum: number, download: boolean): number {
  const httpLength = headers.get('content-length');
  const capsuleLength = download ? headers.get('x-capsule-object-size') : null;
  const legacyLength = download ? headers.get('x-agent-go-object-size') : null;
  if (capsuleLength !== null && legacyLength !== null && capsuleLength !== legacyLength) throw new RegistryError(400, 'Object length mismatch');
  const declared = capsuleLength ?? legacyLength;
  if (httpLength !== null && declared !== null && httpLength !== declared) throw new RegistryError(400, 'Object length mismatch');
  const field = declared ?? httpLength;
  if (field === null) throw new RegistryError(411, 'Object length required');
  if (!/^(0|[1-9][0-9]*)$/.test(field)) throw new RegistryError(400, 'Invalid object length');
  const length = Number(field);
  if (!Number.isSafeInteger(length) || length > maximum) throw new RegistryError(413, 'Object exceeds size limit');
  return length;
}

/** Only control documents are collected in memory. */
export async function controlJson(message: Request | Response, count?: (bytes: number) => void): Promise<Record<string, unknown>> {
  return readControlBody(message.body, message.headers.get('content-length'), count);
}

export async function readControlBody(body: AsyncIterable<Uint8Array> | null, declaredLength: string | null, count?: (bytes:number) => void): Promise<Record<string,unknown>> {
  if (Number(declaredLength) > maxControlBytes) throw new RegistryError(413, 'Control document too large');
  const parts: Uint8Array[] = [];
  let size = 0;
  if (body) {
    for await (const part of body) {
      count?.(part.length);
      size += part.length;
      if (size > maxControlBytes) throw new RegistryError(413, 'Control document too large');
      parts.push(part);
    }
  }
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts, size)));
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new RegistryError(400, 'Expected control document');
  return value as Record<string, unknown>;
}

/** Authenticate exact bytes before installing even an object in the quarantine. */
export async function receiveObject(
  stage: Store, id: string, message: Request | Response, maximum: number, count?: (bytes: number) => void,
) {
  const length = contentLength(message.headers, maximum, message instanceof Response);
  assertHash(id);
  const tempDir=join(stage.root,'tmp');
  mkdirSync(tempDir,{recursive:true,mode:0o700});
  // A declared length only selects a bounded buffer. Every piece is still
  // counted, and a short or oversized body never installs an object.
  async function* pieces() {
    let received=0;
    if (message.body) for await (const piece of message.body) {
      count?.(piece.length);
      received+=piece.length;
      if (received>length) throw new RegistryError(400,'Object length mismatch');
      yield piece;
    }
    if (received!==length) throw new RegistryError(400,'Incomplete object');
  }
  if (length<=64*1024) {
    const bytes=Buffer.allocUnsafe(length);
    let at=0;
    for await (const piece of pieces()) {bytes.set(piece,at);at+=piece.length;}
    if (createHash('sha256').update(bytes).digest('hex')!==id) throw new RegistryError(400,'Corrupt object');
    stage.put(bytes);
    return length;
  }

  // Stream once into the Store’s private temporary directory. Check
  // the actual inode's bytes before linking it; a second on-disk copy of the
  // received payload would double write traffic for every large chunk.
  return withStoreActivity(stage.root,async()=>{
    const target=stage.objectPath(id);
    mkdirSync(dirname(target),{recursive:true,mode:0o700});
    const path=join(tempDir,randomUUID()+'.tmp');
    const fd=openSync(path,'wx',0o600);
    try {
      for await (const piece of pieces()) writeAll(fd,piece);
      const digest=createHash('sha256');
      for (const bytes of fileBuffers(path)) digest.update(bytes);
      if (digest.digest('hex')!==id) throw new RegistryError(400,'Corrupt object');
      try {linkSync(path,target);}
      catch(error) {
        if ((error as NodeJS.ErrnoException).code!=='EEXIST') throw error;
        stage.verify(id);
      }
      return length;
    } finally {closeSync(fd);rmSync(path,{force:true});}
  });
}

/** Use bounded user-space reads, including in environments that restrict sendfile. */
export function objectBody(path: string, count?: (bytes: number) => void): ReadableStream<Uint8Array> {
  const stream = createReadStream(path, {highWaterMark: 64*1024});
  const chunks = stream[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else {
        count?.(next.value.length);
        controller.enqueue(next.value);
      }
    },
    cancel() { stream.destroy(); },
  });
}
