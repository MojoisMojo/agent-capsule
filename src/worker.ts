import {trimTurnSnapshot} from './harnesses/turn-boundary.ts';
// Runs in the selected harness's module-resolution environment. Only a small
// descriptor crosses stdout; native and projected records are spooled to disk.
import { closeSync, createReadStream, createWriteStream, openSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {completeFrames} from './zstd-frames.ts';
import { createZstdDecompress } from './platform/compression/zstd.ts';
import { assertStamp, fileBuffers, MAX_SESSION_RECORD_BYTES, stamp, writeAll } from './session-io.ts';
import { projectSession } from './session-projector.ts';
import type { Harness } from './types.ts';
import type { CaptureSpool } from './sessions/spool.ts';

const [runtime, harness, path, directory, leafId] = process.argv.slice(2);
globalThis.fetch = Object.assign(
  () => {
    throw new Error('Network access is disabled during capture');
  },
  { preconnect: () => {} },
);
if (harness !== 'pi' && harness !== 'dsh') throw new Error('Unknown harness');
const before = stamp(path);
const nativePath = join(directory, 'native.jsonl');
if (path.endsWith('.zstd')) {
  if (!completeFrames(path)) throw new Error('incomplete compressed frame');
  await pipeline(
    createReadStream(path),
    createZstdDecompress(),
    createWriteStream(nativePath, { flags: 'wx', mode: 0o600 }),
  );
} else {
  const output = openSync(nativePath, 'wx', 0o600);
  try {
    for (const bytes of fileBuffers(path)) writeAll(output, bytes);
  } finally {
    closeSync(output);
  }
}
assertStamp(path, before);
const spool: CaptureSpool = {
  version: 1,
  harness: harness as Harness,
  harnessVersion: '',
  directory,
  nativePath,
  messagesPath: join(directory, 'messages.jsonl'),
  headerPath: join(directory, 'header.json'),
  modelPath: join(directory, 'model.json'),
  sourceStamp: before,
  notes: [],
  ...(leafId ? { leafId } : {}),
  memory: {
    payload: 'bounded-records',
    recordLimitBytes: MAX_SESSION_RECORD_BYTES,
    index: 'disk-backed',
    metadata: 'surface positions, validator coordinates and v1 object identifiers',
  },
};
const unanswered=trimTurnSnapshot(spool);
await projectSession(spool, runtime, unanswered);
assertStamp(path, before);
process.stdout.write(JSON.stringify(spool));
