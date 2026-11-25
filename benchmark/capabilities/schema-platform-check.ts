import assert from 'node:assert/strict';
import {historicalDigests} from './historical-digests.ts';

const mutationContracts={
  pi:['assistant gains nested statistics','usage gains a counter','unknown context replacement','call missing pairing ID'],
  dsh:['settled assistant gains statistics','new ignorable metric event','unknown required event','unknown event marked ignorable modifies surface'],
  codex:['forward version adds a tool annotation','forward version adds numerical telemetry','unrecognized rollout schema','opaque compaction without replacement history'],
} as const;

export function validateSchemaPlatform(profile:any,report:any,root:string) {
  const hash=(digest:string)=>assert.match(digest,/^[a-f\d]{64}$/);
  hash(report.archiveSHA256);
  assert.equal(report.product,profile.product);
  assert.equal(profile.evidence,'schemaPlatform');
  assert.deepEqual(profile.architecture,{
    'darwin-arm64':'artifact-and-path',
    'linux-arm64':'emulated-cli',
    'darwin-x64':'physical-host',
    'linux-x64':'physical-host',
  });
  assert.equal(report.schema.length,12);
  for (const [harness,cases] of Object.entries(mutationContracts)) {
    for (const [i,name] of cases.entries()) {
      const match=report.schema.filter((m:any)=>m.harness===harness && m.name===name);
      assert.equal(match.length,1);
      const row=match[0];
      assert.equal(row.observed,i<2?'preserved-with-warning':'ref-retained-and-reopened');
      assert.equal(row.testExit,0);
    }
  }
  hash(report.testLogSHA256);
  const files=Object.keys(report.sourceHashes);
  for (const required of ['test/schema-drift.test.ts','src/harness-compatibility.ts','src/pi-view.ts','src/dsh-admission.ts',
    'src/session-projector.ts','src/codex-rollout.ts','lib/capture-worker.js','lib/cli.js','lib/pi.js','lib/dsh.js','test/platform-paths.test.ts']) {
    assert(files.includes(required),'Missing schema or runtime input '+required);
  }
  const pinned=historicalDigests(root,report.product,files);
  for (const file of files) assert.equal(report.sourceHashes[file],pinned.get(file),'Schema experiment source '+file);
  for (const os of ['darwin','linux']) {
    const p=report.installations.find((i:any)=>i.os===os);
    assert(p && p.exitCode===0 && p.architecture==='arm64' && p.installerHost==='x64');
    assert.equal(p.scriptsEnabled,false);
    assert.equal(p.packageSHA256,report.archiveSHA256);
    const dependency=report.prebuilds.find((d:any)=>d.name==='@libsql/'+(os==='darwin'?'darwin-arm64':'linux-arm64-gnu'));
    assert.equal(dependency.binarySHA256,p.binarySHA256);
    hash(p.binarySHA256);
    hash(p.policySHA256);
  }
  assert.equal(report.emulation.length,3);
  assert.equal(report.physicalArmHosts,0);
  for (const [engine,version,sqlite] of [['node','22.3.0','libsql-prebuilt'],['node','24.22.3','node:sqlite'],['bun','1.4.4','node:sqlite']]) {
    const run=report.emulation.find((r:any)=>r.engine===engine && r.version===version);
    assert(run && run.exitCode===0 && run.guest.architecture==='arm64' && run.guest.version.replace(/^v/,'')===version);
    assert.equal(run.physicalHost,'x64');
    assert.equal(run.cliSHA256,report.sourceHashes['lib/cli.js']);
    assert.equal(run.sqlite,sqlite);
    assert.deepEqual(run.checks,{dsh:'dsh',fsck:true,repaired:true});
    assert.equal(run.homogeneous,'codex');
    assert.equal(run.heterogeneous,'pi');
    hash(run.sameFileSHA256);hash(run.policySHA256);hash(run.runtimeSHA256);hash(run.emulatorSHA256);
  }
  const r=report.nativeCodex;
  assert.equal(r.officialHost,'codex-cli 0.135.0');
  assert.equal(r.declaredMutation,'0.136.2');
  assert.deepEqual(r.requests,{seed:1,migration:0,resume:2,external:0});
  assert(r.workspaceToolEffect && r.retainedMetric && r.retainedMessageExtension);
  for (const h of ['pi','dsh']) {
    assert.equal(report.nativePlugins[h].exitCode,0);
    assert.equal(report.nativePlugins[h].archiveSHA256,report.archiveSHA256);
    hash(report.nativePlugins[h].policySHA256);
  }
}
