import {closeSync, fstatSync, openSync, readSync} from 'node:fs';

// Some native decoders finish at the last complete frame and accept a torn next frame.
// Walk RFC 8878 frame and block headers independently, without reading compressed payloads.
export function completeFrames(path: string): boolean {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const header = Buffer.alloc(5);
    let at = 0;
    const read = (count: number): boolean => {
      if (at + count > size || readSync(fd, header, 0, count, at) !== count) return false;
      at += count;
      return true;
    };
    while (at < size) {
      if (!read(4)) return false;
      const magic = header.readUInt32LE();
      if (magic >= 0x184d2a50 && magic <= 0x184d2a5f) {
        if (!read(4)) return false;
        at += header.readUInt32LE();
        if (at > size) return false;
        continue;
      }
      if (magic !== 0xfd2fb528 || !read(1)) return false;
      const descriptor = header[0];
      if (descriptor & 0x08) return false;
      const single = (descriptor & 0x20) !== 0;
      const contentSize = [single ? 1 : 0, 2, 4, 8][descriptor >>> 6];
      at += (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + contentSize;
      let last: boolean;
      do {
        if (!read(3)) return false;
        const block = header.readUIntLE(0, 3);
        const type = (block >>> 1) & 3;
        const length = block >>> 3;
        if (type === 3 || length > 128 * 1024) return false;
        at += type === 1 ? 1 : length;
        last = (block & 1) !== 0;
      } while (!last);
      if (descriptor & 0x04) at += 4;
      if (at > size) return false;
    }
    return size > 0;
  } finally { closeSync(fd); }
}
