import {historicalDigests} from './historical-digests.ts';
import {registrySources} from '../source-files.ts';
import {execFileSync} from 'node:child_process';
// Acceptance checks for the current network and native distribution evidence.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, realpathSync, statSync} from 'node:fs';
import {isAbsolute, join, relative, resolve} from 'node:path';

const project=resolve(import.meta.dir,'../..');
export const distributionRevision='d17f0397afe6f43877313789ea6cdcbdc2443ca1';

const mib=1024**2;
const osNames=['darwin','linux'];
const harnessNames=['pi','dsh'];
const transports=['registry','ssh','bundle'];
const expectedProfile={
  status:'current-source',protocolVersion:1,registryEvidence:'distributionRegistry',nativeEvidence:'distributionNative',
  platforms:['darwin-x64','linux-x64'],harnesses:harnessNames,transports,routes:12,continuation:'scripted-http-native-write',
  registryFileBytes:64*mib,initialRounds:128,appendedRounds:2,
};
const historicalRegistryFiles=[
  'src/registry.ts','src/registry-server.ts','src/registry-wire.ts','src/distribution.ts','src/json-admission.ts','src/store.ts','src/image.ts',
  'src/tree.ts','src/file-stream.ts','src/cdc.ts','src/session-io.ts','src/cli.ts',
  'benchmark/probes/registry.ts','benchmark/probes/registry-case.ts','test/registry.test.ts',
];
const nativeFiles=['benchmark/probes/distribution-host.ts','benchmark/probes/distribution-native.ts',
  'integrations/pi/index.ts','integrations/dsh/index.ts'];
const pinnedHarnesses={pi:'90ed3e3b14b58c48193a467e4d5af035570ce56d',dsh:'39163dd30f703a79079e2d2446545cff3c453738'};
const sha=(data: string|Buffer)=>createHash('sha256').update(data).digest('hex');

function digest(value:unknown, label:string) {
  assert(typeof value==='string' && /^[0-9a-f]{64}$/.test(value),'Invalid SHA-256: '+label);
}
function integer(value:unknown,label:string,minimum=0):number {
  assert(typeof value==='number' && Number.isSafeInteger(value) && value>=minimum,'Invalid count: '+label);
  return value;
}
function keys(data:Record<string,unknown>, names:string[], label:string) {
  assert.deepEqual(Object.keys(data).sort(),[...names].sort(),label);
}
function verifyFiles(root:string, hashes:Record<string,string>, required:string[],revision?:string) {
  assert(hashes&&typeof hashes==='object'&&!Array.isArray(hashes),'Missing source hash table');
  for(const file of required)assert(Object.hasOwn(hashes,file),'Missing current file hash: '+file);
  const boundary=realpathSync(root);
  const archived=revision?historicalDigests(boundary,revision,Object.keys(hashes)):undefined;
  for(const [file,value] of Object.entries(hashes)){
    digest(value,file);
    assert(file.split('/').every(part=>part && part!=='.' && part!=='..' && !part.includes('\\')),'Invalid source path');
    if(archived){
      assert.equal(archived.get(file),value,'Historical source drift '+file);continue;
    }
    const path=realpathSync(resolve(boundary,file)), local=relative(boundary,path);
    assert(local && !isAbsolute(local) && !local.startsWith('..'),'Source outside project');
    assert.equal(sha(readFileSync(path)),value,'Source drift '+file);
  }
}

function releaseMembers(root:string,revision?:string):string[] {
  if(revision){
    const manifest=JSON.parse(execFileSync('git',['-C',root,'show',revision+':package.json'],{encoding:'utf8'}));
    return execFileSync('git',['-C',root,'ls-tree','--name-only','-r',revision,'--','package.json',...manifest.files],{encoding:'utf8'}).trim().split('\n');
  }
  const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
  const files=new Set<string>(['package.json']);
  const visit=(name:string)=>{
    if(statSync(join(root,name)).isDirectory()) {
      for(const entry of readdirSync(join(root,name)))visit(name+'/'+entry);
    } else files.add(name);
  };
  for(const name of pkg.files)visit(name);
  return [...files];
}

function cleanFsck(fsck:any,name:string,image:string) {
  assert.equal(fsck.valid,true);
  assert.equal(fsck.unreferenced,0);
  assert.deepEqual(fsck.errors,[]);
  assert.deepEqual(fsck.locks,[]);
  assert.deepEqual(fsck.temporaryRefs,[]);
  assert.deepEqual(fsck.refs,{[name]:image});
  integer(fsck.objects,'published store objects',1);
}

function registryEvidence(report:any,root:string,revision?:string) {
  assert.equal(report.profile,'distribution-http-v1');
  assert.equal(report.version,1);
  assert.equal(report.sourceDrift,false);
  assert.equal(report.platform,'darwin');assert.equal(report.architecture,'x64');
  assert.equal(report.llmCalls,0);assert.equal(report.sandbox.name,'srt');
  assert.equal(report.sandbox.version,'0.0.83');assert.equal(report.sandbox.network,'loopback');
  digest(report.sandbox.policySha256,'Registry sandbox');
  verifyFiles(root,report.sourceHashes,revision?historicalRegistryFiles:registrySources,revision);
  integer(report.testSummary.passed,'Registry tests',5);assert.equal(report.testSummary.failed,0);
  integer(report.testSummary.expectCalls,'Registry assertions',21);digest(report.testSummary.policySha256,'Registry test sandbox');
  const e=report.efficiency;
  assert.equal(e.fileBytes,expectedProfile.registryFileBytes);
  assert.equal(e.initialRounds,expectedProfile.initialRounds);assert.equal(e.appendedRounds,expectedProfile.appendedRounds);
  assert.equal(e.restoredBytes,e.fileBytes);assert.equal(e.restoredHashExact,true);
  digest(e.initialImage,'initial registry image');digest(e.finalImage,'final registry image');assert.notEqual(e.initialImage,e.finalImage);
  const stages=e.stages, names=['firstPush','firstPull','deltaPush','deltaPull','repeatPush','repeatPull'];
  keys(stages,names,'Registry requires both directions at each checkpoint');
  for(const name of names) {
    const stage=stages[name],wire=stage.server,transfer=stage.transfer;
    const pushing=name.endsWith('Push');
    for(const field of ['requests','requestControlBytes','responseControlBytes','inventoryBytes','uploadedObjects',
      'uploadedObjectBytes','downloadedObjects','downloadedObjectBytes'])integer(wire[field],name+' '+field);
    integer(wire.requests,'HTTP requests',1);integer(wire.responseControlBytes,'HTTP control responses',1);
    const objects=integer(transfer.transferredObjects,'transferred objects');
    const bytes=integer(transfer.transferredBytes,'object bytes');
    integer(transfer.reachableObjects,'reachable objects',e.initialRounds*2);
    assert.equal(transfer.image,name.startsWith('first')?e.initialImage:e.finalImage);
    assert.equal(wire.uploadedObjects,pushing?objects:0);assert.equal(wire.downloadedObjects,pushing?0:objects);
    assert.equal(wire.uploadedObjectBytes,pushing?bytes:0);assert.equal(wire.downloadedObjectBytes,pushing?0:bytes);
    if(pushing) {
      integer(wire.requestControlBytes,'negotiation and ref publication',1);
      assert.equal(wire.inventoryBytes,0);
    } else {
      assert.equal(wire.requestControlBytes,0);
      assert.equal(wire.inventoryBytes,65*objects,'Digest inventory must match fixture delta');
    }
    if(name.startsWith('first')) {
      assert(bytes>=e.fileBytes);assert.equal(objects,transfer.reachableObjects);
    } else if(name.startsWith('delta')) {
      assert(objects>0 && objects<stages.firstPush.transfer.transferredObjects);
      assert(bytes>0 && bytes<64*1024);assert.equal(transfer.reachableObjects,stages.firstPush.transfer.reachableObjects+objects);
    } else { assert.equal(bytes,0);assert.equal(objects,0);assert.equal(transfer.reachableObjects,stages.deltaPush.transfer.reachableObjects); }
  }
  for(const name of ['first','delta','repeat'])assert.deepEqual(stages[name+'Push'].transfer,stages[name+'Pull'].transfer);
  assert.equal(e.deltaRequestBodyBytes,stages.deltaPush.server.requestControlBytes+stages.deltaPush.server.uploadedObjectBytes);
  assert(e.deltaRequestBodyBytes<64*1024);cleanFsck(e.registryFsck,'shared',e.finalImage);
  assert.equal(e.registryFsck.objects,stages.deltaPush.transfer.reachableObjects);
  const faults=report.faults;
  for(const name of ['oldRefReadable','digestMismatchRejected','invalidTreeRejected','undistributedGraphDenied','storeUnchangedAfterFailures']) {
    assert.equal(faults[name],true,'Missing registry rejection or integrity check '+name);
  }
  assert.equal(faults.rejectedUnauthenticated,401);assert.equal(faults.rejectedReadOnly,403);
  const put=faults.interruptedPut,get=faults.interruptedPull;
  const cut=integer(put.sentPrefixBytes,'interrupted prefix length',1);
  assert(cut<integer(put.declaredBytes,'interrupted length',1));assert.equal(put.partialRetained,false);
  assert.equal(put.completedRetainedAcrossRestart,1);assert.equal(get.completedRetained,2);
  digest(put.image,'resumed image');assert.equal(get.image,put.image);
  assert.equal(get.reachableObjects,put.reachableObjects);
  assert.equal(integer(get.transferredObjects,'resumed pull',1)+get.completedRetained,get.reachableObjects);
  integer(put.transferredBytes,'resumed push bytes',1);integer(get.transferredBytes,'resumed pull bytes',1);
  integer(put.transferredObjects,'resumed push objects',1);
  assert.equal(faults.concurrent.successes,1);assert.equal(faults.concurrent.conflicts,1);
  assert.equal(faults.concurrent.previousRoot,put.image);digest(faults.concurrent.winner,'CAS winner');
  assert.notEqual(faults.concurrent.winner,put.image);
  cleanFsck(faults.storeFsck,'shared',faults.concurrent.winner);
}

function nativeEvidence(report:any,root:string,revision?:string) {
  assert.equal(report.profile,'distribution-native-cross-os-v1');assert.equal(report.schemaVersion,1);
  assert.equal(report.allPassed,true);assert.equal(report.sourceDrift,false);assert.equal(report.migrationModelCalls,0);
  assert.equal(report.mode,'scripted-loopback-http');assert.equal(report.externalModelRequests,0);
  assert.equal(report.node,'24.22.1');assert.equal(report.bun,'1.4.4');
  assert.deepEqual(report.harnessVersions,{pi:'1.5.2',dsh:'0.2.2-rc.3'});
  assert.equal(report.sandbox.version,'0.0.83');assert.deepEqual(report.platforms,['darwin/x64','linux/x64']);
  for(const field of ['readDeny','writeDeny','linkDeny','parentEnvWithheld','hostLoopbackDenied'])assert.equal(report.sandbox[field],true,'Missing native isolation proof '+field);
  for(const os of osNames)digest(report.sandbox.policySha256[os],os+' isolation');
  assert.deepEqual(report.harnesses,pinnedHarnesses);
  // The historical distribution shipped TypeScript. Current packages ship
  // bundles, so verify their source inputs separately from the archive.
  const sources=['src/registry.ts','src/ssh.ts','src/bundle.ts','src/platform.ts','src/distribution.ts'];
  verifyFiles(root,report.sourceHashes,revision?nativeFiles:[...nativeFiles,...sources],revision);
  digest(report.releaseSha256,'release tarball');
  const members=releaseMembers(root,revision);
  keys(report.releaseFiles,members,'Release file coverage');
  verifyFiles(root,report.releaseFiles,['package.json','lib/pi.js','lib/dsh.js','integrations/dsh/cordis.patch.yml',
    ...(revision?sources:['lib/cli.js','lib/index.js','lib/native-io.js','lib/capture-worker.js','lib/projection-pi.js','lib/projection-dsh.js'])],revision);
  assert.equal(report.installations.length,4,'Expected four native installations');
  const installations=new Set<string>();
  for(const installation of report.installations) {
    assert(osNames.includes(installation.platform)&&harnessNames.includes(installation.harness));assert.equal(installation.arch,'x64');
    assert.equal(installation.installed,true);assert.equal(installation.releaseSha256,report.releaseSha256);
    assert.equal(installation.installedEntrySha256,report.releaseFiles['lib/'+installation.harness+'.js'],'Installed native entry differs from release member');
    assert.equal(installation.node,'v'+report.node);
    digest(installation.srtPolicySha256,'native installation sandbox');
    const pi=installation.harness==='pi';
    assert(installation.manager.includes(pi?'DefaultPackageManager.installAndPersist':'runPluginCommand'));
    assert(installation.activation.includes(pi?'native resource loader':'Cordis loader'));
    installations.add(installation.platform+'/'+installation.harness);
  }
  assert.equal(installations.size,4,'Duplicate native installation');
  assert.equal(report.routes.length,12,'Expected twelve native routes');
  const routes=new Set<string>(), baselines=new Map<string,unknown>();
  for(const route of report.routes){
    const {sourceOS,targetOS,harness,transport}=route;
    assert(osNames.includes(sourceOS) && osNames.includes(targetOS) && sourceOS!==targetOS,'Unmeasured OS direction');
    assert(harnessNames.includes(harness)&&transports.includes(transport),'Unmeasured native harness or transport');
    const key=[sourceOS,targetOS,harness,transport].join('/');
    assert(!routes.has(key),'Duplicate native route '+key);routes.add(key);
    for(const [field,value] of Object.entries({sourceHarness:harness,targetHarness:harness,sourceArch:'x64',targetArch:'x64'})) {
      if(Object.hasOwn(route,field))assert.equal(route[field],value,'Unmeasured route '+field);
    }
    for(const field of ['base','image','srtPolicySha256','sourceSrtPolicySha256','firstRequestSha256','sourceFirstRequestSha256','sourceNormalizedRequestSha256','normalizedRequestSha256','toolResultRequestSha256'])digest(route[field],key+' '+field);
    assert.notEqual(route.base,route.image);assert.notEqual(route.sourceFirstRequestSha256,route.firstRequestSha256);
    assert.equal(route.sourceNormalizedRequestSha256,route.normalizedRequestSha256,'Native next-request content drift');
    assert.equal(route.requestEquivalentAfterDocumentedHostChanges,true);
    assert(integer(route.initialObjectBytes,key+' initial payload',mib)>integer(route.deltaObjectBytes,key+' incremental payload',1));
    assert(route.deltaObjectBytes<64*1024);
    if(transport!=='bundle'||route.repeatObjectBytes!==undefined)assert.equal(route.repeatObjectBytes,0,'Repeated transfer sent objects');
    if(transport==='registry') {
      const totals=route.initialObjectBytes+route.deltaObjectBytes;
      assert.equal(route.registryCounters.uploadedObjectBytes,totals);
      assert.equal(route.registryCounters.downloadedObjectBytes,totals);
    } else if(transport==='ssh') assert.equal(route.remoteMigrationVerified,true,'Missing remote SSH load');
    else {
      assert.equal(route.fullArchive.base,null);
      assert.equal(route.deltaArchive.base,route.base,'Incremental bundle has wrong base');
      digest(route.fullArchive.sha256,'full bundle');digest(route.deltaArchive.sha256,'incremental bundle');
      assert.notEqual(route.deltaArchive.sha256,route.fullArchive.sha256);
      assert(integer(route.fullArchive.archiveBytes,'full bundle size',route.initialObjectBytes)>integer(route.deltaArchive.archiveBytes,'delta bundle size',route.deltaObjectBytes));
    }
    assert.equal(route.sourceScriptedHTTPRequests,5);assert.equal(route.scriptedHTTPRequests,2);
    assert.equal(route.commandInferenceRequests,0);assert.equal(route.externalModelRequests,0);
    assert.equal(route.nativeTool,'write');assert.equal(route.toolResultObserved,true);
    assert.equal(route.noticeObserved,true);assert.equal(route.targetEnvironment,targetOS);assert.equal(route.credentialFileOmitted,true);
    assert.equal(route.fileMode,0o751);assert.equal(route.directoryMode,0o750);assert.equal(route.relativeSymlink,'lines.txt');
    assert.equal(route.crlfSha256,sha('first line\r\n旅行 🌱\r\n'));
    assert.equal(route.receiptSha256,sha('TRAVEL-83 completed on the receiving workspace.\n'));
    assert.equal(route.payloadSha256,'4352ad30971e7ef27200e4a09b79a00c2dc8ea520231f307005e608cf3936373');
    const cohort=sourceOS+'/'+harness;
    const checkpoint=[route.base,route.image,route.sourceFirstRequestSha256,route.sourceNormalizedRequestSha256];
    if(baselines.has(cohort))assert.deepEqual(checkpoint,baselines.get(cohort),'Native source cohort changed across transports');
    else baselines.set(cohort,checkpoint);
  }
  assert.equal(routes.size,12);
}

/** Scope is exact. Adding a platform, model mode or transport requires measured evidence. */
export function validateDistribution(profile:unknown,reports:Record<string,any>,root=project) {
  const historical=(profile as {status?:string})?.status==='historical-source';
  const revision=historical?distributionRevision:undefined;
  assert.deepEqual(profile,historical?{...expectedProfile,status:'historical-source',sourceRevision:revision}:expectedProfile,'Unmeasured distribution profile');
  registryEvidence(reports[expectedProfile.registryEvidence],root,revision);
  nativeEvidence(reports[expectedProfile.nativeEvidence],root,revision);
}
