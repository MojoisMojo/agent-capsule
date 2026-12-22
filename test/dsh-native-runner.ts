// Run inside the project SRT runner with the pinned DSH tsconfig override.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [runtimeArgument, rootArgument, tarballArgument, pnpm] = process.argv.slice(2);
if (!runtimeArgument || !rootArgument || !tarballArgument || !pnpm) throw new Error('Expected DSH checkout, test directory, package directory or tarball and pnpm path');
const runtime = resolve(runtimeArgument);
const root = resolve(rootArgument);
process.env.AGENT_GO_HOME = join(root, 'agent-go-home');
const tarball = resolve(tarballArgument);
const source = (file: string) => import(pathToFileURL(join(runtime, file)).href);
mkdirSync(root, { recursive: true });

const boot = await source('packages/boot/app-boot/src/index.ts');
const operations = await source('packages/boot/plugin-manager/src/operations.ts');
const { MockAdapter, textResponse, toolCallResponse } = await source('packages/core/agent-loop/tests/mock-adapter.ts');
const llm = await source('packages/llm/llm/src/index.ts');
const sessions = await source('packages/core/session/src/index.ts');
const { default: SystemPrompt } = await source('packages/core/system-prompt/src/index.ts');
const { default: Tools } = await source('packages/core/tools/src/index.ts');
const executor = await source('packages/core/tool-executor-native/src/index.ts');
const { default: Agents } = await source('packages/core/agent/src/index.ts');
const { default: Loop } = await source('packages/core/agent-loop/src/index.ts');
const { default: Projection } = await source('packages/session/session-projection/src/index.ts');
const persistence = await source('packages/session/session-persistence-jsonl/src/index.ts');
const { default: Commands } = await source('packages/interaction/commands/src/index.ts');
const { defineContentToolFixture } = await source('packages/test-support/tool-testkit/src/index.ts');
const home = join(root, 'home');
const profileDir = join(home, 'profiles', 'agent-go-test');
const installAnchor = join(runtime, 'apps/cli/package.json');
mkdirSync(home, { recursive: true });
boot.initProfile(profileDir, []);
writeFileSync(join(profileDir, 'cordis.yml'), '[]\n');
const installOutput: string[] = [];
const packageTemp = join(root, 'package-temp');
mkdirSync(packageTemp, { recursive: true });
const onlineInstall = process.env.AGENT_GO_INSTALL_OFFLINE === '0';
const installEnvironment: Record<string, string> = {TMPDIR: packageTemp, TMP: packageTemp, TEMP: packageTemp};
if (onlineInstall) {
  // pnpm's fetch client needs its own proxy option when the upstream service
  // starts children with an explicitly composed environment.
  const loopbackProxy = (value: string | undefined) => {
    if (!value) return undefined;
    const url = new URL(value);
    if (url.hostname === 'localhost') url.hostname = '127.0.0.1';
    return url.toString();
  };
  // Node's hostname resolver is unavailable under the restricted macOS test
  // profile. The sandbox proxy is reachable through its numeric loopback IP.
  const proxy = loopbackProxy(process.env.HTTPS_PROXY ?? process.env.https_proxy);
  if (proxy) Object.assign(installEnvironment, {npm_config_https_proxy: proxy, HTTPS_PROXY: proxy, https_proxy: proxy});
  const httpProxy = loopbackProxy(process.env.HTTP_PROXY ?? process.env.http_proxy);
  if (httpProxy) Object.assign(installEnvironment, {npm_config_proxy: httpProxy, HTTP_PROXY: httpProxy, http_proxy: httpProxy});
  writeFileSync(join(root, 'install-routing.json'), JSON.stringify({httpsProxyPresent: !!proxy, httpProxyPresent: !!httpProxy,
    nodeUseEnvProxy: process.env.NODE_USE_ENV_PROXY === '1', numericLoopbackProxy: true}));
}
const installed = await operations.runPluginCommand({ profile: 'agent-go-test', dir: profileDir, installAnchor, cwd: root, home },
  ['add', tarball, ...(onlineInstall ? ['--fetch-retries', '0'] : ['--offline']), '--ignore-scripts', '--store-dir', join(root, 'pnpm-store')],
  { execution: 'service', command: pnpm, env: installEnvironment, outputBytes: 65536, lockWaitMs: 5000, lookupTimeoutMs: 5000,
    onOutput: (text: string) => installOutput.push(text) });
writeFileSync(join(root, 'install.json'), JSON.stringify({ installed, output: installOutput }, null, 2));
assert.equal(installed.exitCode, 0, JSON.stringify(installed));
const manifest = boot.readProfileManifest('agent-go-test', profileDir);
assert(manifest.dependencies['agent-capsule']);
assert(manifest.dsh.profile.bundles.includes('agent-capsule'));
assert(existsSync(join(profileDir, 'node_modules/agent-capsule/lib/dsh.js')));
const loaded = boot.loadProfileDirectory('agent-go-test', profileDir, installAnchor);
const profile = { name: 'agent-go-test', dir: profileDir, patchPath: join(profileDir, 'cordis.patch.yml'),
  installAnchor, cwd: root, home, startedBundles: loaded.layers.map((layer: any) => layer.packageName), overlays: [], telemetryDisabledEnv: '1' };
const resolution = await boot.createRuntimeResolution({ installAnchor, profile: loaded, home });
const adapter = new MockAdapter([
  toolCallResponse('seed-tool', 'project_io', { text: 'prepared\n' }), textResponse('Ready ORCHID.'),
  toolCallResponse('continue-source', 'project_io', { text: 'continued\n' }), textResponse('Continued ORCHID.'),
  toolCallResponse('continue-restored', 'project_io', { text: 'continued\n' }), textResponse('Continued ORCHID.'),
]);
const ctx = await boot.boot('agent-go-test', join(profileDir, 'cordis.yml'), boot.readProfilePatches('agent-go-test', profile), async (host: any) => {
  host.provide('profileContext', profile);
  await host.plugin(boot.PluginPackages, { resolution });
  await host.plugin(llm.default);
  await host.plugin(sessions.default);
  await host.plugin(Projection);
  await host.plugin(SystemPrompt, { personaPrefix: 'Use ORCHID in reports. Continue the local workspace task.' });
  await host.plugin(Tools);
  await host.plugin(executor);
  await host.plugin(Agents);
  await host.plugin(persistence, { root: join(root, 'native-state'), compression: 'none' });
  await host.plugin(Loop, { agents: [] });
  await host.plugin(Commands);
  host.llm.registerAdapter(['mock'], adapter);
  host.tools.register(defineContentToolFixture({ name: 'project_io', description: 'Append to counter.txt in this session workspace',
    parameters: { text: { type: 'string', required: true } },
    async execute(args: { text: string }, invocation: any) {
      const file = join(invocation.agent.session.header.cwd, 'counter.txt');
      const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
      writeFileSync(file, old + args.text);
      return [{ type: 'text', text: old + args.text }];
    } }));
});
try {
  const cwd = join(root, 'source');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'AGENTS.md'), 'Use ORCHID in reports.\n');
  const original = await ctx.agents.create({ sessionId: 'native-install-source', meta: { cwd }, agentOptions: { provider: 'mock', model: 'fixture-model' } });
  const agent = original.agent;
  assert(ctx.commands.list(agent).some((command: any) => command.name === 'capsule'));
  assert(ctx.commands.list(agent).some((command: any) => command.name === 'cap'));
  assert(!ctx.commands.list(agent).some((command: any) => command.name === 'go'));
  async function prompt(target: any, text: string) {
    target.followup(llm.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }));
    await target.whenIdle();
    const handle = await ctx.sessionPersistence.open(target.id, 'read');
    try {
      const { events } = await handle.read();
      assert(!events.some((event: any) => event.type === 'turn/end' && event.data.reason.kind === 'error'));
    } finally { await handle.close(); }
  }
  const commands: unknown[] = [];
  const store = join(root, 'images');
  async function command(line: string, kind = 'success') {
    const requests = adapter.requests.length;
    const result = await ctx.commands.execute(agent, `${line} --store ${JSON.stringify(store)}`, [], new AbortController().signal);
    assert.equal(result?.result.kind, kind, JSON.stringify(result));
    assert.equal(adapter.requests.length, requests, 'native command called the model');
    commands.push({ line, result });
    return result.result;
  }
  await prompt(agent, 'Prepare the task.');
  await command('/cap help');
  await command('/cap status');
  const preflight = await command('/cap plan');
  assert(preflight.text.includes('file preflight'));
  const deepPreflight = await command('/cap plan --estimate-cas');
  assert(deepPreflight.text.includes('sanitized-cdc-scan'));
  assert.equal(existsSync(store),false);
  await command('/cap save -t warm');
  const destination = join(root, 'restored');
  await command(`/cap load warm ${JSON.stringify(destination)}`);
  const receipt = JSON.parse(readFileSync(join(destination, 'agent-go-session.json'), 'utf8'));
  const restored = ctx.agents.get(receipt.sessionId);
  assert(restored && restored.id !== agent.id);
  assert.equal(restored.session.header.cwd, join(destination, 'workspace'));
  assert.equal(readFileSync(join(destination, 'workspace/counter.txt'), 'utf8'), 'prepared\n');
  const savedRequests = adapter.requests.length;
  const failed = await command(`/cap load warm ${JSON.stringify(destination)}`, 'error');
  assert(failed.text.includes('Destination already exists'));
  assert.equal(adapter.requests.length, savedRequests);
  await command(`/cap fork child ${JSON.stringify(join(root, 'forked'))}`);
  await command(`/cap sync warm ${JSON.stringify(join(root, 'target-store'))}`);
  await command(`/cap sync warm ${JSON.stringify(join(root, 'target-store'))}`);
  await command(`/cap migrate warm ${JSON.stringify(join(root, 'target-store'))} ${JSON.stringify(join(root, 'migrated'))}`);
  const shortcut = await command('/cap migrate --target codex');
  assert.match(shortcut.text,/CODEX_HOME=.* codex resume [\da-f-]{36}/);
  const restoredFolders = readdirSync(join(root,'agent-go-home','restores'));
  assert.equal(restoredFolders.length,1);
  const codex = JSON.parse(readFileSync(join(root,'agent-go-home','restores',restoredFolders[0],'recovery.json'),'utf8'));
  assert.equal(codex.harness,'codex');
  assert(existsSync(codex.session));
  assert(shortcut.text.includes(codex.sessionId));
  const claudeCommand=(await command('/cap migrate --target claude')).text;
  assert.match(claudeCommand,/CLAUDE_CONFIG_DIR=.* claude --resume [\da-f-]{36}/);
  const newFolders=readdirSync(join(root,'agent-go-home','restores')).filter(name=>!restoredFolders.includes(name));
  assert.equal(newFolders.length,1);
  const claudeRecovery=JSON.parse(readFileSync(join(root,'agent-go-home','restores',newFolders[0],'recovery.json'),'utf8'));
  assert.equal(claudeRecovery.harness,'claude');
  assert(existsSync(claudeRecovery.session));
  assert(claudeCommand.includes(claudeRecovery.sessionId));

  agent.inbox.append('next-turn', llm.createUserMessage({ content: [{ type: 'text', text: 'Pending' }], source: { kind: 'user' } }));
  await command('/cap save -t blocked', 'error');
  agent.inbox.clear();
  const sourceRequest = adapter.requests.length;
  await prompt(agent, 'Continue the task.');
  const restoredRequest = adapter.requests.length;
  await prompt(restored, 'Continue the task.');
  const messageView = (request: any) => request.messages.map((message: any) => ({ role: message.role, content: message.content }));
  assert.deepEqual(messageView(adapter.requests[restoredRequest]), messageView(adapter.requests[sourceRequest]));
  assert.equal(adapter.requests[restoredRequest].system, adapter.requests[sourceRequest].system);
  assert.deepEqual(adapter.requests[restoredRequest].tools, adapter.requests[sourceRequest].tools);
  assert.equal(readFileSync(join(cwd, 'counter.txt'), 'utf8'), 'prepared\ncontinued\n');
  assert.equal(readFileSync(join(destination, 'workspace/counter.txt'), 'utf8'), 'prepared\ncontinued\n');
  await ctx.sessions.flush(restored.session);
  assert(await ctx.sessionPersistence.stat(restored.id));
  writeFileSync(join(root, 'result.json'), `${JSON.stringify({ installation: `DSH runPluginCommand + pnpm add ${statSync(tarball).isDirectory() ? 'local package directory' : 'release tarball'}`,
    activation: 'profile bundle patch + Cordis Loader', commands, zeroModelCallsDuringCommands: true,
    nextRequestSystemMessagesAndToolsEqual: true, restoredToolWritesTargetWorkspace: true, sourceCwd: cwd,
    restoredCwd: restored.session.header.cwd, adapterRequestCount: adapter.requests.length }, null, 2)}\n`);
  console.log(JSON.stringify({ passed: true, evidence: join(root, 'result.json') }));
} finally { await ctx.fiber.dispose(); }
