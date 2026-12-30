import {resolve} from 'node:path';
import {captureGitState} from '../git-state.ts';
import {progress} from '../progress.ts';
import {defaultWorkspaceMode, type SaveContent} from '../save-options.ts';
import {captureSkills, readSkills} from '../migration/capture/skills.ts';
import type {SourceStatCache} from '../stat-cache.ts';
import type {Store} from '../store.ts';
import {usedWorkspacePaths} from '../migration/tools/paths.ts';
import {snapshotGit, snapshotTree, workspaceGit, type TreeOptions, type TreeReport} from '../tree.ts';
import type {RecordValue} from '../types.ts';
import {WorkspaceCheckpoint, capturedTotals, totalDifference} from './checkpoint.ts';
import {
  deltaInventory, instructions, isProjectMetadata, metadataChildren, projectMetadata,
  projectSelection, skillResources, skillsOnly, workspaceFilter, type WorkspaceMode,
} from '../workspace-mode.ts';

export interface WorkspaceCaptureOptions extends TreeOptions {
  workspaceMode?: WorkspaceMode;
  /** Absolute cwd spelling from the admitted native session when it used a workspace symlink. */
  workspaceAlias?: string;
  /** Bind the current local project, probing only known instruction and skill paths. */
  localHandoff?: boolean;
  content?: SaveContent;
  include?: string[];
  exclude?: string[];
  resources?: string;
  ref?: string;
  statCache?: boolean;
}

interface WorkspaceContext {
  cwd: string;
  historyOnly: boolean;
  expected: string | null | undefined;
  report: TreeReport;
  notes: string[];
  cache: SourceStatCache;
  // One stream per selected session, opened only for used files or automatic skills.
  evidence<T>(purpose: 'files' | 'skills', read: (messages: Iterable<RecordValue>) => T): T[];
}

// Capture the shared project once, before publishing any image or cache receipt.
export function captureWorkspace(store: Store, options: WorkspaceCaptureOptions, context: WorkspaceContext) {
  const {cwd, expected, report, notes, cache, evidence} = context;
  const initialRedactions = report.count;
  const mode = options.workspaceMode ?? (options.content?defaultWorkspaceMode(cwd):'full');
  const used=mode==='used'?evidence('files',rows=>usedWorkspacePaths(cwd,rows,options.workspaceAlias)).flat():[];
  const inventory=mode==='git'?deltaInventory(cwd,options.includeEphemeral):undefined;
  const include = workspaceFilter(mode,[...options.include??[],...used],options.exclude,inventory,!!options.content);
  if (options.localHandoff && mode !== 'none')
    throw new Error('An in-place handoff requires workspace mode none');
  let layout = null;
  if(mode!=='none')progress('workspace');
  let canSelectProjectSkills = !context.historyOnly;
  if (!options.localHandoff && !context.historyOnly) {
    try { layout = workspaceGit(cwd); }
    catch (error) {
      if (mode !== 'none'||options.include?.length) throw error;
      // Without Git's exclude rules even a file inside a skill folder might be private.
      canSelectProjectSkills = false;
      notes.push('Session captured without project skills because Git could not verify workspace exclusions.');
    }
  }
  const useCheckpoint = mode === 'full' && !options.exclude?.length && !options.strictSymlinks
    && !options.includeEphemeral && options.statCache !== false && !cache.stats.unavailable;
  const checkpoint = options.ref && useCheckpoint
    ? WorkspaceCheckpoint.observe(store, cwd, layout, options.ref, expected) : undefined;
  const reused=checkpoint?.read(expected,cache);
  if (!reused) cache.witness=checkpoint?.witness;
  const startWorkspace=capturedTotals(cache.stats);
  const allFiles = (mode === 'full' || mode === 'all') && !options.exclude?.length;
  const workspaceId = mode === 'none' && !options.include?.length
    ? store.putJson({kind:'tree', entries:[]})
    : reused?.patch?.id ?? reused?.image.workspace ?? snapshotTree(
        store, cwd, report, 'workspace', allFiles ? undefined : include, cache, layout,
        inventory ?? checkpoint?.gitInventory, undefined, options.content ? isProjectMetadata : undefined,
      );
  if(reused) {
    report.count+=reused.workspace.count+(reused.patch?.redactions ?? 0);
    for(const path of reused.workspaceExcluded) report.excluded.push(path);
    cache.stats.hits+=reused.workspace.files-(reused.patch?.files ?? 0);
    if (reused.patch) {
      cache.stats.patchedFiles=reused.patch.files;
      cache.stats.misses+=reused.patch.files;
    }
    cache.stats.sourceBytesReused+=reused.workspace.bytes-(reused.patch?.bytes ?? 0);
    cache.stats.sourceLogicalBytes+=reused.workspace.bytes;
  }
  const workspaceCounts={...totalDifference(startWorkspace,capturedTotals(cache.stats)),
    count:report.count-initialRedactions,excluded:report.excluded.length};
  cache.witness=undefined;
  const {resourcePath, resourcesId, globalSkills} = captureResources(store, options, context, {
    layout, inventory, mode, canSelectProjectSkills,
  });
  const startGit=capturedTotals(cache.stats), beforeGitRedactions=report.count, beforeGitExcluded=report.excluded.length;
  if (!reused) cache.witness=checkpoint?.witness;
  const gitExclude=options.content?.skills==='none'?[...options.exclude??[],...projectMetadata]:options.exclude;
  const requireHead=!!options.content&&(!!gitExclude?.length||options.content.paths!=='keep');
  const checkpointGit=mode==='git'?captureGitState(store,cwd,report,gitExclude,requireHead):undefined;
  const git = reused ? reused.image.git : mode==='full' ? snapshotGit(store,cwd,report,cache,layout) : checkpointGit?.tree;
  if(reused) {
    report.count+=reused.git.count;
    for(const path of reused.gitExcluded) report.excluded.push(path);
    cache.stats.hits+=reused.git.files;
    cache.stats.sourceBytesReused+=reused.git.bytes;
    cache.stats.sourceLogicalBytes+=reused.git.bytes;
  }
  const gitCounts={...totalDifference(startGit,capturedTotals(cache.stats)),
    count:report.count-beforeGitRedactions,excluded:report.excluded.length-beforeGitExcluded};

  // The caller must first verify the sources and finish publishing the image.
  function remember(id: string): 'hit' | 'miss' | 'off' {
    if (checkpoint && !cache.stats.unavailable && (!reused || id !== expected)) {
      try { checkpoint.remember(id, workspaceCounts, gitCounts); } catch { /* The image owns its complete state. */ }
    }
    return reused && !reused.patch ? 'hit' : checkpoint ? 'miss' : 'off';
  }

  return {
    mode, workspaceId, resourcePath, resourcesId, globalSkills, git,
    gitState: checkpointGit?.state, reusedImage: reused?.image, remember,
  };
}

// Files and skills are independent choices. Even an empty file selection can
// carry local instructions and skills or explicit resources.
function captureResources(store: Store, options: WorkspaceCaptureOptions, context: WorkspaceContext, selection: {
  layout: ReturnType<typeof workspaceGit>;
  inventory: ReturnType<typeof deltaInventory> | undefined;
  mode: WorkspaceMode;
  canSelectProjectSkills: boolean;
}) {
  const {cwd, cache, report, evidence} = context;
  const {layout, inventory, mode, canSelectProjectSkills} = selection;
  const resourcePath = options.resources ? resolve(options.resources) : undefined;
  let resourcesId:string|undefined,globalSkills:string[]|undefined;
  if(options.content){
    if(options.content.skills!=='none'){
      const select=projectSelection(options.exclude);
      const metadata=canSelectProjectSkills
        ?snapshotTree(store,cwd,report,'workspace',select,cache,layout,inventory,prefix=>metadataChildren(prefix,true))
        :store.putJson({kind:'tree',entries:[]});
      const extra=resourcePath&&resourcePath!==cwd
        ?mode==='all'?snapshotTree(store,resourcePath,report,'resources',undefined,cache)
          :snapshotTree(store,resourcePath,report,'resources',select,cache,null,undefined,prefix=>metadataChildren(prefix,true)):undefined;
      const global=new Map<string,string>();
      if(options.content.skills==='auto'){
        const accept=workspaceFilter('all',[],options.exclude);
        for(const skills of evidence('skills',rows=>readSkills(rows,cwd)))
          for(const [name,path] of skills)if(accept('skills/'+name))global.set(name,path);
      }
      ({resources:resourcesId,globalSkills}=captureSkills(store,metadata,extra,global,report,mode==='all'));
    }
  }else if (options.localHandoff) {
    const admitted=(path:string)=>skillsOnly(path)||instructions.includes(path);
    const metadata=snapshotTree(store,cwd,report,'workspace',admitted,cache,null,undefined,prefix=>metadataChildren(prefix,resourcePath===cwd));
    const extra=resourcePath && resourcePath!==cwd
      ? snapshotTree(store,resourcePath,report,'resources',admitted,cache,null,undefined,prefix=>metadataChildren(prefix,true))
      : resourcePath===cwd ? metadata : undefined;
    resourcesId=skillResources(store,metadata,extra,true);
  } else {
    resourcesId=resourcePath?snapshotTree(store,resourcePath,report,'resources',mode==='full'?undefined:skillsOnly,cache):undefined;
    if (mode==='none' && canSelectProjectSkills) {
      const projectSkills=snapshotTree(store,cwd,report,'workspace',skillsOnly,cache,layout);
      resourcesId=skillResources(store,projectSkills,resourcesId);
    }
  }
  return {resourcePath, resourcesId, globalSkills};
}
