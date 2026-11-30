import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

// Decode through Bun's cross-platform WebP codec. PNG filters use zero for
// neighbours outside the image, so the first RGBA pixel is identical for
// all five filters. A WebP alpha flag alone would also accept opaque white.
async function topLeftAlpha(path: string): Promise<number> {
  const png = await new Bun.Image(path).png({ palette: false, compressionLevel: 0 }).buffer();
  expect(png[24]).toBe(8); // bits per channel
  expect(png[25]).toBe(6); // truecolour with alpha
  const imageData: Buffer[] = [];
  for (let offset = 8; offset < png.length;) {
    const length = png.readUInt32BE(offset);
    if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT') {
      imageData.push(png.subarray(offset + 8, offset + 8 + length));
    }
    offset += 12 + length;
  }
  return inflateSync(Buffer.concat(imageData))[4]; // filter byte followed by RGBA
}

for (const lang of ['en', 'zh']) {
  const illustrations = ['hero-v3', 'scene-1-mobility', 'scene-2-escape', 'scene-3-mentor'];
  const guides = ['usage-dsh-grab', 'usage-dsh-share', 'usage-codex'];
  for (const scene of [...illustrations, ...guides]) {
    test(`README artwork ${lang}/${scene} has a transparent outer corner`, async () => {
      const path = join(import.meta.dir, '../docs/assets/readme', lang, scene + '.webp');
      expect(await topLeftAlpha(path)).toBe(0);
    });
  }
}
