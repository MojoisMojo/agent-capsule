import {expect, test} from 'bun:test';
import {historicalDigests} from '../benchmark/capabilities/historical-digests.ts';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const project = resolve(import.meta.dir, '..');
const read = (file: string) => readFileSync(resolve(project, file), 'utf8');
const recordings = ['demo-hero-relay', 'demo-cross-device-sync', 'demo-mentor-distill'];
const featured = ['demo-quota-failover','demo-warm-push','demo-mentor-distill'];
const diagrams = ['architecture-overview', 'benchmark-highlights'];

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
      expect(source.split('\n')[0]).toBe('[English](README.md) | [简体中文](README.zh-CN.md)');
      expect(source).not.toMatch(/docs\/archive\/|(?:src="|\]\()[^"\n)]*\.(?:webp|jpe?g|png)/i);
      for (const name of [...featured, ...diagrams]) expect(source).toContain(name + '.svg');
    } else {
      const localScript = '<script src="starters.js" defer></script>';
      if(page==='docs/product/index.html') expect(source).toContain(localScript);
      expect(page==='docs/product/index.html'?source.replace(localScript,''):source).not.toMatch(/<script\b|(?:src|href)="(?:https?:)?\/\//i);
    }
  }
});

test('all terminal recordings ship as portable dual-theme vector animations under 300 kB', () => {
  for (const name of [...new Set([...recordings,...featured])].flatMap(stem => [stem, stem + '-compact'])) {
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
});

test('the three recording receipts identify their capture sources and the exact byte counters', () => {
  const captures: {file: string; provenance: {sourceSha256: Record<string, string>}; receipts: any}[] =
    JSON.parse(read('docs/assets/demos/recordings.json'));
  expect(captures.map(item => item.file).sort()).toEqual(recordings.map(stem => stem + '.svg').sort());
  for (const {provenance} of captures) {
    expect(Object.keys(provenance.sourceSha256).length).toBeGreaterThan(0);
    const archived=historicalDigests(project,'10b523a1850c61a9e6b0ec4beb11c051402b63ab',Object.keys(provenance.sourceSha256));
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
});
