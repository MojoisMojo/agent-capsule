// A disposable observation of an admitted workspace. The referenced image owns
// every tree, policy and Git byte; this receipt contains only verification data.
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,lstatSync,readdirSync,readFileSync,realpathSync,renameSync,rmSync,statSync,writeFileSync,type BigIntStats} from 'node:fs';
import {dirname,join} from 'node:path';
import {hasVerifiedGraph} from './distribution.ts';
import {fileCaptureRevision,sameFileStat,type CaptureWitness,type StatCacheStats,type SourceStatCache} from './stat-cache.ts';
import {type Store} from './store.ts';
import {hashFile} from './file-stream.ts';
import {readFileStamps,patchWorkspace,type ChangedTree} from './workspace-delta.ts';
import type {Image} from './types.ts';
import {readGitSelection,type workspaceGit} from './tree.ts';
import {observeWorkspace,type WorkspaceObservation} from './workspace-observation.ts';

type Layout=ReturnType<typeof workspaceGit>;
const hash=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
let revision: string | undefined;
function captureRevision() {
  // The package ships the sources beside its compiled entries. A stripped
  // package can still capture; it simply cannot authenticate this hint.
  return revision ??= hash(JSON.stringify([fileCaptureRevision,...['tree.ts','workspace-delta.ts','workspace-observation.ts','workspace-checkpoint.ts']
    .map(name=>hash(readFileSync(new URL('../src/'+name,import.meta.url))))]));
}
type Totals={files:number;bytes:number};
export function capturedTotals(stats:StatCacheStats):Totals {
  return {files:stats.hits+stats.misses,bytes:stats.sourceLogicalBytes};
}
export function totalDifference(start:Totals,end:Totals):Totals {
  return {files:end.files-start.files,bytes:end.bytes-start.bytes};
}
export interface PlaneCounts extends Totals {
  count:number;
  excluded:number;
}
interface Receipt {
  key:string; image:string; observation:string; selection:string; recordedAt:number;
  workspace:PlaneCounts; git:PlaneCounts; window?:WindowProof; files?:{layout:string;sha256:string};
}
export interface WorkspaceReuse {
  image:Image; patch?:ChangedTree; workspace:PlaneCounts; git:PlaneCounts;
  workspaceExcluded:string[]; gitExcluded:string[];
}
const numeric=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
function validCounts(value:PlaneCounts|undefined):value is PlaneCounts {
  return !!value && [value.files,value.bytes,value.count,value.excluded].every(numeric);
}

// The path set covers *all* regular files and directories in the ambiguous
// timestamp window, including ignored entries. A proof is issued only when
// the real capture visited every one. No path from a receipt is opened.
interface PathProof { paths:string; contents:string }
interface WindowProof extends PathProof { git?:PathProof }
function gitPaths(cwd:string, paths:string[]) {
  const directory=join(cwd,'.git');
  return paths.filter(path=>path===directory || path.startsWith(directory+'/'));
}
function stateValue(state:BigIntStats) {
  return [state.dev,state.ino,state.mode,state.size,state.nlink,state.ctimeNs,state.mtimeNs].join('/');
}
const directoryValue = (state:BigIntStats,names:string[]) => stateValue(state)+'/dir/'+hash(JSON.stringify(names));
const fileValue = (state:BigIntStats, digest:string) => stateValue(state)+'/source/'+digest;

class CapturedWindow implements CaptureWitness {
  private values=new Map<string,string>();
  private readonly cutoff:bigint;
  private bytes=0n;
  constructor(sinceMs:number) { this.cutoff=BigInt(sinceMs)*1_000_000n; }
  private needs(state:BigIntStats) {
    return this.values.size<32 && (state.mtimeNs>=this.cutoff || state.ctimeNs>=this.cutoff);
  }
  directory(path:string,state:BigIntStats,names:string[]) {
    if (this.needs(state)) this.values.set(path,directoryValue(state,names));
  }
  source(path:string,state:BigIntStats) {
    if (!this.needs(state) || this.bytes+state.size>1024n*1024n) return;
    this.bytes+=state.size;
    return (digest:string) => {this.values.set(path,fileValue(state,digest));};
  }
  private covered(paths:string[]):PathProof|undefined {
    const values=paths.map(path=>this.values.get(path));
    if (values.some(value=>value===undefined)) return;
    return {paths:hash(JSON.stringify(paths)),contents:hash(JSON.stringify(values))};
  }
  proof(paths:string[],cwd:string):WindowProof|undefined {
    const complete=this.covered(paths);
    return complete && {...complete,git:this.covered(gitPaths(cwd,paths))};
  }
}

export class WorkspaceCheckpoint {
  readonly witness?: CapturedWindow;
  private checked?:WorkspaceObservation;
  private constructor(private readonly store:Store,private readonly path:string,private readonly key:string,
    private readonly cwd:string,private readonly layout:Layout,private readonly first:WorkspaceObservation,
    readonly gitInventory:Buffer|undefined,private readonly selection:string,private readonly recordedAt:number,private readonly prior:Receipt|undefined) {
    if (first.newestChangeMs>=recordedAt-1000) this.witness=new CapturedWindow(recordedAt-1000);
  }

  static observe(store:Store,cwd:string,layout:Layout,ref:string,expected:string|null|undefined):WorkspaceCheckpoint|undefined {
    // Explicit rebuild and reference contracts can point outside normal kept
    // files. Their full policy processing remains authoritative.
    if (existsSync(join(cwd,'.agentgo-policy.json')) || existsSync(join(cwd,'.agentgoignore'))) return;
    try {
      const started=Date.now();
      const revision=captureRevision();
      const key=hash(JSON.stringify([revision,realpathSync(cwd),ref,layout,process.platform,process.arch]));
      const path=join(store.root,'observations','workspaces',key+'.json');
      let prior:Receipt|undefined;
      if (expected) try {
        if (statSync(path).size<=4096) {
          const {entry,digest}=JSON.parse(readFileSync(path,'utf8')) as {entry:Receipt;digest:string};
          if (entry && digest===hash(JSON.stringify(entry)) && entry.key===key && entry.image===expected &&
            numeric(entry.recordedAt) && entry.recordedAt<=started && validCounts(entry.workspace) && validCounts(entry.git)) prior=entry;
        }
      } catch { /* A missing or damaged hint falls back to capture. */ }
      const first=observeWorkspace(cwd,layout,prior?.window ? prior.recordedAt-1000 : undefined);
      if (!first) return;
      // Feed the same selection into the actual snapshot. A temporary change in
      // global excludes must never authorize an unrelated captured workspace.
      const inventory=layout ? readGitSelection(cwd) : undefined;
      return new WorkspaceCheckpoint(store,path,key,
        cwd,layout,first,inventory,inventory ? hash(inventory) : '',started,prior);
    } catch { return; }
  }

  private checkWindow(entry:Receipt, io:StatCacheStats):boolean {
    const cutoff=entry.recordedAt-1000;
    if (this.first.newestChangeMs<cutoff) return true;
    if (!entry.window) return false;
    // Re-enumerate at the *original* capture boundary. A later save can
    // happen hours after an equal-length rewrite on a coarse-clock volume.
    return this.checkPaths(this.first.recent,entry.window,io);
  }

  private checkPaths(paths:string[]|undefined, proof:PathProof|undefined, io:StatCacheStats):boolean {
    if (!paths || !proof || hash(JSON.stringify(paths))!==proof.paths) return false;
    const values:string[]=[];
    let sourceBytes=0n;
    for (const path of paths) {
      if (realpathSync(path)!==path) return false;
      const state=lstatSync(path,{bigint:true});
      if (state.isDirectory()) {
        values.push(directoryValue(state,readdirSync(path).sort()));
        if (!sameFileStat(state,lstatSync(path,{bigint:true}))) return false;
      } else if (state.isFile()) {
        io.racy++;
        sourceBytes+=state.size;
        if (sourceBytes>1024n*1024n) return false;
        values.push(fileValue(state,hashFile(path,state,io)));
      } else return false;
    }
    return hash(JSON.stringify(values))===proof.contents;
  }

  private get stampPath() {return join(this.store.root,'observations','file-stamps',this.key);}

  read(expected:string|null|undefined, cache:SourceStatCache):WorkspaceReuse|undefined {
    const entry=this.prior;
    if (!expected || !entry || entry.image!==expected || entry.selection!==this.selection) return;
    let image:Image,changed:number[]|undefined;
    const stamps=this.first.fileStamps;
    try {
      if (entry.observation===this.first.digest) {
        if (!this.checkWindow(entry,cache.stats)) return;
      } else {
        // Replacing captured files must not inherit their old redaction
        // contributions. A nonzero aggregate needs a complete recount.
        if (!entry.files || !stamps || entry.workspace.count || entry.files.layout!==stamps.layout) return;
        if (entry.window && !this.checkPaths(this.first.recent && gitPaths(this.cwd,this.first.recent),entry.window.git,cache.stats)) return;
        const prior=readFileStamps(this.stampPath,stamps.paths.length);
        if (!prior || hash(prior)!==entry.files.sha256) return;
        changed=stamps.changes(prior,BigInt(entry.recordedAt-1000)*1_000_000n);
        if (!changed?.length) return;
      }
      if (!hasVerifiedGraph(this.store,expected)) return;
      this.store.verifiedPath(expected);
      image=this.store.image(expected);
      if (image.cwd!==this.cwd || (image.workspaceMode && image.workspaceMode!=='full') ||
        entry.workspace.excluded+entry.git.excluded>image.redactions.excluded.length ||
        entry.workspace.count+entry.git.count>image.redactions.count) return;
    } catch { return; }
    let patch:ChangedTree|undefined;
    if (changed && stamps) {
      cache.witness=this.witness;
      patch=patchWorkspace(this.store,this.cwd,image.workspace,stamps,changed,cache);
      if (!patch) return;
      // The payload reader protects each changed file. Recheck the complete
      // directory membership and Git selection before admitting their siblings.
      this.checked=observeWorkspace(this.cwd,this.layout,this.witness ? this.recordedAt-1000 : undefined);
      if (this.checked?.digest!==this.first.digest ||
        (this.layout && hash(readGitSelection(this.cwd))!==this.selection))
        throw new Error('Workspace changed during incremental capture');
    }
    const excluded=image.redactions.excluded;
    return {image,patch,workspace:entry.workspace,git:entry.git,workspaceExcluded:excluded.slice(0,entry.workspace.excluded),
      gitExcluded:entry.git.excluded ? excluded.slice(-entry.git.excluded) : []};
  }

  remember(image:string,workspace:PlaneCounts,git:PlaneCounts) {
    const racy=this.first.newestChangeMs>=this.recordedAt-1000;
    if ((racy && !this.witness) || !hasVerifiedGraph(this.store,image)) return;
    const final=this.checked ?? observeWorkspace(this.cwd,this.layout,racy ? this.recordedAt-1000 : undefined);
    if (!final || final.digest!==this.first.digest ||
      (!this.checked && this.layout && hash(readGitSelection(this.cwd))!==this.selection)) return;
    const window=racy && final.recent ? this.witness?.proof(final.recent,this.cwd) : undefined;
    if (racy && !window) return;
    const entry:Receipt={key:this.key,image,observation:final.digest,selection:this.selection,
      recordedAt:this.recordedAt,workspace,git,...(window ? {window} : {})};
    const stamps=final.fileStamps;
    if (stamps?.layout && stamps.paths.length>=128) {
      const bytes=stamps.bytes();
      const sidecar=this.stampPath+'.'+randomUUID()+'.tmp';
      try {
        mkdirSync(dirname(sidecar),{recursive:true,mode:0o700});
        writeFileSync(sidecar,bytes,{flag:'wx',mode:0o600});
        renameSync(sidecar,this.stampPath);
        entry.files={layout:stamps.layout,sha256:hash(bytes)};
      } finally {rmSync(sidecar,{force:true});}
    }
    const temp=this.path+'.'+randomUUID()+'.tmp';
    try {
      mkdirSync(dirname(this.path),{recursive:true,mode:0o700});
      writeFileSync(temp,JSON.stringify({entry,digest:hash(JSON.stringify(entry))}),{flag:'wx',mode:0o600});
      renameSync(temp,this.path);
    } finally {rmSync(temp,{force:true});}
  }
}
