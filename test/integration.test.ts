import { afterEach, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store, captureSession } from '../src/index.ts';

const cliPath = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const runnerPath = fileURLToPath(new URL('./runtime-runner.ts', import.meta.url));
const runtimes = { pi: process.env.AGENT_GO_PI_RUNTIME ?? process.env.AGENTI_PI_RUNTIME, dsh: process.env.AGENT_GO_DSH_RUNTIME ?? process.env.AGENTI_DSH_RUNTIME };
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function temporary() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? process.env.AGENTI_TEST_TMP ?? tmpdir(), 'agent-go-integration-'));
  roots.push(root);
  return root;
}
function cli(...args: string[]) {
  return JSON.parse(execFileSync(process.execPath, [cliPath, ...args], { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }));
}
function run(harness: 'pi' | 'dsh', action: string, root: string, recovery?: string, environment: Record<string, string> = {}) {
  const runtime = resolve(runtimes[harness]!);
  const output = execFileSync(process.execPath, ['--tsconfig-override', join(runtime, 'tsconfig.json'), runnerPath, runtime, harness, action, root, ...recovery ? [recovery] : []], {
    encoding: 'utf8', timeout: 60_000, maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, ...environment },
  });
  return JSON.parse(output.trim().split('\n').at(-1)!);
}
function normalizePayloads(path: string, workspace: string, resources: string) {
  const raw = readFileSync(path, 'utf8').split(workspace).join('$WORKSPACE').split(resources).join('$RESOURCES');
  return JSON.parse(raw);
}

for (const harness of ['pi', 'dsh'] as const) {
  describe.skipIf(!runtimes[harness])(`${harness} real runtime`, () => {
    test.each([false, true])('CLI homogeneous restore preserves next HTTP payload and executable file tool, compaction=%s', compact => {
      const root = temporary();
      const seed = run(harness, 'seed', join(root, 'source'), undefined, { AGENTI_FIXTURE_COMPACT: compact ? '1' : '' });
      const store = join(root, 'images');
      const saveArgs = ['--harness', harness, '--session', seed.session, '--dir', seed.workspace,
        '--resources', seed.resources, '-w', 'all', '--store', store];
      const saved = cli('save', '-t', 'baseline', ...saveArgs);
      // Both capture implementations must produce the identical whole image. Continue
      // from the checkout-free capture through the real host transport below.
      const diagnostic = cli('save', '-t', 'diagnostic', ...saveArgs, '--runtime', runtimes[harness]!);
      expect(saved.image).toBe(diagnostic.image);
      if (harness === 'dsh') {
        const bytes = readFileSync(seed.session);
        const boundary = bytes.indexOf(10) + 1;
        const compressed = join(root, 'compressed.jsonl.zstd');
        writeFileSync(compressed, Buffer.concat([Buffer.from(Bun.zstdCompressSync(bytes.subarray(0, boundary))), Buffer.from(Bun.zstdCompressSync(bytes.subarray(boundary)))]));
        const compressedSave = cli('save', '-t', 'compressed', '--harness', harness, '--session', compressed,
          '--dir', seed.workspace, '--resources', seed.resources, '-w', 'all', '--store', store);
        expect(compressedSave.image).toBe(saved.image);
      }
      const restored = cli('load', saved.image, harness, '--store', store, '--isolated-state', '--into', join(root, 'restored'));
      const sourceRecovery = join(root, 'source-recovery.json');
      writeFileSync(sourceRecovery, JSON.stringify(seed));
      const original = run(harness, 'continue', join(root, 'original-next'), sourceRecovery);
      const continued = run(harness, 'continue', join(root, 'restored-next'), join(root, 'restored/recovery.json'));
      expect(original.payloads).toBe(2);
      expect(continued.counter).toBe('first\nsecond\ncontinued\n');
      expect(normalizePayloads(join(root, `original-next/${harness}-continue-payloads.json`), seed.workspace, seed.resources))
        .toEqual(normalizePayloads(join(root, `restored-next/${harness}-continue-payloads.json`), restored.workspace, restored.resources));
      const branch = cli('fork', saved.image, '--store', store, '--ref', 'branch');
      const forked = cli('load', branch.image, harness, '--store', store, '--isolated-state', '--into', join(root, 'forked'));
      expect(forked.sessionId).not.toBe(seed.sessionId);
      expect(readFileSync(join(forked.workspace, 'counter.txt'), 'utf8')).toBe('first\nsecond\n');
      const branchResult = run(harness, 'continue', join(root, 'branch-next'), join(root, 'forked/recovery.json'));
      expect(branchResult.counter).toBe(continued.counter);
      expect(readFileSync(join(seed.workspace, 'counter.txt'), 'utf8')).toBe(original.counter);
      const remote = join(root, 'remote');
      const transfer = cli('sync', saved.image, '--store', store, '--to', remote, '--ref', 'latest');
      expect(transfer.transferredBytes).toBeGreaterThan(0);
      expect(cli('sync', saved.image, '--store', store, '--to', remote).transferredBytes).toBe(0);
    }, 60_000);
  });
}

describe.skipIf(!runtimes.pi)('Pi branches and continuous sync', () => {
  test('selected historical leaf retains the full tree and restores its effective view', () => {
    const root = temporary();
    const seed = run('pi', 'seed', join(root, 'source'));
    const rows = readFileSync(seed.session, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    const leaf = rows.find(row => row.type === 'message' && row.message.role === 'assistant' && row.message.stopReason === 'stop').id;
    const store = join(root, 'images');
    const saved = cli('save', '-t', 'selected-leaf', '--harness', 'pi', '--runtime', runtimes.pi!, '--session', seed.session, '--leaf', leaf,
      '--dir', seed.workspace, '--resources', seed.resources, '--store', store);
    const restored = cli('load', saved.image, 'pi', '--store', store, '--isolated-state', '--into', join(root, 'target'));
    const selected = captureSession('pi', runtimes.pi!, seed.session, leaf);
    const recovered = captureSession('pi', runtimes.pi!, restored.session);
    const normalized = JSON.stringify(recovered.context).split(restored.workspace).join(seed.workspace).split(restored.resources).join(seed.resources);
    expect(JSON.parse(normalized)).toEqual(selected.context);
    expect(readFileSync(restored.session, 'utf8').trim().split('\n').length).toBe(rows.length + 1);
  }, 60_000);

  test('migrate and watched sync publish only new snapshots as the real session advances', async () => {
    const root = temporary();
    const seed = run('pi', 'seed', join(root, 'source'));
    const store = join(root, 'images');
    const remote = join(root, 'remote');
    const args = ['--harness', 'pi', '--runtime', runtimes.pi!, '--session', seed.session,
      '--dir', seed.workspace, '--resources', seed.resources, '--store', store, '--to', remote];
    const migration = cli('migrate', ...args, '--into', join(root, 'migrated'));
    expect(readFileSync(join(migration.restored.workspace, 'counter.txt'), 'utf8')).toBe('first\nsecond\n');
    const capture=()=>cli('save',...args.slice(0,-2),'-w','all','-t','live');
    const initial=capture();
    const child = Bun.spawn([process.execPath, cliPath, 'sync', 'live', '--store', store, '--to', remote, '--ref', 'live', '--watch', '--interval', '100'], { stdout: 'pipe', stderr: 'pipe' });
    const target = new Store(remote);
    const waitFor = async (condition: () => boolean) => {
      const until = Date.now() + 10000;
      while (!condition()) {
        if (Date.now() > until) throw new Error('Watch synchronization timed out');
        await new Promise(resolve => setTimeout(resolve, 25));
      }
    };
    try {
      await waitFor(() => target.readRef('live') !== null);
      const first = target.resolve('live');
      expect(first).toBe(initial.image);
      const recovery = join(root, 'source-recovery.json');
      writeFileSync(recovery, JSON.stringify(seed));
      run('pi', 'continue', join(root, 'source-next'), recovery);
      expect(target.resolve('live')).toBe(first);
      const saved=capture();
      await waitFor(() => target.resolve('live') !== first);
      const latest = target.resolve('live');
      expect(latest).toBe(saved.image);
      const restored = cli('load', latest, 'pi', '--store', remote, '--isolated-state', '--into', join(root, 'latest'));
      expect(readFileSync(join(restored.workspace, 'counter.txt'), 'utf8')).toBe('first\nsecond\ncontinued\n');
    } finally {
      child.kill('SIGTERM');
      await child.exited;
    }
  }, 60_000);
});

describe.skipIf(!runtimes.pi || !runtimes.dsh)('cross-harness deterministic imports', () => {
  test.each([['pi', 'dsh'], ['dsh', 'pi']] as const)('%s -> %s resumes through target loop and HTTP provider', (from, to) => {
    const root = temporary();
    const seed = run(from, 'seed', join(root, 'source'));
    const store = join(root, 'images');
    const saved = cli('save', '-t', 'handoff', '--harness', from, '--runtime', runtimes[from]!, '--session', seed.session,
      '--dir', seed.workspace, '--resources', seed.resources, '-w', 'all', '--store', store);
    const restored = cli('load', saved.image, '--store', store, '--isolated-state', '--into', join(root, 'target'), '--target', to);
    expect(restored.changes.length).toBeGreaterThan(0);
    const continued = run(to, 'continue', join(root, 'target-next'), join(root, 'target/recovery.json'));
    expect(continued.counter).toBe('first\nsecond\ncontinued\n');
    const payloads = readFileSync(join(root, `target-next/${to}-continue-payloads.json`), 'utf8');
    expect(payloads).toContain('MARKER-ORCHID');
    expect(payloads).toContain('project_io');
  }, 60_000);
});
