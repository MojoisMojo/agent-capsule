import * as zlib from 'node:zlib';
import { Duplex } from 'node:stream';
import { Decompress } from 'fzstd';

// Some Node releases stop after the first frame of an appended DSH log.
// Use the same decoder for discovery and capture so both see every turn.
function readsConcatenatedFrames() {
  if (typeof zlib.createZstdDecompress !== 'function') return false;
  const frame = zlib.zstdCompressSync(Buffer.from('a'));
  return zlib.zstdDecompressSync(Buffer.concat([frame,frame])).toString() === 'aa';
}
export const zstdBackend = readsConcatenatedFrames() ? 'node:zlib' : 'fzstd';

export function createZstdDecompress(): Duplex {
  if (zstdBackend === 'node:zlib') return zlib.createZstdDecompress();
  // A tiny run-length encoded block can expand to 128 KiB. Limit the amount
  // handed to the synchronous decoder before yielding to downstream backpressure.
  return Duplex.from(async function* (input: AsyncIterable<Uint8Array>) {
    const ready: Uint8Array[] = [];
    const decoder = new Decompress(chunk => { if (chunk.length) ready.push(chunk); });
    for await (const chunk of input) {
      for (let offset = 0; offset < chunk.length; offset += 256) {
        decoder.push(chunk.subarray(offset, offset + 256));
        yield* ready;
        ready.length = 0;
      }
    }
    decoder.push(new Uint8Array(), true);
    yield* ready;
  });
}
