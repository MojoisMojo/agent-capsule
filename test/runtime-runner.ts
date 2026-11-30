// Invoked by integration.test.ts with the selected upstream tsconfig.
import { closeSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createBenchmarkScenario, type BenchmarkJob } from '../benchmark/runtime-scenario.ts';

const [runtime, harness, action, directory, recoveryFile] = process.argv.slice(2);
process.env.NO_PROXY = 'localhost,127.0.0.1';
process.env.no_proxy = 'localhost,127.0.0.1';
const source = (path: string) => import(pathToFileURL(join(runtime, path)).href);
const root = resolve(directory);
mkdirSync(root, { recursive: true });
const recovery = recoveryFile ? JSON.parse(readFileSync(recoveryFile, 'utf8')) : undefined;
const cwd = recovery?.workspace ?? join(root, 'workspace');
const resources = recovery?.resources ?? join(root, 'resources');
mkdirSync(cwd, { recursive: true });
mkdirSync(resources, { recursive: true });
const benchmarkJob = process.env.AGENT_GO_BENCHMARK_JOB
  ? JSON.parse(readFileSync(process.env.AGENT_GO_BENCHMARK_JOB, 'utf8')) as BenchmarkJob : undefined;
const scenario = benchmarkJob ? createBenchmarkScenario(benchmarkJob, cwd, action) : undefined;
const requestLimit = Number(process.env.CAPSULE_REQUEST_LIMIT ?? process.env.AGENT_GO_REQUEST_LIMIT ?? (scenario ? 128 : 24));
if (!Number.isInteger(requestLimit) || requestLimit < 1) throw new Error('CAPSULE_REQUEST_LIMIT must be a positive integer');
if (action === 'seed') {
  writeFileSync(join(cwd, 'AGENTS.md'), scenario ? 'Investigate the original question from synthetic local records. Preserve investigation notes across devices.\n' : 'Use MARKER-ORCHID in completion reports.\n');
  writeFileSync(join(resources, 'memory.txt'), 'The experiment uses UTF-8 and two-space indentation.\n');
  writeFileSync(join(resources, 'SKILL.md'), scenario ? '---\nname: fixture-skill\ndescription: Join synthetic filesystem records\n---\nUse project_io to inspect records, compute joins and write answer.txt.\n' : '---\nname: fixture-skill\ndescription: Check the local counter file\n---\nRead and update counter.txt.\n');
}
const payloads: unknown[] = [];
let responseIndex = 0;
const liveModel = process.env.AGENTI_LIVE_MODEL;
const modelId = liveModel ?? 'fixture-model';
const plan = scenario ? (action === 'seed' ? scenario.seedPlan : scenario.continuePlan) : action === 'seed' ? [
  { op: 'write', text: 'first\n' }, 'Saved MARKER-ORCHID.',
  { op: 'append', text: 'second\n' }, 'Updated MARKER-ORCHID.',
] : [{ op: 'append', text: 'continued\n' }, 'Continued MARKER-ORCHID.'];
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(request) {
  const body = await request.json();
  payloads.push(body);
  if (payloads.length > requestLimit) return new Response('Maximum experiment requests reached', { status: 429 });
  if (liveModel) {
    body.model = liveModel;
    body.max_tokens = 2048;
    body.temperature = 0;
    body.thinking = { type: 'disabled' };
    const upstream = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.AGENTI_LIVE_KEY}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(60_000),
    });
    const headers = new Headers(upstream.headers);
    headers.delete('content-encoding');
    headers.delete('content-length');
    return new Response(upstream.body, { status: upstream.status, headers });
  }
  const response = plan[responseIndex++];
  if (response === undefined) return new Response('Unexpected inference request', { status: 500 });
  const tool = typeof response !== 'string';
  const delta = tool ? { role: 'assistant', reasoning_content: 'Fixture reasoning block.', tool_calls: [{ index: 0, id: `call-${responseIndex}`, type: 'function', function: { name: 'project_io', arguments: JSON.stringify(response) } }] }
    : { role: 'assistant', reasoning_content: 'Fixture reasoning block.', content: response };
  const chunk = (value: unknown) => `data: ${JSON.stringify(value)}\n\n`;
  const base = { id: `response-${responseIndex}`, object: 'chat.completion.chunk', created: 1, model: 'fixture-model' };
  return new Response(chunk({ ...base, choices: [{ index: 0, delta, finish_reason: null }] })
    + chunk({ ...base, choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }] })
    + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
} });
const baseURL = `http://127.0.0.1:${server.port}`;
const parameters = scenario?.parameters ?? { type: 'object', properties: { op: { type: 'string', enum: ['write', 'append'] }, text: { type: 'string' } }, required: ['op', 'text'], additionalProperties: false };
const toolDescription = scenario?.description ?? 'Write or append to counter.txt';
const toolCalls: unknown[] = [];
const toolFailures: string[] = [];
const cacheFixture = process.env.AGENT_GO_CACHE_FIXTURE === '1';
async function execute(args: any) {
  if (scenario) {
    const result = await scenario.execute(args);
    toolCalls.push({ ...args, ...(args.file ? { file: basename(args.file) } : {}) });
    return result;
  }
  toolCalls.push(args);
  if (cacheFixture && action !== 'seed') {
    try {
      const descriptor = openSync(join(cwd, 'cache/generated.bin'), 'r');
      try {
        const first = Buffer.alloc(1);
        if (readSync(descriptor, first, 0, 1, 0) !== 1 || first[0] !== 37) throw new Error('Generated cache has incorrect content');
      } finally { closeSync(descriptor); }
    } catch (error) {
      toolFailures.push(String(error));
      throw error;
    }
  }
  const file = join(cwd, 'counter.txt');
  const previous = args.op === 'append' ? readFileSync(file, 'utf8') : '';
  writeFileSync(file, previous + args.text);
  return [{ type: 'text', text: previous + args.text }];
}
let nativeFile: string;
let dispose: () => unknown;
let prompt: (text: string) => Promise<void>;
let prepareSnapshot = () => {};
let answer = () => '';
try {
  if (harness === 'pi') {
    const { createAgentSession } = await source('packages/coding-agent/src/core/sdk.ts');
    const { SessionManager } = await source('packages/coding-agent/src/core/session-manager.ts');
    const { ModelRuntime } = await source('packages/coding-agent/src/core/model-runtime.ts');
    const { AuthStorage } = await source('packages/coding-agent/src/core/auth-storage.ts');
    const { SettingsManager } = await source('packages/coding-agent/src/core/settings-manager.ts');
    const { createExtensionRuntime } = await source('packages/coding-agent/src/core/extensions/loader.ts');
    const { streamSimple } = await source('packages/ai/src/api/openai-completions.ts');
    const model = { id: modelId, name: 'Fixture', api: 'openai-completions', provider: 'fixture', baseUrl: baseURL,
      reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 2048 };
    const modelRuntime = await ModelRuntime.create({ credentials: AuthStorage.inMemory({ fixture: { type: 'api_key', key: 'test-key' } }), modelsPath: null, allowModelNetwork: false });
    modelRuntime.registerProvider('fixture', { api: 'openai-completions', baseUrl: baseURL, apiKey: 'test-key', models: [model] });
    const settings = SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false }, cacheWarming: { mode: 'off' }, enableInstallTelemetry: false });
    const loader = {
      getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
      getSkills: () => ({ skills: [{ name: 'fixture-skill', description: scenario ? 'Join synthetic filesystem records' : 'Check the local counter file', filePath: join(resources, 'SKILL.md'), baseDir: resources, disableModelInvocation: false }], diagnostics: [] }),
      getPrompts: () => ({ prompts: [], diagnostics: [] }), getThemes: () => ({ themes: [], diagnostics: [] }),
      getAgentsFiles: () => ({ agentsFiles: [{ path: join(cwd, 'AGENTS.md'), content: readFileSync(join(cwd, 'AGENTS.md'), 'utf8') }] }),
      getSystemPrompt: () => `${scenario?.system ?? 'Continue the local counter task.'}\n${readFileSync(join(resources, 'memory.txt'), 'utf8')}`,
      getSystemPromptSource: () => undefined, getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [],
      extendResources: () => {}, reload: async () => {},
    };
    const manager = recovery ? SessionManager.open(recovery.session, undefined, cwd) : SessionManager.create(cwd, join(root, 'state'));
    const { session } = await createAgentSession({ cwd, agentDir: resources, model, modelRuntime, sessionManager: manager, settingsManager: settings, resourceLoader: loader,
      tools: ['project_io'], customTools: [{ name: 'project_io', label: 'Project I/O', description: toolDescription, parameters,
        execute: async (_id: string, args: any) => ({ content: await execute(args), details: {} }) }] });
    session.agent.streamFunction = (selected: unknown, context: unknown, options: unknown) => streamSimple(selected, context, { ...options as object, apiKey: 'test-key', maxRetries: 0 });
    dispose = () => session.dispose();
    prompt = async text => {
      await session.prompt(text);
      const last = session.agent.state.messages.at(-1);
      if (last?.stopReason === 'error') throw new Error(last.errorMessage ?? 'Provider request failed');
    };
    nativeFile = manager.getSessionFile();
    answer = () => session.agent.state.messages.findLast((message: any) => message.role === 'assistant')?.content.filter((block: any) => block.type === 'text').map((block: any) => block.text).join('\n') ?? '';
    prepareSnapshot = () => {
      manager.appendCustomEntry('agenti/fixture-state', { memory: 'opaque native state', revision: 2 });
      if (process.env.AGENTI_FIXTURE_COMPACT === '1') {
        const lastUser = manager.getEntries().findLast((entry: any) => entry.type === 'message' && entry.message.role === 'user');
        manager.appendCompaction('First turn wrote first to counter.txt. Preserve MARKER-ORCHID.', lastUser.id, 100, { fixture: true }, true);
      }
    };
  } else {
    const { Context } = await source('vendor/cordis/src/index.ts');
    const llm = await source('packages/llm/llm/src/index.ts');
    const sessions = await source('packages/core/session/src/index.ts');
    const { default: SystemPrompt } = await source('packages/core/system-prompt/src/index.ts');
    const { default: Tools } = await source('packages/core/tools/src/index.ts');
    const executor = await source('packages/core/tool-executor-native/src/index.ts');
    const { default: Agents } = await source('packages/core/agent/src/index.ts');
    const { default: Loop } = await source('packages/core/agent-loop/src/index.ts');
    const { default: Projection } = await source('packages/session/session-projection/src/index.ts');
    const persistence = await source('packages/session/session-persistence-jsonl/src/index.ts');
    const { defineContentToolFixture } = await source('packages/test-support/tool-testkit/src/index.ts');
    const { PiAiAdapter } = await source('packages/llm/llm-pi-ai/src/adapter.ts');
    const { resolveProfiles } = await source('packages/llm/llm-pi-ai/src/config.ts');
    const ctx = new Context();
    await ctx.plugin(llm.default);
    await ctx.plugin(sessions.default);
    await ctx.plugin(Projection);
    await ctx.plugin(SystemPrompt, { personaPrefix: `${scenario?.system ?? 'Continue the local counter task.'}\n${readFileSync(join(cwd, 'AGENTS.md'), 'utf8')}\n${readFileSync(join(resources, 'memory.txt'), 'utf8')}\nWorkspace ${cwd}\nSkill ${join(resources, 'SKILL.md')}` });
    await ctx.plugin(Tools);
    await ctx.plugin(executor);
    await ctx.plugin(Agents);
    await ctx.plugin(persistence, { root: recovery ? join(dirnameOf(recovery.session), '..', '..') : join(root, 'state'), compression: 'none' });
    await ctx.plugin(Loop, { agents: [] });
    const stored = new Map();
    const auth = { credentials: { read: async (id: string) => stored.get(id), list: async () => [], modify: async (id: string, fn: Function) => { const next = await fn(stored.get(id)); stored.set(id, next); return next; }, delete: async (id: string) => stored.delete(id) }, authContext: { env: async () => undefined, fileExists: async () => false } };
    ctx.llm.registerAdapter(['fixture'], new PiAiAdapter({ profiles: () => resolveProfiles({ fixture: { api: 'openai-completions', baseURL, models: [{ id: modelId, contextWindow: 128000, maxTokens: 2048 }] } }), resolveApiKey: async () => 'test-key', auth }));
    ctx.tools.register(defineContentToolFixture({ name: 'project_io', description: toolDescription,
      parameters: Object.fromEntries(Object.entries(parameters.properties).map(([name, schema]) => [name, { ...schema, ...(parameters.required.includes(name) ? { required: true } : {}) }])),
      async execute(args: any) { return execute(args); } }));
    const handle = recovery ? await ctx.agents.resume({ resumeSessionId: recovery.sessionId, agentOptions: { provider: 'fixture', model: modelId } })
      : await ctx.agents.create({ sessionId: 'fixture-session', meta: { cwd }, agentOptions: { provider: 'fixture', model: modelId } });
    const agent = handle.agent;
    answer = () => agent.session.deriveMessages().findLast((message: any) => message.role === 'assistant')?.content.filter((block: any) => block.type === 'text').map((block: any) => block.text).join('\n') ?? '';
    prompt = async text => {
      agent.followup(llm.createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }));
      await agent.whenIdle();
      const error = agent.session.snapshotEvents().findLast((event: any) => event.type === 'turn/end' && event.data.reason.kind === 'error');
      if (error) throw new Error(JSON.stringify(error));
    };
    dispose = async () => { await handle.dispose(); await ctx.fiber.dispose(); };
    prepareSnapshot = () => {
      agent.session.append('todo/write', { todos: [{ id: 'fixture', content: 'Continue counter task', status: 'in_progress' }] });
      if (process.env.AGENTI_FIXTURE_COMPACT === '1') {
        const range = agent.session.surface.nodes.slice(1, 5);
        agent.session.append('user/message', llm.createUserMessage({ content: [{ type: 'text', text: 'First turn wrote first to counter.txt. Preserve MARKER-ORCHID.' }], source: { kind: 'user' } }),
          { surfaceOp: { op: 'replace', startSeq: range[0], endSeq: range.at(-1) }, sourceEventSeqs: range });
      }
    };
    nativeFile = recovery?.session ?? '';
    if (action === 'seed') {
      const { logPath } = await source('packages/session/session-persistence-jsonl/src/format.ts');
      nativeFile = logPath(join(root, 'state'), cwd, 'fixture-session', 'none');
    }
  }
  if (action === 'seed') {
    if (scenario) {
      await prompt(scenario.seedPrompt);
      // A model may stop after writing plans. Complete missing checkpoint operations before capture.
      for (let attempt = 0; attempt < 2; attempt++) {
        const calls = toolCalls as { op: string; file?: string }[];
        const read = calls.some(call => call.op === 'read' && call.file === benchmarkJob!.firstFile);
        const notes = calls.some(call => call.op === 'write' && call.file === 'notes.txt');
        if (read && notes) break;
        const instruction = read ? 'Write notes.txt recording the pending investigation.'
          : `Call project_io now with op read and file ${benchmarkJob!.firstFile}. Then record the pending investigation in notes.txt.`;
        await prompt(`The migration checkpoint is incomplete. ${instruction} Stop after these operations; solving is deferred to the next user turn.`);
      }
    }
    else {
      await prompt('Call project_io with op write and text exactly the JSON string "first\\n". Report MARKER-ORCHID.');
      await prompt('Call project_io with op append and text exactly the JSON string "second\\n". Report MARKER-ORCHID.');
    }
    prepareSnapshot();
  } else await prompt(scenario?.continuePrompt ?? 'Continue by appending continued to counter.txt using project_io and report MARKER-ORCHID.');
  const finalAnswer = answer();
  await dispose();
  writeFileSync(join(root, `${harness}-${action}-payloads.json`), JSON.stringify(payloads, null, 2));
  const result = { harness, workspace: cwd, resources, session: nativeFile, sessionId: recovery?.sessionId ?? (harness === 'dsh' ? 'fixture-session' : JSON.parse(readFileSync(nativeFile, 'utf8').split('\n')[0]).id), payloads: payloads.length,
    ...(scenario ? { answer: finalAnswer, toolCalls } : { counter: readFileSync(join(cwd, 'counter.txt'), 'utf8'),
      ...(cacheFixture ? {toolCalls, toolFailures} : {}) }) };
  process.stdout.write(`${JSON.stringify(result)}\n`);
} finally { server.stop(true); }
function dirnameOf(path: string) { return path.slice(0, path.lastIndexOf('/')); }
