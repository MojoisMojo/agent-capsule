import {createHash, randomUUID} from 'node:crypto';
import {closeSync, lstatSync, mkdirSync, openSync, unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {readFileChunks} from './workspace/file-stream.ts';
import {writeAll} from './session-io.ts';
import {assertHash} from './object-format.ts';
import type {Store} from './store.ts';

const MAX_FRAME = 128 * 1024;
export type WriteBytes = (bytes: Buffer) => void | Promise<void>;
type Frame = Record<string, unknown>;

export function hashField(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected object id');
  assertHash(value);
  return value;
}

export function countField(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid frame length or count');
  return value;
}

/** Control frames are bounded; payloads are length-delimited streams and may contain any byte. */
export class FrameReader {
  receivedBytes = 0;
  private input: AsyncIterator<Uint8Array>;
  private pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);

  constructor(input: AsyncIterable<Uint8Array>) { this.input = input[Symbol.asyncIterator](); }

  private async available(): Promise<boolean> {
    while (!this.pending.length) {
      const next = await this.input.next();
      if (next.done) return false;
      this.receivedBytes += next.value.byteLength;
      this.pending = Buffer.from(next.value.buffer, next.value.byteOffset, next.value.byteLength);
    }
    return true;
  }

  async *body(length: number): AsyncGenerator<Buffer> {
    while (length > 0) {
      if (!await this.available()) throw new Error('Truncated binary stream');
      const take = Math.min(this.pending.length, length);
      const bytes = this.pending.subarray(0, take);
      this.pending = this.pending.subarray(take);
      length -= take;
      yield bytes;
    }
  }

  async small(length: number): Promise<Buffer> {
    if (length > MAX_FRAME) throw new Error('Control frame is too large');
    const bytes = Buffer.allocUnsafe(length);
    let offset = 0;
    for await (const part of this.body(length)) offset += part.copy(bytes, offset);
    return bytes;
  }

  async frame(expected?: string): Promise<Frame> {
    const size = (await this.small(4)).readUInt32BE();
    const bytes = await this.small(size);
    const value = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Invalid control frame');
    if (value.op === 'error') throw new Error(typeof value.message === 'string' ? value.message : 'Remote transfer failed');
    if (expected && value.op !== expected) throw new Error(`Expected ${expected} frame`);
    return value;
  }

  async end(): Promise<void> {
    if (await this.available()) throw new Error('Unexpected trailing bytes');
  }
}

export function frameBytes(value:Frame) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MAX_FRAME) throw new Error('Control frame is too large');
  const prefix = Buffer.allocUnsafe(4);
  prefix.writeUInt32BE(bytes.length);
  return Buffer.concat([prefix,bytes]);
}

export async function writeFrame(write: WriteBytes, value: Frame): Promise<void> {
  await write(frameBytes(value));
}

export async function writeObject(write: WriteBytes, store: Store, id: string): Promise<number> {
  const path = store.verifiedPath(id);
  const size = countField(lstatSync(path).size);
  await writeFrame(write, {op:'object', id, size});
  const digest = createHash('sha256');
  let total = 0;
  for (const part of readFileChunks(path)) {
    digest.update(part);
    total += part.length;
    if (total > size) throw new Error('Object changed during transfer');
    await write(part);
  }
  if (total !== size || digest.digest('hex') !== id) throw new Error('Object changed during transfer');
  return total;
}

export async function readObject(reader: FrameReader, stage: Store, id: string, size: number, alreadyPresent = false) {
  const directory = join(stage.root, 'tmp');
  mkdirSync(directory, {recursive:true, mode:0o700});
  const path = join(directory, `wire-${randomUUID()}.tmp`);
  const fd = alreadyPresent ? undefined : openSync(path, 'wx', 0o600);
  try {
    const digest = createHash('sha256');
    for await (const part of reader.body(size)) {
      digest.update(part);
      if (fd !== undefined) writeAll(fd, part);
    }
    if (digest.digest('hex') !== id) throw new Error(`Object hash mismatch: ${id}`);
    if (fd !== undefined) stage.putFile(path, id);
  } finally {
    if (fd !== undefined) { closeSync(fd); unlinkSync(path); }
  }
}
