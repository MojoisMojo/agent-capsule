import {displayText,table,theme,type Display} from './cli-ui.ts';
import {byteSize} from './cli-progress.ts';
import {readdirSync, statSync} from 'node:fs';
import {basename, join} from 'node:path';
import type {Store} from './store.ts';
import {collectionSummary} from './types.ts';
import {harnessCatalog} from './harnesses/catalog.ts';
import {ageText} from './cli-sessions.ts';

export interface StoredImage {
  name: string;
  image: string;
  updatedAtMs: number;
  size: number;
  harness?: string;
  project?: string;
  sessionCount?:number;
  harnesses?:Record<string,number>;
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
      const metadata=store.collection(image)??store.image(image);
      rows.push({name,image,updatedAtMs:object.mtimeMs,size:object.size,project:basename(metadata.cwd),
        ...(metadata.kind==='collection'?collectionSummary(metadata):{harness:metadata.harness})});
    } catch {
      // A stale, malformed or concurrently rewritten ref is not a listable image.
    }
  }
  return rows.sort((a, b) => b.updatedAtMs - a.updatedAtMs || a.name.localeCompare(b.name));
}

export function harnessSummary(counts:Record<string,number>){
  return Object.entries(counts).map(([name,count])=>name+' × '+count).join(', ');
}

export function imagesText(rows:StoredImage[],view:Display={}):string {
  if(!rows.length)return 'No saved session images. Use "cap save" or "cap import".';
  const t=theme(view.color);
  return table([
    {label:'NAME',min:8,max:32,style:t.heading},
    {label:'IMAGE',style:t.dim},
    {label:'UPDATED',style:t.dim},
    {label:'SIZE',right:true},
    {label:'HARNESS'},
  ],rows.map(row=>{
    const client=row.harnesses?row.sessionCount+' sessions · '+harnessSummary(row.harnesses):row.harness?(harnessCatalog[row.harness as keyof typeof harnessCatalog]?.displayName??row.harness):'—';
    return [displayText(row.name),row.image.slice(0,6),ageText(row.updatedAtMs),byteSize(row.size),displayText(client)];
  }),view).join('\n');
}
