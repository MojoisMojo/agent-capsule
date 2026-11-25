// Invoke via scripts/sandbox-test.ts --local-network --read PI --read DSH --read CODEX --read /etc --read OUTPUT --write OUTPUT.
// The supplied, existing output directory must be empty. All host state is private to this fixture.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { discoverSessions } from '../../src/session-discovery.ts';
import { createNativeRuntime } from '../native-coding/runtime.ts';
import { provider, type Trial } from '../relay/provider.ts';
import { runCodexTurn } from './codex-host.ts';

const [output, pi, dsh, binary] = process.argv.slice(2);
assert(output && pi && dsh && binary, 'Usage: discovery-seed.ts EMPTY_OUTPUT PI_CHECKOUT DSH_CHECKOUT CODEX_BINARY');
const root = realpathSync(output);
assert.equal(readdirSync(root).length, 0, 'Use a fresh output directory');
const home = join(root, 'home'), cwd = join(root, 'project'), receipts = join(root, 'receipts');
for (const directory of [home, cwd, receipts]) mkdirSync(directory, {mode: 0o700});
execFileSync('git', ['init', '-q', cwd]);
writeFileSync(join(cwd, 'AGENTS.md'), 'Use the marked checkpoint when continuing this fixture.\n');
const fakeHome = join(root, 'seed-runner');
mkdirSync(fakeHome);
process.env.HOME = fakeHome;
delete process.env.CODEX_HOME;
const server = provider('replay', 'local-checkpoint');
const seeds = [];
try {
  for (const harness of ['pi', 'dsh', 'codex'] as const) {
    const id = randomUUID(), directory = join(receipts, harness);
    mkdirSync(directory);
    const marker = 'NATIVE-CHECKPOINT-' + harness;
    const trial: Trial = {directory, plan: [marker], requests: [], responses: [], calls: [], errors: []};
    server.trials.set(id, trial);
    const endpoint = server.url + id + '/v1';
    let session: string;
    if (harness === 'codex') {
      const result = await runCodexTurn({binary: resolve(binary), home: join(home, '.codex'),
        cwd, endpoint, prompt: 'Reply with the checkpoint marker. Do not invoke any tools.'});
      session = result.session;
    } else {
      const piAgent = join(home, '.pi', 'agent');
      const stateRoot = harness === 'pi'
        ? join(piAgent, 'sessions', '--' + cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-') + '--')
        : join(home, '.dsh', 'sessions');
      const host = await createNativeRuntime({harness, runtime: resolve(harness === 'pi' ? pi : dsh), cwd,
        stateRoot, resources: harness === 'pi' ? piAgent : join(fakeHome, 'dsh-resources'), providerURL: endpoint});
      try {
        await host.prompt('Reply with the checkpoint marker. Do not invoke any tools.');
        session = host.sessionFile;
      } finally { await host.dispose(); }
    }
    assert.equal(trial.requests.length, 1);
    assert.deepEqual(trial.errors, []);
    seeds.push({harness, session: relative(root, session), marker, requests: server.receipts(trial)});
  }
  const sessions = await discoverSessions(cwd, {env: {}, home});
  assert.deepEqual(sessions.map(row => row.harness), ['codex','dsh','pi']);
  assert(sessions[0].completedAtMs > sessions[1].completedAtMs && sessions[1].completedAtMs > sessions[2].completedAtMs);
  const summary = {version: 1, mode: 'native-runtime-loopback-replay', modelCalls: 0, loopbackRequests: server.requestCount(),
    home: 'home', workspace: 'project', seeds,
    discovery: sessions.map(({harness, id, completedAtMs}) => ({harness, id, completedAtMs}))};
  writeFileSync(join(root, 'seed.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary));
} finally { server.stop(); }
