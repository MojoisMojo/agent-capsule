import {expect, test} from 'bun:test';
import {existsSync, readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const project = resolve(import.meta.dir, '..');
const read = (file: string) => readFileSync(resolve(project, file), 'utf8');
const recordings = ['demo-hero-relay', 'demo-cross-device-sync', 'demo-mentor-distill'];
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
      for (const name of [...recordings, ...diagrams]) expect(source).toContain(name + '.svg');
    } else {
      expect(source).not.toMatch(/<script\b|(?:src|href)="(?:https?:)?\/\//i);
    }
  }
});

test('all three terminal recordings ship as portable dual-theme vector animations under 300 kB', () => {
  for (const name of recordings.flatMap(stem => [stem, stem + '-compact'])) {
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
