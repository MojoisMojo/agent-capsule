import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import {darwinArm64Revision,historicalDigests,historicalJson} from './historical-digests.ts';

const hosts = ['pi', 'dsh', 'codex', 'claude'] as const;
const hex64 = /^[a-f0-9]{64}$/;

function assertDigest(value: unknown, label: string) {
  assert(typeof value === 'string' && hex64.test(value), `Invalid SHA-256 digest for ${label}`);
}

function assertArm64Tag(value: unknown, label: string) {
  assert(
    value === 'arm64' || value === 'universal-arm64',
    `x64 binary or host cannot impersonate arm64 (${label}: ${String(value)})`,
  );
}

export function validateDarwinArm64(profile: any, report: any, root: string) {
  assert(profile && report, 'Missing darwinArm64 capability profile or report');
  assert.equal(profile.platform, 'darwin-arm64', 'darwinArm64 profile must target darwin-arm64');
  assert.equal(profile.evidence, 'darwinArm64');
  assert.deepEqual(profile.architectureInterop, ['x64->arm64', 'arm64->arm64', 'arm64->x64']);

  // 1. Physical host anti-impersonation checks
  assert(report.host, 'Missing physical host attestation');
  assert.equal(report.host.platform, 'darwin', 'Physical host platform must be darwin');
  assertArm64Tag(report.host.processArch, 'host.processArch');
  assertArm64Tag(report.host.unameMachine, 'host.unameMachine');
  assert.equal(report.host.rosettaTranslated, false, 'Rosetta-translated x64 process cannot claim native arm64');

  for (const binKey of ['node22', 'node24', 'bun', 'codex', 'claude', 'libsqlDarwinArm64', 'workspaceStatDarwin']) {
    const entry = report.binaries?.[binKey];
    assert(entry, `Missing binary attestation for ${binKey}`);
    assertArm64Tag(entry.arch, `binaries.${binKey}.arch`);
    assertDigest(entry.sha256, `binaries.${binKey}.sha256`);
  }

  // 2. Collection-time source & reproducible agent-capsule-1.0.0.tgz seal (sourceDrift === false)
  assert.equal(profile.sourceRevision,darwinArm64Revision,'Incorrect physical arm64 source revision');
  assert.equal(profile.status,'historical-source');
  const pkg=historicalJson(root,darwinArm64Revision,'package.json');
  assert.equal(pkg.name, 'agent-capsule');
  assert.equal(report.packageName, pkg.name);
  assert.equal(report.packageVersion, pkg.version);
  assertDigest(report.archiveSha256, 'archiveSha256');
  assert.deepEqual(
    report.independentRebuilds,
    [report.archiveSha256, report.archiveSha256],
    'Two independent clean-tree npm pack builds must produce identical SHA-256',
  );

  const archived=historicalDigests(root,darwinArm64Revision,[...Object.keys(report.files),...Object.keys(report.buildAndHubFiles)]);
  const drift=(files:Record<string,string>)=>Object.entries(files).some(([key,hash])=>archived.get(key)!==hash);
  const seal=historicalJson(root,darwinArm64Revision,'benchmark/capabilities/darwin-arm64.json');
  const sourceDrift=drift(report.files)||drift(report.buildAndHubFiles)||!isDeepStrictEqual(report.files,seal.files)||!isDeepStrictEqual(report.buildAndHubFiles,seal.buildAndHubFiles);
  assert.equal(sourceDrift,false,'Physical arm64 build inputs drifted from the collection snapshot');

  // 3. Isolated Node 22, Node 24, and Bun tarball installations (source tree deleted)
  assert.equal(report.standaloneInstalls?.length, 3, 'Expected Node 22, Node 24, and Bun standalone tarball installs');
  for (const mode of ['node22', 'node24', 'bun']) {
    const row = report.standaloneInstalls.find((r: any) => r.mode === mode);
    assert(row, `Missing standalone install receipt for ${mode}`);
    assertArm64Tag(row.arch, `standaloneInstalls.${mode}.arch`);
    assert.equal(row.packageSha256, report.archiveSha256);
    assert.equal(row.unpackedSourceDeleted, true);
    assert.equal(row.inputTarballDeleted, true);
    assert.equal(row.checkoutUnreadableInSandbox, true);
    assert.equal(row.doctorValid, true);
    assert.equal(row.discoveredHarnesses, 4);
    assert.equal(row.packMagic, 'CAPSULE1');
    assert.equal(row.legacyAgbAccepted, true);
    assert.equal(row.ejectZeroModelCalls, true);
    assert.equal(row.fsckValid, true);
    assert.equal(row.srt, '0.0.83');
    assertDigest(row.policySha256, `standaloneInstalls.${mode}.policySha256`);
  }

  // 4. Native plugins (/cap, /capsule, /go) & 16-route 4-harness native loopback coding on darwin-arm64
  for (const h of ['pi', 'dsh'] as const) {
    const p = report.nativePlugins?.[h];
    assert(p && p.exitCode === 0, `Native ${h} plugin verification failed`);
    assert.equal(p.packageSha256, report.archiveSha256);
    assert.equal(p.commandInferenceRequests, 0);
    assert.deepEqual(p.registeredCommands, ['/capsule', '/cap', '/go']);
    assertDigest(p.policySha256, `nativePlugins.${h}.policySha256`);
  }

  assert.equal(report.nativeCoding?.platform, 'darwin-arm64');
  assert.equal(report.nativeCoding?.migrationModelCalls, 0);
  assert.equal(report.nativeCoding?.routes?.length, 16, 'Expected 4x4 = 16 native coding routes on darwin-arm64');
  const seenPairs = new Set<string>();
  for (const r of report.nativeCoding.routes) {
    assert(hosts.includes(r.from) && hosts.includes(r.to), `Unknown harness in route ${r.from}->${r.to}`);
    const key = `${r.from}->${r.to}`;
    assert(!seenPairs.has(key), `Duplicate darwin-arm64 route ${key}`);
    seenPairs.add(key);
    assert.equal(r.passed, true, `darwin-arm64 route ${key} failed`);
    assert.equal(r.allCallsLegal, true, `darwin-arm64 route ${key} illegal tool call`);
    assert.equal(r.testsPassed, true, `darwin-arm64 route ${key} unit tests failed`);
    assert.equal(r.gitStateMatchesBaseline, true, `darwin-arm64 route ${key} Git state mismatch`);
    assert.equal(r.migrationModelCalls, 0);
    assert.equal(r.nextPayloadEquivalent, r.from === r.to ? true : null);
    assert(r.firstToolCalls > 0 && r.legalFirstToolCalls === r.firstToolCalls);
  }
  assert.equal(seenPairs.size, 16);

  // 5. Static archive fixtures, 3 starters x 4 harnesses = 12 attachments via cap open
  const hub = historicalJson(root,darwinArm64Revision,'docs/product/hub/index.json');
  assert.equal(hub.format, 'capsule/static-hub/1');
  assert.equal(report.hubAttachments?.length, 12);
  const expectedHub = new Set(hub.refs.flatMap((r: any) => hosts.map(t => `${r.name}>${t}`)));
  for (const row of report.hubAttachments) {
    assert(expectedHub.delete(`${row.ref}>${row.target}`), `Unexpected or duplicate Hub attachment ${row.ref}>${row.target}`);
    const ref = hub.refs.find((r: any) => r.name === row.ref);
    assert.equal(row.bundleSha256, ref.sha256);
    assert.equal(row.image, ref.image);
    assert.equal(row.auditFindings, 0);
    assert.equal(row.sourceFilePreserved, true);
  }
  assert.equal(expectedHub.size, 0);

  // 6. Cross-architecture interoperability (x64 <-> arm64)
  const interop = report.crossArchInterop;
  assert(interop, 'Missing cross-architecture interoperability proof');
  assert.equal(interop.x64SourceCommit, '0d5ad51f49de9db425dfd731269cc128edd300e7');
  assert.equal(interop.x64BundlesImportedOnArm64?.length, 3);
  for (const item of interop.x64BundlesImportedOnArm64) {
    const hubRef = hub.refs.find((r: any) => r.name === item.name);
    assert(hubRef, `Unknown starter ${item.name}`);
    assert.equal(item.sourceArch, 'x64');
    assertArm64Tag(item.targetArch, 'crossArchInterop.targetArch');
    // Exact Merkle root equality between x64-captured .agb and arm64-built .capsule!
    assert.equal(item.x64ImageRoot, hubRef.image, `Merkle root mismatch between x64 and arm64 for ${item.name}`);
    assert.equal(item.arm64ImageRoot, hubRef.image);
    assert.equal(item.fsckValid, true);
    assert.equal(item.restoredAllFourHarnesses, true);
    assertDigest(item.x64BundleSha256, `x64BundleSha256:${item.name}`);
    assertDigest(item.arm64CapsuleSha256, `arm64CapsuleSha256:${item.name}`);
  }
  assert.equal(interop.arm64GeneratedCapsule?.magic, 'CAPSULE1');
  assert.equal(interop.arm64GeneratedCapsule?.fsckValid, true);
  assert.equal(interop.arm64GeneratedCapsule?.unreferencedObjects, 0);
  assertDigest(interop.arm64GeneratedCapsule?.sha256, 'arm64GeneratedCapsule.sha256');

  // 7. Apple Silicon 1 GiB hot stat-cache latency benchmark
  const warm = report.warmTrial;
  assert(warm, 'Missing darwin-arm64 1 GiB warm stat-cache benchmark');
  assert.equal(warm.platform, 'darwin');
  assertArm64Tag(warm.arch, 'warmTrial.arch');
  assert.equal(warm.reusedStores, false);
  assert.equal(warm.srt, '0.0.83');
  assertDigest(warm.policySha256, 'warmTrial.policySha256');
  const [cold, unchanged, changed, racy] = warm.observations ?? [];
  assert.deepEqual(
    warm.observations?.map((o: any) => o.phase),
    ['cold', 'A-unchanged', 'B-increment', 'racy-same-length'],
  );
  assert(cold.assetBytesRead >= 2 ** 30 && cold.objectBytes >= 2 ** 30 && cold.objects > 0);
  assert(unchanged.totalMs > 0 && unchanged.totalMs < 300, `Expected unchanged < 300ms on Apple Silicon, got ${unchanged.totalMs}`);
  assert.equal(unchanged.objects, 0);
  assert.equal(unchanged.objectBytes, 0);
  assert.equal(unchanged.assetBytesRead, 0);
  assert(changed.totalMs > 0 && changed.totalMs < 1000, `Expected incremental < 1000ms on Apple Silicon, got ${changed.totalMs}`);
  assert.equal(changed.assetBytesRead, 0);
  assert(changed.objects > 0 && changed.objectBytes > 0);
  assert(racy.objects > 0 && warm.gates?.racyPreservesBytes === true);

  return { sourceDrift };
}
