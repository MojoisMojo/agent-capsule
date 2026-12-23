import { createHash } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync, statSync, writeSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import type {Store} from './store.ts';
import {progressTick} from './progress.ts';

// Native v1 objects end at record boundaries, even for large individual rows.
export function storeSessionRows(store:Store,rows:Iterable<unknown>,observe?:(line:string)=>void){
  const native:string[]=[];
  let segment='',bytes=0;
  for(const row of rows){
    const line=JSON.stringify(row)+'\n',size=Buffer.byteLength(line);
    observe?.(line);
    if(segment && bytes+size>1024*1024){native.push(store.put(Buffer.from(segment)));segment='';bytes=0;}
    segment+=line;bytes+=size;
  }
  if(segment)native.push(store.put(Buffer.from(segment)));
  return native;
}

export const MAX_SESSION_RECORD_BYTES = 64 * 1024 * 1024;
export interface SourceStamp {
  dev: string;
  ino: string;
  size: string;
  mtimeNs: string;
  ctimeNs: string;
}

export function stamp(path: string): SourceStamp {
  const state = statSync(path, { bigint: true });
  return {
    dev: String(state.dev),
    ino: String(state.ino),
    size: String(state.size),
    mtimeNs: String(state.mtimeNs),
    ctimeNs: String(state.ctimeNs),
  };
}

export class SessionChangedError extends Error {
  constructor(){super('Session changed during capture, retry after flush');}
}

export function assertStamp(path: string, expected: SourceStamp): void {
  if (JSON.stringify(stamp(path)) !== JSON.stringify(expected))
    throw new SessionChangedError();
}

export function* fileBuffers(path: string): Generator<Buffer> {
  const fd = openSync(path, 'r');
  try {
    const before = fstatSync(fd, { bigint: true });
    const bytes = Buffer.allocUnsafe(64 * 1024);
    let length: number;
    while ((length = readSync(fd, bytes, 0, bytes.length, null)) > 0) {
      progressTick();
      yield bytes.subarray(0,length);
    }
    const after = fstatSync(fd, { bigint: true });
    const current = statSync(path, { bigint: true });
    if (
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.mtimeNs !== after.mtimeNs ||
      before.ctimeNs !== after.ctimeNs ||
      before.dev !== current.dev ||
      before.ino !== current.ino ||
      before.size !== current.size ||
      before.mtimeNs !== current.mtimeNs ||
      before.ctimeNs !== current.ctimeNs
    ) {
      throw new SessionChangedError();
    }
  } finally {
    closeSync(fd);
  }
}

export function prefixDigest(path:string,bytes:number){
  if(!Number.isSafeInteger(bytes)||bytes<=0)throw new SessionChangedError();
  const hash=createHash('sha256');
  for(const chunk of fileBuffers(path)){
    hash.update(chunk.subarray(0,bytes));
    bytes-=chunk.length;
    if(bytes<=0)return hash.digest('hex');
  }
  throw new SessionChangedError();
}

export function* jsonLines(chunks: Iterable<Uint8Array>, maxRecordBytes = MAX_SESSION_RECORD_BYTES): Generator<any> {
  const decoder = new StringDecoder('utf8');
  let parts: string[] = [];
  let bytes = 0;
  const append = (text: string): void => {
    bytes += Buffer.byteLength(text);
    if (bytes > maxRecordBytes) throw new Error('Session record exceeds 64 MiB streaming record bound');
    parts.push(text);
  };
  for (const chunk of chunks) {
    const text = decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
    let offset = 0;
    let newline: number;
    while ((newline = text.indexOf('\n', offset)) >= 0) {
      append(text.slice(offset, newline));
      const line = parts.join('');
      parts = [];
      // The line has already passed its bound and is consumed before reading
      // another file buffer. No growing-history concatenation is retained.
      offset = newline + 1;
      bytes = 0;
      if (line.trim()) yield JSON.parse(line);
    }
    if (offset < text.length) append(text.slice(offset));
  }
  append(decoder.end());
  if (parts.join('').trim()) throw new Error('Session has an incomplete trailing record, flush before capture');
}

// Physical offsets include whitespace and multibyte UTF-8. Use these only on
// uncompressed bytes, never on reserialized rows or compressed frame offsets.
export function* positionedRows(source:Iterable<Uint8Array>){
  let end=0;
  function* chunks(){
    for(const bytes of source)for(let start=0;start<bytes.length;){
      const newline=bytes.indexOf(10,start),stop=newline<0?bytes.length:newline+1;
      end+=stop-start;yield bytes.subarray(start,stop);start=stop;
    }
  }
  for(const row of jsonLines(chunks()))yield {row,end};
}

export function boundedJson(value: unknown, subject: string): string {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error(`${subject} must be JSON`);
  if (Buffer.byteLength(text) > MAX_SESSION_RECORD_BYTES)
    throw new Error(`${subject} exceeds 64 MiB streaming value bound`);
  return text;
}

export function rowsFromFile(path: string): Generator<any> {
  return jsonLines(fileBuffers(path));
}

export function writeAll(fd: number, bytes: string | Uint8Array): void {
  const value = typeof bytes === 'string' ? Buffer.from(bytes) : bytes;
  let offset = 0;
  while (offset < value.length) offset += writeSync(fd, value, offset, value.length - offset);
}

export function writeJsonRows(path: string, rows: Iterable<unknown>): void {
  const fd = openSync(path, 'wx', 0o600);
  try {
    for (const row of rows) writeAll(fd, JSON.stringify(row) + '\n');
  } finally {
    closeSync(fd);
  }
}

export function* stringRows(value: string): Generator<any> {
  let offset = 0;
  while (offset < value.length) {
    const newline = value.indexOf('\n', offset);
    const end = newline < 0 ? value.length : newline;
    const line = value.slice(offset, end);
    if (line.trim()) yield JSON.parse(line);
    offset = end + 1;
  }
}

export function* verifiedObjectBuffers(path: string, id: string): Generator<Buffer> {
  const hash = createHash('sha256');
  for (const bytes of fileBuffers(path)) {
    hash.update(bytes);
    yield bytes;
  }
  if (hash.digest('hex') !== id) throw new Error(`Corrupt object ${id}`);
}

export function* reverseNativeRows(path: string, tolerant = false): Generator<{row:any;end:number}> {
  const fd = openSync(path, 'r');
  try {
    let position = fstatSync(fd).size;
    const size = position;
    let nextEnd = size;
    let parts: Buffer[] = [];
    let length = 0;
    while (position > 0) {
      const amount = Math.min(64 * 1024, position);
      const bytes = Buffer.allocUnsafe(amount);
      const end = position;
      position -= amount;
      if (readSync(fd, bytes, 0, amount, position) !== amount) throw new Error('Session changed during discovery');
      if (!tolerant && end === size && bytes[amount - 1] !== 10) throw new Error('Incomplete Pi session record');
      for (let right = amount; right > 0;) {
        const newline = bytes.lastIndexOf(10, right - 1);
        const part = bytes.subarray(newline + 1, right);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES) throw new Error('Session record exceeds bound');
        if (part.length) parts.push(part);
        if (newline < 0) break;
        const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts.reverse(), length).toString('utf8');
        parts = []; length = 0; right = newline;
        const rowEnd=nextEnd;
        nextEnd=position+newline+1;
        if (line.trim()) {
          let row;
          try { row = JSON.parse(line); } catch (error) { if (!tolerant) throw error; continue; }
          yield {row,end:rowEnd};
        }
      }
    }
    // Pi's remaining first line is its already admitted header. The title index
    // also has a useful first row and may have a partially written final row.
    if (tolerant && length) {
      const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts.reverse(), length).toString('utf8');
      try { yield {row:JSON.parse(line),end:nextEnd}; } catch {}
    }
  } finally { closeSync(fd); }
}
