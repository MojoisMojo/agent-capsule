import type {SaveContent} from './save-options.ts';
import {projectSelection,deltaInventory,skillsOnly,workspaceFilter,type WorkspaceMode} from './workspace/mode.ts';
import { planTree, snapshotTree, workspaceGit } from './tree.ts';
import {canonical} from './object-format.ts';
import {Store} from './store.ts';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { withSourceStatCache, type StatCacheStats } from './workspace/stat-cache.ts';

function treeSummary(tree: ReturnType<typeof planTree>) {
  return {root: tree.root, files: tree.files.length, selectedBytes: tree.selectedBytes,
    selectedPhysicalBytes: tree.selectedPhysicalBytes, excludedPaths: tree.excluded.length, largeFiles: tree.largeFiles,
    classifications: tree.decisions.filter(entry=>entry.kind!=='directory'||entry.action!=='keep')};
}

export interface PlanOptions {
  content?:SaveContent;
  strictSymlinks?:boolean;
  includeEphemeral?:boolean;
  workspace: string;
  workspaceMode?:WorkspaceMode;
  include?:string[];
  exclude?:string[];
  resources?: string;
  largeFileBytes?: number;
  estimateCAS?: boolean;
  statCache?: boolean;
  store?: string;
}

/** Inspect the file selection using metadata, before any image objects exist. */
export function planWorkspace(options: PlanOptions) {
  const largeFileBytes = options.largeFileBytes ?? 64 * 1024 * 1024;
  if (!Number.isSafeInteger(largeFileBytes) || largeFileBytes < 1) throw new Error('largeFileBytes must be a positive safe integer');
  const mode=options.workspaceMode??'full';
  const inventory=mode==='git'?deltaInventory(options.workspace,options.includeEphemeral):undefined;
  const filter=workspaceFilter(mode,options.include,options.exclude,inventory,!!options.content);
  const include=mode!=='full'||options.exclude?.length?filter:undefined;
  const resourceFilter=mode==='full'||mode==='all'?undefined:options.content?projectSelection(options.exclude):skillsOnly;
  const workspace=planTree(options.workspace,largeFileBytes,'workspace',options,include,mode==='none'&&!options.include?.length,inventory);
  const resources=options.resources&&options.content?.skills!=='none'?planTree(options.resources,largeFileBytes,'resources',options,resourceFilter):undefined;
  // A history-only snapshot can carry project skills as resources. Keep
  // them separate from the empty workspace and respect Git exclusions.
  const projectFilter=options.content?projectSelection(options.exclude):(path:string)=>path!=='skills' && skillsOnly(path);
  let canReadSkills=options.content?options.content.skills!=='none':mode==='none';
  if(canReadSkills)try{workspaceGit(options.workspace);}catch{canReadSkills=false;}
  const projectSkills=canReadSkills?planTree(options.workspace,largeFileBytes,'workspace',options,projectFilter):undefined;
  let cas: {method:string;bytes:number|null;objects?:number;scope:string}={method:'metadata-only',bytes:null,scope:'Run --estimate-cas for a sanitized CDC scan against --store; workspace/resource objects only'};
  let redactions:number|undefined;
  let statCache: StatCacheStats | undefined;
  if(options.estimateCAS){
    let bytes=0,objects=0;
    const seen=new Set<string>();
    const store=new Store(options.store??'/__agent_go_empty_estimate__');
    store.put=(value:Uint8Array)=>{
      const id=createHash('sha256').update(value).digest('hex');
      if(seen.has(id))return id;
      seen.add(id);
      if(options.store&&existsSync(store.objectPath(id)))store.verify(id);
      else {bytes+=value.length;objects++;}
      return id;
    };
    store.putJson=value=>store.put(Buffer.from(canonical(value)));
    statCache = withSourceStatCache(store,options.statCache === false || !options.store ? 'off' : 'estimate', cache => {
      const report={count:0,excluded:[],includeEphemeral:options.includeEphemeral,strictSymlinks:options.strictSymlinks};
      if(mode!=='none'||options.include?.length)snapshotTree(store,options.workspace,report,'workspace',include,cache,undefined,inventory);
      if(projectSkills?.files.length)snapshotTree(store,options.workspace,report,'workspace',projectFilter,cache);
      if(options.resources&&resources)snapshotTree(store,options.resources,report,'resources',resourceFilter,cache);
      redactions=report.count;
      return cache.stats;
    });
    cas={method:'sanitized-cdc-scan',bytes,objects,scope:'Additional unique workspace/resource tree and file objects; native/Git/policy image overhead separate'};
  }
  return {
    version: 1, operation: 'workspace-preflight', payloadContentReads: options.estimateCAS?'streamed-scan':0, objectWrites: 0,
    workspaceMode:mode, selectionInputs: 'Filesystem metadata and Git index/ignore rules',
    largeFileBytes,
    byteScope: 'Selected workspace/resource logical file bytes; Git metadata and native session objects are captured separately',
    captureFileIO: 'Capture/restore stream payloads; CDC chunks are bounded at 4MiB. Review policy declarations before saving.',
    excludedDirectoryContents: 'Allocation statistics inspect metadata without opening omitted payloads; allocationIncomplete marks inaccessible omitted subtrees',
    estimatedAdditionalCAS:cas,redactions, ...(statCache ? {statCache} : {}),
    summary: {workspace: treeSummary(workspace), ...(projectSkills?{projectSkills:treeSummary(projectSkills)}:{}), ...(resources ? {resources: treeSummary(resources)} : {})},
    workspace,...(projectSkills?{projectSkills}:{}),
    ...(resources ? {resources} : {}),
  };
}
