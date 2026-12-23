export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type RecordValue = { [key: string]: Json };
import type {Harness} from './harnesses/catalog.ts';
export type {Harness} from './harnesses/catalog.ts';

export type MessagePosition = [row:number, disposition:'hidden'|'summary'];

export interface Capture {
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  native: string;
  messagePositions?: MessagePosition[];
  context: RecordValue;
  model: RecordValue;
  notes: string[];
  leafId?: string;
}

export interface FileNode {
  kind: 'file';
  mode: number;
  chunks: string[];
}

export interface TreeNode {
  kind: 'tree';
  mode?: number;
  entries: { name: string; kind: 'file' | 'tree' | 'link'; id?: string; target?: string }[];
}

export interface HostPlatform { os: string; arch: string }

export interface CollectionMember {
  image:string;
  harness:Harness;
  title:string;
  updatedAtMs:number;
}

/** Ordered v1 images with a single, shared workspace snapshot. */
export interface Collection {
  kind:'collection';
  version:1;
  cwd:string;
  workspace:string;
  workspaceMode:import('./workspace-mode.ts').WorkspaceMode;
  members:CollectionMember[];
}

export function collectionSummary(collection:Collection){
  const harnesses:Partial<Record<Harness,number>>={};
  for(const {harness} of collection.members)harnesses[harness]=(harnesses[harness]??0)+1;
  return {sessionCount:collection.members.length,harnesses};
}

export interface Image {
  content?: import('./save-options.ts').SaveContent;
  globalSkills?: string[];
  derivedFrom?: string;
  workspaceMode?: import("./workspace-mode.ts").WorkspaceMode;
  workflow?: {source:string;sourceTurns:number;selectedTurns:number[];foldedToolResults:number};
  externalServices?: import('./external-services.ts').ExternalService[];
  platform?: HostPlatform;
  kind: 'image';
  version: 1;
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  cwd: string;
  resourceRoot?: string;
  workspace: string;
  resources?: string;
  artifacts?: string;
  git?: string;
  gitState?: {
    format:'sha1'|'sha256';
    head?:string;
    branch?:string;
    base?:string;
    basis:'upstream'|'remote-default'|'head'|'unborn'|'self-contained';
    /** Absent only on older v1 images containing an offline Git snapshot. */
    origins?:string[];
  };
  policy?: string;
  native: string[];
  view: { header: string; messages: string[]; model: string; hiddenUserRows?: number[]; summaryRows?: number[] };
  parent?: string;
  branch?: string;
  leafId?: string;
  redactions: { count: number; excluded: string[]; skippedExternalSymlinks?:string[] };
  notes: string[];
}

// Remote helpers, filesystem paths, user info, queries and fragments are
// never a source of restore commands or credentials in a portable image.
export function gitOrigin(value:string):string|undefined {
  if(/[\x00-\x20\x7f\\]/.test(value))return;
  const scp=value.match(/^(?:[^@/:]+@)?([\w.-]+):([^/].*)$/);
  if(scp && !value.includes('://') && !/^[a-z]:/i.test(value) && !value.includes('::'))
    value='ssh://'+scp[1]+'/'+scp[2];
  try{
    const url=new URL(value);
    if(!['https:','http:','ssh:','git:'].includes(url.protocol) || !url.hostname ||
       !/^[a-z0-9\[]/i.test(url.hostname) || !/^\/[\w./~+-]+$/.test(url.pathname))return;
    url.username=url.password=url.search=url.hash='';
    return url.href;
  }catch{return;}
}

// The portable Git plane is distinct from the historical full .git tree.
// Reject inconsistent metadata before admitting a graph or invoking Git.
export function validateGitState(image:Image){
  const state=image.gitState;
  if(state===undefined && image.workspaceMode!=='git')return;
  if(!state || image.workspaceMode!=='git' || !image.git)throw new Error('Missing Git state');
  const {head,branch,format,base,basis,origins}=state;
  if(origins!==undefined && (!Array.isArray(origins) || origins.length>8 ||
    origins.some(url=>typeof url!=='string' || url.length>2048 || gitOrigin(url)!==url)))
    throw new Error('Invalid Git origin');
  const hash=format==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/;
  const validId=(id:unknown)=>typeof id==='string' && hash.test(id);
  if((format!=='sha1' && format!=='sha256') || head!==undefined && !validId(head) ||
    base!==undefined && (!head || !validId(base)) || !head && !branch ||
    (base===undefined ? (origins===undefined?basis!=='self-contained':basis!=='unborn'||!!head) :
      basis!=='upstream' && basis!=='remote-default' && !(basis==='head' && base===head)) ||
    branch!==undefined && (typeof branch!=='string' || !/^refs\/heads\/[^\x00-\x20\x7f]+$/.test(branch)))
    throw new Error('Invalid Git snapshot');
}

// Positions address the ordered prompt view. Older v1 images omit this field.
export function validateHiddenUserRows(view:Image['view']):void {
  const assigned=new Set<number>();
  for(const rows of [view.hiddenUserRows,view.summaryRows]){
    if(rows===undefined)continue;
    if(!Array.isArray(rows))throw new Error('Invalid view positions');
    let previous=-1;
    for(const index of rows){
      if(!Number.isSafeInteger(index) || index<=previous || index>=view.messages.length || assigned.has(index))
        throw new Error('Invalid view positions');
      previous=index;
      assigned.add(index);
    }
  }
}
