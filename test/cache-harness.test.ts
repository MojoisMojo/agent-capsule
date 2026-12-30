// This trusted coordinator launches generated builders and harness execution in
// separate srt processes. Running it inside another macOS sandbox prevents srt
// from establishing the rebuild sandbox.
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runSandboxed } from '../src/sandbox.ts';
import { rebuildFromRecovery } from '../src/rebuild.ts';
import { Store } from '../src/store.ts';
import type { PolicyManifest } from '../src/workspace/policy.ts';

const repository = fileURLToPath(new URL('..', import.meta.url));
const runner = fileURLToPath(new URL('./runtime-runner.ts', import.meta.url));
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const runtimes = {pi: process.env.AGENT_GO_PI_RUNTIME, dsh: process.env.AGENT_GO_DSH_RUNTIME};
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive: true, force: true}); });

for (const harness of ['pi', 'dsh'] as const) {
  describe.skipIf(!runtimes[harness])(`${harness} sandbox cache recovery`, () => {
    test('32 MiB rebuild contract restores next native tool execution and essential omission fails', async () => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), `agent-go-cache-${harness}-`)));
      roots.push(root);
      const runtime = resolve(runtimes[harness]!);
      const sandboxHashes: string[] = [];
      const execute = async (argv: string[], localNetwork = false, env: Record<string, string> = {}) => {
        const result = await runSandboxed({argv, cwd: root, read: [root, repository, runtime], write: [root],
          localNetwork, env, timeoutMs: 60_000});
        sandboxHashes.push(result.backend.policySha256);
        if (result.exitCode !== 0) throw new Error(`Sandbox program exited ${result.exitCode}\n${result.stderr}\n${result.stdout}`);
        return result.stdout;
      };
      const command = async (...argv: string[]) => JSON.parse(await execute([process.execPath, '--no-env-file', cli, ...argv]));
      const run = async (action: 'seed' | 'continue', directory: string, recovery?: string) => {
        const stdout = await execute([process.execPath, '--no-env-file', '--tsconfig-override', join(runtime, 'tsconfig.json'),
          runner, runtime, harness, action, directory, ...(recovery ? [recovery] : [])], true, {AGENT_GO_CACHE_FIXTURE: '1'});
        return JSON.parse(stdout.trim().split('\n').at(-1)!);
      };
      const seed = await run('seed', join(root, 'source'));
      mkdirSync(join(seed.workspace, 'cache'));
      writeFileSync(join(seed.workspace, 'project.lock'), JSON.stringify({seed: 37, blocks: 512}));
      writeFileSync(join(seed.workspace, 'build.mjs'), [
        "import {closeSync,mkdirSync,openSync,readFileSync,writeSync} from 'node:fs';",
        "const {seed,blocks}=JSON.parse(readFileSync('project.lock','utf8'));",
        "mkdirSync('cache',{recursive:true});",
        "const fd=openSync('cache/generated.bin','w');",
        'const block=Buffer.alloc(65536,seed);',
        'for(let i=0;i<blocks;i++)writeSync(fd,block);',
        'closeSync(fd);',
      ].join('\n'));
      const build = [process.execPath, '--no-env-file', 'build.mjs'];
      const prepared = await runSandboxed({argv: build, cwd: seed.workspace, read: [seed.workspace],
        write: [join(seed.workspace, 'cache')], timeoutMs: 20_000});
      expect(prepared.exitCode,prepared.stderr).toBe(0);
      sandboxHashes.push(prepared.backend.policySha256);
      writeFileSync(join(seed.workspace, '.agentgo-policy.json'), JSON.stringify({version: 1, rules: [{
        pattern: 'cache/', action: 'rebuild', rebuild: {id: 'generated-cache', argv: build,
          locks: [{path: 'project.lock'}, {path: 'build.mjs'}], outputs: [{path: 'cache/generated.bin'}]},
      }]}));
      const store = join(root, 'store');
      const save = () => command('save', '-t', 'cache-example', '--harness', harness, '--runtime', runtime, '--session', seed.session,
        '--dir', seed.workspace, '--resources', seed.resources, '-w', 'all', '--store', store);
      const saved = await save();
      const imageStore = new Store(store);
      const image = imageStore.image(saved.image);
      const manifest = imageStore.json<PolicyManifest>(image.policy!);
      expect(manifest.rebuilds[0].outputs[0].bytes).toBe(32 * 1024 * 1024);
      const restoredDirectory = join(root, 'restored');
      const restored = await command('load', saved.image, harness, '--store', store, '--isolated-state', '--into', restoredDirectory);
      expect(existsSync(join(restored.workspace, 'cache/generated.bin'))).toBe(false);
      const rebuilt = await rebuildFromRecovery(join(restoredDirectory, 'recovery.json'), {sandbox: true, timeoutMs: 20_000});
      expect(rebuilt.status).toBe('verified');
      const continued = await run('continue', join(root, 'positive-next'), join(restoredDirectory, 'recovery.json'));
      expect(continued.toolCalls).toHaveLength(1);
      expect(continued.toolFailures).toHaveLength(0);
      expect(continued.counter).toBe('first\nsecond\ncontinued\n');

      writeFileSync(join(seed.workspace, '.agentgo-policy.json'), JSON.stringify({version: 1, rules: [{pattern: 'cache/', action: 'omit'}]}));
      const omitted = await save();
      const omittedDirectory = join(root, 'omitted');
      const negative = await command('load', omitted.image, harness, '--store', store, '--isolated-state', '--into', omittedDirectory);
      expect(existsSync(join(negative.workspace, 'cache/generated.bin'))).toBe(false);
      const failed = await run('continue', join(root, 'negative-next'), join(omittedDirectory, 'recovery.json'));
      expect(failed.toolCalls).toHaveLength(1);
      expect(failed.toolFailures).toHaveLength(1);
      expect(failed.toolFailures[0]).toContain('ENOENT');
      expect(failed.toolFailures[0]).toContain('generated.bin');
      expect(failed.counter).toBe('first\nsecond\n');
      const failedPayload = readFileSync(join(root, `negative-next/${harness}-continue-payloads.json`), 'utf8');
      expect(failedPayload).toContain('generated.bin');
      console.log(JSON.stringify({cacheHarnessGate: harness, cacheBytes: 32 * 1024 * 1024,
        omittedBeforeRebuild: true, rebuilt: rebuilt.status, nextToolCalls: continued.toolCalls.length,
        nextToolFailures: continued.toolFailures.length, negativeToolFailures: failed.toolFailures.length,
        negativeCounterUnchanged: failed.counter === 'first\nsecond\n', sandboxPolicies: sandboxHashes}));
    }, 180_000);
  });
}
