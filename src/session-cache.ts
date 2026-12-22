// The ref remains authoritative. This local hint binds its session planes to
// the exact native input and decoder, and never adds an edge to the image graph.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import {readReceipt,writeReceipt} from './observation-file.ts';
import { fileURLToPath } from 'node:url';
import type { SaveOptions } from './image.ts';
import { fileBuffers, type SourceStamp } from './session-io.ts';
import type { Store } from './store.ts';
import type { Image } from './types.ts';

export interface SessionPlane {
  harness: Image['harness'];
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  notes: string[];
  workspaceReferences?:{turn:number;path:string}[];
  leafId?: string;
  view: Image['view'];
  native: string[];
  artifacts?: string;
  artifactExclusions?:string[];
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
    'session-cache.ts','harnesses/catalog.ts','harnesses/registry.ts','harnesses/'+harness+'/adapter.ts','harnesses/worker-spool.ts','harness-compatibility.ts','image.ts','adapter.ts','restore-history.ts','pi-linear-spool.ts','pi-view.ts','paths.ts','pem-markers.ts','stream-sanitizer.ts','codex-rollout.ts','desktop-text.ts','worktree-roots.ts','tool-provenance.ts','tool-dialects-catalog.ts',
  ].map(name=>join(dirname(here),name));
  if (harness==='claude' && !here.endsWith('.js')) files.push(...['claude-checkpoint.ts','claude-transcript.ts'].map(name=>join(dirname(here),name)));
  if (harness==='codex' && !here.endsWith('.js')) files.push(...['codex-lineage.ts','codex-io.ts','zstd-frames.ts'].map(name=>join(dirname(here),name)));
  if (harness === 'pi' || harness === 'dsh') {
    files.push(fileURLToPath(new URL('capture-worker.js',dist)),fileURLToPath(new URL('projection-'+harness+'.js',dist)));
  }
  const result = hash(JSON.stringify(files.map(file=>[basename(file),hash(readFileSync(file))])));
  fingerprints.set(harness,result);
  return result;
}

export class SessionCheckpoint {
  readonly file: string;
  private readonly key: string;
  private readonly source: string;
  constructor(private store: Store, options: SaveOptions, private stamp: SourceStamp) {
    this.source = options.session;
    this.file = join(store.root,'.session-checkpoints',hash(options.ref!) + '.json');
    this.key = hash(JSON.stringify([readerFingerprint(options.harness),process.versions.bun ?? process.versions.node,
      resolve(options.session),resolve(options.workspace),options.harness,options.leaf ?? null,
      options.workspaceAlias ?? null,homedir(),process.env.CODEX_HOME ?? null]));
  }

  // Short logs can be verified by content even when their file timestamps
  // share the previous capture's tick. Long logs keep the full projection fallback.
  racyDigest(observedMs: number): string | undefined {
    const floor = BigInt(observedMs - 1000) * 1_000_000n;
    if (BigInt(this.stamp.mtimeNs) < floor && BigInt(this.stamp.ctimeNs) < floor) return;
    const limit = 4 * 1024 ** 2;
    if (BigInt(this.stamp.size) > BigInt(limit)) return;
    const digest = createHash('sha256');
    let read = 0;
    for (const block of fileBuffers(this.source)) {
      read += block.length;
      if (read > limit) throw new Error('Session changed during capture');
      digest.update(block);
    }
    if (BigInt(read) !== BigInt(this.stamp.size)) throw new Error('Session changed during capture');
    return digest.digest('hex');
  }

  read(expected: string | null | undefined): SessionPlane | undefined {
    if (!expected) return;
    let row;
    try {
      row = readReceipt(this.file);
    } catch { return; }
    if (!row || row.key !== this.key || row.image !== expected || JSON.stringify(row.stamp) !== JSON.stringify(this.stamp)
      || !Number.isSafeInteger(row.redactions) || row.redactions < 0 || !Number.isSafeInteger(row.observedMs)
      || row.observedMs > Date.now() || row.digest !== hash(JSON.stringify([row.key,row.image,row.stamp,row.redactions,row.observedMs,...(row.contentDigest ? [row.contentDigest] : [])]))) return;
    const floor = BigInt(row.observedMs - 1000)*1_000_000n;
    if (BigInt(this.stamp.mtimeNs) >= floor || BigInt(this.stamp.ctimeNs) >= floor) {
      if (typeof row.contentDigest !== 'string' || this.racyDigest(row.observedMs) !== row.contentDigest) return;
    }
    const {harness,harnessVersion,nativeExtensions,native,view,notes,leafId,artifacts} = this.store.image(expected);
    return {harness,harnessVersion,nativeExtensions,native,view,notes,leafId,artifacts,redactions:row.redactions};
  }

  remember(image: string, redactions: number, observedMs: number, contentDigest?: string): void {
    const key = this.key, stamp = this.stamp;
    const digest = hash(JSON.stringify([key,image,stamp,redactions,observedMs,...(contentDigest ? [contentDigest] : [])]));
    writeReceipt(this.file,{key,image,stamp,redactions,observedMs,contentDigest,digest});
  }
}
