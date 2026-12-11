import {readdirSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import type {Store} from './store.ts';
import {harnessCatalog} from './harnesses/catalog.ts';
import {ageText} from './cli-sessions.ts';

export interface StoredImage {
  name: string;
  image: string;
  updatedAtMs: number;
  size: number;
  harness?: string;
  project?: string;
}

export function listStoredImages(store: Store): StoredImage[] {
  let names: string[];
  try { names = readdirSync(join(store.root, 'refs')); }
  catch { return []; }
  const rows: StoredImage[] = [];
  for (const name of names) {
    if (name.endsWith('.lock') || name.includes('.tmp')) continue;
    try {
      const image = store.resolve(name);
      const object = statSync(store.objectPath(image));
      const metadata = store.image(image);
      const project = basename(metadata.workspace || metadata.cwd);
      rows.push({name, image, updatedAtMs: object.mtimeMs, size: object.size, harness: metadata.harness, project});
    } catch {
      // A stale, malformed or concurrently rewritten ref is not a listable image.
    }
  }
  return rows.sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.name.localeCompare(b.name));
}

function bytes(value: number): string {
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB';
  if (value < 1024 * 1024 * 1024) return (value / (1024 * 1024)).toFixed(1) + ' MB';
  return (value / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
}

export function imagesText(rows: StoredImage[]): string {
  if (!rows.length) return 'No saved session images. Use "cap save" or "cap import".';
  const nameWidth = Math.min(32, Math.max(8, ...rows.map(row => row.name.length)));
  const lines = [
    'NAME'.padEnd(nameWidth) + '  IMAGE     UPDATED   SIZE      CLIENT',
  ];
  for (const row of rows) {
    const client = row.harness ? (harnessCatalog[row.harness as keyof typeof harnessCatalog]?.displayName ?? row.harness) : '—';
    lines.push([
      row.name.slice(0, nameWidth).padEnd(nameWidth),
      row.image.slice(0, 6).padEnd(8),
      ageText(row.updatedAtMs).padEnd(8),
      bytes(row.size).padEnd(8),
      client,
    ].join('  '));
  }
  return lines.join('\n');
}
