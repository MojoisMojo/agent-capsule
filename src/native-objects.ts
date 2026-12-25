import {closeSync, mkdtempSync, openSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {verifiedObjectBuffers, writeAll} from './session-io.ts';
import type {Store} from './store.ts';
import type {Image, Json} from './types.ts';

const target = 1024 * 1024;

// Order and repeated IDs are significant. Legacy v1 objects can split a
// record (even a UTF-8 code point), so decode only after joining the streams.
export function* nativeBytes(store: Pick<Store, 'objectPath'>, image: Pick<Image, 'native'>): Generator<Buffer> {
  for (const id of image.native) yield* verifiedObjectBuffers(store.objectPath(id), id);
}

// Capture and rewriting have different v1 boundaries. Changing either
// changes the object IDs in the manifest, even with identical JSONL bytes.
export function storeCapturedRows(store: Pick<Store, 'put' | 'putFile'>, rows: Iterable<Json>): string[] {
  const native: string[] = [];
  let segment: Buffer | undefined;
  let records = 0;
  let bytes = 0;
  const flush = () => {
    if (segment && bytes) native.push(store.put(segment.subarray(0,bytes)));
    records = 0;
    bytes = 0;
  };
  for (const row of rows) {
    const line = JSON.stringify(row) + '\n';
    const length = Buffer.byteLength(line);
    if (records >= 64 || bytes + length > target) flush();
    if (length > target) {
      native.push(putLargeRecord(store, line));
    } else {
      segment ??= Buffer.allocUnsafe(target);
      bytes += segment.write(line,bytes,length,'utf8');
      records++;
    }
  }
  flush();
  return native;
}

// Avoid a second record-sized buffer while keeping UTF-16 pairs together.
function putLargeRecord(store: Pick<Store, 'putFile'>, line: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'agent-go-segments-'));
  try {
    const path = join(directory,'segment.jsonl');
    const fd = openSync(path,'wx',0o600);
    try {
      for (let start=0; start<line.length;) {
        let end=Math.min(start+32*1024,line.length);
        const last=line.charCodeAt(end-1);
        if (end<line.length && last>=0xd800 && last<=0xdbff) end--;
        writeAll(fd,line.slice(start,end));
        start=end;
      }
    } finally { closeSync(fd); }
    return store.putFile(path);
  } finally { rmSync(directory,{recursive:true,force:true}); }
}

// Rewriting a session uses a byte limit only. Codex lineage also needs
// the exact serialized bytes for its per-file digest.
export function storeSessionRows(store: Pick<Store, 'put'>, rows: Iterable<unknown>, observe?: (line: string) => void): string[] {
  const native: string[] = [];
  let segment = '', bytes = 0;
  for (const row of rows) {
    const line = JSON.stringify(row) + '\n';
    const size = Buffer.byteLength(line);
    observe?.(line);
    if (segment && bytes + size > target) {
      native.push(store.put(Buffer.from(segment)));
      segment = '';
      bytes = 0;
    }
    segment += line;
    bytes += size;
  }
  if (segment) native.push(store.put(Buffer.from(segment)));
  return native;
}
