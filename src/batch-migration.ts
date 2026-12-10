import {createHash} from 'node:crypto';
import {accessSync,chmodSync,constants,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {capsuleHome,resumeCommand,restoreDestination,storePath} from './cli-paths.ts';
import {desktopRestore,type RegisterDsh} from './desktop-restore.ts';
import {harnessHome,harnessHomes,isHarness,registeredHarnesses,requireReceiver,type Harness,type ReceiverHarness} from './harnesses/catalog.ts';
import {writeAtomic} from './integration-files.ts';
import {save} from './image.ts';
import {inside} from './paths.ts';
import {fingerprintFile} from './policy.ts';
import {assertSessionProofUnchanged,freezeSessionSelection,type DiscoveredSession,type SessionSelectionProof} from './session-discovery.ts';
import {Store} from './store.ts';
import {DatabaseSync} from './sqlite.ts';
import {withStoreActivity} from './store-activity.ts';
import {canonicalDirectory} from './worktree-roots.ts';
import {importReceipt,selectDshProfile,type DshProfile} from './dsh-inbox.ts';

export type BatchSelection={all:true}|{last:number}|{ids:string[]};
export interface BatchTarget {harness:ReceiverHarness;home:string;workspace:string;profile?:DshProfile}
export interface BatchItem {
  key:string;
  source:DiscoveredSession;
  activityMs:number;
  proof?:SessionSelectionProof;
  checkpoint?:{sha256:string;bytes:number};
  issue?:string;
  target:BatchTarget;
}
export interface BatchManifest {
  version:1;
  batchId:string;
  createdAt:string;
  capsuleHome:string;
  workspace:string;
  harness?:Harness;
  selection:BatchSelection;
  items:BatchItem[];
}
export type BatchItemStatus='not-run'|'succeeded'|'already-migrated'|'queued'|'pending'|'failed'|'blocked'|'cancelled'|'needs-review';
export interface BatchItemResult {
  key:string;
  status:BatchItemStatus;
  reason?:string;
  image?:string;
  recovery?:Awaited<ReturnType<typeof desktopRestore>>;
  continuation?:string;
  targetContinued?:boolean;
  archiveOnly?:boolean;
}
export interface BatchSummary {
  batchId:string;
  manifestPath:string;
  ledgerPath:string;
  dryRun:boolean;
  cancelled:boolean;
  total:number;
  counts:Record<BatchItemStatus,number> & {archiveOnly:number};
  items:BatchItemResult[];
}
export interface BatchProgress {
  phase:'preflight'|'capturing'|'publishing'|'result';
  index:number;
  total:number;
  item:BatchItem;
  result?:BatchItemResult;
}
export interface BatchRunOptions {
  confirmed?:boolean;
  dryRun?:boolean;
  mode?:'resume'|'retry-failed';
  signal?:AbortSignal;
  onProgress?:(event:BatchProgress)=>void|Promise<void>;
  registerDsh?:RegisterDsh;
}
export interface BatchPreflight {
  key:string;
  status:'ready'|'with-differences'|'blocked';
  reasons:string[];
  differences:string[];
}

const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const physical=(path:string):string=>{
  const absolute=resolve(path),known=canonicalDirectory(absolute);
  if(known)return known;
  const parent=dirname(absolute);
  return parent===absolute?absolute:join(physical(parent),basename(absolute));
};
const message=(error:unknown)=>error instanceof Error?error.message:'Migration failed';
const activity=(row:DiscoveredSession)=>Number.isFinite(row.updatedAtMs)?row.updatedAtMs!:Number.isFinite(row.completedAtMs)?row.completedAtMs:0;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const identity=(row:DiscoveredSession)=>[row.harness,row.id,row.workspace];
function selectionKey(selection:BatchSelection):unknown[] {
  if(!selection||typeof selection!=='object'||Object.keys(selection).length!==1)throw new Error('Choose all conversations, a positive recent count or selected conversations');
  if('all' in selection&&selection.all===true)return ['all'];
  if('last' in selection&&Number.isSafeInteger(selection.last)&&selection.last>0)return ['last',selection.last];
  if('ids' in selection&&Array.isArray(selection.ids)&&selection.ids.every(id=>typeof id==='string'))return ['ids',[...selection.ids].sort()];
  throw new Error('Choose all conversations, a positive recent count or selected conversations');
}
const itemKey=(item:Omit<BatchItem,'key'|'activityMs'>)=>digest([identity(item.source),item.source.nativeCwd,item.checkpoint?.sha256,
  item.proof?.files.slice(1).map(file=>[file.path,file.prefixBytes,file.prefixHash??file.stamp]),
  [item.target.harness,item.target.home,item.target.workspace,item.target.profile]]);
const manifestKey=(manifest:Pick<BatchManifest,'capsuleHome'|'workspace'|'harness'|'selection'|'items'>)=>digest([manifest.capsuleHome,manifest.workspace,manifest.harness,selectionKey(manifest.selection),
  manifest.items.map(item=>[item.key,item.source.session,item.proof?.files.map(file=>[file.path,file.stamp.dev,file.stamp.ino,file.stamp.size,file.stamp.mtimeNs,file.stamp.ctimeNs,file.prefixBytes,file.prefixHash])])]);
function freeze<T>(value:T):T {
  if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}
  return value;
}

export function planBatchMigration(rows:DiscoveredSession[],options:{workspace:string;harness?:Harness;selection:BatchSelection;
  target:{harness:ReceiverHarness;workspace?:string;profile?:DshProfile}}):BatchManifest {
  requireReceiver(options.target.harness);
  selectionKey(options.selection);
  const workspace=physical(options.workspace),home=physical(harnessHome(options.target.harness));
  if('last' in options.selection&&(!Number.isSafeInteger(options.selection.last)||options.selection.last<1))throw new Error('Choose a positive number of recent conversations');
  const ordered=rows.filter(row=>physical(row.workspace)===workspace&&(!options.harness||row.harness===options.harness))
    .sort((a,b)=>activity(b)-activity(a)||compare(a.harness,b.harness)||compare(a.id,b.id)||compare(a.session,b.session));
  const seen=new Set<string>();
  const unique=ordered.filter(row=>{const key=JSON.stringify(identity(row));if(seen.has(key))return false;seen.add(key);return true;});
  const selection=options.selection;
  const selected='last' in selection?unique.slice(0,selection.last):'ids' in selection?unique.filter(row=>selection.ids.includes(row.id)):unique;
  if('ids' in selection&&selection.ids.some(id=>!selected.some(row=>row.id===id)))throw new Error('A selected conversation is outside this project or source client');
  const items=selected.map(row=>{
    const source={...row},target:BatchTarget={harness:options.target.harness,home,workspace:physical(options.target.workspace??row.workspace),
      ...(options.target.harness==='dsh'?{profile:selectDshProfile(home,options.target.profile)}:{})};
    let proof:SessionSelectionProof|undefined,checkpoint:BatchItem['checkpoint'],issue=row.skipped;
    try{proof=freezeSessionSelection(row);assertSessionProofUnchanged(proof);checkpoint=fingerprintFile(row.session);assertSessionProofUnchanged(proof);}
    catch(error){issue??=message(error);}
    const key=itemKey({source,proof,checkpoint,target});
    return {key,source,activityMs:activity(row),proof,checkpoint,issue,target};
  });
  const root=physical(capsuleHome());
  return freeze({version:1,batchId:manifestKey({capsuleHome:root,workspace,harness:options.harness,selection,items}),createdAt:new Date().toISOString(),
    capsuleHome:root,workspace,harness:options.harness,selection:structuredClone(selection),items});
}

function paths(manifest:BatchManifest){
  const root=join(manifest.capsuleHome,'batches');
  return {root,manifestPath:join(root,manifest.batchId,'manifest.json'),ledgerPath:join(root,'results.json')};
}
export function writeBatchManifest(manifest:BatchManifest,path=paths(manifest).manifestPath):string {
  validateManifest(manifest);mkdirSync(dirname(path),{recursive:true,mode:0o700});writeAtomic(path,JSON.stringify(manifest,null,2)+'\n');chmodSync(path,0o600);return path;
}
export function readBatchManifest(path:string):BatchManifest {
  const manifest=JSON.parse(readFileSync(path,'utf8'));validateManifest(manifest);return freeze(manifest);
}
function validateManifest(value:BatchManifest):void {
  if(value?.version!==1||!Array.isArray(value.items)||!/^[a-f0-9]{64}$/.test(value.batchId)||typeof value.capsuleHome!=='string'||typeof value.workspace!=='string')throw new Error('Invalid batch manifest');
  for(const item of value.items){
    if(!/^[a-f0-9]{64}$/.test(item.key)||!isHarness(item.source?.harness)||typeof item.source?.id!=='string'||typeof item.source?.session!=='string'||typeof item.source?.workspace!=='string')throw new Error('Invalid batch source');
    requireReceiver(item.target?.harness);
    if(typeof item.target.home!=='string'||typeof item.target.workspace!=='string'||item.proof&&(!Array.isArray(item.proof.files)||item.proof.version!==1||item.proof.files[0]?.path!==item.source.session))throw new Error('Invalid batch destination or checkpoint');
    if(item.key!==itemKey(item))throw new Error('Batch source, checkpoint or destination changed; create a new batch');
  }
  if(value.batchId!==manifestKey(value))throw new Error('Batch selection changed; create a new batch');
}
function checkSource(item:BatchItem){
  if(item.issue)throw new Error(item.issue);
  if(!item.proof||!item.checkpoint)throw new Error('The source has no frozen checkpoint; create a new batch');
  assertSessionProofUnchanged(item.proof);
}
function checkEnvironment(manifest:BatchManifest){
  if(physical(capsuleHome())!==manifest.capsuleHome)throw new Error('Capsule home changed; resume with the original environment or create a new batch');
  for(const item of manifest.items)if(physical(harnessHome(item.target.harness))!==item.target.home)throw new Error('Target session home changed; resume with the original environment or create a new batch');
}
function writableLocation(path:string){
  let directory=path;
  while(!existsSync(directory)){const parent=dirname(directory);if(parent===directory)break;directory=parent;}
  if(!statSync(directory).isDirectory())throw new Error('The target session home or store is not a directory');
  accessSync(directory,constants.R_OK|constants.W_OK|constants.X_OK);
}
export function preflightBatchMigration(manifest:BatchManifest,options:{storeRoot?:string}={}):BatchPreflight[] {
  validateManifest(manifest);
  let environmentIssue:string|undefined;try{checkEnvironment(manifest);}catch(error){environmentIssue=message(error);}
  return manifest.items.map(item=>{
    const reasons:string[]=environmentIssue?[environmentIssue]:[];
    try{
      checkSource(item);
      if(!statSync(item.target.workspace).isDirectory())throw new Error('Choose an existing destination project');
      accessSync(item.target.workspace,constants.R_OK|constants.X_OK|(item.target.workspace===item.source.workspace?0:constants.W_OK));
      if(physical(item.target.workspace)!==item.target.workspace)throw new Error('Destination project changed since planning');
      const userHome=process.env.HOME??homedir(),store=physical(options.storeRoot??storePath());
      const roots=[manifest.capsuleHome,store,join(userHome,'.gemini'),...registeredHarnesses.flatMap(id=>harnessHomes(id,process.env,userHome))].map(physical);
      if(roots.some(root=>inside(root,item.target.workspace)||inside(item.target.workspace,root)))throw new Error('Choose a project separate from session homes and Capsule state');
      if(inside(item.source.workspace,store))throw new Error('The image store must be outside the source project');
      writableLocation(item.target.home);writableLocation(store);
    }catch(error){reasons.push(message(error));}
    const differences=item.source.harness===item.target.harness?[]:['Cross-client import converts historical messages and tools to the destination format; the native source archive is retained.'];
    return {key:item.key,status:reasons.length?'blocked':differences.length?'with-differences':'ready',reasons,differences};
  });
}
function summary(manifest:BatchManifest,items:BatchItemResult[],dryRun:boolean,cancelled:boolean):BatchSummary {
  const counts:BatchSummary['counts']={'not-run':0,succeeded:0,'already-migrated':0,queued:0,pending:0,failed:0,blocked:0,cancelled:0,'needs-review':0,archiveOnly:0};
  for(const item of items){counts[item.status]++;if(item.archiveOnly)counts.archiveOnly++;}
  const {manifestPath,ledgerPath}=paths(manifest);
  return {batchId:manifest.batchId,manifestPath,ledgerPath,dryRun,cancelled,total:manifest.items.length,counts,items};
}

interface LedgerEntry {
  source:Pick<DiscoveredSession,'harness'|'id'|'session'|'workspace'>;
  checkpoint?:BatchItem['checkpoint'];
  target:BatchTarget;
  store:string;
  phase:'captured'|'publishing'|'complete'|'failed'|'blocked'|'cancelled';
  image?:string;
  publicationAttempted?:boolean;
  targetFingerprint?:{sha256:string;bytes:number};
  result?:BatchItemResult;
}
interface Ledger {version:1;entries:Record<string,LedgerEntry>}
type Recovery=NonNullable<BatchItemResult['recovery']>;
const locked=new Set<string>();
function readLedger(file:string):Ledger {
  if(!existsSync(file))return {version:1,entries:{}};
  const result=JSON.parse(readFileSync(file,'utf8'));
  if(result.version!==1||!result.entries||typeof result.entries!=='object'||Array.isArray(result.entries))throw new Error('Invalid batch result ledger; preserve it before repairing');
  return result;
}
function writeLedger(file:string,ledger:Ledger){writeAtomic(file,JSON.stringify(ledger,null,2)+'\n');chmodSync(file,0o600);}
async function withLedgerLock<T>(root:string,operation:()=>Promise<T>):Promise<T>{
  if(locked.has(root))throw new Error('Another batch migration is running; resume after it finishes');
  mkdirSync(root,{recursive:true,mode:0o700});const file=join(root,'coordinator.sqlite');
  const db=new DatabaseSync(file);chmodSync(file,0o600);
  try{
    try{db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');}catch{throw new Error('Another batch migration is running; resume after it finishes');}
    locked.add(root);return await operation();
  }finally{locked.delete(root);db.close();}
}
function resultFor(item:BatchItem,recovery:Recovery,image:string,store:string):BatchItemResult {
  const registration='registration' in recovery?recovery.registration:undefined;
  const index='codexIndex' in recovery?recovery.codexIndex as {status:string}|undefined:undefined;
  let status:BatchItemStatus='succeeded';
  if(item.target.harness==='dsh')status=registration?.status==='queued'?'queued':registration?.status==='registered'&&
    registration.sessionId===recovery.sessionId&&registration.workspace===item.target.workspace&&
    (registration.profile??item.target.profile)===item.target.profile?'succeeded':'needs-review';
  else if(item.target.harness==='codex'&&index?.status!=='indexed')status='pending';
  return {key:item.key,status,image,recovery,continuation:resumeCommand(recovery,image,store)};
}
function rememberTarget(entry:LedgerEntry){
  const result=entry.result;
  if(!result?.recovery||result.status==='queued'||!inside(entry.target.home,result.recovery.session))return;
  try{entry.targetFingerprint=fingerprintFile(result.recovery.session);}catch{result.targetContinued=true;}
}
async function reuse(item:BatchItem,entry:LedgerEntry):Promise<BatchItemResult|undefined> {
  if(!entry.result||!['succeeded','already-migrated','queued','pending','needs-review'].includes(entry.result.status))return;
  const result=structuredClone(entry.result);
  if(result.status==='needs-review'&&!result.recovery)return result;
  const recovery=result.recovery!;
  if(result.status==='queued'||result.status==='needs-review'&&recovery.harness==='dsh'&&'registrationReceipt' in recovery){
    const file='registrationReceipt' in recovery?recovery.registrationReceipt:undefined;
    if(typeof file==='string'&&inside(item.target.home,file)){
      const info=lstatSync(file,{throwIfNoEntry:false});
      if(info&&!info.isFile())return {...result,status:'needs-review',reason:'The DSH receipt is no longer a regular file'};
      const job=join(dirname(dirname(file)),'pending',recovery.sessionId);
      const receipt=await importReceipt(job,recovery.sessionId,item.target.workspace,{wait:false});
      if(receipt.profile!==item.target.profile)return {...result,status:'needs-review',reason:'The DSH receipt no longer matches this target profile'};
      if(receipt.status==='registered'){
        const updated={...recovery,...(receipt.session?{session:receipt.session}:{}),registration:receipt};
        entry.result=resultFor(item,updated,entry.image!,entry.store);rememberTarget(entry);return reuse(item,entry);
      }
      if(receipt.status==='failed')return {...result,status:'needs-review',reason:'DSH reported a failed registration; review the retained receipt before retrying'};
    }
    return {...result,status:result.status==='needs-review'?'needs-review':'queued'};
  }
  const registration='registration' in recovery?recovery.registration:undefined;
  if(recovery.harness==='dsh'&&registration?.status==='registered'&&!inside(item.target.home,recovery.session))return {...result,status:'already-migrated'};
  if(!inside(item.target.home,recovery.session)||!lstatSync(recovery.session,{throwIfNoEntry:false})?.isFile())return {...result,status:'needs-review',reason:'The published target is missing or moved; it will not be replaced automatically'};
  try{if(entry.targetFingerprint)result.targetContinued=fingerprintFile(recovery.session).sha256!==entry.targetFingerprint.sha256;}
  catch{return {...result,status:'needs-review',reason:'The published target cannot be verified; it will not be replaced automatically'};}
  const index='codexIndex' in recovery?recovery.codexIndex as {status:string}|undefined:undefined;
  return {...result,status:result.status==='pending'||item.target.harness==='codex'&&index?.status!=='indexed'?'pending':'already-migrated'};
}
// Only Capsule receipts for previously attempted images are enumerated, once.
// Native histories and unrelated recovery contents are never searched.
interface AttemptReceipts {records:Recovery[];uncertain:boolean}
function recoverAttempts(manifest:BatchManifest,ledger:Ledger):Map<string,AttemptReceipts> {
  const wanted=new Set(manifest.items.map(item=>ledger.entries[item.key]).filter(entry=>entry?.image&&entry.publicationAttempted&&!entry.result?.recovery).map(entry=>entry.image!));
  const found=new Map<string,AttemptReceipts>();if(!wanted.size)return found;
  const root=join(manifest.capsuleHome,'restores');if(!existsSync(root))return found;
  for(const directory of readdirSync(root,{withFileTypes:true})){
    if(!directory.isDirectory())continue;
    const image=directory.name.slice(0,64);if(directory.name[64]!=='-'||!wanted.has(image))continue;
    const attempt=found.get(image)??{records:[],uncertain:false};found.set(image,attempt);
    const file=join(root,directory.name,'recovery.json');if(!lstatSync(file,{throwIfNoEntry:false})?.isFile()){attempt.uncertain=true;continue;}
    try{
      const recovery=JSON.parse(readFileSync(file,'utf8')) as Recovery;
      if(recovery.image===image)attempt.records.push(recovery);else attempt.uncertain=true;
    }catch{attempt.uncertain=true;}
  }
  return found;
}
async function recover(item:BatchItem,entry:LedgerEntry,receipts:Map<string,AttemptReceipts>):Promise<BatchItemResult|undefined> {
  if(!entry.publicationAttempted||entry.result?.recovery)return;
  const attempt=receipts.get(entry.image!);
  if(attempt?.uncertain)return {key:item.key,status:'needs-review',image:entry.image,reason:'An interrupted publication has an unreadable recovery; review it before retrying so an existing conversation is not duplicated'};
  const matches=(attempt?.records??[]).filter(receipt=>receipt.harness===item.target.harness&&receipt.workspace===item.target.workspace);
  if(!matches.length)return item.target.harness==='dsh'?{key:item.key,status:'needs-review',image:entry.image,reason:'DSH publication was interrupted without a conclusive receipt; review the native profile before retrying'}:undefined;
  const published=matches.filter(receipt=>inside(item.target.home,receipt.session));
  if(published.length===1){entry.result=resultFor(item,published[0],entry.image!,entry.store);entry.phase='complete';rememberTarget(entry);return reuse(item,entry);}
  return {key:item.key,status:'needs-review',image:entry.image,reason:'Publication was interrupted with a retained recovery; review it before retrying so an existing conversation is not duplicated'};
}

export async function runBatchMigration(store:Store,manifest:BatchManifest,options:BatchRunOptions={}):Promise<BatchSummary>{
  const preflight=preflightBatchMigration(manifest,{storeRoot:store.root});
  const items=manifest.items.map((item,index):BatchItemResult=>({key:item.key,status:preflight[index].status==='blocked'?'blocked':'not-run',reason:preflight[index].reasons.join('; ')||undefined}));
  if(!options.confirmed||options.dryRun||options.signal?.aborted)return summary(manifest,items,!options.confirmed||!!options.dryRun,!!options.signal?.aborted);
  try{checkEnvironment(manifest);}catch{return summary(manifest,items,false,false);}
  const state=paths(manifest);
  return withLedgerLock(state.root,async()=>{
    writeBatchManifest(manifest);const ledger=readLedger(state.ledgerPath),receipts=recoverAttempts(manifest,ledger);
    let stopped=false;
    const emit=async(event:BatchProgress)=>{try{await options.onProgress?.(event);}catch{stopped=true;}};
    const cancelled=()=>stopped||!!options.signal?.aborted;
    for(let index=0;index<manifest.items.length;index++){
      if(cancelled())break;
      const item=manifest.items[index],previous=ledger.entries[item.key];
      const entry=previous??{source:{harness:item.source.harness,id:item.source.id,session:item.source.session,workspace:item.source.workspace},
        checkpoint:item.checkpoint,target:item.target,store:store.root,phase:'captured' as const};
      let result:BatchItemResult|undefined;
      await emit({phase:'preflight',index,total:items.length,item});if(cancelled())break;
      try{result=(await reuse(item,entry))??(await recover(item,entry,receipts));}catch(error){result={key:item.key,status:'needs-review',image:entry.image,reason:message(error)};}
      if(!result&&preflight[index].status==='blocked')result=items[index];
      if(!result&&options.mode==='retry-failed'&&(!previous||!['failed','blocked','cancelled'].includes(previous.result?.status??'')))continue;
      if(!result){
        ledger.entries[item.key]=entry;
        try{
          checkSource(item);checkEnvironment(manifest);
          result=await withStoreActivity(store.root,async()=>{
            if(!entry.image){
              await emit({phase:'capturing',index,total:items.length,item});
              if(cancelled())return {key:item.key,status:'cancelled'} as BatchItemResult;
              const saved=save(store,{harness:item.source.harness,session:item.source.session,workspace:item.source.workspace,
                workspaceMode:'none',localHandoff:true,statCache:false,ref:'batch-'+item.key,verifySelection:()=>checkSource(item),
                workspaceAlias:item.source.association!=='runtime_workspace_roots'&&item.source.nativeCwd!==item.source.workspace?item.source.nativeCwd:undefined});
              entry.image=saved.image;entry.phase='captured';writeLedger(state.ledgerPath,ledger);
            }
            await emit({phase:'publishing',index,total:items.length,item});
            if(cancelled())return {key:item.key,status:'cancelled',image:entry.image,archiveOnly:true} as BatchItemResult;
            checkSource(item);checkEnvironment(manifest);
            const current=preflightBatchMigration({...manifest,items:[item],batchId:manifestKey({...manifest,items:[item]})},{storeRoot:store.root})[0];
            if(current.status==='blocked')return {key:item.key,status:'blocked',image:entry.image,archiveOnly:true,reason:current.reasons.join('; ')} as BatchItemResult;
            entry.phase='publishing';entry.publicationAttempted=true;writeLedger(state.ledgerPath,ledger);
            const cross=item.target.workspace!==item.source.workspace;
            const recovery=await desktopRestore(store,entry.image!,item.target.harness,item.target.workspace,cross?restoreDestination(entry.image!):undefined,true,
              {...(cross?{attach:item.target.workspace,onConflict:'fail' as const}:{}),registerDsh:options.registerDsh,dshProfile:item.target.profile,waitForDshReceipt:false});
            const done=resultFor(item,recovery,entry.image!,store.root);entry.result=done;entry.phase='complete';rememberTarget(entry);writeLedger(state.ledgerPath,ledger);return done;
          });
        }catch(error){
          const uncertain=item.target.harness==='dsh'&&entry.publicationAttempted;
          result={key:item.key,status:uncertain?'needs-review':'failed',image:entry.image,archiveOnly:!!entry.image&&!uncertain,
            reason:message(error)+(uncertain?' DSH may already own a native session; review its profile before retrying.':'')};entry.phase='failed';
        }
      }
      items[index]=result;
      if(result.status!=='already-migrated'&&result.status!=='pending'&&result.status!=='queued')entry.result=result;
      ledger.entries[item.key]=entry;writeLedger(state.ledgerPath,ledger);
      await emit({phase:'result',index,total:items.length,item,result});
    }
    return summary(manifest,items,false,cancelled());
  });
}
