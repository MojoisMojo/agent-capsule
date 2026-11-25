import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {historicalDigests} from './historical-digests.ts';
import {fileDigests} from './release-check.ts';
import {checkFourHostCoding} from './four-harness-check.ts';

const hosts = ['pi','dsh','codex','claude'];
export function validateWarmTrials(proof: any, root: string) {
  assert.equal(proof.product, '259d9f1c39922571e147ece1daea9c5b6caff4c3');
  assert.equal(proof.cliSHA256, historicalDigests(root, proof.product, ['lib/cli.js']).get('lib/cli.js'));
  assert.deepEqual(proof.trials.map((trial:any) => trial.platform), ['darwin','linux']);
  for (const trial of proof.trials) {
    assert.equal(trial.reusedStores, false);
    assert.equal(trial.arch, 'x64');
    assert.equal(trial.srt, '0.0.83');
    for (const key of ['performanceSHA256','observerSHA256','policySHA256','assetSHA256']) assert.match(trial[key], /^[a-f0-9]{64}$/);
    const [cold, unchanged, changed, racy] = trial.observations;
    assert.deepEqual(trial.observations.map((row:any) => row.phase), ['cold','A-unchanged','B-increment','racy-same-length']);
    assert(cold.assetBytesRead >= 2**30 && cold.objectBytes >= 2**30 && cold.objects > 0);
    assert(unchanged.totalMs > 0 && unchanged.totalMs < 300 && unchanged.objects === 0 && unchanged.objectBytes === 0);
    assert(unchanged.assetBytesRead === 0 && unchanged.controlBytes > 0 && unchanged.controlBytes < 1024);
    assert(changed.totalMs > 0 && changed.totalMs < 1000 && changed.assetBytesRead === 0);
    assert(changed.controlBytes > 0 && changed.controlBytes < 2048 && changed.objects > 0 && changed.objectBytes > 0);
    assert(racy.objects > 0 && trial.gates.racyPreservesBytes);
  }
}

export function validateSprint(matrix: any, reports: Record<string,any>, root:string) {
  const evidence = reports.fourHostCoding;
  checkFourHostCoding(evidence);
  const current = reports.candidateReplay;
  assert.equal(current.revision, matrix.reviewedImplementation);
  assert.equal(current.cohort.sourceRevision, current.revision);
  assert.equal(current.archiveSha256, reports.sprintPackage.archiveSha256);
  assert.deepEqual(current.harnesses.claude,{version:'2.1.332',binarySha256:'3ceb285194091d45b150561ac5d58ab5a58cddcdc6d086f883039a652c037cfa'});
  assert.deepEqual(current.harnesses.codex,{version:'0.135.0',binarySha256:'891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692'});
  for (const host of ['pi','dsh']) assert.equal(current.harnesses[host].revision,matrix.harnesses.find((item:any)=>item.id===host).revision);
  const replayInputs = ['src','benchmark/native-coding'].flatMap(dir =>
    readdirSync(join(root,dir)).filter(name=>name.endsWith('.ts')).map(name=>dir+'/'+name));
  replayInputs.push('benchmark/probes/codex-host.ts','lib/cli.js','lib/pi.js','lib/dsh.js');
  assert.deepEqual(current.sourceHashes,fileDigests(root,replayInputs),'Candidate replay source drifted');
  checkFourHostCoding({...evidence,replay:current.cohort});
  const routes = hosts.flatMap(from => hosts.map(to => ({
    from, to, platform:'darwin-x64',
    replayCases:current.cohort.cases.filter((task:any) => task.routes.some((r:any) => r.from === from && r.to === to)).length,
    liveCases:evidence.live.cases.filter((task:any) => task.routes.some((r:any) => r.from === from && r.to === to)).map((t:any) => t.id),
    replayEvidence:'candidateReplay', liveEvidence:'fourHostCoding',
  })));
  assert.deepEqual(matrix.nativeCodingRoutes, routes, 'Four-host route scope differs from native process and provider receipts');
  validateWarmTrials(reports.warmTrials, root);
  const candidate = reports.sprintPackage;
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'),'utf8'));
  assert.equal(matrix.reviewedImplementation, candidate.revision);
  // npm pack also includes the README alongside the DSH bundle descriptor.
  const files = fileDigests(root, ['package.json', ...pkg.files, 'integrations/dsh/README.md']);
  const inputs = fileDigests(root, ['integrations','scripts/build.ts','scripts/build-capture.ts','bun.lock','docs/product/hub']);
  const sourceDrift = !isDeepStrictEqual(files, candidate.files) || !isDeepStrictEqual(inputs, candidate.buildAndHubFiles);
  assert.equal(sourceDrift, false, 'Installed package, build inputs or starter assets drifted');
  assert.equal(candidate.archiveSha256, candidate.independentRebuilds[0]);
  assert.deepEqual(candidate.independentRebuilds,[candidate.archiveSha256,candidate.archiveSha256]);
  const hub = JSON.parse(readFileSync(join(root,'docs/product/hub/index.json'),'utf8'));
  const expected = new Set(hub.refs.flatMap((r:any)=>hosts.map(target => r.name+'>'+target)));
  for (const row of candidate.attachments) {
    assert(expected.delete(row.ref+'>'+row.target));
    const ref = hub.refs.find((r:any)=>r.name===row.ref);
    assert.equal(row.bundle,ref.sha256);assert.equal(row.image,ref.image);assert.equal(row.downloadBytes,ref.bytes);
    assert.equal(row.auditFindings,0);assert.equal(row.sourceFilePreserved,true);
    assert.match(row.sessionSha256,/^[0-9a-f]{64}$/);
    assert.deepEqual(row.requests,[['GET','/hub/refs/'+ref.name+'.json',200],['GET','/hub/bundles/'+ref.sha256+'.agb',200]]);
  }
  assert.equal(expected.size,0); assert.equal(candidate.attachments.length,12);
  return {sourceDrift};
}
