import {t3Delivery,t3Provider,type T3Provider} from './harnesses/t3code/target.ts';
import {dshInheritedCount,rebindDshOwner} from './dsh-admission.ts';
import {getHarnessAdapter,getReceiver} from './harnesses/registry.ts';
import {assertGitDestination,captureGitState,restoreGitState} from './git-state.ts';
import {usedWorkspacePaths} from './tool-paths.ts';
import {progress} from './progress.ts';
import {requireReceiver} from './harnesses/catalog.ts';
import {desktopMessages,humanInput} from './desktop-text.ts';
import type {CallerCapture} from './caller-checkpoint.ts';
import {missingWorkspaceNote} from './save-boundary.ts';
import {canonicalDirectory,worktreeRoots,workspaceMissing} from './worktree-roots.ts';
import {verifiedVersions,versionTier} from './harness-compatibility.ts';
import {WorkspaceCheckpoint,capturedTotals,totalDifference} from './workspace-checkpoint.ts';
import {relocateClaudeRow,rewriteClaudeArchive} from './claude-transcript.ts';
import {claudeThreadTitle,claudeVisibility} from './claude-checkpoint.ts';
import {insertCodexReceiverContext,inspectCodexReceiverCheckpoint,isolatedCodexDestination,validateCodexRow} from './codex-rollout.ts';
import {withStoreActivity} from './store-activity.ts';
import {withSourceStatCache, type SourceStatCache, type StatCacheStats} from './stat-cache.ts';
import {codexReceiverMetadata,codexReceiverRows,repairCodexReasoningRows} from './codex-receiver.ts';
import {codexHasHistoryBase,codexLineageDescriptor,restoreCodexLineage,storeCodexLineageArtifacts,validateCodexLineageArchive,type CodexSourceDependency,type CodexRestoredDependency} from './codex-lineage.ts';
import {captureExternalServices} from './external-services.ts';
import {attachRoot, bootstrapResources, overlay, type ConflictAction,type AttachReceipt} from './attach.ts';
import {roamOptions} from './harnesses/pi-roam/adapter.ts';
import {referenceMessages,withEvidence} from './save-chat.ts';
import {finishContent,savedTitle} from './save-content.ts';
import {captureSkills,readSkills} from './save-skills.ts';
import {defaultWorkspaceMode,type SaveContent} from './save-options.ts';
import {isProjectMetadata,projectSelection,projectMetadata,instructions,deltaInventory,workspaceFilter, metadataChildren, skillsOnly, skillResources, type WorkspaceMode} from './workspace-mode.ts';
import {platformTransition, appendPlatformNotice} from './platform.ts';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync,realpathSync,rmdirSync, chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {canonical} from './object-format.ts';
import type {Store} from './store.ts';
import {selectedThread} from './harnesses/t3code/adapter.ts';
import { captureSessionSpool } from './adapter.ts';
import {applyMessagePositions} from './session-spool.ts';
import { spoolContextFile } from './context-spool.ts';
import { convertSessionRows } from './convert-stream.ts';
import { SessionCheckpoint, type SessionPlane } from './session-cache.ts';
import { stamp, assertStamp, fileBuffers, jsonLines, rowsFromFile, stringRows, verifiedObjectBuffers, writeAll, writeJsonRows } from './session-io.ts';
import { validatePolicyManifest, verifyReference, type PolicyManifest } from './policy.ts';
import { inside, relocate, scrubJson, scrubCodexRecord, scrubText } from './paths.ts';
import { restoreTree, snapshotGit, snapshotTree, workspaceGit } from './tree.ts';
import {collectionSummary,type Collection,type CollectionMember} from './types.ts';
import type { Capture, Harness, Image, Json, RecordValue } from './types.ts';
import {targetBuiltinTools, type ToolHandoff} from './dialect-stream.ts';
import {claudeTodoState,foldMigrationState} from './migration-state.ts';
import {ToolProvenanceCollector} from './tool-provenance.ts';
import {hasRestoredHistory,registerRestoredHistory} from './restore-history.ts';

export interface SaveOptions {
  content?:SaveContent;
  implicitChat?:boolean;
  share?:boolean;
  protectText?:boolean;
  includeEphemeral?:boolean;
  strictSymlinks?:boolean;
  activeCaller?:CallerCapture;
  record?:import('./harnesses/types.ts').SessionRecord;
  /** Verify an auto-selected session still matches the closed generation the caller inspected. */
  verifySelection?: () => void;
  statCache?: boolean;
  harness: Harness;
  runtime?: string;
  workspaceMode?: WorkspaceMode;
  workspaceMissing?:boolean;
  /** Bind the current local project, probing only known instruction and skill paths. */
  localHandoff?: boolean;
  include?: string[];
  exclude?: string[];
  newRef?:boolean;
  session: string;
  workspace: string;
  /** Absolute cwd spelling from the admitted native session when it used a workspace symlink. */
  workspaceAlias?: string;
  resources?: string;
  ref?: string;
  parent?: string;
  view?: string;
  leaf?: string;
}

export interface CaptureRecords {
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  native: Iterable<Json>;
  header: RecordValue;
  messages: Iterable<Json>;
  model: RecordValue;
  notes: string[];
  leafId?: string;
  verifySource?: () => void;
}

type CaptureOptions = Pick<SaveOptions, 'protectText' | 'share' | 'record' | 'content' | 'localHandoff' | 'session' | 'workspace' | 'workspaceAlias' | 'resources' | 'ref' | 'parent' | 'workspaceMode' | 'workspaceMissing' | 'newRef' | 'include' | 'exclude' | 'statCache' | 'includeEphemeral' | 'strictSymlinks'>;
type CacheResult = 'hit'|'miss'|'off';

// A deleted project's recorded path is retained only for matching and relocation.
export function sessionSaveOptions(options:SaveOptions):SaveOptions {
  if(options.record?.historyOnly)return options;
  if(!workspaceMissing(options.workspace)){
    if(options.workspaceMissing)throw new Error('Project directory changed since selection. Run cap sessions again.');
    return options;
  }
  if(options.workspaceMode && options.workspaceMode!=='none' || options.include?.length || options.resources || options.localHandoff || options.activeCaller || options.parent || options.view)
    throw new Error('The original project directory is missing. Save history only with -w none, without includes or resources.');
  return {...options,workspaceMissing:true,workspaceMode:'none',statCache:false,
    content:options.content?{...options.content,skills:'none'}:undefined};
}

export function save(store: Store, options: SaveOptions): { image: string; report: Image['redactions']; notes: string[]; statCache: StatCacheStats; sessionCache: CacheResult; workspaceCache: CacheResult } {
  options=sessionSaveOptions(sourceOptions(options));
  const source=nativeInput(store,options);
  const result=savePrepared(store,options,source.prepare,source.verify);
  return {...result,sessionCache:source.remember(result.image)};
}

function sourceOptions(options:SaveOptions):SaveOptions{
  if(options.harness==='pi-roam')return roamOptions(options);
  if(options.harness!=='t3code')return options;
  const thread=selectedThread(options.session,options.record);
  const bridge=options.record?.bridge;
  if(bridge){
    if(realpathSync(thread.cwd)!==realpathSync(options.workspace))throw new Error('T3 Code workspace mismatch');
    return {...options,harness:bridge.harness,session:bridge.session,record:undefined,
      verifySelection:()=>{selectedThread(options.session,options.record);options.verifySelection?.();}};
  }
  if(options.view||options.leaf||options.content&&!options.implicitChat&&options.content.chat!=='text')
    throw new Error('T3 Code logical threads support only -c text without --view or --leaf');
  const content:SaveContent={skills:'local',paths:'keep',...options.content,chat:'text'};
  if(!thread.historyOnly)return {...options,content};
  return {...options,content:{...content,skills:'none'},workspaceMode:'none',include:[],resources:undefined,localHandoff:false};
}

function nativeInput(store:Store,options:SaveOptions){
  if(options.harness==='codex' || options.harness==='claude')isolatedCodexDestination(store.root,options.harness==='codex'?'Codex':'Claude');
  const workspace = resolve(options.workspace);
  if (inside(workspace, store.root)) throw new Error('Image store must be outside captured workspace');
  if (options.resources && inside(resolve(options.resources), store.root)) throw new Error('Store must be outside resources');
  const observedMs = Date.now();
  const initial = options.record?undefined:stamp(options.session);
  const adapter=getHarnessAdapter(options.harness);
  const inherited=options.harness==='codex'&&codexHasHistoryBase(options.session);
  const unchanged=!options.content||options.content.chat==='full'&&!options.content.turns&&options.content.paths==='keep';
  const receipt = unchanged && initial && !inherited && !hasRestoredHistory(options.session,options.harness) && adapter.captureFiles==='single-log' && options.ref && !options.activeCaller && options.statCache !== false && !options.runtime && !options.view
    ? new SessionCheckpoint(store,options,initial) : undefined;
  let count: number | undefined;
  let reused: string | undefined;
  let contentDigest: string | undefined;
  let dependencies:CodexSourceDependency[]=[];
  const prepare:PrepareSession=expected=>{
    const cached = receipt?.read(expected);
    if (cached) {
      reused = expected!;
      count = cached.redactions;
      return cached;
    }
    contentDigest = receipt?.racyDigest(observedMs);
    const spool = captureSessionSpool(options.harness, options.runtime, options.session, options.leaf,options.activeCaller,options.record);
    dependencies=spool.sourceDependencies??[];
    try {
      let header: RecordValue = JSON.parse(readFileSync(spool.headerPath, 'utf8'));
      const retainedHeader=adapter.nativeHeader?.(header,workspace);
      let messages: Iterable<Json> = rowsFromFile(spool.messagesPath);
      if(!options.view && spool.messagePositionsPath)messages=applyMessagePositions(messages,rowsFromFile(spool.messagePositionsPath));
      if (options.view) {
        const headerPath = join(spool.directory, 'override-header.json');
        const messagesPath = join(spool.directory, 'override-messages.jsonl');
        spoolContextFile(options.view, headerPath, messagesPath);
        header = JSON.parse(readFileSync(headerPath, 'utf8'));
        messages = rowsFromFile(messagesPath);
        Object.assign(header,retainedHeader);
      }
      // Self-capture adapted an immutable staged prefix. The host can append
      // telemetry to the original transcript while its workspace is saved.
      if(initial && !options.activeCaller)assertStamp(options.session,spool.sourceStamp);
      for(const source of dependencies)assertStamp(source.path,source.stamp);
      const plane = writeSessionPlane(store,{...spool,native:rowsFromFile(spool.nativePath),header,messages,
        model:JSON.parse(readFileSync(spool.modelPath,'utf8'))},options);
      if(spool.workspaceReferences)plane.workspaceReferences=spool.workspaceReferences;
      if(spool.artifactsPath){
        if(spool.sourceDependencies){
          const report={count:0,excluded:[] as string[]};
          const other=snapshotTree(store,spool.artifactsPath,report,'resources',path=>path!=='codex-lineage'&&!path.startsWith('codex-lineage/'));
          plane.artifacts=storeCodexLineageArtifacts(store,spool,other);plane.redactions+=report.count;
          plane.artifactExclusions=report.excluded.map(path=>'artifacts/'+path);
        }
        else{
          const report={count:0,excluded:[] as string[]};
          plane.artifacts=snapshotTree(store,spool.artifactsPath,report,'resources');
          plane.artifactExclusions=report.excluded.map(path=>'artifacts/'+path);
          plane.redactions+=report.count;
        }
      }
      plane.redactions+=spool.preSanitizedRedactions??0;
      for(const source of dependencies)assertStamp(source.path,source.stamp);
      count = plane.redactions;
      return plane;
    } finally { rmSync(spool.directory, { recursive: true, force: true }); }
  };
  const verify=()=>{
    if(options.record)adapter.assertRecord!(options.session,options.record);
    else{
      if(!options.activeCaller)assertStamp(options.session,initial!);
      adapter.assertSourceCurrent?.(options.session);
    }
    for(const source of dependencies)assertStamp(source.path,source.stamp);
    if (contentDigest && receipt?.racyDigest(observedMs) !== contentDigest) throw new Error('Session changed during capture');
    options.verifySelection?.();
  };
  function remember(image:string):CacheResult {
    if(receipt && count!==undefined && image!==reused){
      try{receipt.remember(image,count,observedMs,contentDigest);}catch{/* The ref remains authoritative. */}
    }
    return reused?'hit':receipt?'miss':'off';
  }
  return {prepare,verify,remember};
}

export interface MemberInput {
  options:SaveOptions;
  title:string;
  updatedAtMs:number;
}

// Prepare native planes before the workspace pass. No member ref is ever
// published, and the store remains pinned until the collection CAS completes.
export function saveCollection(store:Store,inputs:MemberInput[]){
  if(inputs.length<2)throw new Error('A collection requires multiple sessions');
  inputs=inputs.map(item=>({...item,options:sessionSaveOptions(sourceOptions(item.options))}));
  if(inputs.some(item=>item.options.harness==='pi-roam')){
    if(inputs.some(item=>item.options.record?.historyOnly || item.options.content?.chat!=='text'))
      throw new Error('Pi Roam collections require local sessions and -c text');
  }
  const options=inputs[0].options;
  if(inputs.some(item=>item.options.harness==='t3code')&&inputs.some(({options:other})=>
    other.content?.chat!==options.content?.chat||other.workspaceMode!==options.workspaceMode||
    other.content?.skills!==options.content?.skills||!!other.record?.historyOnly!==!!options.record?.historyOnly))
    throw new Error('Save T3 Code threads with matching -c text and workspace settings');
  if(inputs.some(item=>item.options.workspace!==options.workspace))
    throw new Error('Choose sessions from one workspace per collection');
  if(inputs.some(item=>item.options.parent || item.options.view || item.options.activeCaller || item.options.leaf))
    throw new Error('A parent, custom view, active caller or leaf requires a single session');
  return withStoreActivity(store.root,()=>{
    const expected=options.ref?store.readRef(options.ref):undefined;
    if(options.newRef && expected)throw new Error('Ref changed concurrently');
    const sources=inputs.map(({options})=>nativeInput(store,{...options,ref:undefined}));
    const verify=()=>sources.forEach(source=>source.verify());
    const planes=sources.map(source=>source.prepare(undefined));
    const shared={...options,ref:undefined};
    const result=withSourceStatCache(store,options.statCache===false?'off':'save',cache=>
      savePreparedActive(store,shared,cache,()=>planes[0],verify,planes));
    const first=store.image(result.image);
    const members=planes.map((plane,index)=>{
      const {title,updatedAtMs}=inputs[index];
      const input=withSession(first,plane,planes[0]);
      const member=finishContent(store,input,{share:options.share,protectText:options.protectText});
      validateCodexLineageArchive(store,member);
      return {image:store.putJson(member),harness:member.harness,
        title:savedTitle(store,input,title,member,options.protectText),updatedAtMs} satisfies CollectionMember;
    });
    const saved=store.image(members[0].image);
    const collection:Collection={kind:'collection',version:1,cwd:saved.cwd,workspace:saved.workspace,
      workspaceMode:first.workspaceMode??'full',members};
    verify();
    const image=store.putJson(collection);
    store.collection(image);
    if(options.ref)store.publish(options.ref,image,expected);
    else store.validateReachable(image);
    const report={...result.report,count:result.report.count+planes.slice(1).reduce((n,p)=>n+p.redactions,0)};
    return {image,members,...collectionSummary(collection),report,statCache:result.statCache,notes:planes.flatMap(p=>p.notes)};
  });
}

function withSession(first:Image,plane:SessionPlane,original:SessionPlane):Image{
  const excluded=[...plane.artifactExclusions??[],...first.redactions.excluded.slice(original.artifactExclusions?.length??0)];
  return {...first,harness:plane.harness,harnessVersion:plane.harnessVersion,nativeExtensions:plane.nativeExtensions,
    native:plane.native,view:plane.view,notes:plane.notes,artifacts:plane.artifacts,leafId:plane.leafId,
    redactions:{...first.redactions,count:first.redactions.count-original.redactions+plane.redactions,excluded}};
}

export function saveCapture(store: Store, capture: Capture, options: CaptureOptions, sourceBytes?: Buffer) {
  if (!Array.isArray(capture.context.messages)) throw new Error('Capture view must contain a messages array');
  const {messages, ...header} = capture.context;
  const verify = sourceBytes ? () => {
    const actual = createHash('sha256');
    for (const bytes of fileBuffers(options.session)) actual.update(bytes);
    if (actual.digest('hex') !== createHash('sha256').update(sourceBytes).digest('hex')) throw new Error('Session changed during capture, retry after flush');
  } : undefined;
  return saveCaptureRecords(store, {...capture, native:stringRows(capture.native), header,
    messages:capture.messagePositions?applyMessagePositions(messages,capture.messagePositions):messages}, options, verify);
}

export function saveCaptureRecords(store: Store, capture: CaptureRecords, options: CaptureOptions, verifySource?: () => void) {
  return savePrepared(store,options,()=>writeSessionPlane(store,capture,options),()=>{
    verifySource?.();
    capture.verifySource?.();
  });
}

type PrepareSession = (expected: string | null | undefined) => SessionPlane;
function savePrepared(store: Store, options: CaptureOptions, prepare: PrepareSession, verify: () => void) {
  return withStoreActivity(store.root,()=> withSourceStatCache(store,options.statCache === false ? 'off' : 'save',
    cache => savePreparedActive(store,options,cache,prepare,verify)));
}

// v1 records the allocation observed at the first capture of a recovery contract.
// A filesystem can reserve or release extents after close, without changing a file.
function savePolicy(store: Store, manifest: PolicyManifest, previous?: Image): string {
  const bytes = Buffer.from(canonical(manifest));
  const current = createHash('sha256').update(bytes).digest('hex');
  if (previous?.policy === current) return previous.policy;
  if (previous?.policy) {
    const old = store.json<PolicyManifest>(previous.policy);
    if (old.entries.length === manifest.entries.length) {
      const entries = manifest.entries.map((entry, index) => ({
        ...entry, physicalBytes: old.entries[index].physicalBytes,
      }));
      const digest = createHash('sha256').update(canonical({...manifest, entries})).digest('hex');
      if (digest === previous.policy) return previous.policy;
    }
  }
  return store.put(bytes);
}

function savePreparedActive(store: Store, options: CaptureOptions, cache: SourceStatCache, prepare: PrepareSession, verify: () => void, planes?:SessionPlane[]) {
  progress('capture');
  const cwd = resolve(options.workspace);
  const alias = options.workspaceAlias;
  const verifyAlias = () => {
    if (alias !== undefined && (!isAbsolute(alias) || realpathSync(alias) !== realpathSync(cwd)))
      throw new Error('Native session cwd alias does not resolve to the captured workspace');
  };
  verifyAlias();
  const historyOnly=options.workspaceMissing || options.record?.historyOnly===true;
  const externalServices = historyOnly?undefined:captureExternalServices(cwd);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  if (inside(cwd, store.root)) throw new Error('Image store must be outside captured workspace');
  if (options.resources && inside(resolve(options.resources), store.root)) throw new Error('Store must be outside resources');
  const report: Image['redactions'] & {policyManifest?:PolicyManifest;includeEphemeral?:boolean;strictSymlinks?:boolean} = {
    count:0, excluded:[], includeEphemeral:options.includeEphemeral, strictSymlinks:options.strictSymlinks,
  };
  if(options.newRef && expected)throw new Error('Ref changed concurrently');
  const plane = prepare(expected);
  if(options.workspaceMissing)for(const item of planes??[plane])item.notes.push(missingWorkspaceNote);
  report.count += plane.redactions;
  if(plane.artifactExclusions)report.excluded.push(...plane.artifactExclusions);
  const mode = options.workspaceMode ?? (options.content?defaultWorkspaceMode(cwd):'full');
  const evidence=<T>(read:(messages:Iterable<RecordValue>)=>T)=>
    (planes??[plane]).map(session=>withEvidence(store,session,options,read));
  const used=mode==='used'?(planes??[plane]).flatMap(session=>session.workspaceReferences
    ? usedWorkspacePaths(cwd,referenceMessages(session.workspaceReferences,options.content?.turns),alias)
    : withEvidence(store,session,options,rows=>usedWorkspacePaths(cwd,rows,alias))):[];
  const inventory=mode==='git'?deltaInventory(cwd,options.includeEphemeral):undefined;
  const include = workspaceFilter(mode,[...options.include??[],...used],options.exclude,inventory,!!options.content);
  if (options.localHandoff && mode !== 'none')
    throw new Error('An in-place handoff requires workspace mode none');
  let layout = null;
  if(mode!=='none')progress('workspace');
  let canSelectProjectSkills = !historyOnly;
  if (!options.localHandoff && !historyOnly) {
    try { layout = workspaceGit(cwd); }
    catch (error) {
      if (mode !== 'none'||options.include?.length) throw error;
      // Without Git's exclude rules even a file inside a skill folder might be private.
      canSelectProjectSkills = false;
      plane.notes.push('Session captured without project skills because Git could not verify workspace exclusions.');
    }
  }
  const checkpoint=options.ref && mode==='full' && !options.exclude?.length && !options.strictSymlinks && !options.includeEphemeral && options.statCache!==false && !cache.stats.unavailable
    ? WorkspaceCheckpoint.observe(store,cwd,layout,options.ref,expected) : undefined;
  const reused=checkpoint?.read(expected,cache);
  if (!reused) cache.witness=checkpoint?.witness;
  const startWorkspace=capturedTotals(cache.stats);
  const workspaceId=mode==='none' && !options.include?.length ? store.putJson({kind:'tree',entries:[]}) : reused?.patch?.id ?? reused?.image.workspace ?? snapshotTree(store,cwd,report,'workspace',(mode==='full'||mode==='all')&&!options.exclude?.length?undefined:include,cache,layout,inventory??checkpoint?.gitInventory,undefined,options.content?isProjectMetadata:undefined);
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
    count:report.count-plane.redactions,excluded:report.excluded.length};
  cache.witness=undefined;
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
        for(const skills of evidence(rows=>readSkills(rows,cwd)))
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
  progress('verify');
  verify();
  verifyAlias();
  const previous = expected && mode==='full' && !store.collection(expected) ? reused?.image ?? store.image(expected) : undefined;
  const policy = reused ? reused.image.policy : report.policyManifest
    ? savePolicy(store, report.policyManifest, previous?.cwd === cwd ? previous : undefined)
    : undefined;
  const parent=options.parent && (mode==='full' || options.localHandoff) ? store.resolve(options.parent) : previous ? expected : undefined;
  const captured: Image = {
    ...(options.content?{content:options.content,globalSkills}:{}),
    ...(externalServices?.length && (!options.content||mode!=='none') ? {externalServices} : {}),
    kind: 'image', version: 1, platform:{os:process.platform, arch:process.arch}, harness:plane.harness, harnessVersion:plane.harnessVersion, cwd,
    ...(resourcesId ? { resourceRoot: mode!=='full' && (!resourcePath || resourcePath===cwd)?'/agent-go/resources':resourcePath!, resources: resourcesId } : {}),
    ...(mode!=='full'?{workspaceMode:mode}:{}),
    ...(plane.nativeExtensions ? {nativeExtensions:plane.nativeExtensions} : {}),
    ...(plane.artifacts?{artifacts:plane.artifacts}:{}),
    ...(checkpointGit?{gitState:checkpointGit.state}:{}),
    workspace: workspaceId, native:plane.native, ...(git ? { git } : {}), ...(policy ? {policy} : {}),
    view:plane.view,
    ...(parent ? {parent} : {}),
    redactions: {count:report.count,excluded:report.excluded,...(report.skippedExternalSymlinks?.length?{skippedExternalSymlinks:report.skippedExternalSymlinks}:{})}, notes:plane.notes,
    ...(plane.leafId ? { leafId:plane.leafId } : {}),
  };
  validateCodexLineageArchive(store,captured);
  const image=planes?captured:finishContent(store,captured,{share:options.share,protectText:options.protectText});
  verify();
  // The equivalent checkpoint already owns its history. Publishing a new
  // child before comparing would leave an unreachable root after every warm save.
  let id: string | undefined;
  if (expected && previous) {
    const contentOnly = (value: Image) => canonical({ ...value, parent: undefined, branch: undefined });
    if (contentOnly(previous) === contentOnly(image)) id = expected;
  }
  if (id && options.parent && image.parent && image.parent !== expected) store.validateReachable(image.parent);
  id ??= store.putJson(image);
  // publish validates the graph, including its parent, before changing the ref.
  if (options.ref) store.publish(options.ref, id, expected);
  // In-place imports use loose, verified objects. Build transport seals only when distributing.
  else if(options.localHandoff) store.reachable(id);
  else store.validateReachable(id);
  if(checkpoint && !cache.stats.unavailable && (!reused || id!==expected)) {
    try { checkpoint.remember(id,workspaceCounts,gitCounts); } catch { /* The published image owns its complete state. */ }
  }
  const workspaceCache:CacheResult = reused && !reused.patch ? 'hit' : checkpoint ? 'miss' : 'off';
  return { image: id, report: image.redactions, notes: image.notes, statCache:cache.stats,workspaceCache };

}

function writeSessionPlane(store: Store, capture: CaptureRecords, options: CaptureOptions): SessionPlane {
  const cwd = resolve(options.workspace), alias = options.workspaceAlias;
  let redactions = 0;
  const native: string[] = [];
  const target = 1024 * 1024;
  let segment: Buffer | undefined;
  let records = 0;
  let bytes = 0;
  const flush = () => {
    if (segment && bytes) native.push(store.put(segment.subarray(0,bytes)));
    records = 0;
    bytes = 0;
  };
  function scrub(value:Json):Json {
    const result=(capture.harness==='codex'?scrubCodexRecord:scrubJson)(value);
    redactions+=result.count;
    return result.value;
  }
  const sanitizedRows=capture.harness==='claude'
    ? rewriteClaudeArchive(capture.native as Iterable<RecordValue>,r=>scrub(r) as RecordValue)
    : (function*(){for(const row of capture.native) yield scrub(row);})();
  let relatedDesktopRoots:string[]=[];
  for (const row of sanitizedRows) {
    if(capture.harness==='codex' && !native.length && !records && row && typeof row==='object' && !Array.isArray(row) && row.type==='session_meta'){
      const declared=(row.payload as RecordValue).runtime_workspace_roots;
      if(Array.isArray(declared) && declared.length){
        const roots=worktreeRoots(cwd);
        relatedDesktopRoots=declared.filter((path):path is string=>typeof path==='string' && path!==cwd && roots.has(canonicalDirectory(path)??''));
      }
    }
    const line = JSON.stringify(row) + '\n';
    const length = Buffer.byteLength(line);
    if (records >= 64 || bytes + length > target) flush();
    if (length > target) {
      // Native v1 segments are record-aligned. A single large record is
      // streamed through the file importer without a second record-sized buffer.
      const directory = mkdtempSync(join(tmpdir(), 'agent-go-segments-'));
      try {
        const path = join(directory,'segment.jsonl');
        const fd = openSync(path,'wx',0o600);
        try {
          for (let start=0; start<line.length;) {
            let end=Math.min(start+32*1024,line.length);
            const last=line.charCodeAt(end-1);
            if (end<line.length && last>=0xd800 && last<=0xdbff) end--;
            writeAll(fd,line.slice(start,end));
            start=end;
          }
        } finally { closeSync(fd); }
        native.push(store.putFile(path));
      } finally { rmSync(directory,{recursive:true,force:true}); }
    } else {
      segment ??= Buffer.allocUnsafe(target);
      bytes += segment.write(line,bytes,length,'utf8');
      records++;
    }
  }
  flush();
  const sourceEnvironment = capture.header.agentGoEnvironment;
  const environment: RecordValue = sourceEnvironment && typeof sourceEnvironment === 'object' && !Array.isArray(sourceEnvironment)
    ? {...sourceEnvironment} : {version:1, home:process.env.HOME||homedir()};
  // Only a locally verified path may become a relocation root, including with an explicit prompt view.
  delete environment.relatedDesktopRoots;
  if(relatedDesktopRoots.length)environment.relatedDesktopRoots=relatedDesktopRoots;
  delete environment.workspaceAlias;
  if (alias !== undefined && alias !== cwd) environment.workspaceAlias = alias;
  const cleanHeader = scrubJson({...capture.header,agentGoEnvironment:environment});
  redactions += cleanHeader.count;
  const cleanModel = scrubJson(capture.model);
  redactions += cleanModel.count;
  // Prompt sections and tool-schema properties have meaningful insertion order.
  const putView = (value: Json) => store.put(Buffer.from(JSON.stringify(value)));
  const viewMessages: string[] = [];
  const hiddenUserRows:number[]=[];
  const summaryRows:number[]=[];
  const provenance = new ToolProvenanceCollector(capture.harness,cleanHeader.value as RecordValue);
  for (const message of capture.messages) {
    let input=message;
    if(input && typeof input==='object' && !Array.isArray(input) && input.role==='user' &&
      (input.capsuleHostContext===true || input.capsuleCompactionContext===true)){
      (input.capsuleCompactionContext===true ? summaryRows : hiddenUserRows).push(viewMessages.length);
      const {capsuleHostContext,capsuleCompactionContext,...wire}=input;
      input=wire;
    }
    const clean = (capture.harness==='codex'?scrubCodexRecord:scrubJson)(input);
    redactions += clean.count;
    provenance.visit(clean.value);
    viewMessages.push(putView(clean.value));
    progress('messages',viewMessages.length);
  }
  const header = cleanHeader.value as RecordValue;
  const dialect = provenance.finish(header.agentGoToolDialect);
  if (dialect !== undefined) header.agentGoToolDialect = dialect;
  return {harness:capture.harness,harnessVersion:capture.harnessVersion,notes:capture.notes,leafId:capture.leafId,
    ...(capture.nativeExtensions ? {nativeExtensions:capture.nativeExtensions} : {}),
    native,view:{header:putView(cleanHeader.value),messages:viewMessages,...(hiddenUserRows.length ? {hiddenUserRows} : {}),
      ...(summaryRows.length ? {summaryRows} : {}),model:putView(cleanModel.value)},redactions};
}

export function fork(store: Store, imageOrRef: string, ref?: string) {
  return withStoreActivity(store.root,()=> forkActive(store,imageOrRef,ref));
}

function forkActive(store: Store, imageOrRef: string, ref?: string) {
  const expected = ref ? store.readRef(ref) : undefined;
  const parent = store.resolve(imageOrRef);
  store.reachable(parent);
  const image = store.image(parent);
  const branch = randomUUID();
  const id = store.putJson({ ...image, parent, branch });
  if (ref) store.publish(ref, id, expected);
  return { image: id, branch, parent };
}

export interface LoadOptions {
  t3Provider?:T3Provider;
  t3ImportProject?:string;
  /** Later members use the workspace already checked out by this collection. */
  sharedWorkspace?:{cwd:string;tree:string;created?:boolean};
  /** A live host must not reopen the source session under its existing ID. */
  freshSession?: boolean;
  onViewMessage?: (message:RecordValue)=>void;
  /** The CLI publishes this restore into a receiver-owned session pool. */
  desktop?: {cwd:string; sessionId:string; keepWorkspace:boolean; home:string; timestamp:string; verifyDestination?:()=>void};
  attach?: string;
  onConflict?: ConflictAction;
  onAttachRollback?: (undo:()=>void,commit:()=>void)=>void;
  rewriteBuiltins?: boolean;
  availableTargetTools?: readonly string[];
}

export function load(store: Store, imageOrRef: string, destination: string, target?: Harness, options: LoadOptions = {}) {
  requireReceiver(target ?? store.image(store.resolve(imageOrRef)).harness);
  return withStoreActivity(store.root,()=> loadActive(store,imageOrRef,destination,target,options));
}

function loadActive(store: Store, imageOrRef: string, destination: string, target?: Harness, options: LoadOptions = {}) {
  progress('verify');
  const id = store.resolve(imageOrRef);
  store.reachable(id);
  const image = store.image(id);
  const into = resolve(destination);
  if (existsSync(into)) throw new Error('Destination already exists');
  const requested=target??image.harness;
  const provider=requested==='t3code'?t3Provider(image.harness,options.t3Provider):undefined;
  const harness=provider??requested;
  const receiver=getReceiver(harness);
  if(harness==='codex'||harness==='claude') {
    const host=harness==='codex'?'Codex':'Claude';
    isolatedCodexDestination(into,host);
    if(options.attach)isolatedCodexDestination(options.attach,host);
  }
  const attached = options.attach ? attachRoot(options.attach,into,store.root) : undefined;
  if (!attached && options.onConflict) throw new Error('--on-conflict requires --attach');
  const desktop = options.desktop;
  const shared=options.sharedWorkspace;
  if(shared && (shared.tree!==image.workspace || attached || desktop && (!desktop.keepWorkspace || desktop.cwd!==shared.cwd)))
    throw new Error('Collection workspace changed during restore');
  const keepWorkspace=desktop?.keepWorkspace || !!shared;
  const cwd = shared?.cwd ?? attached ?? desktop?.cwd ?? join(into, 'workspace');
  if(image.gitState){
    if(!image.git || image.workspaceMode!=='git')throw new Error('Missing Git state');
    if(!shared)assertGitDestination(keepWorkspace || attached?cwd:undefined,image.gitState);
  }
  const gitTarget=image.gitState && !shared && (keepWorkspace || attached) && options.onConflict!=='skip-workspace'
    ? cwd : undefined;
  const resourceRoot = image.resourceRoot === image.cwd ? cwd : join(into, 'resources');
  const mappings: [string, string][] = [[image.cwd, cwd]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd) mappings.push([image.resourceRoot, resourceRoot]);
  const sourceHead = store.json<RecordValue>(image.view.header);
  const lineage=validateCodexLineageArchive(store,image);
  const environment = sourceHead.agentGoEnvironment as RecordValue|undefined;
  if (environment?.version === 1 && environment.workspaceAlias !== undefined) {
    const alias = environment.workspaceAlias;
    if (typeof alias !== 'string' || !isAbsolute(alias) || dirname(alias) === alias)
      throw new Error('Invalid workspace alias in captured environment');
    if (alias !== image.cwd) mappings.push([alias, cwd]);
  }
  if(image.harness==='codex' && harness==='codex' && typeof sourceHead.agentGoCodexHome==='string') {
    mappings.push([sourceHead.agentGoCodexHome,desktop?.home ?? join(into,'state','codex')]);
  }
  const claude=sourceHead.agentGoClaude as RecordValue|undefined;
  if (image.harness==='claude' && harness==='claude' && typeof claude?.config==='string' && isAbsolute(claude.config) && dirname(claude.config)!==claude.config)
    mappings.push([claude.config,desktop?.home ?? join(into,'state','claude')]);
  const head = relocate(sourceHead, mappings) as RecordValue;
  const sourceHome = environment?.version===1&&typeof environment.home==='string'?environment.home:undefined;
  const crossHarness = harness !== image.harness;
  progress(crossHarness?'convert':'write');
  const hiddenRows=new Set(crossHarness ? image.view.hiddenUserRows : []);
  const summaries=new Set(crossHarness || harness==='pi-roam' ? image.view.summaryRows : []);
  function* storedMessages(){
    for(const [index,id] of image.view.messages.entries()){
      const message=store.json<RecordValue>(id);
      if(hiddenRows.has(index)){
        if(message.role!=='user')throw new Error('Hidden view position is not a user message');
        continue;
      }
      const relocated=relocate(message,mappings) as RecordValue;
      if(summaries.has(index)){
        if(message.role!=='user')throw new Error('Summary view position is not a user message');
        relocated.capsuleCompactionContext=true;
      }
      yield relocated;
    }
  }
  const model = store.json<RecordValue>(image.view.model);
  const platform = platformTransition(image.platform);
  const changes: string[] = platform.notice ? [platform.notice] : [];
  let declaredDesktopCwd:string|undefined;
  const nativeRows = function* (): Generator<RecordValue> {
    const chunks = function* (): Generator<Buffer> {
      for (const chunk of image.native) yield* verifiedObjectBuffers(store.objectPath(chunk), chunk);
    };
    // Legacy v1 permitted arbitrarily large individual records. Their reader
    // remains bounded by that largest record, while new worker input has a limit.
    if (image.harness==='claude') {
      // Foreign bookkeeping reads the verified source archive; its canonical
      // view is relocated separately before unsigned projection. Native replay
      // relocates ordinary fields while retaining attested blocks verbatim.
      yield* rewriteClaudeArchive(jsonLines(chunks()),r=>crossHarness?r:relocateClaudeRow(r,mappings));
      return;
    }
    let first=true;
    for (const row of jsonLines(chunks(), image.harness==='codex'?undefined:Infinity)) {
      if(image.harness==='codex'){
        const payload=validateCodexRow(row,first,!!lineage);
        // Desktop can record a separate controller cwd. When the captured project
        // is explicitly a runtime root, bind the resumed host's cwd to that root.
        if(first && payload.cwd!==image.cwd && Array.isArray(payload.runtime_workspace_roots)
          && payload.runtime_workspace_roots.includes(image.cwd) && typeof payload.cwd==='string')declaredDesktopCwd=payload.cwd;
        if(harness==='codex' && (first||row.type==='turn_context') && Array.isArray(payload.runtime_workspace_roots)
          && Array.isArray(environment?.relatedDesktopRoots)){
          const related=new Set(environment.relatedDesktopRoots);
          payload.runtime_workspace_roots=[...new Set(payload.runtime_workspace_roots.map(path=>related.has(path)?image.cwd:path))];
        }
        if(harness==='codex' && declaredDesktopCwd && payload.cwd===declaredDesktopCwd && (first||row.type==='turn_context'))
          payload.cwd=image.cwd;
      }
      first=false;
      yield relocate(row, mappings) as RecordValue;
    }
  };
  // Read the complete immutable source before adding receiver context. A stale
  // seal cannot authorize an unfinished source tail or replace a real later turn.
  const codexReceiverCheckpoint=image.harness==='codex'&&!lineage?inspectCodexReceiverCheckpoint(nativeRows()):undefined;
  const claudeDisplay=crossHarness && image.harness==='claude' ? claudeVisibility(nativeRows,storedMessages,sourceHead) : undefined;
  const messages=()=>{
    const rows=storedMessages();
    if(!crossHarness)return rows;
    return desktopMessages(claudeDisplay?claudeDisplay(rows):rows);
  };
  let codexImportedContextOnly=false;
  let codexGeneratedCheckpoint=false;
  if(desktop&&crossHarness&&harness==='codex'){
    let summary=false,human=false;
    // This immutable source-view pass does not run conversion or mutate the
    // handoff's tool-map/changes collectors. The projector can place a display
    // copy next to its summary instead of appending a separate UI turn.
    for(const message of messages())if(message.role==='user'){
      if(message.capsuleCompactionContext===true)summary=true;
      else if(humanInput(message.content)){human=true;break;}
    }
    codexImportedContextOnly=summary&&!human;
    codexGeneratedCheckpoint=summary||human;
  }
  const probe = nativeRows();
  let nativeHeader: RecordValue;
  try {
    const first = probe.next();
    if (first.done) throw new Error('Image has no native session header');
    nativeHeader = first.value;
  } finally { probe.return(undefined); }
  const sourceId = getHarnessAdapter(image.harness).sourceId(nativeHeader,sourceHead);
  const requestedId = desktop?.sessionId ?? (options.freshSession ? receiver.newId() : attached ? randomUUID() : image.branch ?? sourceId);
  const sessionId = receiver.useId(requestedId);
  const state = !crossHarness || harness==='pi-roam' ? undefined : image.harness==='claude' ? claudeTodoState(messages(),nativeRows) : foldMigrationState(nativeRows,image.harness,image.leafId);
  const handoff: ToolHandoff | undefined = crossHarness ? {
    version:1,sourceHarness:image.harness,targetHarness:harness,workspace:cwd,
    rewriteBuiltins:options.rewriteBuiltins!==false,availableTargetTools:targetBuiltinTools(harness,options.availableTargetTools),
    toolMap:[],unavailableMedia:[],state,platformNotice:platform.notice,
  } : undefined;
  if(desktop && handoff && harness==='dsh'){
    handoff.sourceModel=String(model.modelId??model.model??'unspecified');
    changes.push('The receiving DSH profile selects its configured model during native registration.');
  }
  const provenance = head.agentGoToolDialect as RecordValue | undefined;
  if (provenance && (provenance.version !== 1 || provenance.harness !== image.harness)) throw new Error('Invalid captured tool dialect provenance');
  const sourceBuiltinTools = Array.isArray(provenance?.builtins) ? provenance.builtins.map(String) : undefined;
  const sourceCustomTools = Array.isArray(provenance?.custom) ? provenance.custom.map(String) : undefined;
  if (crossHarness && !provenance) changes.push('Source tool dialect inferred from the pinned harness and each historical argument schema.');
  const restoredRows = function* (): Generator<RecordValue> {
    if (harness !== image.harness || harness==='pi-roam') {
      yield* convertSessionRows(head, messages(), model, harness, cwd, sessionId, changes,
        {...options,desktopImportTime:desktop?.timestamp,codexImportedContextOnly,sourceHarness:image.harness,sourceBuiltinTools,sourceCustomTools,
          sourceToolProvenance:typeof provenance?.provenance==='string'?provenance.provenance:undefined,
          sourceArchive:'source-native.jsonl',artifactRoot:image.artifacts?join(staging,'artifacts'):undefined,
          sourceCwd:image.cwd,sourceHome,pathMappings:mappings,state,handoff});
      return;
    }
    if (harness==='claude') {
      for (const row of nativeRows()){
        // Receiver permissions and undo history belong to the receiving profile.
        if(['permission-mode','file-history-snapshot','file-history-delta'].includes(String(row.type)))continue;
        yield {...row,sessionId,...(row.session_id===sourceId?{session_id:sessionId}:{})};
      }
      return;
    }
    const rebind=harness==='dsh' && sourceId!==sessionId;
    const inherited=rebind && nativeHeader.isSeeded ? dshInheritedCount(true,nativeRows()) : 0;
    let first = true;
    let leafFound = false;
    for (const row of nativeRows()) {
      if (first) {
        if (harness === 'codex') {
          const metadata=row.payload as RecordValue;
          if(metadata.id!==sessionId)metadata.forked_from_id=String(metadata.id);
          metadata.id=sessionId;
          if (metadata.session_id===sourceId)metadata.session_id=sessionId;
        }
        else row.id = sessionId;
        first = false;
      }
      else if(rebind)rebindDshOwner(row,inherited,sourceId,sessionId);
      else if (row.id === image.leafId) leafFound = true;
      yield row;
    }
    if (image.harness === 'pi' && image.leafId) {
      if (!leafFound) throw new Error('Image leaf does not exist in native history');
      yield { type: 'custom', id: `agenti-leaf-${id.slice(0, 24)}`, parentId: image.leafId,
        timestamp: '2000-01-01T00:00:00.000Z', customType: 'agenti/selected-leaf', data: { leafId: image.leafId } };
    }
  };
  const sessionRelative=receiver.sessionPath({cwd,sessionId,timestamp:(nativeHeader.payload as RecordValue|undefined)?.timestamp??nativeHeader.timestamp??nativeHeader.createdAt});
  const sessionPath = join(into, sessionRelative);
  // Pi v3 and DSH v4 record a format version, usually no producer version.
  // Their projection's package version identifies the reader on these logs.
  const sourceVersion=image.harness==='codex' ? (nativeHeader.payload as RecordValue).cli_version :
    image.harness==='claude' ? image.harnessVersion : undefined;
  const readerVersion=sourceVersion===undefined ? image.harnessVersion : undefined;
  const structuralProducer=image.harness==='claude' ? claude?.structuralProducer : undefined;
  const version=versionTier(image.harness,structuralProducer ?? sourceVersion ?? readerVersion);
  const extensions=image.nativeExtensions;
  const transcriptOnly=image.harness==='claude' && claude?.viewSource==='transcript-only';
  const compatibility={
    ...(transcriptOnly?{viewSource:'transcript-only'}:{}),
    tier:extensions?.length || transcriptOnly ? 'compatible-structural' : version,
    harness:image.harness,sourceVersion,...(readerVersion ? {readerVersion} : {}),
    ...(structuralProducer ? {structuralProducer} : {}),
    verifiedVersion:verifiedVersions[image.harness as keyof typeof verifiedVersions],
    nativeExtensions:'retained',validation:'structural',...(extensions?.length ? {features:extensions} : {}),
  };
  const codexTitle=harness==='codex' && image.harness==='claude' ? claudeThreadTitle(nativeRows(),sourceId) : undefined;
  const recovery = { ...(codexTitle?{codexTitle}:{}), image: id, directory:into, harness, platform, workspace: cwd,
    ...t3Delivery(provider,!!desktop),
    ...(compatibility.tier!=='unsupported' ? {compatibility} : {}),
    ...(compatibility.tier==='compatible-structural' ? {compatibilityWarning:compatibility} : {}),
    ...(image.artifacts?{artifacts:join(into,'artifacts')} : {}),
    activatedResources:[] as string[], attachReceipt:undefined as AttachReceipt|undefined, resources: image.resources ? resourceRoot : undefined,
    ...(image.externalServices?.length ? {externalServices:image.externalServices} : {}),
    ...(harness==='claude'?{claudeHome:desktop?.home ?? join(into,'state','claude'),resumeArgv:['claude','--resume',sessionId]}:{}),
    ...(harness==='codex'?{codexHome:desktop?.home ?? join(into,'state','codex'),resumeArgv:['codex','resume',sessionId],codexDependencies:[] as CodexRestoredDependency[]}:{}),
    ...(harness==='pi'&&desktop?{piHome:desktop.home}:{}),
    session: sessionPath, sessionId, model, mappings, changes, redactions: image.redactions, notes: image.notes,
    ...(handoff ? {handoff,source:{harness:image.harness,image:id,store:store.root,cwd:image.cwd,
      archive:join(into,'source-native.jsonl'),...(image.leafId?{selectedLeaf:image.leafId}:{})}} : {}),
    ...(image.policy ? {policyManifest:'policy-manifest.json',policyHash:image.policy} : {}) };
  mkdirSync(dirname(into), { recursive: true, mode: 0o700 });
  const staging = join(dirname(into), `.agenti-${randomUUID()}`);
  mkdirSync(staging, { mode: 0o700 });
  const directoryModes: [string,number][] = [];
  let applyingModes = false;
  let installed:Pick<ReturnType<typeof overlay>,'rollback'|'release'>|undefined;
  let published=false,activationPending=false;
  let reservation:ReturnType<typeof lstatSync>|undefined;
  try {
    // A plain attached image keeps business files byte-exact. Only executable
    // harness context must resolve its captured paths in the receiver's project.
    const importedResource = (path: string) => instructions.includes(path)
      || (skillsOnly(path) && (!path.startsWith('skills/') || image.resourceRoot === image.cwd));
    if(!keepWorkspace && !gitTarget){
      if(image.gitState && !attached)restoreGitState(store,image,staging);
      else{
        restoreTree(store,image.workspace,join(staging,'workspace'),image.workflow || attached ? mappings : [],
          directoryModes,attached && !image.workflow ? importedResource : undefined);
        if(!attached && image.git)restoreTree(store,image.git,join(staging,'workspace/.git'),mappings,directoryModes);
      }
    }
    if(image.artifacts)restoreTree(store,image.artifacts,join(staging,'artifacts'),[],directoryModes);
    if (image.resources && image.resourceRoot !== image.cwd) restoreTree(store, image.resources, join(staging, 'resources'), mappings, directoryModes);
    if(!keepWorkspace && !gitTarget)recovery.activatedResources=bootstrapResources(image.resources?join(staging,image.resourceRoot===image.cwd?'workspace':'resources'):undefined,join(staging,'workspace'),harness,attached,image.harness);
    if (crossHarness) {
      const archive = openSync(join(staging,'source-native.jsonl'),'wx',0o600);
      try {
        for (const object of image.native) for (const bytes of verifiedObjectBuffers(store.objectPath(object),object)) writeAll(archive,bytes);
      } finally {closeSync(archive);}
    }
    progress(crossHarness?'convert':'write');
    const stagedSession = join(staging, sessionRelative);
    mkdirSync(dirname(stagedSession), { recursive: true });
    const receiverContext=harness!=='pi-roam' && (platform.notice || state?.todos?.length) && (harness!=='claude' || crossHarness);
    const contextualRows=receiverContext&&(codexGeneratedCheckpoint||harness==='codex'&&codexReceiverCheckpoint)
      ?insertCodexReceiverContext(restoredRows(),appendPlatformNotice([],platform.notice,harness,id,state?.todos),codexReceiverCheckpoint)
      :receiverContext?appendPlatformNotice(restoredRows(),platform.notice,harness,id,state?.todos):restoredRows();
    // Insert before expanding paginated display events, which can change the
    // source row positions of the already verified completed boundary.
    const repairedRows=harness==='codex'?repairCodexReasoningRows(contextualRows,changes):contextualRows;
    const rows = harness==='codex' && desktop ? codexReceiverRows(repairedRows,desktop.home,changes) : repairedRows;
    if(lineage&&harness==='codex'){
      const dependencies=restoreCodexLineage(store,image,join(staging,'state','codex'),stagedSession,sessionId,mappings,
        desktop?row=>codexReceiverMetadata(row,desktop.home,changes):undefined,changes);
      for(const source of dependencies)recovery.codexDependencies!.push({...source,source:join(into,relative(staging,source.source))});
      if(receiverContext)changes.push('Preserved paginated rollout ordinals; receiver context remains in recovery notes.');
    }else{
      writeJsonRows(stagedSession,rows);
    }
    const view = openSync(join(staging, 'view.json'), 'wx', 0o600);
    try {
      const prefix = JSON.stringify(head);
      writeAll(view, prefix.slice(0, -1) + (Object.keys(head).length ? ',' : '') + '"messages":[');
      let first = true;
      for (const message of messages()) {
        options.onViewMessage?.(message);
        if (!first) writeAll(view, ',');
        writeAll(view, JSON.stringify(message));
        first = false;
      }
      writeAll(view, ']}\n');
    } finally {closeSync(view);}
    if (image.policy) {
      const manifest = validatePolicyManifest(store.json(image.policy));
      for (const entry of manifest.entries) if (entry.action === 'reference') verifyReference(keepWorkspace?cwd:join(staging, 'workspace'), entry);
      writeFileSync(join(staging, 'policy-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {mode:0o600,flag:'wx'});
    }
    if(gitTarget){
      desktop?.verifyDestination?.();
      installed={rollback:restoreGitState(store,image,staging,gitTarget),release:()=>{}};
    }else if(attached){
      desktop?.verifyDestination?.();
      const overlayState=overlay(staging,attached,into,options.onConflict??'fail',recovery.activatedResources,new Map(directoryModes));
      installed=overlayState;
      recovery.attachReceipt=overlayState.receipt;
    }
    writeFileSync(join(staging, 'recovery.json'), `${JSON.stringify(recovery, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    if (existsSync(into)) throw new Error('Destination appeared during restore');
    applyingModes = true;
    for (const [path,mode] of [...directoryModes].reverse()) if(!attached || !inside(join(staging,'workspace'),path))chmodSync(path,mode);
    // Atomic mkdir reserves a previously absent pathname even if a competing
    // loader completed its preflight at the same time. Rename can replace only
    // this empty reservation, never an unrelated pre-existing empty directory.
    mkdirSync(into,{mode:0o700});
    reservation=lstatSync(into);
    renameSync(staging, into);
    reservation=undefined;
    published=true;
    registerRestoredHistory(recovery,{localOnly:true});
    if(installed) {
      rmSync(join(into,'workspace'),{recursive:true,force:true});
      const state=installed;
      if(options.onAttachRollback){
        let settled=false;
        const commit=()=>{if(!settled){settled=true;state.release();}};
        options.onAttachRollback(()=>{
          if(settled)return;
          try{state.rollback(true);rmSync(into,{recursive:true,force:true});}finally{commit();}
        },commit);
        activationPending=true;
      }
    }
  } catch (error) {
    if(reservation){
      const found=lstatSync(into,{throwIfNoEntry:false});
      if(found?.dev===reservation.dev&&found.ino===reservation.ino)rmdirSync(into);
    }
    installed?.rollback(published);
    if (published) rmSync(into,{recursive:true,force:true});
    if (!published && applyingModes) for (const [path] of directoryModes) chmodSync(path,0o700);
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }finally{if(!activationPending)installed?.release();}
  return recovery;
}
