export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type RecordValue = { [key: string]: Json };
export type Harness = 'pi' | 'dsh' | 'codex' | 'claude';

export interface Capture {
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  native: string;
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
  git?: string;
  policy?: string;
  native: string[];
  view: { header: string; messages: string[]; model: string };
  parent?: string;
  branch?: string;
  leafId?: string;
  redactions: { count: number; excluded: string[]; skippedExternalSymlinks?:string[] };
  notes: string[];
}
