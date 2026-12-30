import {productSources} from '../benchmark/source-files.ts';
import { expect, test } from 'bun:test';
import { readFileSync,readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve,join } from 'node:path';
import { validateMatrix,validateNativeTools,renderMatrix } from '../benchmark/capabilities/check.ts';
import { validateDarwinArm64 } from '../benchmark/capabilities/darwin-arm64-check.ts';
import {codingCases} from '../benchmark/native-coding/cases.ts';

const source = () => JSON.parse(readFileSync(resolve(import.meta.dir,'../benchmark/capabilities/matrix.json'),'utf8'));

test('capability views are generated from intact evidence and retain all dimensions', () => {
  const matrix = source();
  const reports = validateMatrix(matrix);
  expect(renderMatrix(matrix,reports)).toBe(readFileSync(resolve(import.meta.dir,'../docs/MIGRATION-MATRIX.md'),'utf8'));
  expect(matrix.scenarios).toHaveLength(4);
  expect(matrix.dimensions).toHaveLength(6);
});

test('capability checker rejects evidence changes and expanded route/platform claims', () => {
  const relabeled = source();
  relabeled.harnesses[0].id = 't3code';
  expect(() => validateMatrix(relabeled)).toThrow('measured v1 adapters');
  const changed = source();
  changed.evidence.replay.sha256 = '0'.repeat(64);
  expect(() => validateMatrix(changed)).toThrow('Changed evidence');
  const cross = source();
  cross.routes.find((route: any) => route.from !== route.to).assertions.push('next-payload-exact');
  expect(() => validateMatrix(cross)).toThrow('Unproven assertion');
  const arm = source();
  arm.routes[0].targetArch = 'arm64';
  expect(() => validateMatrix(arm)).toThrow();
  const scale = source();
  scale.fileEvidence[1].operation = 'capture-sync';
  expect(() => validateMatrix(scale)).toThrow();
  const personal = source();
  personal.scenarios[2].status = 'scoped';
  personal.scenarios[2].evidence = ['replay'];
  expect(() => validateMatrix(personal)).toThrow('Scenario evidence does not support its stated profile');
  const physical = source();
  physical.scenarios[3].status = 'scoped';
  physical.scenarios[3].evidence = ['domainWorkflows'];
  expect(() => validateMatrix(physical)).toThrow('Scenario has no evaluated profile');
  const linux = source();
  linux.platformEvidence[0].operation = 'native-continuation';
  expect(() => validateMatrix(linux)).toThrow('Unproven platform operation');
  const version=source();version.harnesses[0].version='2.0.0';
  expect(()=>validateMatrix(version)).toThrow('measured source revisions');
});

test('workspace customization discovery cannot promote an Antigravity native session import',()=>{
  const matrix=source();matrix.antigravityWorkspaceAttach.nativeSessionImport=true;
  expect(()=>validateMatrix(matrix)).toThrow('Workspace customization');
});

test('Antigravity Desktop mirror evidence cannot promote native import or an active caller',()=>{
  for(const field of ['receiver','activeCaller']){
    const matrix=source();
    matrix.harnesses.find((row:any)=>row.id==='antigravity')[field]='verified';
    expect(()=>validateMatrix(matrix)).toThrow();
  }
  const matrix=source();
  matrix.nativeCodingRoutes.push({...matrix.nativeCodingRoutes[0],from:'antigravity'});
  expect(()=>validateMatrix(matrix)).toThrow('native coding route');
});

test('streaming scale declarations remain bound to their measured harness and size',()=>{
  const dsh=source();
  dsh.streamingProfile.workspaceHarness='dsh';
  expect(()=>validateMatrix(dsh)).toThrow();
  const larger=source();
  larger.streamingProfile.workspaceBytes=2*1024**3;
  expect(()=>validateMatrix(larger)).toThrow();
  const longer=source();
  longer.streamingProfile.historyRounds=20000;
  expect(()=>validateMatrix(longer)).toThrow();
});

test('historical streaming and replay cannot be relabeled as current source evidence',()=>{
  const promoted=source();promoted.streamingProfile.status='current-source';
  expect(()=>validateMatrix(promoted)).toThrow('historical source scope');
  const detached=source();delete detached.streamingProfile.sourceRevision;
  expect(()=>validateMatrix(detached)).toThrow('measured source snapshot');
  const changed=source();changed.streamingProfile.sourceRevision='0'.repeat(40);
  expect(()=>validateMatrix(changed)).toThrow('measured source snapshot');
  const replay=source();delete replay.evidence.replay.sourceRevision;
  expect(()=>validateMatrix(replay)).toThrow('Historical replay must retain its source snapshot');
});

/** Synthetic evidence exercises checker admission; it is never written to the public matrix. */
function nativeFixture(){
  const matrix=source();
  const profile={status:'current-source',platform:'darwin-x64',cases:10,branches:5,historyRounds:120,skills:5,skillDepth:4,harnesses:['pi','dsh'],
    replayEvidence:'nativeReplay',liveEvidence:'nativeLive',complexReplayEvidence:'complexReplay',complexLiveEvidence:'complexLive',
    gitPackEvidence:'gitPack',nativeCommandsEvidence:'nativeCommands'};
  const root=resolve(import.meta.dir,'..');
  const files=[...productSources(root),
    ...readdirSync(join(root,'benchmark/native-coding')).filter(file=>file.endsWith('.ts')).map(file=>'benchmark/native-coding/'+file),
    ...['complex-fixture','complex-case','complex-coding','git-pack','git-pack-case','native-commands-long'].map(name=>'benchmark/probes/'+name+'.ts'),
    'integrations/pi/index.ts','integrations/dsh/index.ts','lib/pi.js','lib/dsh.js','test/native-long-runner.ts'];
  const sourceHashes=Object.fromEntries(files.map(file=>[file,createHash('sha256').update(readFileSync(join(root,file))).digest('hex')]));
  const harnesses=Object.fromEntries(matrix.harnesses.filter((row:any)=>profile.harnesses.includes(row.id)).map((row:any)=>[row.id,{revision:row.revision}]));
  const common={sourceHashes,sourceDrift:false,platform:'darwin-x64',harnesses,rawReportSha256:'a'.repeat(64)};
  const sandbox={backend:'srt',harnessProcessesIsolated:true,caseEnvironmentContainsCredentials:false};
  const operations=Object.fromEntries(['search','read','localEdit','write','shell','testRunner','gitDiff','gitStagedDiff'].map(name=>[name,true]));
  const routes=[['pi','pi'],['pi','dsh'],['dsh','pi'],['dsh','dsh']];
  const reports:Record<string,any>={};
  for(const mode of ['replay','live']){
    const first=mode==='live'?2:1;
    const results=codingCases.map(task=>({id:task.id,baselines:[{harness:'pi',passed:true},{harness:'dsh',passed:true}],routes:routes.map(([from,to])=>({
      from,to,passed:true,allCallsLegal:true,testsPassed:true,gitStateMatchesBaseline:true,operationCoverageComplete:true,
      unknownToolErrors:0,criticalToolErrors:0,toolErrors:0,migrationModelCalls:0,allCalls:8,firstToolCalls:first,legalFirstToolCalls:first,
      operations:{...operations},sourceOperations:{...operations},targetOperations:{...operations},nextPayloadEquivalent:from===to?true:null,
    }))}));
    reports[mode==='replay'?'nativeReplay':'nativeLive']={...common,mode,migrationModelCalls:0,
      toolProfile:{pi:['read','bash','edit','write','grep'],dsh:['read','write','edit','grep','glob','bash','skill'],customToolsRegistered:0},
      sandbox:{...sandbox,policies:Array.from({length:140},()=>({exitCode:0,timedOut:false,policySha256:'b'.repeat(64)}))},results,
      summary:{cases:10,completedCases:10,routes:40,passedRoutes:40,errors:0,firstToolCalls:first*40,legalFirstToolCalls:first*40,externalLlmRequests:mode==='live'?160:0}};
  }
  const closure=['workspace/.agents/skills/alpha/SKILL.md','workspace/.agents/skills/beta/SKILL.md','resources/skills/gamma/SKILL.md',
    'resources/skills/delta/SKILL.md','workspace/.agents/skills/epsilon/SKILL.md','resources/skills/delta/templates/repair.txt',
    'workspace/.agents/skills/epsilon/scripts/check.mjs','resources/skills/alpha/SKILL.md'];
  const fileHashes=Object.fromEntries(closure.map(file=>[file,'c'.repeat(64)]));
  const stage=(name:string)=>({name,exitCode:0,timedOut:false,sandbox:{backend:'srt'},resources:{rssLimitExceeded:false,rssLimitBytes:768*1024**2,monitorSamples:1,peakObservedTreeRssBytes:1024}});
  for(const mode of ['replay','live']){
    const results=['pi','dsh'].map(from=>({from,seed:{harness:from,historicalTurns:120,turns:126,activationTurns:1,explorationTurns:5,compressions:2,
      skillCount:5,closureDepth:4,selectedBranch:2,allCallsLegal:true,fileHashes:{...fileHashes},branches:Array.from({length:5},(_,branch)=>({label:'branch-'+branch}))},
      routes:['pi','dsh'].map(to=>({from,to,passed:true,selectedBranch:2,branchChecks:Array.from({length:5},(_,branch)=>({
        branch,selected:branch===2,harness:to,stage:branch===2?'continue':'branch',mode:mode==='live'&&branch===2?'live':'replay',
        verified:true,allCallsLegal:true,closureHashesExact:true,targetCatalogExact:true,todoStateExact:true,todoModelVisible:true,sourceArchivePreserved:true,
        handoffModelVisible:from===to?null:true,caseEnvironmentContainsCredentials:false,toolErrors:0,toolCalls:10,
        criticalToolErrors:0,recoverableReadErrors:0,failedResults:[],
        skills:['alpha','beta','gamma','delta','epsilon'].map(name=>({name,path:'$FIXTURE/workspace/.agents/skills/'+name+'/SKILL.md'})),
        fileHashes:{...fileHashes},targetTools:to==='pi'?['read','bash','edit','write','grep']:['read','write','edit','grep','glob','bash','skill','todo_write'],
        operations:branch===2?Object.fromEntries(['read','nativeEdit','nativeBash','testRunner','sourceReadBeforeEdit','skillClosureTraversed','relativeResourceReads','skillVerifier','gitStagedDiff','gitWorkingDiff'].map(name=>[name,true])):{read:true},
      }))}))}));
    reports[mode==='replay'?'complexReplay':'complexLive']={...common,profile:'complex-native-coding',mode,customToolsRegistered:0,migrationModelCalls:0,
      sandbox:{...sandbox},stages:[stage('seed')],externalLlmRequests:mode==='live'?48:0,results,
      summary:{routes:4,passedRoutes:4,branches:20,verifiedBranches:20,errors:0,liveContinuations:mode==='live'?4:0}};
  }
  reports.gitPack={...common,profile:'native-git-pack',llmCalls:0,stages:['seed','save','sync','load','verify'].map(name=>({...stage(name),
    result:name==='verify'?{packBytes:256*1024**2,maximumChunkBytes:4*1024**2,verified:true,packHashExact:true,gitFsckPassed:true,indexAndWorktreeExact:true,headExact:true,fsck:{valid:true,unreferenced:0}}:{}}))};
  reports.nativeCommands={...common,profile:'native-commands-long',rounds:1000,runtimeRevisions:Object.fromEntries(Object.entries(harnesses).map(([name,value])=>[name,(value as any).revision])),
    llmCalls:0,commandInferenceRequests:0,stages:routes.map(([from,to])=>stage(from+'-to-'+to)),results:routes.map(([from,to])=>({route:from+'-to-'+to,harness:to,
      rounds:1000,loaded:{calls:1001,allCallsLegal:true},zeroModelCallsDuringCommands:true,targetRequestHeaderReady:true,externalLLMCalls:0,strictScannerPassed:true,
      operations:(from===to?['save','load','save']:['load','save']).map(command=>({command,kind:'success',inferenceRequests:0}))}))};
  for(const [id,path]of Object.entries({nativeReplay:'native-coding-replay',nativeLive:'native-coding-live',complexReplay:'complex-replay',complexLive:'complex-live',gitPack:'git-pack',nativeCommands:'native-commands-long'})){
    matrix.evidence[id]={path:'benchmark/capabilities/'+path+'.json',sha256:'d'.repeat(64)};
  }
  return {matrix,profile,reports};
}

test('optional native profile validates independent counts and renders measured parallel calls',()=>{
  const f=nativeFixture();
  expect(()=>validateNativeTools(f.profile,f.reports,f.matrix)).not.toThrow();
  // A corrected ordinary tool failure does not imply all tool executions succeeded.
  f.reports.nativeLive.results[0].routes[0].toolErrors=1;
  expect(()=>validateNativeTools(f.profile,f.reports,f.matrix)).not.toThrow();
  const rendered=renderMatrix({...f.matrix,nativeToolsProfile:f.profile},{...validateMatrix(source()),...f.reports});
  expect(rendered).toContain('## 原生工具与复杂编码验收');
  expect(rendered).toContain('| 10/10 | 10/10 | 10/10 | 20/20 |');
  expect(rendered).toContain('5个生效技能、4层传递引用');
  expect(rendered).toContain('native save/load及恢复后再save');
});

test('native profile refuses platform, skill depth, historical source and inflated tool rates',()=>{
  const reject=(mutate:(fixture:ReturnType<typeof nativeFixture>)=>void,message?:string)=>{
    const f=nativeFixture();mutate(f);const run=()=>validateNativeTools(f.profile,f.reports,f.matrix);
    if(message)expect(run).toThrow(message);else expect(run).toThrow();
  };
  reject(f=>{f.profile.platform='linux-x64';});
  reject(f=>{f.profile.skillDepth=5;});
  reject(f=>{(f.profile as any).toolSuccessRate=1;},'Unmeasured native profile declaration');
  reject(f=>{f.matrix.evidence.nativeReplay.sourceRevision='d1053c94297f4478c404bf1216fb01ca8455d5ba';},'Current profile cannot use historical');
  reject(f=>{f.reports.nativeLive.summary.firstToolCalls++;f.reports.nativeLive.summary.legalFirstToolCalls++;},'First tool count differs');
  reject(f=>{f.reports.nativeLive.results[0].routes[0].legalFirstToolCalls++;});
  reject(f=>{f.reports.nativeReplay.results[0].routes[0].operations={};},'Unproven native operation');
  reject(f=>{f.reports.nativeReplay.results[0].routes[1].nextPayloadEquivalent=true;},'Cross-harness payloads');
  reject(f=>{f.reports.nativeReplay.sourceHashes['src/tool-dialects.ts']='0'.repeat(64);},'Source drift');
  reject(f=>{delete f.reports.nativeReplay.sourceHashes['src/tool-dialects-catalog.ts'];},'Missing current source hash');
  reject(f=>{delete f.reports.nativeReplay.sourceHashes['src/migration/conversion/stream.ts'];},'Missing current source hash');
  reject(f=>{f.reports.nativeReplay.rawReportSha256='not-a-hash';},'Invalid SHA-256');
  reject(f=>{f.reports.complexLive.results[0].routes[0].branchChecks[2].operations.nativeEdit=false;},'selected branch operation');
  reject(f=>{f.reports.complexLive.results[0].routes[0].branchChecks[2].fileHashes['resources/skills/delta/templates/repair.txt']='0'.repeat(64);},'Restored skill/template/script hashes');
  reject(f=>{f.reports.complexLive.results[0].routes[0].branchChecks[4].branch=2;});
  reject(f=>{f.reports.complexLive.results[0].routes[0].branchChecks[2].skills[0].path='$FIXTURE/resources/skills/alpha/SKILL.md';},'Project skill precedence');
  reject(f=>{f.reports.complexLive.results[0].routes[1].branchChecks[0].handoffModelVisible=false;});
  reject(f=>{f.reports.complexLive.stages[0].resources.rssLimitExceeded=true;});
});

test('complex read recovery is counted and cannot conceal edit or unsupported tool failures',()=>{
  const missing=()=>({id:'missing-read',name:'read',isError:true,content:[{type:'text',text:"ENOENT: no such file or directory, open 'wrong-relative-path'"}]});
  const recover=(f:ReturnType<typeof nativeFixture>)=>{
    const branch=f.reports.complexLive.results[0].routes[0].branchChecks[2];
    branch.toolErrors=1;branch.recoverableReadErrors=1;branch.failedResults=[missing()];return branch;
  };
  const valid=nativeFixture();recover(valid);
  expect(()=>validateNativeTools(valid.profile,valid.reports,valid.matrix)).not.toThrow();
  const rendered=renderMatrix({...valid.matrix,nativeToolsProfile:valid.profile},{...validateMatrix(source()),...valid.reports});
  expect(rendered).toContain('探索读取缺失：Replay 0次，Live 1次');
  const reject=(mutate:(branch:any)=>void,message:string)=>{
    const f=nativeFixture();mutate(recover(f));expect(()=>validateNativeTools(f.profile,f.reports,f.matrix)).toThrow(message);
  };
  reject(branch=>{branch.criticalToolErrors=1;branch.failedResults[0].name='edit';},'Critical complex tool errors');
  reject(branch=>{branch.failedResults[0].name='edit';},'Only missing native read');
  reject(branch=>{branch.failedResults[0].name='unknown_tool';},'Only missing native read');
  reject(branch=>{branch.failedResults[0].content=[{type:'text',text:'EACCES: permission denied'}];},'Only missing native read');
  reject(branch=>{delete branch.failedResults[0].name;},'Only missing native read');
  reject(branch=>{branch.failedResults=[];},'Failed result count differs');
  reject(branch=>{branch.recoverableReadErrors=2;},'Recoverable read count differs');
  reject(branch=>{delete branch.criticalToolErrors;},'Invalid count');
  reject(branch=>{branch.operations.relativeResourceReads=false;},'selected branch operation');
});

test('darwin-arm64 validator rejects x64 host or binary impersonation, Rosetta translation, and source drift', () => {
  const matrix = source();
  if (!matrix.darwinArm64) return;
  const root = resolve(import.meta.dir, '..');
  const armReport = JSON.parse(readFileSync(join(root, matrix.evidence.darwinArm64.path), 'utf8'));
  expect(() => validateDarwinArm64(matrix.darwinArm64, armReport, root)).not.toThrow();

  const reject = (mutate: (r: any, p: any) => void, expectedMsg: string) => {
    const r = structuredClone(armReport);
    const p = structuredClone(matrix.darwinArm64);
    mutate(r, p);
    expect(() => validateDarwinArm64(p, r, root)).toThrow(expectedMsg);
  };

  reject((_r,p) => { p.sourceRevision='0'.repeat(40); }, 'source revision');
  reject(r => { r.host.processArch = 'x64'; }, 'cannot impersonate arm64');
  reject(r => { r.host.unameMachine = 'x86_64'; }, 'cannot impersonate arm64');
  reject(r => { r.host.rosettaTranslated = true; }, 'Rosetta-translated');
  reject(r => { r.binaries.node24.arch = 'x64'; }, 'cannot impersonate arm64');
  reject(r => { r.binaries.codex.arch = 'x64'; }, 'cannot impersonate arm64');
  reject(r => { r.warmTrial.arch = 'x64'; }, 'cannot impersonate arm64');
  reject(r => { r.standaloneInstalls[0].arch = 'x64'; }, 'cannot impersonate arm64');
  reject(r => { r.files['package.json'] = '0'.repeat(64); }, 'drifted');
});
