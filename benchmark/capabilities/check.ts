import {validateSprint} from './sprint-check.ts';
import {validateDarwinArm64} from './darwin-arm64-check.ts';
import {validateSchemaPlatform} from './schema-platform-check.ts';
import {validateRelease,validateMentorRuntime} from './release-check.ts';
import {validateCrossHarnessOS} from './heterogeneous-os-check.ts';
import {validateCodexEvidence} from './codex-check.ts';
import {validateThreeHarness} from './v1-coding-check.ts';
import {validateRelayEvidence} from './relay-check.ts';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, relative, isAbsolute } from 'node:path';
import {darwinArm64Revision,historicalDigests} from './historical-digests.ts';
import {validateDomainEvidence,officeProfile,personalProfile} from './domain-check.ts';
import {validatePatchEvidence} from '../codex/patch-check.ts';
import {validateMentorEvidence} from './mentor-check.ts';
import {distributionRevision,validateDistribution} from './distribution-check.ts';
import {harnessCatalog, type Harness} from '../../src/harnesses/catalog.ts';
import {codingCases} from '../native-coding/cases.ts';
import {gitPackSources} from '../source-files.ts';

const project = resolve(import.meta.dir, '../..');
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const matrixPath = join(import.meta.dir, 'matrix.json');
const nativeRevision='340e94c1834184070fbca2be307725cb2dad8711';
const streamingRevision='d1053c94297f4478c404bf1216fb01ca8455d5ba';
const directedRoutes=['dsh->dsh','dsh->pi','pi->dsh','pi->pi'];
const nativeOperations=['search','read','localEdit','write','shell','testRunner','gitDiff','gitStagedDiff'];
const complexOperations=['read','nativeEdit','nativeBash','testRunner','sourceReadBeforeEdit','skillClosureTraversed','relativeResourceReads','skillVerifier','gitStagedDiff','gitWorkingDiff'];
const closurePaths=['workspace/.agents/skills/alpha/SKILL.md','workspace/.agents/skills/beta/SKILL.md',
  'resources/skills/gamma/SKILL.md','resources/skills/delta/SKILL.md','workspace/.agents/skills/epsilon/SKILL.md',
  'resources/skills/delta/templates/repair.txt','workspace/.agents/skills/epsilon/scripts/check.mjs','resources/skills/alpha/SKILL.md'];

function digest(value:unknown,label:string){assert(typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),`Invalid SHA-256 ${label}`);}
function count(value:unknown,label:string){assert(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0,`Invalid count ${label}`);return value;}
function checks(value:any,names:string[],label:string){for(const name of names)assert.equal(value?.[name],true,`Unproven ${label} ${name}`);}

function verifySourceHashes(hashes:Record<string,unknown>,root:string,revision?:string){
  assert(hashes&&Object.keys(hashes).length,'Source hashes are required');
  const archived=revision?historicalDigests(root,revision,Object.keys(hashes)):undefined;
  for(const [file,expected]of Object.entries(hashes)){
    digest(expected,file);
    const path=resolve(root,file);
    const local=relative(root,path);
    assert(local&&!local.startsWith('..')&&!isAbsolute(local),'Source must remain inside project');
    const actual=archived ? archived.get(file) : createHash('sha256').update(readFileSync(path)).digest('hex');
    assert.equal(actual,expected,`Source drift ${file}`);
  }
}

/** Validate declarations against the hashed reports before rendering support views. */
export function validateMatrix(matrix: any, root = project) {
  assert.equal(matrix.version, 1);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(matrix.asOf));
  for (const values of [matrix.harnesses.map((item: any) => item.id), matrix.scenarios.map((item: any) => item.id), matrix.dimensions.map((item: any) => item.id)]) {
    assert.equal(new Set(values).size, values.length, 'Duplicate dimension identity');
  }
  assert.deepEqual(matrix.operatingSystems, ['macos', 'linux', 'windows']);
  assert.deepEqual(matrix.architectures, ['x64', 'arm64']);
  // The v1 reports cover these five adapters. Registering a new client does
  // not give it historical measurements from another client's test run.
  const measuredAdapters = {
    pi:'extension', dsh:'plugin', codex:'rollout', claude:'transcript', antigravity:'desktop-mirror',
  } satisfies Partial<Record<Harness,string>>;
  assert.deepEqual(matrix.harnesses.map((item: any) => [item.id,item.adapter]), Object.entries(measuredAdapters),
    'Harnesses must match the measured v1 adapters');
  assert.deepEqual(matrix.harnesses.slice(0,2).map((item:any)=>[item.version,item.revision]),[
    ['1.5.2','90ed3e3b14b58c48193a467e4d5af035570ce56d'],['0.2.2-rc.3','39163dd30f703a79079e2d2446545cff3c453738'],
  ],'Harness versions exceed the measured source revisions');
  assert.deepEqual(matrix.harnesses[2],{id:'codex',label:'Codex CLI',adapter:'rollout',version:'0.135.0',revision:'4daceea869704f9f35e0a3949fc34711ef978a4e'});
  assert.deepEqual(matrix.harnesses[3],{id:'claude',label:'Claude Code',adapter:'transcript',version:'2.1.332',packageSha256:'8d8ac8379d14f7de86bff9c3a687d70c3f3487f734e7cda66f563da1fd176d36'});
  const mirror = matrix.harnesses.find((entry:any)=>entry.id==='antigravity');
  assert.deepEqual(mirror,{id:'antigravity',label:'Antigravity',adapter:'desktop-mirror',source:'full-jsonl',receiver:'unverified',activeCaller:'native-cli-and-sdk'});
  assert.equal(harnessCatalog.antigravity.canReceive,false,'Update native evidence before enabling Antigravity as a receiver');
  assert(matrix.nativeCodingRoutes.every((route:any)=>route.from!==mirror.id && route.to!==mirror.id),'A mirror fixture cannot promote an Antigravity native coding route');
  assert.equal(matrix.routes.length, 4, 'The current evidence profile contains four directed routes');
  assert.deepEqual(matrix.scenarios.map((item: any) => item.id), ['coding', 'office', 'personal', 'physical']);
  assert.deepEqual(matrix.dimensions.map((item: any) => item.id), ['history', 'tools', 'skills', 'files', 'environment', 'external-state']);
  const reports: Record<string, any> = {};
  for (const [id, reference] of Object.entries(matrix.evidence) as [string, any][]) {
    const path = resolve(root, reference.path);
    const local = relative(root, path);
    assert(local && !local.startsWith('..') && !isAbsolute(local), 'Evidence must remain inside the project');
    // The matrix links to the current integration suite, which evolves with the CLI.
    if (id === 'integration') {
      assert.equal(reference.path, 'test/integration.test.ts');
      assert(readFileSync(path, 'utf8').trim(), 'Integration test is empty');
      continue;
    }
    const bytes = readFileSync(path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), reference.sha256, `Changed evidence ${id}`);
    if (reference.path.endsWith('.json')) reports[id] = JSON.parse(bytes.toString('utf8'));
  }
  assert.deepEqual(matrix.antigravityWorkspaceAttach,{
    evidence:'antigravityWorkspaceAttach',operation:'workspace-customizations',nativeSessionImport:false,
    nativeProbeSource:'pi',nativeProbeTarget:'antigravity-cli',
  },'Workspace customization does not establish a native history import');
  const workspaceAttach=reports.antigravityWorkspaceAttach;
  assert.deepEqual([workspaceAttach.profile,workspaceAttach.source,workspaceAttach.os,workspaceAttach.arch,workspaceAttach.scope],
    ['antigravity-workspace-attach-cli-v1','pi','darwin','x64','new-chat-workspace-context']);
  const attached=workspaceAttach.attempts.at(-1);
  assert.deepEqual([attached.result,attached.surface,attached.host,attached.binarySha256,attached.nativeExit,attached.transport,attached.mode],
    ['passed','CLI','agy 1.5.20',reports.antigravityCliCaller.agyBinarySha256,0,'loopback','workspace-attach']);
  assert.equal(attached.requests.length,1);
  checks(attached.requests[0],['rule','skill','excerpt'],'Antigravity workspace context');
  digest(attached.requests[0].bodySha256,'Antigravity workspace context request');
  verifySourceHashes(workspaceAttach.sourceHashes,root,'ac4d4babc59a3531bbf54dab8752bac74055bb4d');
  const outbound=reports.antigravityOutbound, caller=reports.antigravityCaller;
  assert.equal(outbound.profile,'antigravity-sdk-outbound-native-receiver-replay-v1');
  assert.deepEqual([outbound.os,outbound.arch,outbound.provider,outbound.source.kind,outbound.source.index],
    ['darwin','x64','loopback-replay','official-sdk-0.1.24-full-transcript','synthetic-desktop-summary-sqlite']);
  const targets=['claude','codex','dsh','pi'];
  assert.deepEqual(outbound.successfulTargetsWithNativeListResumeAndTool,targets);
  assert.equal(new Set(outbound.allAttempts.map((a:any)=>a.attempt)).size,outbound.attemptCount);
  assert.equal(outbound.allAttempts.length,outbound.attemptCount);
  assert.equal(outbound.allAttempts.filter((a:any)=>!a.passed).length,outbound.failedAttemptCount);
  for(const target of targets){
    const last=outbound.allAttempts.filter((a:any)=>a.target===target).at(-1);
    checks(last,['passed','nativeList','nativeResume','nativeTool'],target);
    assert.equal(last.probeSha256,outbound.sourceHashes['benchmark/probes/antigravity-receiver.ts']);
    assert.equal(last.migrationRequests,0);
    assert.equal(last.requests,2);
    assert.deepEqual(last.bodySha256,[last.rawFiles['request-1.json'],last.rawFiles['request-2.json']]);
    for(const hash of [...last.bodySha256,last.outputSha256])digest(hash,target);
  }
  verifySourceHashes(outbound.sourceHashes,root,'dc8939bf2a0e47941f35aae2fda309e691f34fc6');
  assert.deepEqual([caller.profile,caller.host,caller.target,caller.index,caller.sdk,caller.os,caller.arch],
    ['google-sdk-active-caller-to-pi','google-antigravity','pi','fixture','0.1.24','darwin','x64']);
  checks(caller,['businessTurnRestored','controlTurnOmitted','workspaceBound'],'Antigravity caller');
  assert.deepEqual(caller.providerRequests,[2,4,6]);
  assert.equal(caller.targetSessions,1);
  assert.equal(caller.migrationRequests,0);
  verifySourceHashes(caller.sourceHashes,root,'c2eef2008b97904b94d67d05282e02613da6f03c');
  const cli=reports.antigravityCliCaller;
  assert.deepEqual([cli.profile,cli.agyVersion,cli.os,cli.arch,cli.provider,cli.index],
    ['agy-native-cli-foreground-to-pi-v1','1.5.20','darwin','x64','loopback','official-agy-cli']);
  digest(cli.agyBinarySha256,'Google CLI binary');
  assert.equal(new Set(cli.experiments.map((a:any)=>a.attempt)).size,cli.experiments.length);
  for(const attempt of cli.experiments){
    digest(attempt.receiptSha256,attempt.attempt);
    digest(attempt.fullTranscriptSha256,attempt.attempt);
  }
  const lastCliCase=(name:string)=>cli.experiments.filter((a:any)=>a.case===name).at(-1);
  checks(lastCliCase('read'),['readFixture','nativeReopenReceivedBusinessTurn'],'native CLI file read');
  checks(lastCliCase('caller').caller,['cwdIsWorkspace','idsDiffer','nativePairMatches','root'],'native CLI caller identity');
  digest(cli.finalCliBundleSha256,'native CLI build');
  assert.equal(cli.finalAttempts.length,3);
  assert.equal(new Set(cli.finalAttempts).size,3);
  for(const id of cli.finalAttempts){
    const attempt=cli.experiments.find((a:any)=>a.attempt===id);
    assert.equal(attempt?.case,'eject');
    checks(attempt,['commandExitZero','businessTurnInPi','controlTurnExcluded'],id);
    assert.equal(attempt.registeredPiSessions,1);
  }
  const cliEject=lastCliCase('eject');
  checks(cliEject,['commandExitZero','nativeReopenReceivedBusinessTurn','businessTurnInPi','controlTurnExcluded'],'native CLI handoff');
  assert.equal(cliEject.nativeTool,'run_command');
  assert.equal(cliEject.registeredPiSessions,1);
  assert.equal(cliEject.providerContentsCounts.length,3);
  const linuxCli=cli.linux;
  assert.deepEqual([linuxCli.profile,linuxCli.os,linuxCli.arch],['official-agy-cli-linux-amd64','linux','x64']);
  assert(/^[a-f0-9]{128}$/.test(linuxCli.archiveSha512));
  digest(linuxCli.binarySha256,'Linux agy binary');
  assert.equal(linuxCli.runtimeCliSha256,cli.finalCliBundleSha256);
  for(const kind of ['read','caller','eject']){
    const item=linuxCli.cases[kind];
    assert.deepEqual([item.case,item.version,item.provider,item.nativeReopenReceivedBusinessTurn],[kind,cli.agyVersion,'loopback',true]);
    digest(item.receiptSha256,kind);
    digest(item.fullTranscriptSha256,kind);
  }
  assert.equal(linuxCli.cases.read.readFixture,true);
  checks(linuxCli.cases.caller.caller,['cwdIsWorkspace','idsDiffer','nativePairMatches','root'],'Linux CLI caller scope');
  checks(linuxCli.cases.eject,['commandExitZero','businessTurnInPi','controlTurnExcluded'],'Linux CLI handoff');
  assert.equal(linuxCli.cases.eject.registeredPiSessions,1);
  verifySourceHashes(cli.sourceHashes,root,'aa4dfc0fd1bd8b7c8924b20d4eaf4ee0ceaf7b12');
  const clean=cli.cleanSurface;
  for(const os of ['darwin','linux']){
    const results=clean.platforms[os];
    for(const mode of ['read','caller','eject']){
      const item=results[mode];
      assert.deepEqual([item.case,item.version,item.provider],[mode,cli.agyVersion,'loopback']);
      digest(item.receiptSha256,os+' '+mode);
      assert.equal(item.closedTurnTitles.length,2);
      for(const turn of item.closedTurnTitles){
        checks(turn,['uniqueMatch','ready','exactFirstMessage','exactLastMessage'],'native CLI titles');
      }
    }
    assert.equal(results.read.readFixture,true);
    checks(results.caller.caller,['cwdIsWorkspace','idsDiffer','nativePairMatches','root'],os+' foreground scope');
    checks(results.eject,['exactVisiblePiConversation','commandExitZero','controlTurnExcluded'],os+' native Pi dialogue');
    assert.equal(results.eject.registeredPiSessions,1);
  }
  verifySourceHashes(clean.sourceHashes,root,'c2eef2008b97904b94d67d05282e02613da6f03c');
  for (const section of [...matrix.scenarios, ...matrix.dimensions]) {
    for (const id of section.evidence) assert(matrix.evidence[id], `Unknown evidence ${id}`);
    if (section.status === 'scoped') assert(section.evidence.length, 'Scoped scenario needs evidence');
  }
  for (const scenario of matrix.scenarios) {
    assert(['scoped', 'not-evaluated'].includes(scenario.status));
    if (scenario.status === 'scoped') {
      const profiles: Record<string, {profile: string; evidence: string[]}> = {
        coding: {profile:'原生工具维护、Git 暂存区与四宿主接力',evidence:['baseline','integration','threeHarnessCoding','relayReplay','relayLive','fourHostCoding','candidateReplay']},
        office: {profile: officeProfile, evidence: ['replay','live','domainWorkflows']},
        personal: {profile: personalProfile,evidence:['domainWorkflows']},
      };
      assert(profiles[scenario.id], 'Scenario has no evaluated profile');
      assert.equal(scenario.profile, profiles[scenario.id].profile, 'Scenario profile differs from evidence');
      assert.deepEqual(scenario.evidence, profiles[scenario.id].evidence, 'Scenario evidence does not support its stated profile');
      assert.deepEqual(scenario.evaluatedHarnesses,scenario.id==='coding'?['pi','dsh','codex','claude']:['pi','dsh']);
    } else assert.deepEqual(scenario.evaluatedHarnesses, []);
  }
  const ids = new Set<string>();
  for (const route of matrix.routes) {
    const id = JSON.stringify([route.from, route.to, route.sourceVersion, route.targetVersion, route.sourceOS,
      route.targetOS, route.sourceArch, route.targetArch, route.profile, route.operation]);
    assert(!ids.has(id), 'Duplicate route'); ids.add(id);
    const report = reports[route.evidence];
    const live = reports[route.liveEvidence];
    assert(report && live, 'Runtime route needs both declared reports');
    assert.equal(route.status, 'verified-scoped');
    assert.equal(route.profile, 'context-bench-text');
    assert.equal(route.operation, 'resume');
    for (const side of ['source', 'target']) {
      assert.equal(route[`${side}OS`], 'macos');
      assert.equal(route[`${side}Arch`], 'x64');
    }
    assert.equal(report.platform, 'darwin-x64');
    assert.equal(live.platform, 'darwin-x64');
    for (const harnessId of [route.from, route.to]) {
      const harness = matrix.harnesses.find((item: any) => item.id === harnessId);
      assert(harness && harness.adapter !== 'absent', 'Adapter absent for claimed route');
      assert.equal(report.harnesses[harnessId]?.revision, harness.revision);
      assert.equal(live.harnesses[harnessId]?.revision, harness.revision);
    }
    assert.equal(route.sourceVersion, matrix.harnesses.find((item: any) => item.id === route.from).version);
    assert.equal(route.targetVersion, matrix.harnesses.find((item: any) => item.id === route.to).version);
    const rows = report.results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    const trials = live.results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    assert.equal(rows.length, 20); assert.equal(trials.length, 20);
    const checks: Record<string, string> = { 'workspace-integrity': 'dataIntegrity', 'effective-history': 'conversationPreserved',
      'tool-execution': 'toolOperational', 'next-payload-exact': 'promptViewEquivalent', 'scripted-full-replay-exact': 'fullReplayEquivalent' };
    assert(route.assertions.includes('workspace-integrity') && route.assertions.includes('effective-history') && route.assertions.includes('tool-execution'));
    for (const claim of route.assertions) {
      assert(checks[claim], `Unknown assertion ${claim}`);
      assert(rows.every((item: any) => item.passed && item[checks[claim]] === true), `Unproven assertion ${id} ${claim}`);
    }
    assert(trials.every((item: any) => item.passed), 'Live migration routes differ from declared result');
  }
  const baseline = reports.baseline;
  assert.equal(baseline.native.platform, 'darwin');
  assert.equal(baseline.native.architecture, 'x64');
  assert.equal(baseline.native.pi.installed, true);
  assert(baseline.native.pi.planCommand && baseline.native.dsh.planCommand);
  assert.equal(baseline.native.pi.commandInferenceRequests, 0);
  assert.equal(baseline.native.dsh.zeroModelCallsDuringCommands, true);
  const crossOS = new Set<string>();
  for (const entry of matrix.platformEvidence) {
    if (entry.operation === 'distributed-native-resume') {
      const profile = matrix.distributionProfile;
      assert(profile && entry.evidence === profile.nativeEvidence, 'Missing distribution evidence');
      assert.equal(entry.status,'verified-scoped');
      assert.equal(entry.sourceArch,'x64'); assert.equal(entry.targetArch,'x64');
      assert.deepEqual([entry.sourceOS,entry.targetOS].sort(),['linux','macos']);
      const direction = [entry.sourceOS,entry.targetOS].join('->');
      assert(!crossOS.has(direction),'Duplicate distribution direction');
      crossOS.add(direction);
      continue;
    }
    assert.equal(entry.evidence, 'baseline');
    assert.equal(entry.status, 'historical-core');
    assert.equal(entry.targetOS, 'linux');
    assert(['linux', 'macos'].includes(entry.sourceOS));
    assert.equal(entry.operation, entry.sourceOS === 'macos' ? 'cli-restore' : 'core-suite', 'Unproven platform operation');
    assert.equal(entry.sourceArch, 'x64'); assert.equal(entry.targetArch, 'x64');
    assert.equal(baseline.legacyCore.linux.architecture, 'x64');
    assert(baseline.legacyCore.linux.crossMachineRestore.nativeCwdMatchesDestination);
    assert(baseline.legacyCore.linux.crossMachineRestore.workspaceContentsVerified);
  }
  for (const entry of matrix.fileEvidence) {
    assert.equal(entry.status, 'measured');
    if (entry.operation === 'capture-sync') {
      assert.equal(entry.evidence, 'baseline');
      assert(baseline.incremental.measurements.every((item: any) => item.bulkFileBytes === entry.logicalFileBytes));
    } else {
      assert.equal(entry.operation, 'metadata-preflight'); assert.equal(entry.evidence, 'preflight');
      assert.equal(reports.preflight.operation, 'metadata-preflight');
      assert.equal(entry.logicalFileBytes, reports.preflight.selectedSparseFile.logicalBytes);
      assert.equal(reports.preflight.payloadContentReads, 0); assert.equal(reports.preflight.objectWrites, 0);
    }
  }
  assert.deepEqual(matrix.historicalNativeCodingRoutes,['pi','dsh','codex'].flatMap(from=>['pi','dsh','codex'].map(to=>({from,to,platform:'darwin-x64',replayCases:10,liveCases:['slug'],evidence:'threeHarnessCoding'}))));
  assert.deepEqual(matrix.crossHarnessDistribution,{systems:['darwin-x64','linux-x64'],harnesses:['pi','dsh','codex'],transports:['registry','ssh','bundle'],routes:36,evidence:'heterogeneousOS'});
  validateCrossHarnessOS(reports.heterogeneousOS,root);
  validateRelease(reports.releaseV1,reports.heterogeneousOS,root);
  validateCodexEvidence(reports.codexEquivalence,root);
  validatePatchEvidence(reports.codexNativePatch,root);
  validateThreeHarness(reports.threeHarnessCoding,root);
  validateRelayEvidence(reports.relayReplay,'replay',root);
  validateRelayEvidence(reports.relayLive,'live',root);
  validateDomainEvidence(reports.domainWorkflows,root);
  validateMentorEvidence(reports.mentorLive,root);
  const previousMentor=reports.mentor65325b92;
  assert.equal(matrix.evidence.mentor65325b92?.sha256,'247a468566028e28d94d3658206b03e7014de3ffd105f0b7be20aaa8f2c723cc','Archived mentor wire cohort drift');
  assert.equal(previousMentor.releaseSha256,'65325b92174c41a329dbe4633f5d9cf45b608199de5dd4c289f21f5ee8aa4f8c');
  assert.deepEqual(previousMentor.stageCounts.transfer,{firstRequestWithAllTeaching:4,firstEditAllThree:0,finalFileAllThree:1});
  validateMentorRuntime(reports.mentorLive,reports.releaseV1,root);
  assert.deepEqual(matrix.sharingProfile,{source:'pi',target:'dsh',workspaceMode:'none',attach:'existing',transports:['public-agb','public-registry'],historyOnlyRules:3,evidence:'mentorLive'});
  if (matrix.distributionProfile) {
    assert.equal(crossOS.size,2,'Missing native distribution direction');
    for (const id of [matrix.distributionProfile.registryEvidence,matrix.distributionProfile.nativeEvidence]) {
      assert.equal(matrix.evidence[id]?.sourceRevision,distributionRevision,'Distribution evidence must bind the measured release');
    }
    validateDistribution(matrix.distributionProfile,reports,root);
  }
  if (matrix.streamingProfile) validateStreaming(matrix.streamingProfile,reports,root);
  if (matrix.nativeToolsProfile) {
    assert.equal(matrix.nativeToolsProfile.status,'historical-source','Native cohort must retain its historical source scope');
    assert.equal(matrix.nativeToolsProfile.sourceRevision,nativeRevision,'Native cohort must retain its measured source snapshot');
    validateNativeTools(matrix.nativeToolsProfile,reports,matrix,root);
  }
  if(reports.replay.codeHashes){
    assert.equal(matrix.evidence.replay.sourceRevision,streamingRevision,'Historical replay must retain its source snapshot');
    verifySourceHashes(reports.replay.codeHashes,root,matrix.evidence.replay.sourceRevision);
  }
  if (reports.currentReplay) {
    assert.equal(matrix.evidence.currentReplay.sourceRevision,nativeRevision);
    verifySourceHashes(reports.currentReplay.codeHashes,root,nativeRevision);
  }
  if (reports.nativeValidation) {
    assert.equal(matrix.evidence.nativeValidation.sourceRevision,nativeRevision);
    verifySourceHashes(reports.nativeValidation.sourceHashes,root,nativeRevision);
    verifySourceHashes(reports.nativeValidation.release.fileHashes,root,nativeRevision);
  }
  reports.sprintValidation = validateSprint(matrix,reports,root);
  validateSchemaPlatform(matrix.schemaPlatform,reports.schemaPlatform,root);
  assert(matrix.darwinArm64 && matrix.evidence.darwinArm64,'Missing physical arm64 snapshot');
  {
    assert.equal(matrix.evidence.darwinArm64.sourceRevision,darwinArm64Revision);
    assert.equal(matrix.evidence.darwinArm64.sha256,historicalDigests(root,darwinArm64Revision,[matrix.evidence.darwinArm64.path]).get(matrix.evidence.darwinArm64.path));
    reports.darwinArm64Validation = validateDarwinArm64(matrix.darwinArm64, reports.darwinArm64, root);
  }
  return reports;
}

export function validateNativeTools(profile:any,reports:Record<string,any>,matrix:any,root=project){
  const fields=['status','platform','cases','branches','historyRounds','skills','skillDepth','harnesses','replayEvidence','liveEvidence',
    'complexReplayEvidence','complexLiveEvidence','gitPackEvidence','nativeCommandsEvidence','attemptsEvidence','sourceRevision'];
  assert(Object.keys(profile).every(key=>fields.includes(key)),'Unmeasured native profile declaration');
  const historical = profile.status === 'historical-source';
  if (historical) assert.equal(profile.sourceRevision,nativeRevision,'Native cohort must retain its measured source snapshot');
  else { assert.equal(profile.status,'current-source'); assert.equal(profile.sourceRevision,undefined); }
  assert.equal(profile.platform,'darwin-x64');
  assert.equal(profile.cases,10);assert.equal(profile.branches,5);
  assert.equal(profile.historyRounds,120);assert.equal(profile.skills,5);assert.equal(profile.skillDepth,4);
  assert.deepEqual(profile.harnesses,['pi','dsh']);
  const expectedRoutes=directedRoutes;
  const revisions=Object.fromEntries(matrix.harnesses.filter((item:any)=>profile.harnesses.includes(item.id)).map((item:any)=>[item.id,item.revision]));
  const current=(id:string,required:string[])=>{
    if (historical) assert.equal(matrix.evidence[id]?.sourceRevision,nativeRevision,'Missing native snapshot binding');
    else assert(matrix.evidence[id]&&!matrix.evidence[id].sourceRevision,'Current profile cannot use historical source evidence');
    const report=reports[id];assert(report,`Missing native report ${id}`);
    assert.equal(report.sourceDrift,false,'Native report source drift');assert.equal(report.platform,profile.platform);
    digest(report.rawReportSha256??report.publication?.rawReportSha256,`raw report ${id}`);
    for(const file of required)assert(report.sourceHashes?.[file],`Missing current source hash ${file}`);
    verifySourceHashes(report.sourceHashes,root,profile.sourceRevision);
    return report;
  };
  const harnesses=(report:any)=>{for(const id of profile.harnesses)assert.equal(report.harnesses[id].revision,revisions[id]);};
  const conversionSources=historical?['src/convert-stream.ts','src/dialect-stream.ts']:
    ['src/migration/conversion/stream.ts','src/migration/conversion/dialect.ts'];
  const codingSources=['src/image.ts',...conversionSources,'src/tool-dialects.ts','src/tool-dialects-edit.ts',
    'src/tool-dialects-dsh-edit.ts','src/tool-dialects-catalog.ts','src/tool-provenance.ts','src/migration-state.ts','benchmark/native-coding/runtime.ts',
    'benchmark/native-coding/cases.ts','benchmark/native-coding/schema.ts'];
  const sandboxStages=(report:any)=>{
    assert(Array.isArray(report.stages)&&report.stages.length>0,'Missing sandbox stage evidence');
    for(const stage of report.stages){
      assert.equal(stage.exitCode,0);assert.equal(stage.timedOut,false);assert.equal(stage.sandbox.backend,'srt');
      assert.equal(stage.resources.rssLimitExceeded,false);assert.equal(stage.resources.rssLimitBytes,768*1024**2);
      assert(stage.resources.monitorSamples>0&&stage.resources.peakObservedTreeRssBytes>0&&stage.resources.peakObservedTreeRssBytes<=stage.resources.rssLimitBytes);
    }
  };
  for(const [mode,id]of [['replay',profile.replayEvidence],['live',profile.liveEvidence]]){
    const report=current(id,[...codingSources,'benchmark/native-coding/run.ts','benchmark/native-coding/worker.ts']);harnesses(report);assert.equal(report.mode,mode);
    assert.equal(report.migrationModelCalls,0);assert.equal(report.toolProfile.customToolsRegistered,0);
    assert.deepEqual(report.toolProfile.pi,['read','bash','edit','write','grep']);
    assert.deepEqual(report.toolProfile.dsh,['read','write','edit','grep','glob','bash','skill']);
    assert.equal(report.sandbox.backend,'srt');assert.equal(report.sandbox.harnessProcessesIsolated,true);
    assert.equal(report.sandbox.caseEnvironmentContainsCredentials,false);
    assert(report.sandbox.policies?.length>=14*profile.cases,'Missing native coding sandbox policies');
    for(const policy of report.sandbox.policies){assert.equal(policy.exitCode,0);assert.equal(policy.timedOut,false);digest(policy.policySha256,'sandbox policy');}
    assert.equal(report.results.length,profile.cases);assert.equal(new Set(report.results.map((item:any)=>item.id)).size,profile.cases);
    assert.deepEqual(report.results.map((item:any)=>item.id).sort(),codingCases.map(item=>item.id).sort(),'Native coding cohort differs');
    let firstCalls=0,legalFirstCalls=0;
    for(const item of report.results){
      assert(!item.error);assert.equal(item.baselines.length,2);assert(item.baselines.every((row:any)=>row.passed));
      assert.deepEqual(item.baselines.map((row:any)=>row.harness).sort(),['dsh','pi']);
      assert.deepEqual(item.routes.map((row:any)=>`${row.from}->${row.to}`).sort(),expectedRoutes);
      for(const row of item.routes){
        for(const key of ['passed','allCallsLegal','testsPassed','gitStateMatchesBaseline','operationCoverageComplete'])assert.equal(row[key],true,`Unproven native ${key}`);
        assert.equal(row.unknownToolErrors,0);assert.equal(row.criticalToolErrors,0);assert.equal(row.migrationModelCalls,0);
        count(row.toolErrors,'tool errors');count(row.allCalls,'all tool calls');count(row.firstToolCalls,'first tool calls');count(row.legalFirstToolCalls,'legal first tool calls');
        assert(row.firstToolCalls>0);assert.equal(row.legalFirstToolCalls,row.firstToolCalls);
        assert(row.allCalls>=row.firstToolCalls,'First tool count exceeds total calls');
        assert(row.toolErrors<=row.allCalls,'Tool errors exceed total calls');
        firstCalls+=row.firstToolCalls;legalFirstCalls+=row.legalFirstToolCalls;
        checks(row.operations,nativeOperations,'native operation');
        for(const operation of nativeOperations)assert.equal(row.operations[operation],row.sourceOperations?.[operation]===true||row.targetOperations?.[operation]===true,'Native operation coverage differs');
        assert.equal(row.nextPayloadEquivalent,row.from===row.to?true:null,'Cross-harness payloads use distinct native system/tools');
      }
    }
    assert.equal(report.summary.routes,40);assert.equal(report.summary.passedRoutes,40);assert.equal(report.summary.errors,0);
    assert.equal(report.summary.legalFirstToolCalls,report.summary.firstToolCalls);
    assert.equal(report.summary.firstToolCalls,firstCalls,'First tool count differs from route evidence');
    assert.equal(report.summary.legalFirstToolCalls,legalFirstCalls,'Legal first tool count differs from route evidence');
    assert.equal(report.summary.cases,profile.cases);assert.equal(report.summary.completedCases,profile.cases);
    assert(mode==='live'?report.summary.externalLlmRequests>0:report.summary.externalLlmRequests===0);
  }
  const taskIds=(id:string)=>reports[id].results.map((item:any)=>item.id).sort();
  assert.deepEqual(taskIds(profile.replayEvidence),taskIds(profile.liveEvidence),'Replay and live must run the same complete cohort');
  for(const [mode,id]of [['replay',profile.complexReplayEvidence],['live',profile.complexLiveEvidence]]){
    const report=current(id,[...codingSources,'benchmark/probes/complex-fixture.ts','benchmark/probes/complex-case.ts','benchmark/probes/complex-coding.ts']);harnesses(report);assert.equal(report.mode,mode);
    assert.equal(report.profile,'complex-native-coding');
    assert.equal(report.customToolsRegistered,0);assert.equal(report.migrationModelCalls,0);
    assert.equal(report.sandbox.backend,'srt');assert.equal(report.sandbox.caseEnvironmentContainsCredentials,false);assert.equal(report.sandbox.harnessProcessesIsolated,true);
    sandboxStages(report);
    assert.equal(report.summary.routes,4);assert.equal(report.summary.passedRoutes,4);
    assert.equal(report.summary.branches,20);assert.equal(report.summary.verifiedBranches,20);assert.equal(report.summary.errors,0);
    assert.equal(report.summary.liveContinuations,mode==='live'?4:0);
    assert(mode==='live'?report.externalLlmRequests>0:report.externalLlmRequests===0);
    const routes=report.results.flatMap((item:any)=>item.routes);
    assert.deepEqual(routes.map((row:any)=>`${row.from}->${row.to}`).sort(),expectedRoutes);
    assert.deepEqual(report.results.map((source:any)=>source.from).sort(),['dsh','pi']);
    for(const source of report.results){
      assert(!source.error);const seed=source.seed;assert.equal(seed.harness,source.from);assert.equal(seed.historicalTurns,profile.historyRounds);
      assert.equal(seed.compressions,2);assert.equal(seed.skillCount,profile.skills);assert.equal(seed.closureDepth,profile.skillDepth);
      assert.equal(seed.branches.length,profile.branches);assert.equal(seed.selectedBranch,2);
      assert.equal(seed.turns,126);assert.equal(seed.activationTurns,1);assert.equal(seed.explorationTurns,5);assert.equal(seed.allCallsLegal,true);
      assert.deepEqual(Object.keys(seed.fileHashes).sort(),[...closurePaths].sort(),'Skill closure resource identities differ');
      for(const [file,value]of Object.entries(seed.fileHashes))digest(value,file);
      assert.deepEqual(seed.branches.map((branch:any)=>branch.label).sort(),['branch-0','branch-1','branch-2','branch-3','branch-4']);
      for(const route of source.routes){assert.equal(route.from,source.from);assert.equal(route.selectedBranch,seed.selectedBranch);}
    }
    for(const route of routes){
      assert.equal(route.passed,true);assert.equal(route.branchChecks.length,profile.branches);
      assert.deepEqual(route.branchChecks.map((branch:any)=>branch.branch).sort(),[0,1,2,3,4]);
      assert.equal(route.branchChecks.filter((branch:any)=>branch.selected).length,1);
      const seed=report.results.find((source:any)=>source.from===route.from).seed;
      for(const branch of route.branchChecks){
        assert.equal(branch.harness,route.to);assert.equal(branch.selected,branch.branch===seed.selectedBranch);
        assert.equal(branch.stage,branch.selected?'continue':'branch');
        for(const key of ['verified','allCallsLegal','closureHashesExact','targetCatalogExact','todoStateExact','todoModelVisible','sourceArchivePreserved'])assert.equal(branch[key],true,`Unproven branch ${key}`);
        if(route.from!==route.to)assert.equal(branch.handoffModelVisible,true);
        assert.equal(branch.skills.length,profile.skills);
        assert.deepEqual(branch.skills.map((skill:any)=>skill.name).sort(),['alpha','beta','delta','epsilon','gamma']);
        assert(branch.skills.find((skill:any)=>skill.name==='alpha').path.includes('/.agents/skills/alpha/'),'Project skill precedence differs');
        assert.deepEqual(branch.fileHashes,seed.fileHashes,'Restored skill/template/script hashes differ');
        count(branch.toolCalls,'complex tool calls');count(branch.toolErrors,'complex tool errors');
        count(branch.recoverableReadErrors,'recoverable read errors');count(branch.criticalToolErrors,'critical complex tool errors');
        assert.equal(branch.criticalToolErrors,0,'Critical complex tool errors');
        assert.equal(branch.toolErrors,branch.recoverableReadErrors,'Recoverable read count differs from tool errors');
        assert(Array.isArray(branch.failedResults),'Missing complex failed result evidence');
        assert.equal(branch.failedResults.length,branch.toolErrors,'Failed result count differs from tool errors');
        for(const failed of branch.failedResults){
          assert(failed&&typeof failed.id==='string'&&failed.id.length,'Invalid failed tool identity');
          assert.equal(failed.isError,true,'Recovered result must be a source tool error');
          const text=typeof failed.content==='string'?failed.content:Array.isArray(failed.content)
            ?failed.content.filter((block:any)=>block?.type==='text'&&typeof block.text==='string').map((block:any)=>block.text).join('\n'):'';
          assert(failed.name==='read'&&/ENOENT|not found|no such file/i.test(text),'Only missing native read failures may be recovered');
        }
        assert(branch.toolErrors<=branch.toolCalls,'Complex tool errors exceed total calls');
        assert(branch.toolCalls>0);checks(branch.operations,['read'],'branch operation');
        if(branch.selected)checks(branch.operations,complexOperations,'selected branch operation');
        const targetTools=route.to==='pi'?['read','bash','edit','write','grep']:['read','write','edit','grep','glob','bash','skill','todo_write'];
        assert.deepEqual([...branch.targetTools].sort(),targetTools.sort(),'Branch target catalog differs');
        assert.equal(branch.caseEnvironmentContainsCredentials,false);
        assert.equal(branch.mode,mode==='live'&&branch.selected?'live':'replay');
      }
    }
  }
  const pack=current(profile.gitPackEvidence,historical?
    ['src/tree.ts','src/file-stream.ts','src/store.ts','src/cdc.ts','benchmark/probes/git-pack.ts','benchmark/probes/git-pack-case.ts']:gitPackSources);
  assert.equal(pack.llmCalls,0);
  assert.equal(pack.profile,'native-git-pack');
  assert.deepEqual(pack.stages.map((row:any)=>row.name),['seed','save','sync','load','verify']);
  const verified=pack.stages.at(-1).result;
  count(verified.packBytes,'Git pack bytes');count(verified.maximumChunkBytes,'Git chunk bytes');
  assert(verified.packBytes>=256*1024**2);assert(verified.maximumChunkBytes>0&&verified.maximumChunkBytes<=4*1024**2);
  for(const key of ['verified','packHashExact','gitFsckPassed','indexAndWorktreeExact','headExact'])assert.equal(verified[key],true);
  assert.equal(verified.fsck.valid,true);assert.equal(verified.fsck.unreferenced,0);
  const native=current(profile.nativeCommandsEvidence,[...codingSources,'integrations/pi/index.ts','integrations/dsh/index.ts','lib/pi.js','lib/dsh.js','test/native-long-runner.ts','benchmark/probes/native-commands-long.ts']);assert.equal(native.rounds,1000);
  assert.equal(native.profile,'native-commands-long');
  assert.deepEqual(native.runtimeRevisions,revisions);assert.equal(native.llmCalls,0);assert.equal(native.commandInferenceRequests,0);
  assert.deepEqual(native.results.map((row:any)=>row.route.replace('-to-','->')).sort(),expectedRoutes);
  for(const row of native.results){
    const [from,to]=row.route.split('-to-');assert.equal(row.harness,to);
    assert.equal(row.rounds,1000);assert.equal(row.loaded.calls,1001);assert.equal(row.loaded.allCallsLegal,true);
    assert.equal(row.zeroModelCallsDuringCommands,true);assert.equal(row.targetRequestHeaderReady,true);assert.equal(row.externalLLMCalls,0);
    assert(row.operations.length>0&&row.operations.every((operation:any)=>operation.kind==='success'&&operation.inferenceRequests===0));
    assert.deepEqual(row.operations.map((operation:any)=>operation.command),from===to?['save','load','save']:['load','save']);
    if(row.harness==='dsh')assert.equal(row.strictScannerPassed,true);
  }
  for(const report of [pack,native])sandboxStages(report);
  if(profile.attemptsEvidence)assert(reports[profile.attemptsEvidence],'Missing linked attempt history');
}

function validateStreaming(profile:any,reports:Record<string,any>,root:string) {
  assert.equal(profile.status,'historical-source','Streaming results retain their historical source scope');
  assert.equal(profile.sourceRevision,streamingRevision,'Streaming results retain their measured source snapshot');
  const measured=reports[profile.evidence];
  const pressure=reports[profile.pressureEvidence];
  assert(measured&&pressure,'Streaming profile requires measured reports');
  assert.equal(profile.platform,'darwin-x64');
  assert.equal(profile.workspaceHarness,'pi');
  assert.deepEqual(profile.projectionHarnesses,['pi','dsh']);
  assert.equal(profile.historyRounds,10000);
  assert.equal(profile.workspaceBytes,1024**3);
  assert.equal(measured.platform,profile.platform);
  assert.equal(measured.llmCalls,0);
  assert.equal(pressure.llmCalls,0);
  assert.equal(pressure.sourceDrift,false);
  assert.equal(pressure.platform,'darwin');
  assert.equal(pressure.architecture,'x64');
  const stage=(name:string)=>pressure.steps.find((item:any)=>item.name===name);
  assert.deepEqual(pressure.steps.map((item:any)=>item.name),['seed','plan','save','sync','unchanged-sync','load','verify']);
  for(const item of pressure.steps){
    assert.equal(item.exitCode,0);assert.equal(item.timedOut,false);
    assert.equal(item.resources.rssLimitExceeded,false);
    assert.equal(item.resources.rssLimitBytes,768*1024**2);
    assert(item.resources.peakObservedTreeRssBytes>0&&item.resources.peakObservedTreeRssBytes<=item.resources.rssLimitBytes);
    assert(item.resources.monitorSamples>0);
    assert.equal(item.sandbox.name,'srt');
  }
  assert.equal(stage('seed').result.entropyBytes,profile.workspaceBytes);
  assert(stage('seed').result.entropyPhysicalBytes>=profile.workspaceBytes);
  assert.equal(stage('seed').result.sparseLogicalBytes,100*1024**3);
  assert.equal(stage('seed').result.sparsePhysicalBytes,0);
  assert.equal(stage('seed').result.rounds,2000);
  assert(stage('seed').result.nativeBytes>256*1024**2);
  assert(stage('sync').result.transferredBytes>=profile.workspaceBytes);
  assert.equal(stage('unchanged-sync').result.transferredBytes,0);
  assert.equal(stage('verify').result.verified,true);
  assert.equal(stage('verify').result.nativeRows,4001);
  for(const name of ['localFsck','remoteFsck']){
    assert.equal(stage('verify').result[name].valid,true);
    assert.equal(stage('verify').result[name].unreferenced,0);
    assert.deepEqual(stage('verify').result[name].locks,[]);
  }
  assert.equal(measured.cdc.inputBytes,64*1024**2);
  assert.equal(measured.cdc.insertedBytes,16);
  assert(measured.cdc.transferredBytes>0&&measured.cdc.transferredBytes<4*1024**2);
  assert.deepEqual(measured.sessions.projectionHarnesses,['pi','dsh']);
  assert.equal(measured.sessions.rounds,profile.historyRounds);
  assert.equal(measured.sessions.messagesPerHarness,20000);
  assert(measured.sessions.descriptorBytesMaximum<4096);
  assert(measured.sessions.legacyRecordBytes>64*1024**2);
  for(const id of ['pi','dsh']){
    const cache=measured.rebuild.find((item:any)=>item.cacheHarnessGate===id);
    assert(cache,'Missing native cache recovery');
    assert.equal(cache.cacheBytes,32*1024**2);
    assert.equal(cache.rebuilt,'verified');
    assert.equal(cache.nextToolCalls,1);assert.equal(cache.nextToolFailures,0);
    assert.equal(cache.negativeToolFailures,1);assert.equal(cache.negativeCounterUnchanged,true);
    assert.equal(measured.native[id].commandInferenceRequests,0);
  }
  assert.equal(measured.native.dsh.tarballInstall,'passed');
  assert.equal(measured.native.pi.extractedReleaseDirectoryInstall,'passed');
  assert.equal(measured.regression.failures,0);assert.equal(measured.regression.typecheck,true);
  assert.equal(measured.release.byteIdenticalRebuild,true);
  for(const hashes of [measured.sourceHashes,pressure.sourceHashes,measured.release.entrypoints,measured.release.fileHashes])
    verifySourceHashes(hashes,root,profile.sourceRevision);
  assert.equal(reports.replay.summary.routes,80);assert.equal(reports.replay.summary.passedRoutes,80);
}

function table(headers: string[], rows: string[][]): string {
  return [headers, headers.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
}

export function renderMatrix(matrix: any, reports: Record<string, any>): string {
  const names = Object.fromEntries(matrix.harnesses.map((item: any) => [item.id, item.label]));
  const sourceLink = (id: string) => `[${id}](../${matrix.evidence[id].path})`;
  const sources = (ids: string[]) => ids.map(sourceLink).join(' · ');
  const native=matrix.nativeToolsProfile;
  const nativeIds=native?[native.replayEvidence,native.liveEvidence,native.complexReplayEvidence,native.complexLiveEvidence,native.gitPackEvidence,native.nativeCommandsEvidence]:[];
  const includeNative=(ids:string[])=>[...new Set([...ids,...nativeIds])];
  const osName: Record<string, string> = {macos: 'macOS', linux: 'Linux', windows: 'Windows'};
  const crossOS=reports.heterogeneousOS;
  const coding=reports.threeHarnessCoding;
  const mentor=reports.mentorLive;
  const transfer=mentor?.stageCounts?.transfer,control=mentor?.stageCounts?.inPlace;
  const sharingSummary=transfer && control
    ? `导师 Live 实测包（可执行文件已与当前包逐字节比对）的 ${mentor.transfers.length} 次迁移中，${transfer.firstRequestWithAllTeaching} 次在 DSH 首请求完整保留三轮教学。三条规则在首次实际写入中同时遵守 ${transfer.firstEditAllThree}/${mentor.transfers.length}，在最终文件中同时遵守 ${transfer.finalFileAllThree}/${mentor.transfers.length}。原地 DSH 首次写入 ${control.firstEditAllThree}/${mentor.inPlace.length}，最终文件 ${control.finalFileAllThree}/${mentor.inPlace.length}。较早发行包单独复核，迁移保真 4/4、首次写入 0/4、最终文件 1/4。`
    : '逐次核对实际请求、首个编辑写入的文稿及任务结束后的文件。';
  const range=(rows:any[],key:string)=>[Math.min(...rows.map(r=>r[key])),Math.max(...rows.map(r=>r[key]))].map(n=>n.toLocaleString('en-US')).join('–');
  const harnessGrid = matrix.harnesses.map((source: any) => [source.label, ...matrix.harnesses.map((target: any) => {
    const route = matrix.nativeCodingRoutes.find((r:any)=>r.from===source.id && r.to===target.id);
    if (!route && source.id==='antigravity' && reports.antigravityOutbound.successfulTargetsWithNativeListResumeAndTool.includes(target.id))
      return 'SDK 日志 · 原生列出、续聊、工具写入';
    if (!route) return '原生接收未验证';
    return route.replayCases+'/10 Replay · '+(route.liveCases.length?'1/1 付费续写':'付费续写未测');

  })]);
  const routeRows = matrix.routes.map((route: any) => {
    const trials = reports[route.liveEvidence].results.flatMap((item: any) => item.routes).filter((item: any) => item.from === route.from && item.to === route.to);
    return [`${names[route.from]} → ${names[route.to]}`, '20/20', '20/20', `${trials.filter((item: any) => item.taskCorrect).length}/20`, sources([route.evidence, route.liveEvidence])];
  });
  const arm64 = reports.darwinArm64;
  const osGrid = matrix.operatingSystems.map((source: string) => [osName[source], ...matrix.operatingSystems.map((target: string) => {
    if (source === 'macos' && target === 'macos') {
      return arm64 ? 'x64 与 Apple Silicon (darwin-arm64) 实机运行期验收' : 'x64 固定版本运行期验收';
    }
    if (source==='linux' && target==='linux' && reports.codexEquivalence?.latest?.linux) return 'x64 Codex 同构请求对照；历史核心与 CLI 验收';
    if (crossOS && source!==target && [source,target].every(os=>os==='macos'||os==='linux')) return 'x64 三宿主异构续写；历史 Pi/DSH 同构续写';
    if (matrix.platformEvidence.some((item:any)=>item.operation==='distributed-native-resume' && item.sourceOS===source && item.targetOS===target)) {
      return 'x64 · Pi / DSH 原生续写 · HTTP、SSH、Bundle';
    }
    const row = matrix.platformEvidence.find((item: any) => item.sourceOS === source && item.targetOS === target);
    const operations: Record<string, string> = {'cli-restore': 'CLI文件与native cwd恢复', 'core-suite': '核心文件系统/CAS/Git/view测试'};
    return row ? `${operations[row.operation]}（历史）` : '未评估';
  })]);
  const scenarioRows = matrix.scenarios.map((item: any) => [item.label, item.status === 'scoped' ? '限定profile验证' : '未评估',
    item.profile,item.dependencies,
    sources(native&&item.id==='coding'?includeNative(item.evidence):item.evidence)]);
  const scenarioGrid = matrix.scenarios.map((item: any) => [item.label, ...matrix.harnesses.map((harness: any) => {
    if (harness.adapter === 'absent') return '适配器未接入';
    return item.evaluatedHarnesses.includes(harness.id) ? '限定profile验证' : '未评估';
  })]);
  const nativeDimensions:Record<string,string>=native?{
    history:`历史 Pi/DSH 原生实验含${native.historyRounds}轮调查、2次压缩、${native.branches}个真实分支；Pi/DSH各1000轮原生命令恢复与工具续用。历史流式profile另按d1053c9快照记录。`,
    tools:matrix.dimensions.find((row:any)=>row.id==='tools').observed,
    skills:`历史 Pi/DSH 组合含${native.skills}个生效技能、${native.skillDepth}层传递引用，项目 alpha 覆盖同名资源。1.0.0 双系统 Pi/DSH 原生插件共四次挂载，在接收端下一轮实际请求中发现技能说明。`,
    files:`历史流式实验中，${matrix.dimensions.find((row:any)=>row.id==='files').observed} 历史原生Git profile另验证至少256MiB pack的hash、fsck、HEAD及staged/unstaged状态。`,
  }:{};
  const nativeDimensionIds:Record<string,string[]>=native?{
    history:[native.complexReplayEvidence,native.complexLiveEvidence,native.nativeCommandsEvidence],
    tools:[native.replayEvidence,native.liveEvidence,native.complexReplayEvidence,native.complexLiveEvidence],
    skills:[native.complexReplayEvidence,native.complexLiveEvidence],files:[native.gitPackEvidence],
  }:{};
  const complexityRows = matrix.dimensions.map((item: any) => [item.id,item.metrics.join('、'),nativeDimensions[item.id]??item.observed,
    sources(nativeDimensions[item.id]?[...new Set([...item.evidence,...nativeDimensionIds[item.id]])]:item.evidence)]);
  const distribution = matrix.distributionProfile;
  const distributionSection = distribution ? (() => {
    const http = reports[distribution.registryEvidence], native = reports[distribution.nativeEvidence];
    const steps = http.efficiency.stages;
    const routes = (os:string,harness:string) => native.routes.filter((row:any)=>row.sourceOS===os && row.harness===harness);
    const rows = ['darwin','linux'].flatMap(os=>['pi','dsh'].map(harness=>{
      const samples=routes(os,harness);
      return [os==='darwin'?'macOS → Linux':'Linux → macOS',names[harness],samples.map((row:any)=>row.transport).sort().join(' / '),
        samples.filter((row:any)=>row.toolResultObserved && row.noticeObserved).length + '/3'];
    }));
    return `## 无挂载分发与跨 OS 原生续写

${table(['方向（x64）','原生 Harness','传输','实际请求、宿主提示及 write'],rows)}

两端安装同一发布包。每条路径保存基础检查点，再传输两轮追加内容，在接收端用宿主的原生加载命令继续。脚本化回环 HTTP 提供工具调用，目标 Harness 执行 write 并回传结果。这组历史测试覆盖同构 Harness，外部模型请求为零。检查包括目录及文件权限、相对链接、CRLF、接收端环境和工作区内容。${sources([distribution.nativeEvidence])}

HTTP 独立带宽门禁使用 64 MiB 工作文件和 128 轮源历史。首发对象 ${steps.firstPush.transfer.transferredBytes.toLocaleString('en-US')} 字节，追加两轮传输 ${steps.deltaPush.transfer.transferredObjects} 个对象、${steps.deltaPush.transfer.transferredBytes.toLocaleString('en-US')} 字节，含控制数据的请求体合计 ${http.efficiency.deltaRequestBodyBytes.toLocaleString('en-US')} 字节。重复 push/pull 的对象字节及重复 pull 的 inventory 字节均为 0。中断、重启与 CAS 竞争证据见报告。${sources([distribution.registryEvidence])}

`;
  })() : '';
  const architectureGrid = matrix.architectures.map((source: string) => [source, ...matrix.architectures.map((target: string) => {
    if (source === 'x64' && target === 'x64') return '按上述OS/profile分别验收';
    if (!arm64) return '未评估';
    if (source === 'x64' && target === 'arm64') return 'x64 归档在 darwin-arm64 实机导入、Merkle 根一致与四宿主恢复';
    if (source === 'arm64' && target === 'x64') return 'darwin-arm64 实机生成 CAPSULE1 归档并通过 CAS 全图 fsck 闭环校验';
    return 'Apple Silicon 实机 Node 22/24/Bun 安装、16 路四宿主原生工具与 1 GiB 热缓存验收';
  })]);
  const scale=matrix.streamingProfile?reports[matrix.streamingProfile.evidence]:undefined;
  const pressure=matrix.streamingProfile?reports[matrix.streamingProfile.pressureEvidence]:undefined;
  const streamingSection=scale?`## 流式规模与重建验收

本组采集源码快照为\`${matrix.streamingProfile.sourceRevision?.slice(0,7)??matrix.reviewedImplementation.slice(0,7)}\`，各源码和发行文件hash按该快照核验。

${table(['profile','输入与操作','观察'],[
    ['Pi完整迁移','1GiB真实高熵工作文件＋2000轮原生会话，save→sync→load',`采样进程树峰值${Math.max(...pressure.steps.map((item:any)=>item.resources.peakObservedTreeRssBytes))} bytes，768MiB watchdog通过`],
    ['Sparse策略','100GiB sparse，显式omit','物理0bytes，manifest记录逻辑大小，恢复后省略'],
    ['CDC头插','64MiB归档头部插入16bytes',`新增${scale.cdc.transferredBytes} bytes，门禁<4MiB`],
    ['Pi与DSH长历史','各10000轮原生投影，各20000条消息','磁盘spool descriptor<4096bytes'],
    ['Pi与DSH缓存','各32MiB缓存省略→srt重建→下一轮工具','正例工具成功，错误omit负例各一次工具失败'],
  ])}

上述规模profile固定macOS x64与所列Harness版本。1GiB完整迁移profile使用Pi，DSH长期历史对应捕获投影，缓存闭环覆盖两者。RSS为外部进程树采样值，采样间瞬态另有测量边界。新捕获单记录/header上限64MiB，旧v1读取按最大记录分配，ID与坐标元数据随记录数量增长。${sources([matrix.streamingProfile.evidence,matrix.streamingProfile.pressureEvidence])}

`:'';
  const nativeSection=native?(()=>{
    const replay=reports[native.replayEvidence],live=reports[native.liveEvidence];
    const rows=directedRoutes.map(route=>{
      const [from,to]=route.split('->');
      const measured=(report:any)=>report.results.flatMap((item:any)=>item.routes).filter((item:any)=>item.from===from&&item.to===to);
      const a=measured(replay),b=measured(live);
      const rate=(items:any[])=>`${items.reduce((sum,row)=>sum+row.legalFirstToolCalls,0)}/${items.reduce((sum,row)=>sum+row.firstToolCalls,0)}`;
      return [`${names[from]} → ${names[to]}`,`${a.filter((row:any)=>row.passed).length}/${a.length}`,`${b.filter((row:any)=>row.passed).length}/${b.length}`,rate(a),rate(b)];
    });
    const complexReplay=reports[native.complexReplayEvidence],complexLive=reports[native.complexLiveEvidence];
    const readErrors=(report:any)=>report.results.reduce((total:number,source:any)=>total+source.routes.reduce((sum:number,route:any)=>
      sum+route.branchChecks.reduce((errors:number,branch:any)=>errors+branch.recoverableReadErrors,0),0),0);
    const replayReadErrors=readErrors(complexReplay),liveReadErrors=readErrors(complexLive);
    const readNote=replayReadErrors+liveReadErrors>0
      ?`复杂组合探索读取缺失：Replay ${replayReadErrors}次，Live ${liveReadErrors}次，原始read失败明细随报告保留。必要技能与资源均最终成功读取，关键工具错误为0。`
      :'复杂组合探索读取缺失为0，关键工具错误为0。';
    const pack=reports[native.gitPackEvidence].stages.at(-1).result;
    const command=reports[native.nativeCommandsEvidence];
    return `## 原生工具与复杂编码验收

本组绑定采集时源码快照\`${native.sourceRevision?.slice(0,7)??matrix.reviewedImplementation.slice(0,7)}\`及其hash、macOS x64与上述Pi/DSH固定版本。每种模式运行${native.cases}项原生Coding维护、四个恢复方向。模型续写调用接收端实际声明的工具；迁移操作本身调用模型0次，注册自定义桥接工具0个。

${table(['方向','Replay路径','Live路径','Replay首批调用schema合法','Live首批调用schema合法'],rows)}

首批调用按各HTTP请求实际返回的调用数计量，允许模型并行返回多个调用。表中比值表示工具名称和参数符合接收端schema；完整任务结果、关键编辑错误与Git状态分别验收。${sources([native.replayEvidence,native.liveEvidence])}

${table(['组合profile','输入与操作','观察'],[
  ['复杂编码',`${native.historyRounds}轮源调查、2次压缩、${native.branches}分支；选择非末尾branch 2`, `Replay ${complexReplay.summary.verifiedBranches}/${complexReplay.summary.branches}分支，Live组合${complexLive.summary.verifiedBranches}/${complexLive.summary.branches}分支；每个分支实际native read续用，四个选中分支由真实模型继续`],
  ['技能闭包',`${native.skills}个技能、${native.skillDepth}层引用，含模板、脚本与同名shadow`,'逐资源hash、项目配置优先级、当前Todo首HTTP可见、目标catalog与native edit/bash校验通过'],
  ['Git pack',`${pack.packBytes} bytes，save→sync→load`,'pack hash、git fsck、HEAD、staged/unstaged状态一致；CAS最大chunk不超过4MiB'],
  ['原生命令',`Pi与DSH各${command.rounds}轮，四方向native save/load及恢复后再save`,'命令模型请求0次；恢复后目标请求header与native工具续用通过'],
])}

${readNote}

复杂源历史通过scripted native loops构造；Live模型仅接手续写四个选中分支，其余分支通过native reader replay验收。选中分支遍历五个技能及模板/脚本，read后edit，实际运行verifier、bun test和两种Git diff。所有模型程序均在srt内执行，provider credential仅由沙箱外coordinator持有，阶段进程树RSS受768MiB watchdog检查。${sources([native.complexReplayEvidence,native.complexLiveEvidence,native.gitPackEvidence,native.nativeCommandsEvidence])}${native.attemptsEvidence?' · '+sourceLink(native.attemptsEvidence):''}

`;
  })():'';
  const warmRows = [
    ...reports.warmTrials.trials.map((t:any)=>[t.platform + '-x64',(t.observations[0].totalMs/1000).toFixed(2),t.observations[1].totalMs.toFixed(2),t.observations[2].totalMs.toFixed(2),String(t.observations[2].assetBytesRead)]),
    ...(arm64 ? [[
      'darwin-arm64',
      (arm64.warmTrial.observations[0].totalMs / 1000).toFixed(2),
      arm64.warmTrial.observations[1].totalMs.toFixed(2),
      arm64.warmTrial.observations[2].totalMs.toFixed(2),
      String(arm64.warmTrial.observations[2].assetBytesRead),
    ]] : []),
  ];
  const arm64Row = arm64
    ? `| macOS arm64 | 物理实机运行 | Apple Silicon 实机双次可复现构建 \`${arm64.packageName}-${arm64.packageVersion}.tgz\`（\`${arm64.archiveSha256.slice(0,12)}…\`），隔离安装于 Node 22/24 与 Bun（删除解包源码树），通过四宿主 16/16 原生工具回环 Replay、Pi/DSH \`/cap\` 插件、12/12 \`.capsule\` 挂载、\`x64 ↔ arm64\` 对象图互通与 1 GiB 热缓存门禁。 |`
    : `| macOS arm64 | 制品及路径 | npm 在 x64 上按 ARM64 平台选择包，停用安装脚本。libsql Mach-O ARM64、通用文件枚举器与 Homebrew 路径通过检查。 |`;
  const arm64Link = arm64 ? ` · [Apple Silicon 实机回执](../${matrix.evidence.darwinArm64.path})` : '';
  return `# Capsule (\`agent-capsule\`) 迁移能力矩阵

证据日期为 ${matrix.asOf}。${arm64 ? `当前 \`agent-capsule-${arm64.packageVersion}.tgz\` 双次洁净树构建 SHA-256 为 \`${arm64.archiveSha256}\`。` : ''}${crossOS?`1.0.0 双系统 x64 分发实测发行包 SHA-256 为 \`${crossOS.releaseSha256}\`。`:''} 较早的规模、原生工具和分发实验按各自采集时的源码版本保存。[结构化矩阵](../benchmark/capabilities/matrix.json)

每个单元列出实际测过的场景、方向和操作。迁移命令独立统计模型调用；Replay 由脚本生成响应，Live 由外部模型续写。工具续写单元同时检查目标宿主实际执行的调用。

## 场景总览

${table(['场景 / Harness', ...matrix.harnesses.map((item: any) => item.label)], scenarioGrid)}

${table(['场景', '当前评估', '已定义profile', '关键状态依赖', '证据'], scenarioRows)}

办公的真实文档路径为 Pi → DSH，包括完整迁移和工作流挂载，分别检查 DOCX 段落样式与批注、XLSX 跨表公式及重新计算。Personal AI 路径为 DSH → Pi，回环服务检查接收者授权、时区和持久幂等键。两组由脚本化 HTTP 驱动宿主；历史 Context-Bench 文本另有 Replay 与 Live 成绩。

## Harness迁移方向

以下已验证组合覆盖 macOS x64${arm64 ? ' 与 Apple Silicon (macOS arm64)' : ''}。Pi版本为1.5.2（90ed3e3），DeepSeek Harness为0.2.2-rc.3（39163dd）。Codex CLI 固定在官方 0.135.0 发行包。Claude Code 使用官方 2.1.332 程序。表格行表示源，列表示目标。Antigravity 读取桌面端生成的完整 JSONL。聊天技能安装和日志转换分别验收；原生接收必须经该宿主重新打开并续聊。[Antigravity 数据与验证范围](reports/antigravity-migration.md)

Antigravity 源方向使用 Google SDK 的两轮完整轨迹及测试工作区索引。四个接收端均从原生列表读取、发起两次本地回环模型请求并写入测试文件，迁移操作本身模型请求数为 0。DSH 目录冷导入 182.268 ms；已列出会话后按序号导入 99.044 ms，另计列表 78.825 ms。SDK 自捕获实测剔除了发起交接的当前轮，Pi 保留上一轮业务对话。全表保留实际验证层级。[四端原生收据与历次尝试](../benchmark/capabilities/antigravity-outbound.json) · [自捕获证据](../benchmark/capabilities/antigravity-active-caller.json)

接收端的工作区挂载单独验收。Pi 胶囊挂载到已有项目后，macOS x64 上的官方 agy 1.5.20 在新聊天的第一条回环请求中带入了项目规则、技能说明和来源对话摘录。这项操作只写项目定制文件。原生会话列表与历史导入的评级维持原有门禁。[实测回执](../benchmark/capabilities/antigravity-workspace-attach.json) · [用法](ADDING-A-HARNESS.md#antigravity-workspace-handoff)

另在 macOS x64 和 Linux x64 上分别用官方 agy 1.5.20 建立项目和摘要索引。两端的原生前台命令都把上一个已闭合的业务轮交给 Pi。CLI 根会话的轨迹 ID 与会话 ID 不同，实测身份对和每次接力回执均单独保存。[CLI 实验记录](../benchmark/capabilities/antigravity-cli-caller.json)

${table(['源 → 目标', ...matrix.harnesses.map((item: any) => item.label)], harnessGrid)}

Pi 和 DSH 同构请求按工作区和资源根路径映射比较。macOS 与 Linux 的 Codex 同构实验同时记录独立接收者模型视图和完整 HTTP 请求，后者包含设备安装标识；两端预置同一合成安装标识时也验证请求体完全相等。Pi/DSH 的 Context-Bench 异构检查验证有效 user/assistant/tool 历史有序保留、工具配对、文件完整性和工具执行。九方向编码任务检验目标宿主的原生工具与任务结果。Pi原始分支树的同构保留与跨Harness有效历史转换分别验证。

${table(['历史 Context-Bench 方向', 'Replay迁移检查', 'Live迁移检查', 'Live原题答案', '证据'], routeRows)}

### 四宿主编码与工作流分享

十题 × 十六方向在 macOS x64 完成 160/160 次原生工具 Replay，接收端首批工具 160/160 合法；${arm64 ? 'Apple Silicon (macOS arm64) 实机在源码快照 `4e9cdcf` 另行完成十六方向全覆盖原生工具 Replay（16/16）及 12/12 `.capsule` 静态文件挂载。' : ''}付费测试为一道 slug 题 × 四源三目标，12/12 完成，28/28 个首批调用合法。Claude 源为官方程序加回环 Messages 服务；付费目标为 Pi、DSH、Codex。两组的迁移请求均为 0。四棒顺序为 Claude → Codex → Pi → DSH。三份公开模板在只读 HTTP 上分别挂入四种宿主的已有项目，共 12/12。 ${sources(['candidateReplay','fourHostCoding','sprintPackage',...(arm64?['darwinArm64']:[])])}

### 1 GiB 冷暖成本

本机 Registry 试验按冷发布、无修改重复、小改动追加两轮的顺序取数。总时长包含 save 与 push。 ${sources(['warmTrials', ...(arm64 ? ['darwinArm64'] : [])])}

${table(['平台','冷发布（秒）','无改动（毫秒）','小改动（毫秒）','小改大文件重读（B）'], warmRows)}

### 历史三方原生编码与接力

三类 Harness 各自执行内置工具。十项维护任务各经九个 Replay 方向恢复，检查单元测试、Git 暂存区、工作区和首批工具参数。Live 使用同一项 slug 维护任务走九个方向。${coding?`Replay 通过 ${coding.replay.summary.passedRoutes}/${coding.replay.summary.routes} 条，Live 通过 ${coding.live.summary.passedRoutes}/${coding.live.summary.routes} 条，Live 首批工具名称和参数合法 ${coding.live.summary.legalFirstToolCalls}/${coding.live.summary.firstToolCalls} 次，整个 Live 实验发出 ${coding.live.summary.externalLlmRequests} 次外部推理请求。`:''} 两个方向的三棒实验在第二棒后重新保存，由第三款 Harness 修复或验证同一工程。${sources(['threeHarnessCoding','codexEquivalence','relayReplay','relayLive'])}

导师在 Pi 会话中教授三条行文规则。提炼后的镜像先通过公开 AGB 导入中转仓，再经 Registry 分发，最终挂载到已有学生项目进行一次 DSH 续写。${sharingSummary}${sources(['mentorLive','mentor65325b92','domainWorkflows'])}

原题答案严格评分另行记录，历史未迁移baseline为34/40。Live原始实验使用QuickJS，后续replay报告记录新增srt探针和实现hash。各报告保留其采集日期与执行环境。

## OS与硬件架构

${table(['源 → 目标', ...matrix.operatingSystems.map((item: string) => osName[item])], osGrid)}

macOS x64 与 Linux x64 双向覆盖 Pi、DSH、Codex。每个源宿主和传输方式在每个方向交付一次镜像，同一份接收图分别供另外两个宿主恢复。${crossOS?`共 ${crossOS.transfers.length} 次跨机传输、${crossOS.routes.length} 次异构原生续写。每种传输的首次对象载荷为 ${range(crossOS.transfers,'initialBytes')} 字节，追加两轮的对象载荷为 ${range(crossOS.transfers,'incrementalBytes')} 字节。重复 Registry/SSH 传输的对象载荷为 0。增量 AGB 的完整归档大小为 ${range(crossOS.transfers.filter((r:any)=>r.transport==='bundle'),'deltaArchiveBytes')} 字节。`:''} 迁移命令产生 0 次推理调用。回环 HTTP 驱动每次续写的两个请求，目标操作系统执行原生 write 或 apply_patch 并回传结果。${sources(['heterogeneousOS'])}

历史 Linux 核心与 CLI 条目采集于${reports.baseline.legacyCore.date}，实现${reports.baseline.legacyCore.implementation}，覆盖21项核心测试及CLI文件/native cwd恢复。原生跨 OS 续写另按传输路径计量。${sources(['baseline'])}

${table(['源 → 目标', ...matrix.architectures], architectureGrid)}

x64与arm64记录源和目标各自的实际架构。原生二进制、解释器依赖和工具执行单独验收。

### 2026-11-26 版本兼容及 ARM 实机与制品验收

三款固定格式共有 12 份变异记录。6 份兼容扩展在同构恢复时保留原生数据并给出告警，另 6 份触发拒绝后，旧 ref 仍可恢复。官方 Codex 0.135.0 实际读取了带模拟 0.136.2 声明的日志，迁移时 0 次请求，恢复后原生 shell 完成文件写入。

| 平台 | 观察层次 | 实测内容 |
|---|---|---|
${arm64Row}
| Linux arm64 | 模拟执行 CLI | x64 主机的 QEMU 10.0.13 与 srt 内运行 AArch64 Node 22.3、Node 24.22.3 和 Bun 1.4.4，三套均保存 Codex、恢复三种目标并校验工作文件，通过 fsck 后从 SQLite 副本修复缺失对象。 |
| macOS / Linux x64 | 物理运行 | 前文的真实宿主与跨机续写归属于各自冻结版本。 |

[逐例回执、平台与制品摘要](../benchmark/capabilities/schema-platform.json)${arm64Link} · [宿主兼容与实测条件](reports/schema-compatibility.md)

## Agent复杂度

${table(['维度', '独立计量', '现有覆盖', '证据'], complexityRows)}

用户轮次、LLM工具循环请求、消息条数使用各自计数。技能文件随镜像保存，接收端全局技能、扩展及账户通过其自身配置激活。技能依赖闭包与激活后工具行为按profile验收。

## 文件规模与选择

| 操作 | 实测输入 | 观察 |
| --- | --- | --- |
| 历史保存与增量同步 | 4 MiB随机文件＋两轮会话fixture | 重复sync为0对象字节，单字节修改约传输1.05 MB（约1.003 MiB） |
| 历史元数据预检 | 100 GiB sparse已选文件，物理占用${reports.preflight.selectedSparseFile.physicalBytes} bytes | 报告107374182400逻辑字节，并标记大文件复核 |
| 历史Git根缓存选择 | Git ignored目录中100 GiB sparse文件 | 排除目录，目录子树字节保持未测量 |

${sources(['baseline', 'preflight'])}

预检统计已选工作区和资源文件的逻辑字节。Git对象、原生会话、CAS开销与传输字节各自计量。100 GiB条目对应元数据预检。保存、恢复、传输与下一轮工具续用分别记录实际测过的规模。预检后的RSS记录为采样值，峰值内存另行采集。

在Pi或DSH会话中运行\`/cap plan\`，或使用CLI查看完整文件决策。

\`\`\`sh
bun run cap plan --dir /path/to/project --large-file-bytes 67108864
\`\`\`

Git根工作区按tracked和非ignored untracked文件选择。子目录与非Git工作区使用内置排除规则。node_modules、__pycache__、凭据文件等按现有规则处理，.git由单独的Git状态捕获处理。默认64 MiB阈值用于复核列表，大文件继续保留其原文件选择结果。当前保存/恢复逐块处理，工作区policy显式记录keep/rebuild/reference/omit。增加--estimate-cas可扫描预计新增CAS对象，显式rebuild --sandbox校验缓存重建。

${distributionSection}${streamingSection}${nativeSection}## 更新与复核

\`\`\`sh
bun benchmark/capabilities/check.ts
bun benchmark/capabilities/check.ts --write
\`\`\`

新增或重跑评估后，更新对应报告、证据hash、场景/profile、源与目标版本/OS/架构、操作、输入规模和检查项目，再重建本页。检查器核对hash、报告中的方向与断言，拒绝将异构历史保留声明为完整请求等价，拒绝将元数据预检声明为同规模完整迁移，拒绝将x64回执冒充arm64。文件选择与新功能通过常规回归和原生安装runner验收。
`;
}

if (import.meta.main) {
  const matrix = read(matrixPath);
  const reports = validateMatrix(matrix);
  const generated = renderMatrix(matrix, reports);
  const output = join(project, 'docs/MIGRATION-MATRIX.md');
  if (process.argv.includes('--write')) writeFileSync(output, generated);
  else assert.equal(readFileSync(output, 'utf8'), generated, 'Regenerate docs/MIGRATION-MATRIX.md with --write');
  const activeDrift = reports.darwinArm64Validation ? reports.darwinArm64Validation.sourceDrift : reports.sprintValidation.sourceDrift;
  const activePkg = reports.darwinArm64?.archiveSha256 ?? reports.sprintPackage.archiveSha256;
  console.log(JSON.stringify({valid: true, routes: matrix.routes.length, nativeCodingRoutes:matrix.nativeCodingRoutes.length, darwinArm64Routes: reports.darwinArm64?.nativeCoding?.routes?.length ?? 0, crossOSContinuations:reports.heterogeneousOS.routes.length, sourceDrift:activeDrift, measuredPackage:activePkg,measuredSourceRevision:darwinArm64Revision, scenarios: matrix.scenarios.length, dimensions: matrix.dimensions.length, evidence: Object.keys(matrix.evidence).length}));
}
