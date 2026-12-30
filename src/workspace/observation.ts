// A metadata-only witness for reusing an already sealed workspace and Git snapshot.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync, lstatSync, readdirSync, realpathSync, type BigIntStats } from 'node:fs';
import { endianness } from 'node:os';
import { join } from 'node:path';
import { ephemeralDirectories, type workspaceGit } from '../tree.ts';
import {WorkspaceFileStamps} from './delta.ts';
import { sameFileStat } from '../stat-cache.ts';

export interface WorkspaceObservation {
  digest: string;
  observedFiles: number;
  observedDirectories: number;
  logicalBytes: number;
  newestChangeMs: number;
  // Undefined when the bounded proof cannot cover the complete time window.
  recent?: string[];
  fileStamps?: WorkspaceFileStamps;
}

/**
 * Includes ignored descendants whose counts and logical sizes enter the recovery contract.
 * Works for an ordinary workspace and an in-tree Git directory. A caller separately binds the
 * Git selection, capture code/policy, snapshot mode and external resources before reusing a receipt.
 */
export function observeWorkspace(root: string, layout: ReturnType<typeof workspaceGit>, sinceMs?: number, stopAtEphemeral = false): WorkspaceObservation | undefined {
  const absolute = realpathSync(root);
  if (layout && (layout.root !== absolute || layout.directory !== join(absolute,'.git') || layout.common !== layout.directory))
    return;
  if (!layout && existsSync(join(absolute,'.git'))) return;
  if (process.platform === 'darwin') {
    const observer = fileURLToPath(new URL(import.meta.url.endsWith('.ts')?'../../lib/workspace-stat-darwin':'./workspace-stat-darwin',import.meta.url));
    if (existsSync(observer)) {
      const args = sinceMs === undefined ? [absolute] : [absolute,String(sinceMs)];
      if(stopAtEphemeral){if(sinceMs===undefined)args.push('');args.push(...ephemeralDirectories);}
      const run = spawnSync(observer,args,{encoding:'utf8',maxBuffer:64*1024,timeout:30_000});
      if (!run.error && run.status === 0) {
        const end = run.stdout.indexOf('\n')+1;
        const match = /^([0-9a-f]{64}) (\d+) (\d+) (\d+) (\d+)\n$/.exec(run.stdout.slice(0,end));
        if (match) {
          const [observedFiles,observedDirectories,logicalBytes,newestChangeMs] = match.slice(2).map(Number);
          if ([observedFiles,observedDirectories,logicalBytes,newestChangeMs].every(Number.isSafeInteger)) {
            const result = {digest:'darwin-fts-v1/'+match[1],observedFiles,observedDirectories,logicalBytes,newestChangeMs};
            const tail=run.stdout.slice(end);
            if (!tail) return result;
            const parts=tail.split('\0');
            if (sinceMs!==undefined && parts.shift()==='paths' && parts.pop()==='' && parts.length<=32 &&
              parts.every(path=>path===absolute || path.startsWith(absolute+'/'))) return {...result,recent:parts};
            return;
          }
        }
      }
      // Unsupported entries or a concurrent directory change require a full capture.
      if (run.status === 4 || run.status === 5 || run.status === 6) return;
    }
  }
  return walkWorkspace(absolute,sinceMs,stopAtEphemeral);
}

function walkWorkspace(absolute: string, sinceMs:number|undefined, stopAtEphemeral:boolean): WorkspaceObservation | undefined {
  const cutoff = sinceMs === undefined ? undefined : BigInt(sinceMs) * 1_000_000n;
  let recent: string[] | undefined = cutoff === undefined ? undefined : [];
  let recentBytes = 0n;
  function collect(path:string, state:BigIntStats) {
    if (!recent || cutoff === undefined || (state.mtimeNs < cutoff && state.ctimeNs < cutoff)) return;
    if (state.isFile()) recentBytes += state.size;
    if (recent.length >= 32 || recentBytes > 1024n * 1024n) recent = undefined;
    else recent.push(path);
  }
  let fileStamps:WorkspaceFileStamps|undefined=new WorkspaceFileStamps();
  function remember(path:string,state:BigIntStats) {
    if (fileStamps && !fileStamps.observe(path,state)) fileStamps=undefined;
  }
  const names = createHash('sha256'), stats = createHash('sha256');
  const packed = new BigUint64Array(7 * 256);
  const bytes = Buffer.from(packed.buffer);
  let fields = 0, newest = 0n, observedFiles = 0, observedDirectories = 0, logicalBytes = 0;
  const append = (s: BigIntStats) => {
    packed[fields++] = s.dev;
    packed[fields++] = s.ino;
    packed[fields++] = s.mode;
    packed[fields++] = s.size;
    packed[fields++] = s.mtimeNs;
    packed[fields++] = s.ctimeNs;
    packed[fields++] = s.nlink;
    if (s.mtimeNs > newest) newest = s.mtimeNs;
    if (s.ctimeNs > newest) newest = s.ctimeNs;
    if (fields === packed.length) { stats.update(bytes); fields = 0; }
  };
  const walk = (directory: string, relative: string, before: BigIntStats): boolean => {
    if (!before.isDirectory()) return false;
    remember(relative,before); append(before); observedDirectories++; collect(directory,before);
    const children = readdirSync(directory).sort();
    if (children.some(name => name.includes('\uFFFD'))) return false;
    // Empty names and NUL cannot occur in filesystem path components. Empty
    // lists, a final child, and the next directory therefore have distinct encodings.
    names.update(relative+'\0'+children.join('\0')+'\0\0');
    for (const name of children) {
      const path = join(directory,name), s = lstatSync(path,{bigint:true});
      if (s.isDirectory()) {
        if (stopAtEphemeral && ephemeralDirectories.has(name)) return false;
        if (!walk(path,relative ? relative+'/'+name : name,s)) return false;
      } else if (s.isFile()) {
        remember(relative ? relative+'/'+name : name,s); collect(path,s); append(s); observedFiles++; logicalBytes += Number(s.size);
      } else return false;
    }
    return sameFileStat(before,lstatSync(directory,{bigint:true}));
  };
  try {
    if (!walk(absolute,'',lstatSync(absolute,{bigint:true}))) return;
  } catch (error) {
    if (['ENOENT','ENOTDIR','ELOOP','EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
    throw error;
  }
  if (!Number.isSafeInteger(logicalBytes)) return;
  if (fields) stats.update(bytes.subarray(0,fields*8));
  const nameDigest=names.digest();
  fileStamps?.finish(nameDigest);
  const digest = createHash('sha256').update('workspace-observation-v2/'+endianness()+'/')
    .update(nameDigest).update(stats.digest()).digest('hex');
  return {digest,fileStamps, ...(recent ? {recent} : {}), observedFiles, observedDirectories, logicalBytes, newestChangeMs:Number((newest+999_999n)/1_000_000n)};
}
