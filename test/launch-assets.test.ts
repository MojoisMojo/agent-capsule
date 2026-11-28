import {expect, test} from 'bun:test';
import {historicalDigests} from '../benchmark/capabilities/historical-digests.ts';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const project = resolve(import.meta.dir, '..');
const read = (file: string) => readFileSync(resolve(project, file), 'utf8');
const recordings = ['demo-hero-relay', 'demo-cross-device-sync', 'demo-mentor-distill'];
const legacySprint = ['demo-quota-failover', 'demo-warm-push'];
const featured = ['demo-hero-relay', 'demo-hot-sync', 'demo-mentor-capsule'];
const diagrams = ['capsule-hero-concept', 'skill-vs-capsule', 'architecture-overview', 'benchmark-highlights'];

function localLinks(source: string) {
  const markdown = [...source.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(match => match[1]);
  const html = [...source.matchAll(/\b(?:href|src|srcset)="([^"]+)"/g)].map(match => match[1]);
  return [...markdown, ...html].filter(link => !link.startsWith('#') && !/^[a-z]+:/i.test(link));
}

test('the two README entries and the offline site resolve their local launch assets and documents', () => {
  for (const page of ['README.md', 'README.zh-CN.md', 'docs/product/index.html', 'docs/product/reference.html', 'docs/index.html']) {
    const source = read(page);
    const links = localLinks(source);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      const [file, fragment] = link.split('#');
      const destination = resolve(project, dirname(page), decodeURIComponent(file));
      expect(existsSync(destination), page + ' ' + link).toBe(true);
      if (fragment && file.endsWith('.html')) {
        expect(readFileSync(destination, 'utf8'), page + ' ' + link).toContain('id="' + fragment + '"');
      }
    }
    if (page.startsWith('README')) {
      const lang=page==='README.md'?'en':'zh';
      const images=['hero-v3','scene-1-mobility','scene-2-escape','scene-3-mentor'];
      const cards=[...source.matchAll(/<div align="center">([\s\S]*?)<\/div>/g)].map(match=>match[1]);
      expect(cards).toHaveLength(images.length);
      const otherLanguage=page==='README.md'?'README.zh-CN.md':'README.md';
      expect(cards[0]).toContain(otherLanguage);
      expect(cards[0]).toContain('docs/assets/logo-mark.svg');
      for(const [index,stem] of images.entries()){
        const image=cards[index].match(new RegExp('<img\\b[^>]*src="docs/assets/readme/'+lang+'/'+stem+'\\.webp"[^>]*>'))?.[0];
        expect(image).toBeDefined();
        expect(image).toMatch(/width="920"/);
        expect(image).toMatch(/alt="[^"]+"/);
      }
      expect(source).not.toContain('docs/design-lab/');
    } else {
      const localScript = '<script src="starters.js" defer></script>';
      if (page === 'docs/product/index.html') expect(source).toContain(localScript);
      expect(page === 'docs/product/index.html' ? source.replace(localScript, '') : source).not.toMatch(/<script\b|(?:src|href)="(?:https?:)?\/\//i);
    }
  }
});

test('all terminal recordings and vector diagrams ship as portable dual-theme SVGs without raster or script embeds', () => {
  for (const name of [...new Set([...recordings, ...legacySprint, ...featured])].flatMap(stem => [stem, stem + '-compact'])) {
    const svg = read('docs/assets/demos/' + name + '.svg');
    expect(Buffer.byteLength(svg)).toBeLessThan(300_000);
    expect(svg).toMatch(/<svg\b/);
    expect(svg).toMatch(/@keyframes|<animate\b/);
    expect(svg).toContain('prefers-color-scheme');
    expect(svg).toContain('prefers-reduced-motion');
    expect(svg).not.toMatch(/<(?:image|foreignObject|script)\b|url\(\s*['"]?(?:https?:|data:)/i);
  }
  for (const name of diagrams) {
    const svg = read('docs/assets/diagrams/' + name + '.svg');
    expect(svg).toContain('prefers-color-scheme');
    expect(svg).not.toMatch(/<(?:image|foreignObject|script)\b/i);
  }
  const logo = read('docs/assets/logo-mark.svg');
  expect(logo).toContain('prefers-color-scheme');
  expect(logo).not.toMatch(/<(?:image|foreignObject|script)\b/i);
});

test('the recording receipts identify their capture sources and Capsule launch recordings verify zero-token execution', () => {
  const captures: {file: string; provenance: {sourceSha256: Record<string, string>}; receipts: any}[] =
    JSON.parse(read('docs/assets/demos/recordings.json'));
  expect(captures.map(item => item.file).sort()).toEqual(recordings.map(stem => stem + '.svg').sort());
  for (const {provenance} of captures) {
    expect(Object.keys(provenance.sourceSha256).length).toBeGreaterThan(0);
    const archived = historicalDigests(project, '10b523a1850c61a9e6b0ec4beb11c051402b63ab', Object.keys(provenance.sourceSha256));
    for (const [name, sha] of Object.entries(provenance.sourceSha256)) {
      expect(archived.get(name), name).toBe(sha);
    }
  }
  const receipt = (file: string) => captures.find(c => c.file === file + '.svg')!.receipts;
  expect(receipt('demo-hero-relay').migrationModelCalls).toEqual([0, 0]);
  expect(receipt('demo-mentor-distill').migrationModelCalls).toBe(0);
  const wire = receipt('demo-cross-device-sync').serverDelta;
  expect(wire.uploadedObjects).toBeGreaterThan(0);
  expect(wire.uploadedObjectBytes).toBeLessThan(2 ** 30);
  expect(wire.requestControlBytes).toBeGreaterThan(0);

  const capsuleCaptures: {file: string; receipts: any}[] = JSON.parse(read('docs/assets/demos/capsule-recordings.json'));
  expect(capsuleCaptures.map(item => item.file).sort()).toEqual(featured.map(stem => stem + '.svg').sort());
  const capReceipt = (file: string) => capsuleCaptures.find(c => c.file === file + '.svg')!.receipts;
  expect(capReceipt('demo-hero-relay').migrationModelCalls).toBe(0);
  expect(capReceipt('demo-mentor-capsule').migrationModelCalls).toBe(0);
  expect(capReceipt('demo-mentor-capsule').archiveMagic).toBe('CAPSULE1');
  expect(capReceipt('demo-hot-sync').unchanged.push.fields.transferredBytes).toBe(0);
  expect(capReceipt('demo-hot-sync').unchanged.combinedMs).toBeLessThan(500);
  expect(capReceipt('demo-hot-sync').delta.combinedMs).toBeLessThan(1000);
});
