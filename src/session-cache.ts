// The ref remains authoritative. This local hint binds its session planes to
// the exact native input and decoder, and never adds an edge to the image graph.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SaveOptions } from './image.ts';
import type { SourceStamp } from './session-io.ts';
import type { Store } from './store.ts';
import type { Image } from './types.ts';

export interface SessionPlane {
  harness: Image['harness'];
  harnessVersion: string;
  notes: string[];
  leafId?: string;
  view: Image['view'];
  native: string[];
  redactions: number;
}

const hash = (value:string | Buffer) => createHash('sha256').update(value).digest('hex');
const fingerprints = new Map<string,string>();

function readerFingerprint(harness: string): string {
  const known = fingerprints.get(harness);
  if (known) return known;
  const here = fileURLToPath(import.meta.url);
  const dist = new URL('../lib/', import.meta.url);
  // A packaged CLI contains all importer and redaction code. Direct library
  // calls run the TS entry instead, so include that implementation explicitly.
  const files = here.endsWith('.js') ? [here] : [
    'session-cache.ts','image.ts','adapter.ts','paths.ts','codex-rollout.ts','tool-provenance.ts','tool-dialects-catalog.ts',
  ].map(name=>join(dirname(here),name));
  if (harness !== 'codex') {
    files.push(fileURLToPath(new URL('capture-worker.js',dist)),fileURLToPath(new URL('projection-'+harness+'.js',dist)));
  }
  const result = hash(JSON.stringify(files.map(file=>[basename(file),hash(readFileSync(file))])));
  fingerprints.set(harness,result);
  return result;
}

export class SessionCheckpoint {
  readonly file: string;
  private readonly key: string;
  constructor(private store: Store, options: SaveOptions, private stamp: SourceStamp) {
    this.file = join(store.root,'.session-checkpoints',hash(options.ref!) + '.json');
    this.key = hash(JSON.stringify([readerFingerprint(options.harness),process.versions.bun ?? process.versions.node,
      resolve(options.session),resolve(options.workspace),options.harness,options.leaf ?? null,
      options.workspaceAlias ?? null,homedir(),process.env.CODEX_HOME ?? null]));
  }

  read(expected: string | null | undefined): SessionPlane | undefined {
    if (!expected || !existsSync(this.file)) return;
    let row;
    try {
      if (statSync(this.file).size > 4096) return;
      row = JSON.parse(readFileSync(this.file,'utf8'));
    } catch { return; }
    if (!row || row.key !== this.key || row.image !== expected || JSON.stringify(row.stamp) !== JSON.stringify(this.stamp)
      || !Number.isSafeInteger(row.redactions) || row.redactions < 0 || !Number.isSafeInteger(row.observedMs)
      || row.observedMs > Date.now() || row.digest !== hash(JSON.stringify([row.key,row.image,row.stamp,row.redactions,row.observedMs]))) return;
    const floor = BigInt(row.observedMs - 1000)*1_000_000n;
    if (BigInt(this.stamp.mtimeNs) >= floor || BigInt(this.stamp.ctimeNs) >= floor) return;
    const {harness,harnessVersion,native,view,notes,leafId} = this.store.image(expected);
    return {harness,harnessVersion,native,view,notes,leafId,redactions:row.redactions};
  }

  remember(image: string, redactions: number, observedMs: number): void {
    const key = this.key, stamp = this.stamp;
    const digest = hash(JSON.stringify([key,image,stamp,redactions,observedMs]));
    const temp = this.file + '.' + randomUUID() + '.tmp';
    try {
      mkdirSync(dirname(this.file),{recursive:true,mode:0o700});
      writeFileSync(temp,JSON.stringify({key,image,stamp,redactions,observedMs,digest}),{flag:'wx',mode:0o600});
      renameSync(temp,this.file);
    } finally { rmSync(temp,{force:true}); }
  }
}
