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
    basis:'upstream'|'remote-default'|'self-contained';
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
