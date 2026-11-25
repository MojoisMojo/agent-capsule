import * as zlib from 'node:zlib';
import { Duplex } from 'node:stream';
import { Decompress } from 'fzstd';

export const zstdBackend = typeof zlib.createZstdDecompress === 'function' ? 'node:zlib' : 'fzstd';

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
