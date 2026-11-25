// A disposable observation of an admitted workspace. The referenced image owns
// every tree, policy and Git byte; this receipt contains only verification data.
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,realpathSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {hasVerifiedGraph} from './distribution.ts';
import {fileCaptureRevision,type StatCacheStats} from './stat-cache.ts';
import type {Store} from './store.ts';
import type {Image} from './types.ts';
import {readGitSelection,type workspaceGit} from './tree.ts';
import {observeWorkspace,type WorkspaceObservation} from './workspace-observation.ts';

type Layout=ReturnType<typeof workspaceGit>;
const hash=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
let revision: string | undefined;
function captureRevision() {
  // The package ships the sources beside its compiled entries. A stripped
  // package can still capture; it simply cannot authenticate this hint.
  return revision ??= hash(JSON.stringify([fileCaptureRevision,...['tree.ts','workspace-observation.ts','workspace-checkpoint.ts']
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
  workspace:PlaneCounts; git:PlaneCounts;
}
export interface WorkspaceReuse {
  image:Image; workspace:PlaneCounts; git:PlaneCounts;
  workspaceExcluded:string[]; gitExcluded:string[];
}
const numeric=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
function validCounts(value:PlaneCounts|undefined):value is PlaneCounts {
  return !!value && [value.files,value.bytes,value.count,value.excluded].every(numeric);
}

export class WorkspaceCheckpoint {
  private constructor(private readonly store:Store,private readonly path:string,private readonly key:string,
    private readonly cwd:string,private readonly layout:Layout,private readonly first:WorkspaceObservation,
    readonly gitInventory:Buffer|undefined,private readonly selection:string,private readonly recordedAt:number) {}

  static observe(store:Store,cwd:string,layout:Layout,ref:string):WorkspaceCheckpoint|undefined {
    // Explicit rebuild and reference contracts can point outside normal kept
    // files. Their full policy processing remains authoritative.
    if (existsSync(join(cwd,'.agentgo-policy.json')) || existsSync(join(cwd,'.agentgoignore'))) return;
    try {
      const started=Date.now(), first=observeWorkspace(cwd,layout);
      if (!first) return;
      const revision=captureRevision();
      const key=hash(JSON.stringify([revision,realpathSync(cwd),ref,layout,process.platform,process.arch]));
      // Feed the same selection into the actual snapshot. A temporary change in
      // global excludes must never authorize an unrelated captured workspace.
      const inventory=layout ? readGitSelection(cwd) : undefined;
      return new WorkspaceCheckpoint(store,join(store.root,'observations','workspaces',key+'.json'),key,
        cwd,layout,first,inventory,inventory ? hash(inventory) : '',started);
    } catch { return; }
  }

  read(expected:string|null|undefined):WorkspaceReuse|undefined {
    if (!expected) return;
    try {
      if (statSync(this.path).size>4096) return;
      const {entry,digest}=JSON.parse(readFileSync(this.path,'utf8')) as {entry:Receipt;digest:string};
      if (!entry || digest!==hash(JSON.stringify(entry)) || entry.key!==this.key || entry.image!==expected
        || entry.observation!==this.first.digest || entry.selection!==this.selection || !numeric(entry.recordedAt)
        || entry.recordedAt>this.recordedAt || this.first.newestChangeMs>=entry.recordedAt-1000
        || !validCounts(entry.workspace) || !validCounts(entry.git) || !hasVerifiedGraph(this.store,expected)) return;
      this.store.verifiedPath(expected);
      const image=this.store.image(expected), excluded=image.redactions.excluded;
      if (image.cwd!==this.cwd || (image.workspaceMode && image.workspaceMode!=='full') ||
        entry.workspace.excluded+entry.git.excluded>excluded.length ||
        entry.workspace.count+entry.git.count>image.redactions.count) return;
      return {image,workspace:entry.workspace,git:entry.git,workspaceExcluded:excluded.slice(0,entry.workspace.excluded),
        gitExcluded:entry.git.excluded ? excluded.slice(-entry.git.excluded) : []};
    } catch { return; }
  }

  remember(image:string,workspace:PlaneCounts,git:PlaneCounts) {
    if (this.first.newestChangeMs>=this.recordedAt-1000 || !hasVerifiedGraph(this.store,image)) return;
    const final=observeWorkspace(this.cwd,this.layout);
    if (!final || final.digest!==this.first.digest ||
      (this.layout && hash(readGitSelection(this.cwd))!==this.selection)) return;
    const entry:Receipt={key:this.key,image,observation:final.digest,selection:this.selection,
      recordedAt:this.recordedAt,workspace,git};
    const temp=this.path+'.'+randomUUID()+'.tmp';
    try {
      mkdirSync(dirname(this.path),{recursive:true,mode:0o700});
      writeFileSync(temp,JSON.stringify({entry,digest:hash(JSON.stringify(entry))}),{flag:'wx',mode:0o600});
      renameSync(temp,this.path);
    } finally {rmSync(temp,{force:true});}
  }
}
