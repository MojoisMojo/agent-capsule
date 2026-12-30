/** Deterministic Gear chunker. The table is generated from a fixed integer seed. */
export const CDC_MIN_BYTES = 256 * 1024;
export const CDC_TARGET_BYTES = 1024 * 1024;
export const CDC_MAX_BYTES = 4 * 1024 * 1024;
const gear = new Uint32Array(256);
let seed = 0x9e3779b9;
for (let index = 0; index < gear.length; index++) {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  gear[index] = seed >>> 0;
}

/** Yield borrowed chunks that must be consumed before advancing the iterator. */
export function* contentDefinedChunks(source: Iterable<Uint8Array>): Generator<Buffer> {
  const chunk = Buffer.allocUnsafe(CDC_MAX_BYTES);
  let length = 0;
  let hash = 0;
  for (const input of source) {
    let begin = 0;
    for (let index = 0; index < input.length; index++) {
      hash = ((hash << 1) + gear[input[index]]) >>> 0;
      length++;
      if (length < CDC_MIN_BYTES) continue;
      const mask = length < CDC_TARGET_BYTES ? 0x1fffff : 0x7ffff;
      if ((hash & mask) !== 0 && length < CDC_MAX_BYTES) continue;
      const end = index + 1;
      chunk.set(input.subarray(begin, end), length - (end - begin));
      yield chunk.subarray(0, length);
      length = 0;
      hash = 0;
      begin = end;
    }
    if (begin < input.length) chunk.set(input.subarray(begin), length - (input.length - begin));
  }
  if (length) yield chunk.subarray(0, length);
}
