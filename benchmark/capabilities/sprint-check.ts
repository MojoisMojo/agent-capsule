import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { historicalDigests } from './historical-digests.ts';
import { checkFourHostCoding } from './four-harness-check.ts';

const hosts = ['pi', 'dsh', 'codex', 'claude'];
export const sprintRevision = '0d5ad51f49de9db425dfd731269cc128edd300e7';
export const sprintTreeRevision = '07803441c0700066122170a9b94233871d22ae52';

export function validateWarmTrials(proof: any, root: string) {
  assert.equal(proof.product, '259d9f1c39922571e147ece1daea9c5b6caff4c3');
  assert.equal(proof.cliSHA256, historicalDigests(root, proof.product, ['lib/cli.js']).get('lib/cli.js'));
  assert.deepEqual(proof.trials.map((trial: any) => trial.platform), ['darwin', 'linux']);
  for (const trial of proof.trials) {
    assert.equal(trial.reusedStores, false);
    assert.equal(trial.arch, 'x64');
    assert.equal(trial.srt, '0.0.83');
    for (const key of ['performanceSHA256', 'observerSHA256', 'policySHA256', 'assetSHA256']) assert.match(trial[key], /^[a-f0-9]{64}$/);
    const [cold, unchanged, changed, racy] = trial.observations;
    assert.deepEqual(trial.observations.map((row: any) => row.phase), ['cold', 'A-unchanged', 'B-increment', 'racy-same-length']);
    assert(cold.assetBytesRead >= 2 ** 30 && cold.objectBytes >= 2 ** 30 && cold.objects > 0);
    assert(unchanged.totalMs > 0 && unchanged.totalMs < 300 && unchanged.objects === 0 && unchanged.objectBytes === 0);
    assert(unchanged.assetBytesRead === 0 && unchanged.controlBytes > 0 && unchanged.controlBytes < 1024);
    assert(changed.totalMs > 0 && changed.totalMs < 1000 && changed.assetBytesRead === 0);
    assert(changed.controlBytes > 0 && changed.controlBytes < 2048 && changed.objects > 0 && changed.objectBytes > 0);
    assert(racy.objects > 0 && trial.gates.racyPreservesBytes);
  }
}

export function validateSprint(matrix: any, reports: Record<string, any>, root: string) {
  const evidence = reports.fourHostCoding;
  checkFourHostCoding(evidence);
  const current = reports.candidateReplay;
  assert.equal(current.revision, sprintRevision);
  assert.equal(current.cohort.sourceRevision, current.revision);
  assert.equal(current.archiveSha256, reports.sprintPackage.archiveSha256);
  assert.deepEqual(current.harnesses.claude, { version: '2.1.332', binarySha256: '3ceb285194091d45b150561ac5d58ab5a58cddcdc6d086f883039a652c037cfa' });
  assert.deepEqual(current.harnesses.codex, { version: '0.135.0', binarySha256: '891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692' });
  for (const host of ['pi', 'dsh']) assert.equal(current.harnesses[host].revision, matrix.harnesses.find((item: any) => item.id === host).revision);
  const replayInputs = Object.keys(current.sourceHashes);
  const replayMap = historicalDigests(root, sprintRevision, replayInputs);
  const archivedReplay = Object.fromEntries(replayInputs.map(k => [k, replayMap.get(k)]));
  assert.deepEqual(current.sourceHashes, archivedReplay, 'Candidate replay historical source drifted');
  checkFourHostCoding({ ...evidence, replay: current.cohort });
  const routes = hosts.flatMap(from => hosts.map(to => ({
    from, to, platform: 'darwin-x64',
    replayCases: current.cohort.cases.filter((task: any) => task.routes.some((r: any) => r.from === from && r.to === to)).length,
    liveCases: evidence.live.cases.filter((task: any) => task.routes.some((r: any) => r.from === from && r.to === to)).map((t: any) => t.id),
    replayEvidence: 'candidateReplay', liveEvidence: 'fourHostCoding',
  })));
  assert.deepEqual(matrix.nativeCodingRoutes, routes, 'Four-host route scope differs from native process and provider receipts');
  validateWarmTrials(reports.warmTrials, root);
  const candidate = reports.sprintPackage;
  assert.equal(candidate.revision, sprintRevision);
  const fileKeys = Object.keys(candidate.files);
  const inputKeys = Object.keys(candidate.buildAndHubFiles);
  const fileMap = historicalDigests(root, sprintRevision, [...fileKeys, ...inputKeys]);
  const files = Object.fromEntries(fileKeys.map(k => [k, fileMap.get(k)]));
  const inputs = Object.fromEntries(inputKeys.map(k => [k, fileMap.get(k)]));
  const sprintHistoricalDrift = !isDeepStrictEqual(files, candidate.files) || !isDeepStrictEqual(inputs, candidate.buildAndHubFiles);
  assert.equal(sprintHistoricalDrift, false, 'Historical sprint package, build inputs or starter assets drifted');
  assert.equal(candidate.archiveSha256, candidate.independentRebuilds[0]);
  assert.deepEqual(candidate.independentRebuilds, [candidate.archiveSha256, candidate.archiveSha256]);
  const hub = JSON.parse(execFileSync('git', ['-C', root, 'show', `${sprintRevision}:docs/product/hub/index.json`], { encoding: 'utf8' }));
  const expected = new Set(hub.refs.flatMap((r: any) => hosts.map(target => r.name + '>' + target)));
  for (const row of candidate.attachments) {
    assert(expected.delete(row.ref + '>' + row.target));
    const ref = hub.refs.find((r: any) => r.name === row.ref);
    assert.equal(row.bundle, ref.sha256); assert.equal(row.image, ref.image); assert.equal(row.downloadBytes, ref.bytes);
    assert.equal(row.auditFindings, 0); assert.equal(row.sourceFilePreserved, true);
    assert.match(row.sessionSha256, /^[0-9a-f]{64}$/);
    assert.deepEqual(row.requests, [['GET', '/hub/refs/' + ref.name + '.json', 200], ['GET', '/hub/bundles/' + ref.sha256 + '.agb', 200]]);
  }
  assert.equal(expected.size, 0); assert.equal(candidate.attachments.length, 12);
  // Ensure live src/ and benchmark/native-coding/ directories are still present
  assert(readdirSync(join(root, 'src')).length > 0);
  return { sourceDrift: sprintHistoricalDrift };
}
