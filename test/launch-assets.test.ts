import {expect, test} from 'bun:test';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const project = resolve(import.meta.dir, '..');
const read = (file: string) => readFileSync(resolve(project, file), 'utf8');
const featured = ['demo-hero-relay', 'demo-hot-sync', 'demo-mentor-capsule'];
const diagrams = ['capsule-hero-concept', 'skill-vs-capsule', 'architecture-overview', 'benchmark-highlights'];

function localLinks(source: string) {
  const markdown = [...source.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(match => match[1]);
  const html = [...source.matchAll(/\b(?:href|src|srcset)="([^"]+)"/g)].map(match => match[1]);
  return [...markdown, ...html].filter(link => !link.startsWith('#') && !/^[a-z]+:/i.test(link));
}

test('the two README entries and the offline site resolve their local launch assets and documents', () => {
  for (const page of ['README.md', 'README.zh-CN.md', 'docs/index.html']) {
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
      const otherLanguage = page === 'README.md' ? 'README.zh-CN.md' : 'README.md';
      expect(links.map(link => resolve(project, link.split('#')[0]))).toContain(resolve(project, otherLanguage));
      for (const [image] of source.matchAll(/<img\b[^>]*>/gi)) {
        expect(image, page + ' image needs alternative text').toMatch(/\salt\s*=\s*(["'])\s*[^\s"'][^>]*?\1/i);
      }
      expect(source).not.toContain('docs/design-lab/');
    } else {
      const scripts = [...source.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/gi)].map(match => match[0]);
      expect(scripts).toEqual(['<script src="assets/copy-install.js" defer></script>']);
      const card = readFileSync(resolve(project, 'docs/assets/social-preview.png'));
      expect([card.readUInt32BE(16), card.readUInt32BE(20)]).toEqual([1280, 640]);
    }
  }
});

test('all terminal recordings and vector diagrams ship as portable dual-theme SVGs without raster or script embeds', () => {
  for (const name of featured.flatMap(stem => [stem, stem + '-compact'])) {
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

test('Capsule launch recordings verify zero-token execution', () => {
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
