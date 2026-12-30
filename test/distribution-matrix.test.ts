import {expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {validateDistribution} from '../benchmark/capabilities/distribution-check.ts';
import {registrySources} from '../benchmark/source-files.ts';

const root=resolve(import.meta.dir,'..');
const hash=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
const digestFiles=(files:string[])=>Object.fromEntries(files.map(path=>[path,hash(readFileSync(join(root,path)))]));

function fixture() {
  // Synthetic route records exercise verifier admission independently of running
  // two physical hosts. Published evidence is loaded separately by check.ts.
  const profile={status:'current-source',protocolVersion:1,registryEvidence:'distributionRegistry',nativeEvidence:'distributionNative',
    platforms:['darwin-x64','linux-x64'],harnesses:['pi','dsh'],transports:['registry','ssh','bundle'],routes:12,
    continuation:'scripted-http-native-write',registryFileBytes:67108864,initialRounds:128,appendedRounds:2};
  const registry=JSON.parse(readFileSync(join(root,'benchmark/capabilities/distribution-registry.json'),'utf8'));
  registry.sourceHashes=digestFiles(registrySources);
  const files:string[]=['package.json'];
  const add=(path:string)=>{
    if(statSync(join(root,path)).isDirectory()) {
      for(const name of readdirSync(join(root,path)))add(path+'/'+name);
    } else files.push(path);
  };
  for(const path of JSON.parse(readFileSync(join(root,'package.json'),'utf8')).files)add(path);
  const report:any={schemaVersion:1,profile:'distribution-native-cross-os-v1',allPassed:true,sourceDrift:false,migrationModelCalls:0,
    sourceHashes:digestFiles(['benchmark/probes/distribution-host.ts','benchmark/probes/distribution-native.ts','integrations/pi/index.ts','integrations/dsh/index.ts',
      'src/registry.ts','src/ssh.ts','src/bundle.ts','src/platform.ts','src/distribution.ts']),
    releaseFiles:digestFiles(files),releaseSha256:hash('fixture tarball'),platforms:['darwin/x64','linux/x64'],
    harnesses:{pi:'90ed3e3b14b58c48193a467e4d5af035570ce56d',dsh:'39163dd30f703a79079e2d2446545cff3c453738'},
    mode:'scripted-loopback-http',externalModelRequests:0,harnessVersions:{pi:'1.5.2',dsh:'0.2.2-rc.3'},node:'24.22.1',bun:'1.4.4',
    sandbox:{version:'0.0.83',readDeny:true,writeDeny:true,linkDeny:true,parentEnvWithheld:true,hostLoopbackDenied:true,
      policySha256:{darwin:hash('darwin'),linux:hash('linux')}},installations:[],routes:[]};
  for(const sourceOS of ['darwin','linux'])for(const harness of profile.harnesses) {
    const targetOS=sourceOS==='darwin'?'linux':'darwin';
    report.installations.push({harness,platform:sourceOS,arch:'x64',installed:true,releaseSha256:report.releaseSha256,
      installedEntrySha256:report.releaseFiles['lib/'+harness+'.js'],node:'v24.22.1',
      manager:harness==='pi'?'Pi DefaultPackageManager.installAndPersist':'DSH runPluginCommand',
      activation:harness==='pi'?'native resource loader':'Cordis loader',srtPolicySha256:hash('install')});
    const seed=sourceOS+'/'+harness;
    for(const transport of profile.transports)report.routes.push({
      sourceOS,targetOS,harness,transport,image:hash('image:'+seed),base:hash('base:'+seed),initialObjectBytes:1100000,
      ...(transport==='registry'?{registryCounters:{uploadedObjectBytes:1104096,downloadedObjectBytes:1104096}}:
        transport==='ssh'?{remoteMigrationVerified:true}:{fullArchive:{base:null,archiveBytes:1120000,sha256:hash('full')},
          deltaArchive:{base:hash('base:'+seed),archiveBytes:5000,sha256:hash('delta')}}),
      deltaObjectBytes:4096,repeatObjectBytes:0,sourceFirstRequestSha256:hash('source:'+seed),
      firstRequestSha256:hash('receiver:'+seed+transport),sourceNormalizedRequestSha256:hash(seed),normalizedRequestSha256:hash(seed),
      requestEquivalentAfterDocumentedHostChanges:true,nativeTool:'write',toolResultObserved:true,noticeObserved:true,
      fileMode:0o751,directoryMode:0o750,relativeSymlink:'lines.txt',crlfSha256:hash('first line\r\n旅行 🌱\r\n'),
      receiptSha256:hash('TRAVEL-83 completed on the receiving workspace.\n'),
      payloadSha256:'4352ad30971e7ef27200e4a09b79a00c2dc8ea520231f307005e608cf3936373',
      targetEnvironment:targetOS,credentialFileOmitted:true,commandInferenceRequests:0,externalModelRequests:0,scriptedHTTPRequests:2,
      sourceScriptedHTTPRequests:5,toolResultRequestSha256:hash('result'),sourceSrtPolicySha256:hash('seed'),srtPolicySha256:hash('receive')});
  }
  return {profile,registry,native:report,reports:{distributionRegistry:registry,distributionNative:report}};
}

test('distribution profile admits exactly the two OS, three transports and replay-native continuation',()=>{
  const f=fixture();expect(()=>validateDistribution(f.profile,f.reports,root)).not.toThrow();
  const claims=[{routes:24},{continuation:'live-model'},{platforms:['darwin-x64','linux-arm64']},
    {transports:['registry','s3','ssh','bundle']},{registryFileBytes:2**30},{maxGB:100}];
  for(const claim of claims)expect(()=>validateDistribution({...f.profile,...claim},f.reports,root)).toThrow('Unmeasured distribution profile');
});

test('wire counters, resumed object counts, rejection checks and CAS outcomes constrain registry claims',()=>{
  const f=fixture();
  function reject(change:(r:any)=>void) {
    const altered=structuredClone(f.registry);
    change(altered);
    expect(()=>validateDistribution(f.profile,{...f.reports,distributionRegistry:altered},root)).toThrow();
  }
  reject(r=>{r.efficiency.deltaRequestBodyBytes=r.efficiency.stages.deltaPush.transfer.transferredBytes;});
  reject(r=>{r.efficiency.stages.repeatPush.server.uploadedObjectBytes=17;});
  reject(r=>{r.efficiency.stages.repeatPull.server.inventoryBytes=65;});
  reject(r=>{r.efficiency.stages.deltaPull.transfer.image=r.efficiency.initialImage;});
  reject(r=>{r.faults.interruptedPut.sentPrefixBytes=r.faults.interruptedPut.declaredBytes;});
  reject(r=>{r.faults.interruptedPull.completedRetained=0;});
  reject(r=>{r.faults.concurrent.conflicts=0;});
  reject(r=>{r.faults.digestMismatchRejected=false;});
  reject(r=>{r.faults.storeFsck.unreferenced=3;});
  reject(r=>{r.sourceHashes['src/registry.ts']='a'.repeat(64);});
  reject(r=>{delete r.sourceHashes['src/harnesses/formats.ts'];});
  reject(r=>{delete r.sourceHashes['src/storage/objects/chunks.ts'];});
});

test('each OS native installation, release byte manifest and route receipt is necessary',()=>{
  const f=fixture();
  function reject(change:(r:any)=>void) {
    const altered=structuredClone(f.native);change(altered);
    expect(()=>validateDistribution(f.profile,{...f.reports,distributionNative:altered},root)).toThrow();
  }
  reject(r=>{r.installations[2]=r.installations[0];});
  reject(r=>{r.installations[0].releaseSha256=hash('different tarball');});
  reject(r=>{r.installations[1].installedEntrySha256=hash('old native plugin');});
  reject(r=>{delete r.releaseFiles['lib/pi.js'];});
  reject(r=>{delete r.releaseFiles['lib/cli.js'];});
  reject(r=>{r.releaseFiles['lib/index.js']=hash('wrong bundle');});
  reject(r=>{r.releaseFiles['src/registry.ts']=r.sourceHashes['src/registry.ts'];});
  reject(r=>{delete r.sourceHashes['src/registry.ts'];});
  reject(r=>{r.sourceHashes['src/ssh.ts']=hash('source drift');});
  reject(r=>{r.releaseFiles['lib/dsh.js']=hash('rebuilt drift');});
  reject(r=>{delete r.sourceHashes['benchmark/probes/distribution-native.ts'];});
  reject(r=>{r.harnesses.pi='0'.repeat(40);});
  reject(r=>{r.routes.pop();});
  reject(r=>{r.routes[8]=r.routes[0];});
  reject(r=>{r.routes[0].sourceArch='arm64';});
  reject(r=>{r.routes[0].sourceHarness='codex';});
  reject(r=>{r.routes[0].transport='local';});
  reject(r=>{r.routes.find((route:any)=>route.transport==='bundle').deltaArchive.base=hash('wrong base');});
  reject(r=>{r.routes.find((route:any)=>route.transport==='ssh').remoteMigrationVerified=false;});
  reject(r=>{r.routes.find((route:any)=>route.transport==='registry').registryCounters.downloadedObjectBytes=0;});
  reject(r=>{r.routes[0].sourceNormalizedRequestSha256=hash('different content');});
  reject(r=>{r.routes[0].scriptedHTTPRequests=0;});
  reject(r=>{r.routes[0].externalModelRequests=1;});
  reject(r=>{r.routes[0].commandInferenceRequests=1;});
  reject(r=>{r.routes[0].noticeObserved=false;});
  reject(r=>{r.routes[0].toolResultObserved=false;});
  reject(r=>{r.routes[0].receiptSha256=hash('no write');});
  reject(r=>{r.routes[0].directoryMode=0o777;});
  reject(r=>{r.routes[0].targetEnvironment=r.routes[0].sourceOS;});
  reject(r=>{r.routes[0].credentialFileOmitted=false;});
});
