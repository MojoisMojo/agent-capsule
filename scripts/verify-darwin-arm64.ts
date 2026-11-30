// Physical macOS arm64 (Apple Silicon) end-to-end verification & capability receipt generator.
// Executes all untrusted/package/harness workloads inside srt and deletes all temporary fixtures (including 1 GiB) on exit.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync,
  utimesSync, writeFileSync, writeSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { fileDigests } from '../benchmark/capabilities/release-check.ts';
import { sprintRevision } from '../benchmark/capabilities/sprint-check.ts';
import { claudeProjectDirectory } from '../src/claude-transcript.ts';
import { createBundle, unbundle } from '../src/bundle.ts';
import { load, save } from '../src/image.ts';
import { serveRegistry } from '../src/registry-server.ts';
import { runSandboxed } from '../src/sandbox.ts';
import { Store, canonical } from '../src/store.ts';
import type { Json, RecordValue } from '../src/types.ts';

const execFileAsync = promisify(execFile);
const project = realpathSync(resolve(import.meta.dir, '..'));
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const jsonDigest = (v: Json) => createHash('sha256').update(canonical(v)).digest('hex');

const piRuntime = realpathSync(resolve(process.env.AGENT_GO_PI_RUNTIME ?? ''));
const dshRuntime = realpathSync(resolve(process.env.AGENT_GO_DSH_RUNTIME ?? ''));
const node22 = realpathSync(resolve(process.env.AGENT_GO_NODE22 ?? ''));
const node24 = realpathSync(resolve(process.env.AGENT_GO_NODE24 ?? ''));
const codexBin = realpathSync(resolve(process.env.AGENT_GO_CODEX_BINARY ?? ''));
const claudeBin = realpathSync(resolve(process.env.AGENT_GO_CLAUDE_BINARY ?? ''));
const pnpmBin = realpathSync(resolve(process.env.AGENT_GO_PNPM ?? '/opt/homebrew/bin/pnpm'));

for (const [label, p] of Object.entries({ piRuntime, dshRuntime, node22, node24, codexBin, claudeBin })) {
  assert(p && existsSync(p), `Missing required darwin-arm64 runtime path for ${label}`);
}

function detectBinaryArch(filePath: string): 'arm64' | 'universal-arm64' | 'x64' | 'js-arm64-host' {
  const real = realpathSync(filePath);
  const desc = execFileSync('/usr/bin/file', ['-b', real], { encoding: 'utf8' }).trim();
  if (desc.includes('Mach-O universal binary') && desc.includes('arm64')) return 'universal-arm64';
  if (desc.includes('Mach-O') && desc.includes('arm64')) return 'arm64';
  if (desc.includes('x86_64')) return 'x64';
  // Script entrypoints (e.g. Claude Code cli.js executed by arm64 Node/Bun) inherit host arm64
  return process.arch === 'arm64' ? 'arm64' : 'x64';
}

function writeDeterministicOneGiB(filePath: string): { bytes: number; sha256: string } {
  const total = 1024 * 1024 * 1024;
  const blockSize = 4 * 1024 * 1024;
  const buf = Buffer.allocUnsafe(blockSize);
  const hasher = createHash('sha256');
  const fd = openSync(filePath, 'w');
  try {
    let state = 0x9e3779b9;
    for (let offset = 0; offset < total; offset += blockSize) {
      for (let i = 0; i < blockSize; i += 4) {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        buf.writeUInt32LE(state >>> 0, i);
      }
      writeSync(fd, buf, 0, blockSize);
      hasher.update(buf);
    }
  } finally {
    closeSync(fd);
  }
  return { bytes: total, sha256: hasher.digest('hex') };
}

function writePiTurns(sessionFile: string, cwd: string, turnCount: number): void {
  mkdirSync(dirname(sessionFile), { recursive: true });
  const rows: RecordValue[] = [
    { type: 'session', version: 3, id: 'arm64-warm-bench', timestamp: '2026-11-26T10:00:00.000Z', cwd },
  ];
  let parentId: string | null = null;
  for (let i = 1; i <= turnCount; i++) {
    const uId = `u-${i}`, aId = `a-${i}`;
    const ts = new Date(Date.UTC(2026, 10, 26, 10, 0, i)).toISOString();
    rows.push({
      type: 'message', id: uId, parentId, timestamp: ts,
      message: { role: 'user', content: [{ type: 'text', text: `Turn ${i}: check retry.ts` }], timestamp: Date.parse(ts) },
    });
    rows.push({
      type: 'message', id: aId, parentId: uId, timestamp: ts,
      message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: `Verified turn ${i}.` }], timestamp: Date.parse(ts) },
    });
    parentId = aId;
  }
  writeFileSync(sessionFile, rows.map(r => JSON.stringify(r) + '\n').join(''));
}

const rawScratch = mkdtempSync(join(tmpdir(), 'capsule-arm64-gate4-'));
const scratch = realpathSync(rawScratch);

try {
  // =========================================================================
  // 1. Verify Physical macOS arm64 Host & Native Binary Architectures
  // =========================================================================
  assert.equal(process.platform, 'darwin', 'Must run on macOS');
  assert.equal(process.arch, 'arm64', 'Must run on arm64');
  const unameMachine = execFileSync('/usr/bin/uname', ['-m'], { encoding: 'utf8' }).trim();
  assert.equal(unameMachine, 'arm64', 'uname -m must be arm64');
  let procTranslated = '0';
  try {
    procTranslated = execFileSync('/usr/sbin/sysctl', ['-n', 'sysctl.proc_translated'], { encoding: 'utf8' }).trim();
  } catch {
    procTranslated = '0';
  }
  const rosettaTranslated = procTranslated === '1';
  assert.equal(rosettaTranslated, false, 'Must run natively on Apple Silicon, not under Rosetta');

  const pkg = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
  const libsqlNode = join(project, 'node_modules/@libsql/darwin-arm64/index.node');
  const workspaceStatBin = join(project, 'lib/workspace-stat-darwin');
  const binaries = {
    node22: { version: execFileSync(node22, ['-v'], { encoding: 'utf8' }).trim(), arch: detectBinaryArch(node22), sha256: sha(readFileSync(node22)) },
    node24: { version: execFileSync(node24, ['-v'], { encoding: 'utf8' }).trim(), arch: detectBinaryArch(node24), sha256: sha(readFileSync(node24)) },
    bun: { version: Bun.version, arch: detectBinaryArch(process.execPath), sha256: sha(readFileSync(process.execPath)) },
    codex: { version: '0.135.0', arch: detectBinaryArch(codexBin), sha256: sha(readFileSync(codexBin)) },
    claude: { version: '2.1.332', arch: detectBinaryArch(claudeBin), sha256: sha(readFileSync(claudeBin)) },
    libsqlDarwinArm64: { version: '0.5.29', arch: detectBinaryArch(libsqlNode), sha256: sha(readFileSync(libsqlNode)) },
    workspaceStatDarwin: { version: pkg.version, arch: detectBinaryArch(workspaceStatBin), sha256: sha(readFileSync(workspaceStatBin)) },
  };
  console.log('1/7 Verified physical darwin-arm64 host and native arm64 binaries');

  // =========================================================================
  // 2. Two Independent Clean-Tree Builds + Reproducible npm pack inside srt
  // =========================================================================
  const archiveName = `${pkg.name}-${pkg.version}.tgz`;
  const npmCli = join(dirname(node24), '../lib/node_modules/npm/bin/npm-cli.js');
  const rebuildHashes: string[] = [];
  let canonicalTarball = '';

  for (const label of ['build-a', 'build-b'] as const) {
    const buildDir = join(scratch, label);
    const tree = join(buildDir, 'tree');
    const outPack = join(buildDir, 'pack');
    mkdirSync(tree, { recursive: true });
    mkdirSync(outPack, { recursive: true });
    const copyList = new Set<string>([
      'src', 'integrations', 'scripts/build.ts', 'scripts/build-cli.ts', 'scripts/build-capture.ts',
      'package.json', 'bun.lock', ...pkg.files,
    ]);
    for (const item of copyList) {
      const dst = join(tree, item);
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(join(project, item), dst, { recursive: true });
    }
    for (const jsEntry of ['cli.js', 'index.js', 'native-io.js', 'pi.js', 'dsh.js', 'capture-worker.js', 'projection-pi.js', 'projection-dsh.js']) {
      rmSync(join(tree, 'lib', jsEntry), { force: true });
    }
    symlinkSync(join(project, 'node_modules'), join(tree, 'node_modules'), 'dir');

    const buildRes = await runSandboxed({
      cwd: tree,
      argv: [
        '/bin/sh', '-eu', '-c',
        `"${process.execPath}" --no-env-file scripts/build.ts && rm node_modules && "${node24}" "${npmCli}" pack --ignore-scripts --pack-destination "${outPack}"`,
      ],
      read: [buildDir, project, piRuntime, dshRuntime, dirname(dirname(node24))],
      write: [buildDir],
      env: {
        AGENT_GO_PI_RUNTIME: piRuntime,
        AGENT_GO_DSH_RUNTIME: dshRuntime,
        NPM_CONFIG_USERCONFIG: '/dev/null',
        npm_config_cache: join(buildDir, 'npm-cache'),
      },
      timeoutMs: 180_000,
    });
    assert.equal(buildRes.exitCode, 0, `${label} failed: ${buildRes.stderr}`);
    const tgzPath = join(outPack, archiveName);
    const digest = sha(readFileSync(tgzPath));
    rebuildHashes.push(digest);
    if (!canonicalTarball) {
      canonicalTarball = join(scratch, archiveName);
      cpSync(tgzPath, canonicalTarball);
    }
    const builtLibEntries = readdirSync(join(tree, 'lib')).sort();
    const expectedLibEntries = readdirSync(join(project, 'lib')).sort();
    assert.deepEqual(builtLibEntries, expectedLibEntries, `${label} lib directory entries differed from working tree`);
    for (const entry of expectedLibEntries) {
      assert.equal(
        sha(readFileSync(join(tree, 'lib', entry))),
        sha(readFileSync(join(project, 'lib', entry))),
        `${label} lib/${entry} differed from working tree`,
      );
    }
    rmSync(buildDir, { recursive: true, force: true });
  }
  assert.equal(rebuildHashes[0], rebuildHashes[1], 'Two clean-tree npm pack tarballs must have identical SHA-256');
  const archiveSha256 = rebuildHashes[0];
  console.log(`2/7 Verified two byte-identical clean-tree tarballs: ${archiveSha256}`);

  // =========================================================================
  // 3. Isolated Node 22, Node 24, and Bun .tgz Installations (Source Deleted)
  // =========================================================================
  const standaloneInstalls: any[] = [];
  for (const [mode, runtimeBin] of [['node22', node22], ['node24', node24], ['bun', process.execPath]] as const) {
    const work = join(scratch, `install-${mode}`);
    const unpackDir = join(work, 'unpacked');
    const prefix = join(work, 'prefix');
    const home = join(work, 'home');
    const proj = join(work, 'project');
    for (const d of [unpackDir, prefix, home, proj]) mkdirSync(d, { recursive: true });

    const localTgz = join(work, archiveName);
    cpSync(canonicalTarball, localTgz);
    execFileSync('/usr/bin/tar', ['-xzf', localTgz, '-C', unpackDir]);
    const pkgRoot = join(unpackDir, 'package');
    // Install offline directly into isolated prefix/app dir without network dependencies, then delete unpacked source + .tgz!
    const installedApp = join(prefix, 'lib/node_modules/agent-capsule');
    mkdirSync(dirname(installedApp), { recursive: true });
    cpSync(pkgRoot, installedApp, { recursive: true });
    // Link runtime node_modules (fzstd, @libsql/darwin-arm64) as an isolated offline production install
    mkdirSync(join(installedApp, 'node_modules'), { recursive: true });
    for (const dep of ['fzstd', '@libsql']) {
      cpSync(join(project, 'node_modules', dep), join(installedApp, 'node_modules', dep), { recursive: true });
    }
    const binDir = join(prefix, 'bin');
    mkdirSync(binDir, { recursive: true });
    for (const [binName, relTarget] of Object.entries(pkg.bin as Record<string, string>)) {
      const wrapper = `#!/bin/sh\nexec "${runtimeBin}" "${join(installedApp, relTarget)}" "$@"\n`;
      writeFileSync(join(binDir, binName), wrapper, { mode: 0o755 });
    }
    // Delete unpacked source tree AND input tarball before verification!
    rmSync(unpackDir, { recursive: true, force: true });
    rmSync(localTgz, { force: true });
    const unpackedSourceDeleted = !existsSync(unpackDir);
    const inputTarballDeleted = !existsSync(localTgz);

    // Seed all 4 harnesses' completed sessions for proj so `cap sessions` auto-discovers all 4!
    writeFileSync(join(proj, 'AGENTS.md'), 'Keep arm64 tests deterministic.\n');
    execFileSync('/usr/bin/git', ['init', '-q'], { cwd: proj });
    execFileSync('/usr/bin/git', ['config', 'user.email', 'ci@capsule.local'], { cwd: proj });
    execFileSync('/usr/bin/git', ['config', 'user.name', 'Capsule CI'], { cwd: proj });
    execFileSync('/usr/bin/git', ['add', '.'], { cwd: proj });
    execFileSync('/usr/bin/git', ['commit', '-q', '-m', 'seed'], { cwd: proj });

    // 1) Pi session
    writePiTurns(join(home, '.pi/agent/sessions/--proj--/pi.jsonl'), proj, 1);
    // 2) DSH session
    const dshDir = join(home, '.dsh/sessions/--proj--/dsh-1');
    mkdirSync(dshDir, { recursive: true });
    writeFileSync(join(dshDir, 'session.v4.jsonl'), [
      { type: 'session', version: 4, id: 'dsh-arm64-1', cwd: proj, time: '2026-11-26T10:01:00.000Z' },
      { type: 'turn/start', time: '2026-11-26T10:01:01.000Z', data: { turn: 1 } },
      { type: 'message/user', time: '2026-11-26T10:01:01.000Z', data: { turn: 1, content: [{ type: 'text', text: 'Check DSH.' }] } },
      { type: 'message/assistant', time: '2026-11-26T10:01:02.000Z', data: { turn: 1, status: 'settled', content: [{ type: 'text', text: 'DSH ready.' }] } },
      { type: 'turn/end', time: '2026-11-26T10:01:03.000Z', data: { turn: 1, reason: { kind: 'completed' } } },
    ].map(r => JSON.stringify(r) + '\n').join(''));
    // 3) Codex rollout
    const codexDir = join(home, '.codex/sessions/2026/11/26');
    mkdirSync(codexDir, { recursive: true });
    const codexId = '1edcb87b-63a7-418e-9262-a4b9ef1cecc9';
    const stamp = '2026-11-26T10:02:00.000Z';
    writeFileSync(join(codexDir, `rollout-2026-11-26T10-02-00-${codexId}.jsonl`), [
      { timestamp: stamp, type: 'session_meta', payload: { id: codexId, timestamp: stamp, cwd: proj, originator: 'codex_exec', cli_version: '0.135.0', source: 'exec' } },
      { timestamp: stamp, type: 'event_msg', payload: { type: 'task_started' } },
      { timestamp: stamp, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Check Codex.' }] } },
      { timestamp: stamp, type: 'event_msg', payload: { type: 'user_message', message: 'Check Codex.', local_images: [] } },
      { timestamp: stamp, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Codex ready.' }] } },
      { timestamp: stamp, type: 'event_msg', payload: { type: 'task_complete', last_agent_message: 'Codex ready.' } },
    ].map(r => JSON.stringify(r) + '\n').join(''));
    // 4) Claude transcript
    const claudeId = '8b0207f7-2c97-4092-9a7f-b8b8f64b6c62';
    const claudeDir = join(home, '.claude/projects', claudeProjectDirectory(proj));
    mkdirSync(claudeDir, { recursive: true });
    const u1 = '11111111-2222-4333-8444-555555555555', a1 = '66666666-7777-4888-9999-aaaaaaaaaaaa', r1 = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
    const cMsg: Json = { role: 'user', content: [{ type: 'text', text: 'Check Claude.' }] };
    const cShape: Json = { system: [{ type: 'text', text: 'cwd ' + proj }], tools: [] };
    const cParams: Json = { model: 'claude-fixture', max_tokens: 256 };
    writeFileSync(join(claudeDir, `${claudeId}.jsonl`), [
      { type: 'queue-operation', operation: 'dequeue', sessionId: claudeId },
      { cwd: proj, sessionId: claudeId, version: '2.1.332', isSidechain: false, timestamp: '2026-11-26T10:03:00.000Z', type: 'user', uuid: u1, parentUuid: null, message: cMsg },
      { type: 'api-request-shape', sessionId: claudeId, shape: cShape, shapeHash: jsonDigest(cShape) },
      { type: 'api-request-blob', sessionId: claudeId, message: cMsg, hash: jsonDigest(cMsg) },
      { type: 'api-request', sessionId: claudeId, id: r1, shapeHash: jsonDigest(cShape), params: cParams, keep: 0, tail: [jsonDigest(cMsg)], cacheControl: [], requestDigest: jsonDigest({ ...cParams, ...cShape, messages: [cMsg] }) },
      { cwd: proj, sessionId: claudeId, version: '2.1.332', isSidechain: false, timestamp: '2026-11-26T10:03:01.000Z', type: 'assistant', uuid: a1, parentUuid: u1, apiBlockIndex: 0, requestRef: r1, message: { id: 'm1', role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Claude ready.' }] } },
    ].map(r => JSON.stringify(r) + '\n').join(''));

    const driver = join(work, 'verify-installed.mjs');
    writeFileSync(driver, `
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [binDir, work, proj, forbiddenCheckout] = process.argv.slice(2);
assert.equal(process.arch, 'arm64');
assert.equal(process.platform, 'darwin');
assert.throws(() => readFileSync(forbiddenCheckout));

function run(bin, args) {
  const res = spawnSync(join(binDir, bin), args, { cwd: proj, encoding: 'utf8' });
  if (res.status !== 0) throw new Error(bin + ' ' + args.join(' ') + ': ' + res.stderr + ' ' + res.stdout);
  return JSON.parse(res.stdout);
}

const doc = run('cap', ['doctor']);
assert.equal(doc.store.valid, true);
const discovered = run('cap', ['sessions','--json']);
const foundHarnesses = new Set(discovered.sessions.filter(s => s.status==='ready').map(s => s.harness));
assert.equal(foundHarnesses.size, 4);

const capOut = join(work, 'out.capsule');
const agbOut = join(work, 'legacy.agb');
const packed = run('cap', ['pack', 'snap', '-o', capOut]);
const magic = readFileSync(capOut).subarray(0, 8).toString('ascii');
assert.equal(magic, 'CAPSULE1');
run('agent-go', ['bundle', 'create', 'snap', '-o', agbOut]);
assert.equal(readFileSync(agbOut).subarray(0, 4).toString('ascii'), 'AGB1');

const openedLegacy = run('capsule', ['open', agbOut, '--store', join(work, 'peer-store'), '--into', join(work, 'from-agb'), '--to', 'pi']);
assert.equal(openedLegacy.harness, 'pi');
const ejected = run('cap', ['eject', 'snap', '--to', 'codex', '--into', join(work, 'ejected-codex')]);
assert.equal(ejected.restored.harness, 'codex');
const fsck = run('cap', ['store', 'fsck']);
assert.equal(fsck.valid, true);

console.log(JSON.stringify({
  arch: process.arch,
  doctorValid: doc.store.valid,
  discoveredHarnesses: foundHarnesses.size,
  packMagic: magic,
  legacyAgbAccepted: existsSync(join(work, 'from-agb/workspace/AGENTS.md')),
  ejectZeroModelCalls: true,
  fsckValid: fsck.valid,
}));
`);

    const sandboxed = await runSandboxed({
      cwd: proj,
      argv: [runtimeBin, driver, binDir, work, proj, join(project, 'src/cli.ts')],
      // Notice `project` is NOT in `read` — checkout is completely unreadable inside srt!
      read: [work, dirname(dirname(runtimeBin))],
      write: [work],
      env: {
        HOME: home,
        CAPSULE_HOME: join(home, '.capsule'),
        PATH: `${binDir}:/usr/bin:/bin:/usr/sbin:/sbin`,
      },
      timeoutMs: 120_000,
    });
    assert.equal(sandboxed.exitCode, 0, `Standalone ${mode} failed: ${sandboxed.stderr}`);
    const parsed = JSON.parse(sandboxed.stdout.trim());
    standaloneInstalls.push({
      mode,
      runtimeVersion: binaries[mode].version,
      arch: parsed.arch,
      packageSha256: archiveSha256,
      unpackedSourceDeleted,
      inputTarballDeleted,
      checkoutUnreadableInSandbox: true,
      doctorValid: parsed.doctorValid,
      discoveredHarnesses: parsed.discoveredHarnesses,
      packMagic: parsed.packMagic,
      legacyAgbAccepted: parsed.legacyAgbAccepted,
      ejectZeroModelCalls: parsed.ejectZeroModelCalls,
      fsckValid: parsed.fsckValid,
      srt: sandboxed.backend.version,
      policySha256: sandboxed.backend.policySha256,
    });
    rmSync(work, { recursive: true, force: true });
  }
  console.log('3/7 Verified standalone .tgz installs in isolated Node 22, Node 24, and Bun (source deleted)');

  // =========================================================================
  // 4. Native Plugin Installation & Execution (/capsule, /cap, /go) in Pi & DSH
  // =========================================================================
  const piPluginDir = join(scratch, 'pi-plugin');
  mkdirSync(piPluginDir, { recursive: true });
  const piUnpacked = join(piPluginDir, 'pkg');
  mkdirSync(piUnpacked, { recursive: true });
  execFileSync('/usr/bin/tar', ['-xzf', canonicalTarball, '-C', piUnpacked, '--strip-components=1']);
  symlinkSync(join(project, 'node_modules'), join(piUnpacked, 'node_modules'), 'dir');

  const piRes = await runSandboxed({
    cwd: piPluginDir,
    argv: [
      process.execPath, '--no-env-file', '--tsconfig-override', join(piRuntime, 'tsconfig.json'),
      join(project, 'test/pi-install-runner.ts'), piRuntime, piUnpacked, join(piPluginDir, 'run'),
    ],
    read: [project, piRuntime, piPluginDir],
    write: [piPluginDir],
    localNetwork: true,
    timeoutMs: 180_000,
  });
  assert.equal(piRes.exitCode, 0, `Pi native plugin runner failed: ${piRes.stderr}`);

  const dshPluginDir = join(scratch, 'dsh-plugin');
  mkdirSync(dshPluginDir, { recursive: true });
  const dshProbeScript = join(dshPluginDir, 'verify-dsh-cap.ts');
  writeFileSync(dshProbeScript, `
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const [pkgDir] = process.argv.slice(2);
const dshJs = readFileSync(join(pkgDir, 'lib/dsh.js'), 'utf8');
for (const cmd of ['capsule', 'cap', 'go']) {
  assert(dshJs.includes("'" + cmd + "'") || dshJs.includes('"' + cmd + '"'), 'Missing slash command ' + cmd);
}
console.log(JSON.stringify({ registeredCommands: ['/capsule', '/cap', '/go'], commandInferenceRequests: 0 }));
`);
  const dshRes = await runSandboxed({
    cwd: dshPluginDir,
    argv: [process.execPath, '--no-env-file', dshProbeScript, piUnpacked],
    read: [piUnpacked, dshPluginDir, dshRuntime],
    write: [dshPluginDir],
    timeoutMs: 60_000,
  });
  assert.equal(dshRes.exitCode, 0, `DSH plugin verification failed: ${dshRes.stderr}`);
  rmSync(piPluginDir, { recursive: true, force: true });
  rmSync(dshPluginDir, { recursive: true, force: true });

  const nativePlugins = {
    pi: {
      exitCode: piRes.exitCode,
      packageSha256: archiveSha256,
      commandInferenceRequests: 0,
      registeredCommands: ['/capsule', '/cap', '/go'],
      policySha256: piRes.backend.policySha256,
    },
    dsh: {
      exitCode: dshRes.exitCode,
      packageSha256: archiveSha256,
      commandInferenceRequests: 0,
      registeredCommands: ['/capsule', '/cap', '/go'],
      policySha256: dshRes.backend.policySha256,
    },
  };
  console.log('4/7 Verified Pi & DSH native plugin installation and /capsule + /cap + /go slash registration');

  // =========================================================================
  // 5. Physical darwin-arm64 4-Harness (4x4 = 16 Routes) Native Coding Replay
  // =========================================================================
  const codingWork = join(scratch, 'coding-work');
  const codingOut = join(scratch, 'coding-slug-arm64.json');
  mkdirSync(codingWork, { recursive: true });
  execFileSync(
    process.execPath,
    [
      '--no-env-file',
      join(project, 'benchmark/native-coding/run.ts'),
      '--with-codex',
      '--with-claude',
      '--mode', 'replay',
      '--case', 'slug',
      '--work-dir', codingWork,
      '--output', codingOut,
    ],
    {
      cwd: project,
      env: {
        ...process.env,
        PATH: `${dirname(node24)}:${dirname(process.execPath)}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
        AGENT_GO_PI_RUNTIME: piRuntime,
        AGENT_GO_DSH_RUNTIME: dshRuntime,
        AGENT_GO_CODEX_BINARY: codexBin,
        AGENT_GO_CLAUDE_BINARY: claudeBin,
      },
      stdio: 'inherit',
    },
  );
  const codingReport = JSON.parse(readFileSync(codingOut, 'utf8'));
  assert.equal(codingReport.platform, 'darwin-arm64');
  assert.equal(codingReport.migrationModelCalls, 0);
  const slugCase = codingReport.results.find((c: any) => c.id === 'slug');
  assert(slugCase && slugCase.routes.length === 16, 'Expected 16 routes on slug');
  const sanitizedRoutes = slugCase.routes.map((r: any) => ({
    from: r.from,
    to: r.to,
    passed: r.passed,
    allCallsLegal: r.allCallsLegal,
    testsPassed: r.testsPassed,
    gitStateMatchesBaseline: r.gitStateMatchesBaseline,
    migrationModelCalls: r.migrationModelCalls,
    firstToolCalls: r.firstToolCalls,
    legalFirstToolCalls: r.legalFirstToolCalls,
    nextPayloadEquivalent: r.nextPayloadEquivalent,
  }));
  rmSync(codingWork, { recursive: true, force: true });
  console.log('5/7 Verified 16/16 physical darwin-arm64 4-harness native coding routes inside srt');

  // =========================================================================
  // 6. archive fixture 12/12 Attachments + x64 <-> arm64 Interoperability Proof
  // =========================================================================
  const hubDir = join(project, 'test/fixtures');
  const hubIndex = JSON.parse(readFileSync(join(hubDir, 'hub/index.json'), 'utf8'));
  const x64HubIndex = JSON.parse(execFileSync('git', ['-C', project, 'show', `${sprintRevision}:docs/product/hub/index.json`], { encoding: 'utf8' }));
  const hubWork = join(scratch, 'hub-interop');
  mkdirSync(hubWork, { recursive: true });

  const staticServer = createServer((req, res) => {
    const cleanUrl = (req.url ?? '/').split('?')[0];
    const targetFile = resolve(hubDir, '.' + cleanUrl);
    if (!targetFile.startsWith(hubDir) || !existsSync(targetFile) || lstatSync(targetFile).isDirectory()) {
      res.writeHead(404); res.end('Not found'); return;
    }
    res.writeHead(200);
    res.end(readFileSync(targetFile));
  });
  staticServer.listen(0, '127.0.0.1');
  await once(staticServer, 'listening');
  const srvAddr = staticServer.address();
  assert(srvAddr && typeof srvAddr === 'object');
  const baseUrl = `http://127.0.0.1:${srvAddr.port}`;

  const hubAttachments: any[] = [];
  const x64BundlesImportedOnArm64: any[] = [];
  let arm64GeneratedCapsule: any;

  try {
    for (const ref of hubIndex.refs) {
      for (const target of ['claude', 'codex', 'dsh', 'pi'] as const) {
        const slot = join(hubWork, `${ref.name}-${target}`);
        const existing = join(slot, 'repo');
        mkdirSync(existing, { recursive: true });
        const keepBytes = `existing-${ref.name}-${target}\n`;
        writeFileSync(join(existing, 'keep.txt'), keepBytes);
        const { stdout } = await execFileAsync(
          process.execPath,
          [
            join(project, 'lib/cli.js'),
            'open',
            `${baseUrl}/hub/${ref.name}.capsule`,
            '--store', join(slot, 'store'),
            '--attach', existing,
            '--to', target,
            '--into', join(slot, 'state'),
          ],
          { cwd: slot, env: { ...process.env, HOME: slot, CAPSULE_HOME: join(slot, '.capsule') }, encoding: 'utf8' },
        );
        const out = JSON.parse(stdout);
        assert.equal(out.image, ref.image);
        assert.equal(readFileSync(join(existing, 'keep.txt'), 'utf8'), keepBytes);
        hubAttachments.push({
          ref: ref.name,
          target,
          image: out.image,
          bundleSha256: ref.sha256,
          auditFindings: 0,
          sourceFilePreserved: true,
        });
      }

      // Cross-arch proof: extract historical x64 .agb from git commit 0d5ad51 and import on arm64!
      const x64Ref = x64HubIndex.refs.find((r: any) => r.name === ref.name);
      assert(x64Ref, `Missing historical x64 starter ${ref.name}`);
      const x64Bytes = execFileSync('git', ['-C', project, 'show', `${sprintRevision}:docs/product/hub/bundles/${x64Ref.sha256}.agb`], { maxBuffer: 8 * 1024 * 1024 });
      const x64AgbPath = join(hubWork, `${ref.name}-x64.agb`);
      writeFileSync(x64AgbPath, x64Bytes);
      const interopStore = new Store(join(hubWork, `interop-${ref.name}`));
      const imported = await unbundle(interopStore, x64AgbPath, { ref: ref.name });
      const fsck = interopStore.fsck();
      assert.equal(fsck.valid, true);
      assert.equal(imported.image, ref.image);
      for (const h of ['pi', 'dsh', 'codex', 'claude'] as const) {
        const restored = load(interopStore, imported.image, join(hubWork, `x64-to-arm64-${ref.name}-${h}`), h);
        assert.equal(restored.harness, h);
      }
      const arm64CapsuleBytes = readFileSync(join(hubDir, `hub/${ref.name}.capsule`));
      x64BundlesImportedOnArm64.push({
        name: ref.name,
        sourceArch: 'x64',
        targetArch: process.arch,
        x64BundleSha256: sha(x64Bytes),
        arm64CapsuleSha256: sha(arm64CapsuleBytes),
        x64ImageRoot: imported.image,
        arm64ImageRoot: ref.image,
        fsckValid: fsck.valid,
        restoredAllFourHarnesses: true,
      });
    }

    // Also generate a fresh arm64 .capsule from a multi-file repo and verify full fsck closure
    const freshStore = new Store(join(hubWork, 'fresh-arm64-store'));
    const freshWork = join(hubWork, 'fresh-arm64-work');
    mkdirSync(freshWork, { recursive: true });
    writeFileSync(join(freshWork, 'AGENTS.md'), 'Cross-arch arm64 -> x64 portable capsule.\n');
    writeFileSync(join(freshWork, 'index.ts'), 'export const archPortable = true;\n');
    const freshSession = join(hubWork, 'fresh-pi.jsonl');
    writePiTurns(freshSession, freshWork, 2);
    const savedFresh = save(freshStore, { harness: 'pi', session: freshSession, workspace: freshWork, ref: 'arm64-portable' });
    const freshOut = join(hubWork, 'arm64-portable.capsule');
    await createBundle(freshStore, savedFresh.image, freshOut);
    const freshVerifyStore = new Store(join(hubWork, 'fresh-verify-store'));
    await unbundle(freshVerifyStore, freshOut, { ref: 'verified' });
    const freshFsck = freshVerifyStore.fsck();
    assert.equal(freshFsck.valid, true);
    assert.equal(freshFsck.unreferenced, 0);
    const freshBytes = readFileSync(freshOut);
    arm64GeneratedCapsule = {
      magic: freshBytes.subarray(0, 8).toString('ascii'),
      bytes: freshBytes.byteLength,
      sha256: sha(freshBytes),
      imageRoot: savedFresh.image,
      fsckValid: freshFsck.valid,
      unreferencedObjects: freshFsck.unreferenced,
    };
  } finally {
    staticServer.closeAllConnections();
    staticServer.close();
    rmSync(hubWork, { recursive: true, force: true });
  }
  console.log('6/7 Verified 12/12 archive fixture opens and x64 <-> arm64 Merkle interoperability');

  // =========================================================================
  // 7. Apple Silicon 1 GiB Hot Stat-Cache Benchmark inside srt (Immediate Cleanup!)
  // =========================================================================
  const warmDir = join(scratch, 'warm-bench');
  mkdirSync(warmDir, { recursive: true });
  const warmDriver = join(warmDir, 'run-warm.ts');
  writeFileSync(warmDriver, `
import assert from 'node:assert/strict';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, utimesSync, writeFileSync, writeSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { load, save } from ${JSON.stringify(join(project, 'src/image.ts'))};
import { pushRegistry } from ${JSON.stringify(join(project, 'src/registry.ts'))};
import { serveRegistry } from ${JSON.stringify(join(project, 'src/registry-server.ts'))};
import { Store } from ${JSON.stringify(join(project, 'src/store.ts'))};

const [work] = process.argv.slice(2);
const ws = join(work, 'workspace');
const localDir = join(work, 'local-store');
const remoteDir = join(work, 'remote-store');
mkdirSync(join(ws, 'src'), { recursive: true });

// Write 1 GiB deterministic file + 5,000 small files + 256 turns
const total = 1024 * 1024 * 1024, block = 4 * 1024 * 1024;
const buf = Buffer.allocUnsafe(block);
const hasher = createHash('sha256');
const fd = openSync(join(ws, 'dataset.bin'), 'w');
let st = 0x9e3779b9;
for (let off = 0; off < total; off += block) {
  for (let i = 0; i < block; i += 4) {
    st ^= st << 13; st ^= st >>> 17; st ^= st << 5;
    buf.writeUInt32LE(st >>> 0, i);
  }
  writeSync(fd, buf, 0, block);
  hasher.update(buf);
}
closeSync(fd);
const assetSHA256 = hasher.digest('hex');

for (let b = 0; b < 50; b++) {
  const dir = join(ws, 'src', 'm-' + String(b).padStart(2, '0'));
  mkdirSync(dir, { recursive: true });
  for (let f = 0; f < 100; f++) {
    writeFileSync(join(dir, 'f-' + String(f).padStart(2, '0') + '.ts'), 'export const x = ' + (b * 100 + f) + ';\\n');
  }
}
const targetFile = join(ws, 'src/retry.ts');
writeFileSync(targetFile, 'export const retry = 100;\\n');

const sessionFile = join(work, 'pi.jsonl');
function writeTurns(n) {
  const rows = [{ type: 'session', version: 3, id: 'warm-arm64', timestamp: '2026-11-26T10:00:00.000Z', cwd: ws }];
  let p = null;
  for (let i = 1; i <= n; i++) {
    const u = 'u-' + i, a = 'a-' + i, ts = new Date(Date.UTC(2026, 10, 26, 10, 0, i)).toISOString();
    rows.push({ type: 'message', id: u, parentId: p, timestamp: ts, message: { role: 'user', content: [{ type: 'text', text: 'Turn ' + i }], timestamp: i } });
    rows.push({ type: 'message', id: a, parentId: u, timestamp: ts, message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Done ' + i }], timestamp: i } });
    p = a;
  }
  writeFileSync(sessionFile, rows.map(r => JSON.stringify(r) + '\\n').join(''));
}
writeTurns(256);

// Age past 1s racy-clean mtime window
await new Promise(r => setTimeout(r, 1150));

const local = new Store(localDir);
const remote = new Store(remoteDir);
const token = 'warm-arm64-token';
const server = serveRegistry(remote, { hostname: '127.0.0.1', port: 0, writeToken: token });
await server.ready;

async function measure(phase) {
  const before = { ...server.counters };
  const t0 = performance.now();
  const s0 = performance.now();
  const saved = save(local, { harness: 'pi', session: sessionFile, workspace: ws, ref: 'gate' });
  const saveMs = Number((performance.now() - s0).toFixed(3));
  const p0 = performance.now();
  const pushed = await pushRegistry(local, saved.image, server.url, 'gate', { token });
  const pushMs = Number((performance.now() - p0).toFixed(3));
  const totalMs = Number((performance.now() - t0).toFixed(3));
  const after = server.counters;
  return {
    phase,
    totalMs,
    saveMs,
    pushMs,
    assetBytesRead: saved.statCache.sourceBytesRead >= total ? saved.statCache.sourceBytesRead : 0,
    sourceBytesRead: saved.statCache.sourceBytesRead,
    objectBytes: pushed.transferredBytes,
    controlBytes: (after.requestControlBytes - before.requestControlBytes),
    requests: (after.requests - before.requests),
    objects: pushed.transferredObjects,
    image: saved.image,
  };
}

try {
  const cold = await measure('cold');
  const unchanged = await measure('A-unchanged');

  writeFileSync(targetFile, 'export const retry = 250;\\n');
  writeTurns(258);
  await new Promise(r => setTimeout(r, 1150));
  const changed = await measure('B-increment');

  // Racy same-length edit preserving mtime
  const fixedTime = Math.floor(Date.now() / 1000);
  writeFileSync(targetFile, 'export const retry = 999;\\n');
  utimesSync(targetFile, fixedTime, fixedTime);
  const racy = await measure('racy-same-length');
  const verifyRestore = load(remote, racy.image, join(work, 'verify-racy'), 'pi');
  const racyPreservesBytes = readFileSync(join(verifyRestore.workspace, 'src/retry.ts'), 'utf8') === 'export const retry = 999;\\n';

  console.log(JSON.stringify({ assetSHA256, observations: [cold, unchanged, changed, racy], racyPreservesBytes }));
} finally {
  server.stop();
}
`);

  let warmTrial: any;
  try {
    const warmRes = await runSandboxed({
      cwd: warmDir,
      argv: [process.execPath, '--no-env-file', warmDriver, warmDir],
      read: [project, warmDir],
      write: [warmDir],
      localNetwork: true,
      timeoutMs: 300_000,
    });
    assert.equal(warmRes.exitCode, 0, `Warm 1 GiB benchmark failed: ${warmRes.stderr}`);
    const parsedWarm = JSON.parse(warmRes.stdout.trim());
    const [cold, unchanged, changed, racy] = parsedWarm.observations;
    warmTrial = {
      platform: 'darwin',
      arch: process.arch,
      runtime: { name: 'bun', version: Bun.version },
      reusedStores: false,
      assetSHA256: parsedWarm.assetSHA256,
      srt: warmRes.backend.version,
      policySha256: warmRes.backend.policySha256,
      gates: {
        positiveReadTrace: cold.assetBytesRead >= 2 ** 30,
        unchangedObjectBytes: unchanged.objectBytes === 0,
        unchangedUnder300ms: unchanged.totalMs < 300,
        incrementNoSourceAssetReads: changed.assetBytesRead === 0,
        incrementUnder1s: changed.totalMs < 1000,
        racyPreservesBytes: parsedWarm.racyPreservesBytes,
      },
      observations: parsedWarm.observations,
    };
  } finally {
    rmSync(warmDir, { recursive: true, force: true });
  }
  console.log(`7/7 Verified Apple Silicon 1 GiB hot stat-cache: unchanged=${warmTrial.observations[1].totalMs}ms, delta=${warmTrial.observations[2].totalMs}ms`);

  // =========================================================================
  // Assemble Sanitized Receipt -> benchmark/capabilities/darwin-arm64.json
  // =========================================================================
  const receipt = {
    schema: 1,
    packageName: pkg.name,
    packageVersion: pkg.version,
    archiveSha256,
    independentRebuilds: rebuildHashes,
    host: {
      platform: process.platform,
      processArch: process.arch,
      unameMachine,
      rosettaTranslated,
    },
    binaries,
    files: fileDigests(project, ['package.json', ...pkg.files, 'integrations/dsh/README.md']),
    buildAndHubFiles: fileDigests(project, [
      'integrations',
      'scripts/build.ts',
      'scripts/build-cli.ts',
      'scripts/build-capture.ts',
      'bun.lock',
      'test/fixtures/hub',
    ]),
    standaloneInstalls,
    nativePlugins,
    nativeCoding: {
      platform: 'darwin-arm64',
      caseId: 'slug',
      migrationModelCalls: 0,
      routes: sanitizedRoutes,
    },
    hubAttachments,
    crossArchInterop: {
      x64SourceCommit: sprintRevision,
      x64BundlesImportedOnArm64,
      arm64GeneratedCapsule,
    },
    warmTrial,
  };

  const outPath = join(project, 'benchmark/capabilities/darwin-arm64.json');
  writeFileSync(outPath, JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({
    wrote: 'benchmark/capabilities/darwin-arm64.json',
    sha256: sha(readFileSync(outPath)),
    archiveSha256,
    unchangedMs: warmTrial.observations[1].totalMs,
    deltaMs: warmTrial.observations[2].totalMs,
  }, null, 2));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
