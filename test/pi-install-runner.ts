// Run through the project's approved OS sandbox with a disposable root.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import {spawnSync} from 'node:child_process';
import { Store } from '../src/store.ts';

const [runtimePath, packagePath, temporaryPath] = process.argv.slice(2);
if (!runtimePath || !packagePath || !temporaryPath) throw new Error('Expected Pi runtime, package and disposable directory arguments');
const runtime = resolve(runtimePath);
const root = resolve(temporaryPath);
process.env.AGENT_GO_HOME = join(root, 'agent-go-home');
const agentDir = join(root, 'pi-agent');
const workspace = join(root, 'original-project');
const storePath = join(root, 'images');
mkdirSync(agentDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ compaction: { enabled: false },
  retry: { enabled: false }, cacheWarming: { mode: 'off' }, enableInstallTelemetry: false }));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.AGENT_GO_STORE = storePath;
writeFileSync(join(workspace, 'AGENTS.md'), 'Keep MARKER-ORCHID in the final response.\n');
writeFileSync(join(workspace, 'notes.txt'), 'A project-specific convention saved before travel.\n');
const source = (path: string): Promise<any> => import(pathToFileURL(join(runtime, path)).href);
const { DefaultPackageManager } = await source('packages/coding-agent/src/core/package-manager.ts');
const { SettingsManager } = await source('packages/coding-agent/src/core/settings-manager.ts');
const { SessionManager } = await source('packages/coding-agent/src/core/session-manager.ts');
const { ModelRuntime } = await source('packages/coding-agent/src/core/model-runtime.ts');
const { AuthStorage } = await source('packages/coding-agent/src/core/auth-storage.ts');
const { createAgentSessionServices, createAgentSessionFromServices } = await source('packages/coding-agent/src/core/agent-session-services.ts');
const { AgentSessionRuntime } = await source('packages/coding-agent/src/core/agent-session-runtime.ts');
const { streamSimple } = await source('packages/ai/src/api/openai-completions.ts');

// Boot the in-chat suite from the package registered by the published CLI.
const promptInstalled=process.argv[5]==='chat-pull';
if(promptInstalled){
  const install=spawnSync(process.execPath,[join(packagePath,'lib/cli.js'),'setup','--pi','--json'],{
    cwd:workspace,env:{...process.env,PATH:join(root,'empty-PATH')},encoding:'utf8',
  });
  assert.equal(install.status,0,install.stderr);
  assert.deepEqual(JSON.parse(install.stdout).pi,{status:'installed',restartRequired:true});
}
const settings = SettingsManager.create(workspace, agentDir);
settings.setCompactionEnabled(false);
settings.setEnableInstallTelemetry(false);
// Exercise the package manager's persisted installation path used by `pi install`.
const packages = new DefaultPackageManager({ cwd: workspace, agentDir, settingsManager: settings });
if(!promptInstalled)await packages.installAndPersist(resolve(packagePath));
await settings.flush();
const installed = JSON.parse(readFileSync(join(agentDir, 'settings.json'), 'utf8'));
assert(installed.packages.some((entry: string | { source: string }) =>
  resolve(agentDir, typeof entry === 'string' ? entry : entry.source) === resolve(packagePath)));

// Pi also discovers the package's skills/ directory when users filter extensions.
// The extension provides its own model instructions in both installation modes.
for (const entry of [resolve(packagePath), { source: resolve(packagePath), extensions: ['lib/pi.js'] }]) {
  const settingsManager = SettingsManager.inMemory({ packages: [entry] });
  const resources = await new DefaultPackageManager({ cwd: workspace, agentDir, settingsManager }).resolve();
  assert.equal(resources.extensions.length, 1);
  assert.equal(resources.extensions[0].path, resolve(packagePath, 'lib/pi.js'));
  assert.equal(resources.extensions[0].enabled, true);
  assert.deepEqual(resources.skills, []);
}

const payloads: any[] = [];
let responseIndex = 0;
let plan: Array<'text' | 'write'> = ['text'];
const server = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  payloads.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  const planned = plan[responseIndex++];
  if (!planned) {
    response.writeHead(500);
    response.end('Unexpected inference request');
    return;
  }
  const tool = planned === 'write';
  const delta = tool
    ? { role: 'assistant', tool_calls: [{ index: 0, id: 'write-after-resume', type: 'function', function: {
      name: 'write', arguments: JSON.stringify({ path: 'continued.txt', content: 'MARKER-ORCHID continued in the active workspace\n' }),
    } }] }
    : { role: 'assistant', content: 'MARKER-ORCHID ready.' };
  const base = { id: 'fixture-response', object: 'chat.completion.chunk', created: 1, model: 'native-install-fixture' };
  const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  response.end(chunk({ ...base, choices: [{ index: 0, delta, finish_reason: null }] })
    + chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] })
    + 'data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert(address && typeof address !== 'string');
const baseUrl = `http://127.0.0.1:${address.port}`;
const model = { id: 'native-install-fixture', name: 'Native install fixture', api: 'openai-completions', provider: 'fixture',
  baseUrl, reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 128000, maxTokens: 2048 };
const modelRuntime = await ModelRuntime.create({
  credentials: AuthStorage.inMemory({ fixture: { type: 'api_key', key: 'fixture-key' } }), modelsPath: null, allowModelNetwork: false,
});
modelRuntime.registerProvider('fixture', { api: 'openai-completions', baseUrl, apiKey: 'fixture-key', models: [model] });
const notifications: Array<{ message: string; type: string }> = [];
let host: any;

async function createRuntime(options: any) {
  const services = await createAgentSessionServices({
    cwd: options.cwd, agentDir, modelRuntime,
    resourceLoaderOptions: { noSkills: true, noPromptTemplates: true, noThemes: true },
  });
  const result = await createAgentSessionFromServices({ services, sessionManager: options.sessionManager,
    sessionStartEvent: options.sessionStartEvent, model, tools: ['write'] });
  assert.deepEqual(result.extensionsResult.errors, []);
  result.session.agent.streamFunction = (selected: any, context: any, options: any) =>
    streamSimple(selected, context, { ...options, apiKey: 'fixture-key', maxRetries: 0 });
  return { ...result, services, diagnostics: services.diagnostics };
}

async function bind(session: any) {
  const ui = session.extensionRunner.createCommandContext().ui;
  await session.bindExtensions({
    uiContext: { ...ui, notify: (message: string, type = 'info') => notifications.push({ message, type }) },
    mode: 'tui',
    commandContextActions: {
      waitForIdle: () => host.session.waitForIdle(),
      switchSession: (path: string, options: any) => host.switchSession(path, options),
      newSession: () => { throw new Error('Unexpected newSession'); },
      fork: () => { throw new Error('Unexpected host fork'); },
      navigateTree: () => { throw new Error('Unexpected navigateTree'); },
      reload: () => { throw new Error('Unexpected reload'); },
    },
    onError: (error: any) => { throw new Error(JSON.stringify(error)); },
  });
}

async function command(text: string) {
  const previous = notifications.length;
  const requests = payloads.length;
  await host.session.prompt(`/cap ${text}`);
  assert.equal(payloads.length, requests, 'Agent Capsule commands must issue zero model requests');
  assert.equal(notifications.slice(previous).some(item => item.type === 'error'), false,
    JSON.stringify(notifications.slice(previous)));
}

function normalized(payload: unknown, cwd: string) {
  return JSON.parse(JSON.stringify(payload).split(cwd).join('$WORKSPACE'));
}

async function runInstalledCases() {
  const initial = await createRuntime({ cwd: workspace, sessionManager: SessionManager.create(workspace, join(root, 'sessions')) });
  host = new AgentSessionRuntime(initial.session, initial.services, createRuntime);
  host.setRebindSession(bind);
  await bind(host.session);
  const commands=host.session.extensionRunner.getRegisteredCommands().map((command: any) => command.name);
  assert(commands.includes('cap') && commands.includes('capsule'));
  assert(!commands.includes('go'));
  if (process.argv[5] === 'chat-pull') {
    const { chatPiCases } = await import('./chat-pi-cases.ts');
    await chatPiCases(root, host, notifications, payloads, items => {
      plan = items;
      responseIndex = 0;
    });
    return;
  }
  await command('help');
  await command('status');
  await command('plan');
  assert(notifications.at(-1)!.message.includes('file preflight'));
  await command('plan --estimate-cas');
  assert(notifications.at(-1)!.message.includes('sanitized-cdc-scan'));
  assert.equal(existsSync(storePath),false);
  await host.session.prompt('Prepare this project for continuation.');
  host.session.sessionManager.appendCustomEntry('fixture/opaque-memory', { marker: 'opaque-native-state' });
  const originalId = host.session.sessionManager.getSessionId();
  const originalEntries = host.session.sessionManager.getEntries().length;
  await command('save -t travel');
  const store = new Store(storePath);
  const image = store.resolve('travel');
  assert.equal(store.image(image).harness, 'pi');
  assert.equal(store.image(image).leafId, host.session.sessionManager.getLeafId());

  // Compare the next actual HTTP request before and after native restoration.
  plan = ['write', 'text']; responseIndex = 0;
  const originalRequest = payloads.length;
  await host.session.prompt('Continue the project.');
  assert.equal(readFileSync(join(workspace, 'continued.txt'), 'utf8').includes('MARKER-ORCHID'), true);
  const restoredRoot = join(root, 'restored project');
  await command(`load travel "${restoredRoot}"`);
  const restoredWorkspace = join(restoredRoot, 'workspace');
  assert.equal(host.cwd, restoredWorkspace);
  assert.equal(host.session.sessionManager.getCwd(), restoredWorkspace);
  assert.equal(host.session.sessionManager.getSessionId(), originalId);
  assert.equal(readFileSync(join(restoredWorkspace, 'notes.txt'), 'utf8').includes('before travel'), true);
  assert(host.session.sessionManager.getEntries().length >= originalEntries);
  plan = ['write', 'text']; responseIndex = 0;
  const restoredRequest = payloads.length;
  await host.session.prompt('Continue the project.');
  assert.equal(readFileSync(join(restoredWorkspace, 'continued.txt'), 'utf8').includes('MARKER-ORCHID'), true);
  assert.deepEqual(normalized(payloads[restoredRequest], restoredWorkspace), normalized(payloads[originalRequest], workspace));
  const forkRoot = join(root, 'forked');
  await command(`fork experiment "${forkRoot}"`);
  assert.equal(host.cwd, join(forkRoot, 'workspace'));
  assert.notEqual(host.session.sessionManager.getSessionId(), originalId);
  await command('save');
  assert(store.readRef(host.session.sessionManager.getSessionId()));
  await command(`sync experiment "${join(root, 'remote-store')}"`);
  await command(`sync experiment "${join(root, 'remote-store')}"`);
  assert(notifications.at(-1)!.message.includes('0 objects, 0 bytes'));
  await command(`migrate experiment "${join(root, 'remote-store')}" "${join(root, 'migrated')}"`);
  await command(`migrate experiment "${join(root, 'remote-store')}" "${join(root, 'migrated-dsh')}" --target dsh`);
  assert.equal(JSON.parse(readFileSync(join(root, 'migrated-dsh', 'recovery.json'), 'utf8')).harness, 'dsh');
  await command('migrate --target codex');
  const resume = notifications.at(-1)!.message;
  assert.match(resume,/CODEX_HOME=.* codex resume [\da-f-]{36}/);
  const restoredFolders = readdirSync(join(root,'agent-go-home','restores'));
  assert.equal(restoredFolders.length,1);
  const codex = JSON.parse(readFileSync(join(root,'agent-go-home','restores',restoredFolders[0],'recovery.json'),'utf8'));
  assert.equal(codex.harness,'codex');
  assert(existsSync(codex.session));
  assert(resume.includes(codex.sessionId));
  await command('migrate --target claude');
  const claudeCommand=notifications.at(-1)!.message;
  assert.match(claudeCommand,/CLAUDE_CONFIG_DIR=.* claude --resume [\da-f-]{36}/);
  const newFolders=readdirSync(join(root,'agent-go-home','restores')).filter(name=>!restoredFolders.includes(name));
  assert.equal(newFolders.length,1);
  const claudeRecovery=JSON.parse(readFileSync(join(root,'agent-go-home','restores',newFolders[0],'recovery.json'),'utf8'));
  assert.equal(claudeRecovery.harness,'claude');
  assert(existsSync(claudeRecovery.session));
  assert(claudeCommand.includes(claudeRecovery.sessionId));

  const pendingDestination = join(root, 'pending-load');
  const currentSession = host.session.sessionManager.getSessionId();
  const pendingRequests = payloads.length;
  await host.session.followUp('Keep this queued message in the current session.');
  assert.equal(host.session.pendingMessageCount, 1);
  await host.session.prompt(`/cap load travel "${pendingDestination}"`);
  assert.equal(notifications.at(-1)!.type, 'error');
  assert.equal(host.session.sessionManager.getSessionId(), currentSession);
  assert.equal(host.session.pendingMessageCount, 1);
  assert.equal(existsSync(pendingDestination), false);
  assert.equal(payloads.length, pendingRequests);
  host.session.clearQueue();
  const failedRequests = payloads.length;
  await host.session.prompt('/cap load missing "unused"');
  assert.equal(notifications.at(-1)!.type, 'error');
  assert.equal(payloads.length, failedRequests);
  const forkImage = store.resolve('experiment');
  await host.session.prompt(`/cap fork experiment "${join(root, 'duplicate-fork')}"`);
  assert.equal(notifications.at(-1)!.type, 'error');
  assert.equal(store.resolve('experiment'), forkImage);
  await host.session.prompt('/cap save "unfinished');
  assert.equal(notifications.at(-1)!.type, 'error');
  assert.equal(payloads.length, failedRequests);
  const report = { harness: 'pi', package: resolve(packagePath), installed: true, nativeCommand: '/cap',
    hostRuntime: process.versions.bun ? { name: 'Bun', version: process.versions.bun }
      : { name: 'Node.js', version: process.versions.node },
    nextPayloadEquivalent: true, cwdRebound: true, forkIdentityDistinct: true, secondSyncBytes: 0,
    pendingLoadRejected: true, dshTargetPrepared: true,
    commandInferenceRequests: 0, scriptedInferenceRequests: payloads.length, notifications };
  writeFileSync(join(root, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}

try {
  await runInstalledCases();
} finally {
  host?.session.dispose();
  server.closeAllConnections();
  server.close();
}
