import {t3Provider,type T3Receipt} from './harnesses/t3code/target.ts';
import {harnessCatalog,harnessHome,requireReceiver} from './harnesses/catalog.ts';
import {progress} from './progress.ts';
import {remoteTransport} from './transport/ssh/remote.ts';
import {capsuleHome,storePath} from './capsule-paths.ts';
import {resumeCommand,shellWord} from './cli-paths.ts';
import {desktopRestore} from './desktop-restore.ts';
import {roamTarget} from './harnesses/pi-roam/target.ts';
import {acknowledgement,existingTicket,inbox,type Receipt as RoamReceipt} from '../integrations/pi-roam/inbox.ts';
import {executable,hostLocation} from './host-locations.ts';
import {inside} from './paths.ts';
import {withStoreActivity} from './store-activity.ts';
import {DatabaseSync} from './sqlite.ts';
import {writeAtomic} from './integration-files.ts';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync} from 'node:fs';
import {isIP} from 'node:net';
import {homedir} from 'node:os';
import {basename,dirname,isAbsolute,join,resolve} from 'node:path';
import type {Readable, Writable} from 'node:stream';
import {countField, FrameReader, hashField, readObject, type WriteBytes, writeFrame, writeObject} from './binary-frames.ts';
import {assertDistributionRef, hasVerified, hasVerifiedGraph, incomingStore, publishIncoming, verifiedGraph, type VerifiedGraph} from './distribution.ts';
import {load, type LoadOptions} from './image.ts';
import {Store} from './store.ts';
import type {Harness} from './types.ts';
import {dshProfile,importReceipt,type DshDestination,type DshReceipt,type DshProfile} from './dsh-inbox.ts';
import {indexCodexSession,type CodexIndexReceipt} from './harnesses/codex/indexing.ts';
import {assertReceivingProject,captureReceivingProject,physicalPath as physical,planReceivingProject,type ReceivingProjectProof} from './workspace/receiving-project.ts';

const PROTOCOL = 'capsule/ssh/1';
const LEGACY_PROTOCOL = 'agent-go/ssh/1';
const PROTOCOLS = new Set([PROTOCOL, LEGACY_PROTOCOL]);
const BATCH = 1024;

export interface SSHOptions {
  ref?: string;
  expected?: string | null;
  into?: string;
  target?: Harness;
  /** Publish into the receiving host's own native profile. Requires an explicit project. */
  native?: boolean;
  /** Explicit receiving DSH profile, independent of source profile configuration. */
  receiverDshProfile?: DshProfile;
  loadOptions?: LoadOptions;
}
export interface TransferResult {
  image: string;
  protocol: string;
  transferredBytes: number;
  transferredObjects: number;
  reachableObjects: number;
  restored?: {image:string; harness:Harness; workspace:string; session:string; sessionId:string; resources?:string; resume?:string; recovery:string;
    requestedHarness?:'t3code';t3code?:T3Receipt;native?:true;status?:'ready'|'prepared'|'queued'|'pending';home?:string;requestedProject?:string;projectCreated?:boolean;
    workspaceScope?:'history-only'|'workspace'|'unchanged';workspaceMode?:string;reused?:boolean;
    launcher?:{available:boolean;binary?:string;app?:string;message?:string};
    registration?:DshReceipt|RoamReceipt;registrationReceipt?:string;codexIndex?:CodexIndexReceipt;sshResume?:string};
}

function pathField(value: unknown): string {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\x00-\x1f\x7f]/.test(value)) throw new Error('SSH transport requires an absolute path');
  return value;
}

export function parseEndpoint(uri: string) {
  const endpoint = new URL(uri);
  if (!uri.startsWith('ssh://') || endpoint.protocol !== 'ssh:' || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Expected ssh://[user@]host[:port][/absolute/store]');
  }
  const hostname = endpoint.hostname;
  const literal = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1,-1) : '';
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(hostname) && isIP(literal) !== 6) throw new Error('Invalid SSH host');
  const user = decodeURIComponent(endpoint.username);
  if (user && !/^[a-z0-9_][a-z0-9._-]*$/i.test(user)) throw new Error('Invalid SSH user');
  if (endpoint.port && Number(endpoint.port) < 1) throw new Error('Invalid SSH port');
  return {host:literal || hostname, user, port:endpoint.port, store:!endpoint.pathname?undefined:pathField(decodeURIComponent(endpoint.pathname))};
}

function validateOptions(raw: unknown, remoteHome=false): SSHOptions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid SSH transfer options');
  const options = raw as SSHOptions;
  if (options.ref !== undefined) assertDistributionRef(options.ref);
  if (options.expected !== undefined) {
    if (!options.ref) throw new Error('Expected version requires a target ref');
    if (options.expected !== null) hashField(options.expected);
  }
  if (options.into !== undefined) {
    const path=options.into;
    pathField(remoteHome && typeof path==='string' && path.startsWith('~/')?path.slice(1):path);
  }
  if (options.target !== undefined)requireReceiver(options.target);
  if (options.native !== undefined && typeof options.native !== 'boolean') throw new Error('Native SSH mode must be a boolean');
  if (options.native && !options.into) throw new Error('Native SSH migration requires an explicit destination project');
  if(options.receiverDshProfile!==undefined){
    dshProfile(options.receiverDshProfile);
    if(!options.native||options.target&&options.target!=='dsh')throw new Error('A receiving DSH profile requires native DSH migration');
  }
  if (options.loadOptions !== undefined) {
    const arg = options.loadOptions;
    if (!arg || typeof arg !== 'object' || Array.isArray(arg)
      || (arg.rewriteBuiltins !== undefined && typeof arg.rewriteBuiltins !== 'boolean')
      || (arg.availableTargetTools !== undefined && (!Array.isArray(arg.availableTargetTools) || !arg.availableTargetTools.every(s => typeof s === 'string')))
      || (arg.onConflict !== undefined && !['fail','backup','skip-workspace'].includes(arg.onConflict))) {
      throw new Error('Invalid remote load options');
    }
  }
  if(options.native){
    if(Object.keys(options).some(key=>!['ref','expected','into','target','native','receiverDshProfile','loadOptions'].includes(key))||
      Object.keys(options.loadOptions??{}).some(key=>!['rewriteBuiltins','availableTargetTools','onConflict'].includes(key)))
      throw new Error('Native SSH uses the receiving host profile; only conversion and conflict options can be forwarded');
    const {ref,expected,into,target,native,receiverDshProfile,loadOptions}=options;
    return {ref,expected,into,target,native,receiverDshProfile,loadOptions};
  }
  return options;
}

function nativeProject(store:Store,options:SSHOptions){
  const plan=planReceivingProject(options.into!,store.root);
  if(!plan.existing&&options.loadOptions?.onConflict)throw new Error('A conflict policy applies to an existing destination project');
  return plan;
}

type NativeRecovery=Pick<Awaited<ReturnType<typeof desktopRestore>>,'image'|'directory'|'harness'|'workspace'|'session'|'sessionId'|'resources'> & {
  requestedHarness?:'t3code';t3code?:T3Receipt;codexTitle?:string;codexHome?:string;claudeHome?:string;piHome?:string;registration?:DshReceipt|RoamReceipt;registrationReceipt?:string;codexIndex?:CodexIndexReceipt;
};
type NativeDestination=ReturnType<typeof nativeProject>;
interface NativeSSHRecord {
  version:1;image:string;host:Harness;home:string;profile?:DshDestination;project:string;
  projectProof?:ReceivingProjectProof;
  liveDigest?:string;workspaceMode?:string;
  recoveryPrefix:string;conversion:string;phase:'publishing'|'complete'|'failed'|'needs-review';recovery?:NativeRecovery;error?:string;
}
function nativeResult(store:Store,image:string,options:SSHOptions,destination:NativeDestination,recovery:NativeRecovery,reused=false,workspaceMode?:string):NonNullable<TransferResult['restored']> {
  const host=recovery.harness;
  const registration='registration' in recovery?recovery.registration:undefined;
  if(registration?.status==='failed')throw new Error('Receiving '+(host==='pi-roam'?'Pi Roam':'DSH')+' registration failed: '+(registration.error??'unknown error'));
  if(host==='dsh'&&!['registered','queued'].includes(registration?.status??''))throw new Error('Receiving DSH has not confirmed its registration state');
  const codexIndex='codexIndex' in recovery?recovery.codexIndex as CodexIndexReceipt|undefined:undefined;
  const location=hostLocation(host),available=!!(location.binary||location.app);
  const node=host==='pi'||host==='claude'?executable('node')??(!process.versions.bun?process.execPath:undefined):undefined;
  const launcher=location.binary?{binary:resolve(location.binary),...(node?{node:resolve(node)}:{})}:undefined;
  const status=registration?.status==='queued'?'queued':host==='codex'&&codexIndex?.status!=='indexed'?'pending':registration?.status==='registered'||available?'ready':'prepared';
  return {image,harness:recovery.harness,...(recovery.t3code?{requestedHarness:recovery.requestedHarness,t3code:recovery.t3code}:{}),workspace:recovery.workspace,session:recovery.session,sessionId:recovery.sessionId,resources:recovery.resources,
    resume:resumeCommand({...recovery,...(host==='pi'?{piHome:harnessHome(host)}:{})},image,store.root,launcher),recovery:join(recovery.directory,'recovery.json'),native:true,status,home:nativeHome(host),
    requestedProject:options.into,projectCreated:!reused&&!destination.existing,workspaceScope:reused?'unchanged':destination.existing?'history-only':'workspace',workspaceMode:workspaceMode??store.image(image).workspaceMode??'full',reused,
    launcher:{available,binary:launcher?.binary,app:location.app,...(!available?{message:host==='dsh'?'Open the receiving DeepSeek Harness interface and its Capsule plugin to continue.':harnessCatalog[host].displayName+' launcher was not found on the receiving host. The conversation is prepared; install the client to continue.'}:{})},
    ...(registration?{registration}:{}),...('registrationReceipt' in recovery?{registrationReceipt:recovery.registrationReceipt}:{}),...(codexIndex?{codexIndex}:{})};
}

function nativeHome(host:Harness){return host==='pi-roam'?roamTarget().instance:physical(harnessHome(host));}
function writeNativeRecord(file:string,record:NativeSSHRecord){writeAtomic(file,JSON.stringify(record,null,2)+'\n');chmodSync(file,0o600);}
function assertNativeRecovery(record:NativeSSHRecord,recovery:NativeRecovery){
  if(recovery.image!==record.image||recovery.harness!==record.host||recovery.workspace!==record.project||typeof recovery.session!=='string'||typeof recovery.sessionId!=='string')throw new Error('Native SSH recovery does not match its image and destination');
  const registration='registration' in recovery?recovery.registration:undefined;
  if(record.host==='dsh'&&registration&&('key' in registration||(record.profile!=='any'&&(registration.profile??'desktop')!==record.profile)||registration.sessionId!==recovery.sessionId||registration.workspace!==record.project))throw new Error('Native SSH recovery does not match its receiving DSH profile');
  if(record.host==='pi-roam'&&(!registration||!('key' in registration)||registration.instance!==record.home||
    registration.workspace!==record.project||(registration.sessionId??registration.key)!==recovery.sessionId))
    throw new Error('Native SSH recovery does not match its Pi Roam instance');
}
function nativeRecoveryPublished(record:NativeSSHRecord,recovery:NativeRecovery):boolean {
  assertNativeRecovery(record,recovery);
  if(record.host==='dsh'||record.host==='pi-roam')return !!recovery.registration&&['registered','queued'].includes(recovery.registration.status);
  return inside(record.home,physical(recovery.session))&&lstatSync(recovery.session,{throwIfNoEntry:false})?.isFile()===true;
}
function interruptedNativeRecovery(record:NativeSSHRecord):NativeRecovery|undefined {
  const root=dirname(record.recoveryPrefix);if(!existsSync(root))return;
  const matches:NativeRecovery[]=[];
  for(const entry of readdirSync(root,{withFileTypes:true})){
    if(!entry.isDirectory()||!entry.name.startsWith(basename(record.recoveryPrefix)))continue;
    const file=join(root,entry.name,'recovery.json');if(!lstatSync(file,{throwIfNoEntry:false})?.isFile())continue;
    try{
      const recovery=JSON.parse(readFileSync(file,'utf8')) as NativeRecovery;
      if(recovery.harness===record.host&&recovery.workspace===record.project&&nativeRecoveryPublished(record,recovery))matches.push(recovery);
    }catch{/* Uncertain receipts never authorize another publication. */}
  }
  return matches.length===1?matches[0]:undefined;
}
async function refreshNativeRecovery(record:NativeSSHRecord,store:Store):Promise<NativeRecovery>{
  let recovery=record.recovery!;assertNativeRecovery(record,recovery);
  if(!lstatSync(record.project,{throwIfNoEntry:false})?.isDirectory())
    throw new Error('The receiving project is missing or moved; review the existing native import before retrying. The project will not be recreated automatically.');
  if(record.projectProof){
    if(record.projectProof.project!==record.project)throw new Error('Native SSH project identity does not match its destination');
    assertReceivingProject(record.projectProof,store.root);
  }
  if(record.host==='pi-roam'){
    const old=recovery.registration as RoamReceipt;
    const job=existingTicket(inbox(capsuleHome(),record.home),old.key,record.project);
    const registration=await acknowledgement(job,0);
    if(job.receipt!==recovery.registrationReceipt||old.sessionId && old.sessionId!==registration.sessionId)
      throw new Error('Pi Roam registration changed');
    recovery={...recovery,registration,sessionId:registration.sessionId??job.key};
  }else if(record.host==='dsh'){
    const file='registrationReceipt' in recovery?recovery.registrationReceipt:undefined;
    if(typeof file==='string'){
      if(!inside(record.home,physical(file)))throw new Error('Native SSH registration receipt escaped its receiving profile');
      const prior=recovery.registration as DshReceipt|undefined;
      const previous=prior?.profile;
      const registration=await importReceipt(join(dirname(dirname(file)),'pending',recovery.sessionId),recovery.sessionId,record.project,
        {wait:false,destination:prior?.shared?'any':previous});
      if(registration.status==='failed'||previous!==undefined&&previous!=='any'&&registration.profile!==previous)throw new Error('Receiving DSH registration needs review before retrying');
      recovery={...recovery,...(registration.session?{session:registration.session}:{}),registration};
    }
  }else{
    if(!nativeRecoveryPublished(record,recovery))throw new Error('The receiving native session is missing or moved; it will not be replaced automatically');
    const index='codexIndex' in recovery?recovery.codexIndex as CodexIndexReceipt|undefined:undefined;
    if(record.host==='codex'&&index?.status!=='indexed')recovery={...recovery,codexIndex:await indexCodexSession(record.home,recovery.sessionId,record.project,recovery.codexTitle)};
  }
  assertNativeRecovery(record,recovery);return recovery;
}
async function restoreNative(store:Store,image:string,options:SSHOptions,destination:NativeDestination,live=false):Promise<NonNullable<TransferResult['restored']>> {
  const requested=options.target??store.image(image).harness;requireReceiver(requested);
  const host=requested==='t3code'?t3Provider(store.image(image).harness):requested;
  if(options.receiverDshProfile&&host!=='dsh')throw new Error('A receiving DSH profile requires native DSH migration');
  // Retrying an automatic delivery must find the same job even if a listener
  // started or stopped after the first attempt.
  const home=nativeHome(host),profile=host==='dsh'?options.receiverDshProfile??'any':undefined;
  // A live retry after creating the project captures history only. Bind it
  // to the same conversation generation even though its workspace graph changed.
  // Saved-image transfers retain their original digest-based ledger keys.
  const snapshot=store.image(image);
  const liveDigest=live?createHash('sha256').update(JSON.stringify([snapshot.harness,snapshot.cwd,
    snapshot.native,snapshot.view,snapshot.artifacts,snapshot.leafId])).digest('hex'):undefined;
  const identity=liveDigest?'live:'+liveDigest:image;
  const key=createHash('sha256').update(JSON.stringify([identity,requested,home,profile,destination.project])).digest('hex');
  const conversion=JSON.stringify([options.loadOptions?.rewriteBuiltins!==false,options.loadOptions?.availableTargetTools?[...new Set(options.loadOptions.availableTargetTools)].sort():null,options.loadOptions?.onConflict??'skip-workspace']);
  const root=join(capsuleHome(),'ssh-native');mkdirSync(root,{recursive:true,mode:0o700});
  const file=join(root,key+'.json'),lock=join(root,key+'.sqlite'),db=new DatabaseSync(lock);chmodSync(lock,0o600);
  try{
    try{db.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');}catch{throw new Error('Native SSH migration to this destination is already running; retry after it finishes');}
    let record:NativeSSHRecord|undefined;
    if(existsSync(file)){
      try{record=JSON.parse(readFileSync(file,'utf8'));}catch{throw new Error('Native SSH migration record is unreadable; review '+file+' before retrying');}
      if(record?.version!==1||record.liveDigest!==liveDigest||(!live && record.image!==image)||
        typeof record.image!=='string'||!/^[a-f0-9]{64}$/.test(record.image)||record.host!==host||record.home!==home||record.profile!==profile||record.project!==destination.project||
        typeof record.recoveryPrefix!=='string'||physical(record.recoveryPrefix)!==physical(join(capsuleHome(),'restores',record.image+'-')))throw new Error('Native SSH migration record does not match this destination');
      if(record.phase!=='failed'&&record.conversion!==conversion)throw new Error('This image was already received with different conversion options; choose a new destination project to prepare another conversation');
      if(record.phase==='needs-review')throw new Error('Native SSH publication needs review before retrying: '+file);
      if(record.phase==='publishing'){
        record.recovery=interruptedNativeRecovery(record);
        if(!record.recovery){record.phase='needs-review';writeNativeRecord(file,record);throw new Error('Native SSH publication was interrupted; review '+file+' before retrying');}
        record.phase='complete';
      }
      if(record.phase==='complete'){
        try{record.recovery=await refreshNativeRecovery(record,store);}catch(error){record.phase='needs-review';record.error=String(error);writeNativeRecord(file,record);throw error;}
        writeNativeRecord(file,record);return nativeResult(store,record.image,options,destination,record.recovery,true,record.workspaceMode);
      }
      if(record.phase!=='failed')throw new Error('Unknown native SSH migration state');
    }
    destination.verify();
    record={version:1,image,host,home,profile,liveDigest,workspaceMode:snapshot.workspaceMode??'full',project:destination.project,projectProof:destination.proof,recoveryPrefix:join(capsuleHome(),'restores',image+'-'),conversion,phase:'publishing'};
    writeNativeRecord(file,record);
    let recovery:NativeRecovery;
    try{
      recovery=await desktopRestore(store,image,requested,destination.existing?destination.project:dirname(destination.project),destination.existing?undefined:destination.project,true,
        {...options.loadOptions,...(destination.existing?{attach:destination.project,onConflict:options.loadOptions?.onConflict??'skip-workspace'}:{}),dshProfile:options.receiverDshProfile,waitForDshReceipt:false});
    }catch(error){record.phase=host==='dsh'||host==='pi-roam'?'needs-review':'failed';record.error=String(error);writeNativeRecord(file,record);throw error;}
    assertNativeRecovery(record,recovery);const result=nativeResult(store,image,options,destination,recovery);
    record.projectProof??=captureReceivingProject(destination.project,store.root);
    record.recovery=recovery;record.phase='complete';writeNativeRecord(file,record);return result;
  }finally{db.close();}
}

function hashList(value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length > limit) throw new Error('Invalid SSH object list');
  return value.map(hashField);
}

function outgoingGraph(source:Store,imageOrRef:string){
  progress('verify');
  return verifiedGraph(source,source.resolve(imageOrRef));
}

async function sendGraphActive(source: Store, graph: VerifiedGraph, reader: FrameReader, write: WriteBytes): Promise<TransferResult> {
  const image = graph.root;
  progress('send',0,0);
  await writeFrame(write, {op:'image', image, count:graph.size, delta:1, protocol:PROTOCOL});
  let transferredObjects = 0, transferredBytes = 0;

  const offer = async (batch: string[]) => {
    await writeFrame(write, {op:'offer', ids:batch});
    const response = await reader.frame('need');
    const need = hashList(response.ids, batch.length);
    const allowed = new Set(batch);
    for (const id of need) {
      if (!allowed.delete(id)) throw new Error('Peer requested an unoffered object');
      transferredBytes += await writeObject(write, source, id);
      transferredObjects++;
      progress('send',transferredObjects,transferredBytes);
    }
    await reader.frame('received');
    return response;
  };
  // The first offer is valid on every v1 peer. An older receiver simply
  // answers "need"; it never waits for a negotiation reply it cannot parse.
  const first = await offer([image]);
  let base: string | undefined;
  if (first.delta === 1) {
    const suggested = first.base == null ? undefined : hashField(first.base);
    if (suggested && hasVerifiedGraph(source,suggested)) base = suggested;
    await writeFrame(write, {op:'plan',base:base ?? null});
  }
  let batch: string[] = [];
  for (const id of graph.ids(base)) {
    if (id === image) continue;
    batch.push(id);
    if (batch.length === BATCH) { await offer(batch); batch = []; }
  }
  if (batch.length) await offer(batch);
  await writeFrame(write, {op:'commit'});
  progress('remote');
  const done = await reader.frame('published');
  if (done.image !== image || done.reachableObjects !== graph.size || done.transferredBytes !== transferredBytes || done.transferredObjects !== transferredObjects) {
    throw new Error('Remote publication receipt does not match the transfer');
  }
  return {image, protocol:done.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, reachableObjects:graph.size, transferredObjects, transferredBytes, ...(done.restored ? {restored:done.restored as TransferResult['restored']} : {})};
}

type HandoffSource='live'|'image';

async function receiveGraph(target: Store, options: SSHOptions, reader: FrameReader, write: WriteBytes, handoff?:HandoffSource): Promise<TransferResult> {
  const destination=options.native?nativeProject(target,options):undefined;
  return withStoreActivity(target.root,()=> receiveGraphActive(target,options,reader,write,destination,handoff));
}

async function receiveGraphActive(target: Store, options: SSHOptions, reader: FrameReader, write: WriteBytes,
  destination?:NativeDestination,handoff?:HandoffSource): Promise<TransferResult> {
  const current=options.ref?target.readRef(options.ref):undefined;
  const expected=options.expected!==undefined?options.expected:current;
  if(handoff){
    if(!destination)throw new Error('SSH handoff requires a native destination');
    if(expected!==current)throw new Error('Ref changed concurrently');
    await writeFrame(write,{op:'destination',existing:destination.existing});
  }
  const imageFrame = await reader.frame('image');
  progress('receive',0,0);
  const image = hashField(imageFrame.image);
  const count = countField(imageFrame.count);
  const stage = incomingStore(target, image);
  const offered = new Set<string>();
  let transferredObjects = 0, transferredBytes = 0;
  if (!count) throw new Error('SSH image inventory must include its root');
  const delta = imageFrame.delta === 1;
  let confirmedBase: string | undefined;
  let base: string | undefined;
  for (;;) {
    const frame = await reader.frame();
    if (frame.op === 'commit') break;
    if (frame.op !== 'offer') throw new Error('Expected an SSH offer or commit frame');
    const ids = hashList(frame.ids,Math.min(BATCH,count-offered.size));
    if (!ids.length) throw new Error('Empty SSH object offer');
    const first = delta && offered.size === 0;
    if (first && (ids.length !== 1 || ids[0] !== image)) throw new Error('Expected image root in the first SSH offer');
    const need: string[] = [];
    for (const id of ids) {
      if (offered.has(id)) throw new Error('Duplicate SSH object offer');
      offered.add(id);
      if (!hasVerified(target, id) && !hasVerified(stage, id)) need.push(id);
    }
    if (first) {
      const candidate = options.ref ? target.readRef(options.ref) : undefined;
      confirmedBase = hasVerifiedGraph(target,image) ? image :
        candidate && hasVerifiedGraph(target,candidate) ? candidate : undefined;
    }
    await writeFrame(write, {op:'need', ids:need, ...(first ? {delta:1,base:confirmedBase ?? null} : {})});
    for (const id of need) {
      const object = await reader.frame('object');
      if (hashField(object.id) !== id) throw new Error('Unexpected object in SSH stream');
      const size = countField(object.size);
      await readObject(reader, stage, id, size);
      transferredBytes += size;
      transferredObjects++;
      progress('receive',transferredObjects,transferredBytes);
    }
    await writeFrame(write, {op:'received'});
    if (first) {
      const plan = await reader.frame('plan');
      if (plan.base !== null) {
        base = hashField(plan.base);
        if (base !== confirmedBase) throw new Error('SSH base was not confirmed by the receiver');
      }
    }
  }
  if (!offered.has(image)) throw new Error('SSH inventory is missing its image root');
  // The root probe is not part of the delta if the confirmed base already owns it.
  if (base && verifiedGraph(target,base).has(image)) offered.delete(image);
  destination?.verify();
  progress('verify');
  const published = publishIncoming(target, image, options.ref, expected, {base,offered,count});
  const result: TransferResult = {...published, protocol:imageFrame.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, transferredObjects, transferredBytes};
  if(destination)result.restored=await restoreNative(target,image,options,destination,handoff==='live');
  else if (options.into) {
    const recovery = load(target, image, options.into, options.target, options.loadOptions);
    const {workspace, session, sessionId, harness, resources} = recovery;
    result.restored = {image, workspace, session, sessionId, harness, resources,requestedHarness:recovery.requestedHarness,t3code:recovery.t3code, resume:resumeCommand(recovery,image,target.root), recovery:join(options.into, 'recovery.json')};
  }
  await writeFrame(write, {op:'published', ...result});
  return result;
}

function streamWriter(stream: Writable): WriteBytes {
  // The callback reports EPIPE to the awaiting caller. Node emits 'error' separately.
  stream.on('error', () => {});
  return bytes => new Promise<void>((resolve, reject) => {
    stream.write(bytes, error => error ? reject(error) : resolve());
  });
}

/** The peer has the privileges of the authenticated SSH login. All paths travel as data. */
export async function serveSSHStdio(input: Readable = process.stdin, output: Writable = process.stdout) {
  const reader = new FrameReader(input);
  const write = streamWriter(output);
  try {
    const hello = await reader.frame('hello');
    if (typeof hello.protocol !== 'string' || !PROTOCOLS.has(hello.protocol)) throw new Error('Unsupported SSH transport version');
    const handoff=hello.direction==='handoff';
    const store = new Store(hello.store===undefined?storePath():pathField(hello.store));
    if(handoff){
      if(hello.source!=='live' && hello.source!=='image')throw new Error('Invalid SSH handoff source');
      const options=validateOptions(hello.options,true);
      if(!options.native || !options.into)throw new Error('SSH handoff requires a native destination');
      if(options.into.startsWith('~/'))options.into=resolve(process.env.HOME||homedir(),options.into.slice(2));
      await receiveGraph(store,options,reader,write,hello.source);
    }else if (hello.direction === 'push') {
      await receiveGraph(store, validateOptions(hello.options), reader, write);
    } else if (hello.direction === 'pull' && typeof hello.selector === 'string') {
      const selector=hello.selector;
      await withStoreActivity(store.root,()=>sendGraphActive(store,outgoingGraph(store,selector),reader,write));
    } else throw new Error('Invalid SSH operation');
  } catch (error) {
    try { await writeFrame(write, {op:'error', message:String(error instanceof Error ? error.message : error).slice(0,4096)}); }
    catch { /* The caller may already have disconnected. */ }
    throw error;
  } finally { input.pause(); }
}

type HandoffSelector=string|((existing:boolean)=>string|Promise<string>);
type SSHRequest={direction:'push';selector:VerifiedGraph}|{direction:'pull';selector:string}|{direction:'handoff';selector:HandoffSelector};

async function transferSSH(request:SSHRequest, store: Store, uri: string, options: SSHOptions, install=false) {
  progress('connect');
  const {direction,selector}=request;
  const endpoint = parseEndpoint(uri);
  options=validateOptions(options,direction==='handoff');
  const override = process.env.CAPSULE_SSH_REMOTE_BIN ?? process.env.AGENT_GO_SSH_REMOTE_BIN;
  if (override) pathField(override);
  const remoteCommand = override
    ? "exec '" + override.replaceAll("'", "'\\''") + "' transport-stdio"
    : remoteTransport(install);
  const args = ['-T', ...(endpoint.port ? ['-p', endpoint.port] : []), ...(endpoint.user ? ['-l', endpoint.user] : []),
    '--', endpoint.host, remoteCommand];
  const child = spawn('ssh', args, {stdio:['pipe','pipe','pipe']});
  let diagnostic = '';
  child.stderr.setEncoding('utf8').on('data', text => { diagnostic = (diagnostic + text).slice(-4096); });
  const closed = new Promise<number|null>(resolve => {
    child.on('error', error => { diagnostic = error.message; });
    child.once('close', resolve);
  });
  const reader = new FrameReader(child.stdout);
  const send = streamWriter(child.stdin);
  let written = 0;
  const write: WriteBytes = async bytes => { await send(bytes); written += bytes.length; };
  try {
    // A v1-only peer validates hello before sending any frames. Negotiate the
    // preferred spelling on image/published without another SSH round trip.
    const hello = {op:'hello', protocol:LEGACY_PROTOCOL, direction, store:endpoint.store};
    let result:TransferResult;
    if(direction==='handoff'){
      // A distinct direction makes old peers fail before capture. Never guess
      // that an unreachable or unsupported receiving project needs a full copy.
      await writeFrame(write,{...hello,options,source:typeof selector==='string'?'image':'live'});
      const {existing}=await reader.frame('destination').catch(error=>{
        if(error instanceof Error && ['Invalid SSH operation','SSH transport requires an absolute path'].includes(error.message))
          throw new Error('Update Capsule on the receiving host to support SSH project preflight.');
        throw error;
      });
      if(typeof existing!=='boolean')throw new Error('Invalid SSH destination receipt');
      result=await withStoreActivity(store.root,async()=>{
        const image=typeof selector==='string'?selector:await selector(existing);
        return sendGraphActive(store,outgoingGraph(store,image),reader,write);
      });
    }else if(direction==='push'){
      await writeFrame(write,{...hello,options});
      result=await sendGraphActive(store,selector,reader,write);
    }else{
      await writeFrame(write,{...hello,selector});
      result=await receiveGraph(store,options,reader,write);
    }
    child.stdin.end();
    await reader.end();
    if (await closed !== 0) throw new Error('SSH transport exited unsuccessfully');
    if(options.native){
      if(result.restored?.native!==true||!['ready','prepared','queued','pending'].includes(result.restored.status??''))
        throw new Error('The SSH receiver returned only an isolated restore. Update Capsule on the receiving host before requesting native migration.');
      if(direction!=='pull'&&result.restored.resume&&result.restored.harness!=='dsh'&&result.restored.harness!=='pi-roam')
        result.restored.sshResume=['ssh','-t',...(endpoint.port?['-p',endpoint.port]:[]),...(endpoint.user?['-l',endpoint.user]:[]),'--',endpoint.host,result.restored.resume].map(shellWord).join(' ');
    }
    return {...result,wire:{sentBytes:written,receivedBytes:reader.receivedBytes,
      controlBytes:written+reader.receivedBytes-result.transferredBytes}};
  } catch (error) {
    child.stdin.destroy();
    child.stdout.destroy();
    // OpenSSH can close stdout before forwarding stderr and the exit status.
    // Give a failed launch time to finish, but still bound cleanup on a stuck peer.
    const launching=!override && !reader.receivedBytes;
    const stop=launching?setTimeout(()=>child.kill(),1000):undefined;
    if(!launching)child.kill();
    await closed;
    clearTimeout(stop);
    throw new Error([error instanceof Error ? error.message : String(error), diagnostic.trim()].filter(Boolean).join(': '),{cause:error});
  }
}

export function handoffSSH(source:Store,host:string,selector:HandoffSelector,options:SSHOptions) {
  if(!host.startsWith('ssh://') && /[\\/?#]/.test(host))throw new Error('Choose an SSH host or ssh:// endpoint');
  const uri=host.startsWith('ssh://')?host:'ssh://'+host;
  return transferSSH({direction:'handoff',selector},source,uri,{...options,native:true});
}

export function syncSSH(source: Store, uri: string, imageOrRef: string, options: SSHOptions = {}, installRemote=false) {
  return withStoreActivity(source.root,()=>{
    const graph=outgoingGraph(source,imageOrRef);
    return transferSSH({direction:'push',selector:graph},source,uri,options,installRemote);
  });
}

export function pullSSH(target: Store, uri: string, imageOrRef: string, options: SSHOptions = {}, installRemote=false) {
  return transferSSH({direction:'pull',selector:imageOrRef},target,uri,options,installRemote);
}

/** Native /cap commands have access to the source roster only; the remote host owns its roster. */
export async function nativeSSHTransfer(store: Store, image: string, endpoint: string, into?: string, target?: Harness, loadOptions?: LoadOptions) {
  if (!endpoint.startsWith('ssh://')) throw new Error('Use an ssh:// endpoint or a local store directory');
  const ref = /^[a-f0-9]{64}$/.test(image) ? undefined : image;
  // A native host can report only its source tools. The receiving host chooses
  // its own roster, homes and profiles; no source activation state crosses SSH.
  const conversion:LoadOptions={...(loadOptions?.rewriteBuiltins!==undefined?{rewriteBuiltins:loadOptions.rewriteBuiltins}:{}),
    ...(loadOptions?.onConflict?{onConflict:loadOptions.onConflict}:{})};
  const receipt = await syncSSH(store,endpoint,image,{ref,into,target,native:!!into,loadOptions:conversion});
  const transfer = `Synced ${receipt.image}\nTransferred ${receipt.transferredObjects} objects (${receipt.transferredBytes} bytes)`;
  if(!receipt.restored)return transfer;
  const restored=receipt.restored,command=restored.sshResume??restored.resume;
  return `${transfer}\nTarget ${restored.harness}\nNative status: ${restored.status}\nRemote workspace ${restored.workspace}\nRemote session ${restored.session}`+
    (restored.launcher?.message?'\n'+restored.launcher.message:'')+(restored.codexIndex?.message?'\n'+restored.codexIndex.message:'')+(command?'\n'+command:'');
}
