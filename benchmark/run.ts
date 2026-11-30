import {benchmarkOption} from './environment.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { execFileSync } from 'node:child_process';
import { selectCases, sha256, type BenchmarkCase } from './select.ts';
type Harness = 'pi' | 'dsh'; // Frozen two-host Context-Bench profile.

const root = resolve(import.meta.dir, '..');
const data = join(import.meta.dir, 'context-bench');
const cases = JSON.parse(readFileSync(join(data, 'cases.json'), 'utf8')) as BenchmarkCase[];
const provenance = JSON.parse(readFileSync(join(data, 'provenance.json'), 'utf8'));

export function verifyDataset() {
  const source = readFileSync(join(data, 'source/filesystem_code.jsonl'));
  if (sha256(source) !== provenance.datasetSha256) throw new Error('Original dataset hash mismatch');
  if (!isDeepStrictEqual(selectCases(source.toString('utf8')), cases)) throw new Error('Selection differs from frozen ranking');
  if (cases.length !== 20 || new Set(cases.map(item => item.id)).size !== 20) throw new Error('Expected 20 unique cases');
  for (const [name, hash] of Object.entries(provenance.files)) {
    if (sha256(readFileSync(join(data, 'files', name))) !== hash) throw new Error(`Dataset file hash mismatch: ${name}`);
  }
  if (sha256(readFileSync(join(data, 'LICENSE'))) !== provenance.licenseSha256) throw new Error('Upstream license hash mismatch');
  return { cases: cases.length, datasetSha256: provenance.datasetSha256, revision: provenance.revision };
}

export function answerMatches(answer: string, expected: string): boolean {
  const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim().replace(/[\s,$]/g, '').replace(/[.!]+$/, '');
  return normalize(answer) === normalize(expected);
}

export function preservesConversation(source: any, target: any): boolean {
  const content = (value: any): string => Array.isArray(value) ? value.map(block => block.type === 'text' ? block.text : JSON.stringify(block)).join('') : value ?? '';
  const normalize = (body: any) => body.messages.filter((message: any) => ['user', 'assistant', 'tool'].includes(message.role)).map((message: any) => ({
    role: message.role, content: content(message.content), reasoning: message.reasoning_content ?? '',
    callId: message.tool_call_id ?? null,
    calls: (message.tool_calls ?? []).map((call: any) => ({ id: call.id, name: call.function.name, arguments: JSON.parse(call.function.arguments) })),
  }));
  const expected = normalize(source);
  const actual = normalize(target);
  let cursor = 0;
  for (const message of actual) if (cursor < expected.length && isDeepStrictEqual(message, expected[cursor])) cursor++;
  return cursor === expected.length;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: {
    mode: { type: 'string', default: 'replay' }, case: { type: 'string' },
    'work-dir': { type: 'string' }, output: { type: 'string' },
    concurrency: { type: 'string', default: '2' }, verify: { type: 'boolean' },
  } });
  const verified = verifyDataset();
  if (values.verify) { console.log(JSON.stringify(verified, null, 2)); process.exit(0); }
  const mode = values.mode;
  if (mode !== 'replay' && mode !== 'live') throw new Error('--mode selects replay or live');
  const key = benchmarkOption('API_KEY');
  if (mode === 'live' && !key) throw new Error('Set CAPSULE_API_KEY for live model trials');
  if (!values['work-dir']) throw new Error('Set --work-dir to a local scratch directory outside the project Git repository');
  const work = resolve(values['work-dir']);
  if (work === root || work.startsWith(root + '/')) throw new Error('Benchmark scratch belongs outside the project Git repository');
  const runRoot = join(work, `agent-go-${mode}-${Date.now()}`);
  mkdirSync(runRoot, { recursive: true });
  const output = resolve(values.output ?? join(import.meta.dir, 'results', `${mode}.json`));
  mkdirSync(resolve(output, '..'), { recursive: true });
  const runtimes = {
    pi: benchmarkOption('PI_RUNTIME') ?? process.env.AGENTI_PI_RUNTIME,
    dsh: benchmarkOption('DSH_RUNTIME') ?? process.env.AGENTI_DSH_RUNTIME,
  };
  for (const harness of ['pi', 'dsh'] as const) if (!runtimes[harness]) throw new Error(`Set CAPSULE_${harness.toUpperCase()}_RUNTIME`);
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) throw new Error('--concurrency selects 1 through 4');
  const selected = values.case ? cases.filter(item => item.id === values.case) : cases;
  if (!selected.length) throw new Error('Unknown --case');
  const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const sandboxProof = join(runRoot, 'sandbox.json');
  execFileSync(process.execPath, [join(root, 'scripts/verify-sandbox.ts'), sandboxProof], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000 });
  const runtimeVersions = Object.fromEntries((['pi', 'dsh'] as const).map(harness => [harness, {
    revision: execFileSync('git', ['-C', resolve(runtimes[harness]!), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    trackedChanges: !!execFileSync('git', ['-C', resolve(runtimes[harness]!), 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim(),
  }]));
  const codeHashes = Object.fromEntries(['benchmark/run.ts', 'benchmark/runtime-scenario.ts', 'benchmark/sandbox.ts', 'benchmark/computation-worker.ts', 'scripts/verify-sandbox.ts', 'test/runtime-runner.ts',
    ...readdirSync(join(root,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file)]
    .map(file => [file, sha256(readFileSync(join(root, file)))]));
  const results: any[] = [];
  const report = () => ({
    version: 1, validationVersion: 2, benchmark: 'Agent Capsule / Letta Context-Bench 20', date: new Date().toISOString(), mode,
    revision, source: verified, runtime: `Bun ${Bun.version}`, harnesses: runtimeVersions,
    codeHashes,
    platform: `${process.platform}-${process.arch}`,
    model: mode === 'live' ? benchmarkOption('MODEL') ?? 'deepseek-flash' : 'deterministic scripted provider',
    requestLimitPerRuntime: Number(benchmarkOption('REQUEST_LIMIT') ?? 128),
    checkpoint: 'Completed investigation turn through native runtime, before original-question continuation',
    taskScoring: 'Normalized exact match of answer.txt against original ground_truth; gold is available to coordinator only',
    migrationModelCalls: 0,
    programSandbox: { backend: 'srt', version: JSON.parse(readFileSync(join(root, 'node_modules/@anthropic-ai/sandbox-runtime/package.json'), 'utf8')).version,
      denialProbesPassed: true, probeSha256: sha256(readFileSync(sandboxProof)),
      boundary: 'One OS-sandboxed process per computation, QuickJS WASM inside, JSON-only stdin',
      network: 'deny', environment: 'credential-free allowlist', memoryBytes: 64 * 1024 * 1024, guestDeadlineMs: 2000, processDeadlineMs: 10_000 },
    summary: {
      selectedCases: selected.length, completedCases: results.length,
      routes: results.reduce((total, item) => total + (item.routes?.length ?? 0), 0),
      passedRoutes: results.reduce((total, item) => total + (item.routes?.filter((route: any) => route.passed).length ?? 0), 0),
      errors: results.filter(item => item.error).length,
      modelRequests: mode === 'live' ? results.reduce((total, item) => total
        + (item.baselines ?? []).reduce((sum: number, baseline: any) => sum + baseline.requests + baseline.seedRequests, 0)
        + (item.routes ?? []).reduce((sum: number, route: any) => sum + route.requests, 0), 0) : 0,
      ...(mode === 'live' ? {
        baselineCorrect: results.reduce((total, item) => total + (item.baselines?.filter((baseline: any) => baseline.taskCorrect).length ?? 0), 0),
        baselineTrials: results.reduce((total, item) => total + (item.baselines?.length ?? 0), 0),
        restoredCorrect: results.reduce((total, item) => total + (item.routes?.filter((route: any) => route.taskCorrect).length ?? 0), 0),
      } : {}),
    }, results: [...results].sort((a, b) => a.id.localeCompare(b.id)),
  });
  function persist() { writeFileSync(output, JSON.stringify(report(), null, 2) + '\n'); }
  async function execute(args: string[], env: Record<string, string | undefined> = {}, log?: string) {
    const child = Bun.spawn([process.execPath, ...args], { env: { ...process.env, ...env }, stdout: 'pipe', stderr: 'pipe' });
    const timer = setTimeout(() => child.kill('SIGKILL'), mode === 'live' ? 240_000 : 60_000);
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    clearTimeout(timer);
    if (log) writeFileSync(log, stdout + stderr);
    if (code !== 0) throw new Error((stderr || stdout).slice(-3000));
    try { return JSON.parse(stdout); }
    catch { return JSON.parse(stdout.trim().split('\n').at(-1)!); }
  }
  const cli = (...args: string[]) => execute([join(root, 'src/cli.ts'), ...args]);
  async function runtime(harness: Harness, action: string, directory: string, job: string, recovery?: string) {
    mkdirSync(directory, { recursive: true });
    return execute(['--no-install', '--tsconfig-override', join(resolve(runtimes[harness]!), 'tsconfig.json'), join(root, 'test/runtime-runner.ts'),
      resolve(runtimes[harness]!), harness, action, directory, ...recovery ? [recovery] : []], {
      AGENT_GO_BENCHMARK_JOB: job,
      AGENTI_LIVE_MODEL: mode === 'live' ? benchmarkOption('MODEL') ?? 'deepseek-flash' : undefined,
      AGENTI_LIVE_KEY: mode === 'live' ? key : undefined,
      AGENTI_FIXTURE_COMPACT: undefined,
    }, join(directory, 'runtime.log'));
  }
  function payloads(directory: string, harness: Harness, workspace: string, resources: string) {
    return JSON.parse(readFileSync(join(directory, `${harness}-continue-payloads.json`), 'utf8')
      .split(workspace).join('$WORKSPACE').split(resources).join('$RESOURCES'));
  }
  async function evaluate(item: BenchmarkCase) {
    const directory = join(runRoot, item.id);
    mkdirSync(directory, { recursive: true });
    const job = join(directory, 'job.json');
    // The runtime job deliberately contains neither ground truth nor difficulty/ranking hints.
    writeFileSync(job, JSON.stringify({ id: item.id, input: item.input, firstFile: item.requiredFiles[0] }));
    const result: any = { id: item.id, cohort: item.cohort, difficulty: item.difficulty, baselines: [], routes: [] };
    try {
      for (const from of ['pi', 'dsh'] as const) {
        const sourceRoot = join(directory, `${from}-source`);
        mkdirSync(sourceRoot, { recursive: true });
        cpSync(join(data, 'files'), join(sourceRoot, 'workspace'), { recursive: true });
        const source = await runtime(from, 'seed', sourceRoot, job);
        const checkpoint = {
          readCompleted: source.toolCalls.some((call: any) => call.op === 'read'),
          notesWritten: source.toolCalls.some((call: any) => call.op === 'write' && call.file === 'notes.txt') && existsSync(join(source.workspace, 'notes.txt')),
          answerAbsent: !existsSync(join(source.workspace, 'answer.txt')),
        };
        if (!checkpoint.readCompleted || !checkpoint.notesWritten || !checkpoint.answerAbsent) throw new Error('Seed failed the pending-investigation checkpoint contract');
        const sourceRecovery = join(sourceRoot, 'recovery.json');
        writeFileSync(sourceRecovery, JSON.stringify(source));
        const store = join(directory, `${from}-images`);
        const saved = await cli('save', '--harness', from, '--runtime', runtimes[from]!, '--session', source.session,
          '--workspace', source.workspace, '--resources', source.resources, '--store', store);
        const targets: { to: Harness; into: string; recovery: any }[] = [];
        for (const to of ['pi', 'dsh'] as const) {
          const into = join(directory, `${from}-to-${to}`);
          const recovery = await cli('load', saved.image, '--store', store, '--into', into, '--target', to);
          targets.push({ to, into, recovery });
        }
        const baselineRoot = join(directory, `${from}-baseline`);
        const baseline = await runtime(from, 'continue', baselineRoot, job, sourceRecovery);
        const baselinePayload = payloads(baselineRoot, from, source.workspace, source.resources);
        const baselineFile = join(source.workspace, 'answer.txt');
        result.baselines.push({ harness: from, requests: baseline.payloads, seedRequests: source.payloads, checkpoint,
          ...(mode === 'live' ? { answer: baseline.answer, writtenAnswer: existsSync(baselineFile) ? readFileSync(baselineFile, 'utf8') : '',
            taskCorrect: existsSync(baselineFile) && answerMatches(readFileSync(baselineFile, 'utf8'), item.groundTruth) } : {}) });
        for (const { to, into, recovery } of targets) {
          const next = join(directory, `${from}-to-${to}-next`);
          const continued = await runtime(to, 'continue', next, job, join(into, 'recovery.json'));
          const actualPayload = payloads(next, to, recovery.workspace, recovery.resources);
          const initial = JSON.stringify(actualPayload[0]);
          const question = item.input.split('Question: ')[1];
          const historyPresent = initial.includes(JSON.stringify(question).slice(1, -1));
          const dataIntegrity = Object.entries(provenance.files).every(([name, hash]) => sha256(readFileSync(join(recovery.workspace, name))) === hash);
          const artifact = mode === 'live' ? 'answer.txt' : 'notes.txt';
          const toolOperational = continued.toolCalls.some((call: any) => call.op === 'write' && call.file === artifact)
            && existsSync(join(recovery.workspace, artifact));
          // A live provider chooses fresh response IDs and tool calls. The first request is the migration boundary.
          const promptViewEquivalent = from === to ? isDeepStrictEqual(baselinePayload[0], actualPayload[0]) : null;
          const fullReplayEquivalent = mode === 'replay' && from === to ? isDeepStrictEqual(baselinePayload, actualPayload) : null;
          const conversationPreserved = preservesConversation(baselinePayload[0], actualPayload[0]);
          const passed = historyPresent && conversationPreserved && dataIntegrity && toolOperational && promptViewEquivalent !== false && fullReplayEquivalent !== false;
          const answerFile = join(recovery.workspace, 'answer.txt');
          const route = { from, to, passed, historyPresent, conversationPreserved, dataIntegrity, toolOperational, promptViewEquivalent, fullReplayEquivalent,
            requests: continued.payloads, image: saved.image, firstPayloadSha256: sha256(JSON.stringify(actualPayload[0])),
            ...(mode === 'live' ? { answer: continued.answer, writtenAnswer: existsSync(answerFile) ? readFileSync(answerFile, 'utf8') : '',
              taskCorrect: existsSync(answerFile) && answerMatches(readFileSync(answerFile, 'utf8'), item.groundTruth) } : {}) };
          result.routes.push(route);
          console.log(JSON.stringify({ case: item.id, ...route }));
        }
      }
    } catch (error) {
      result.error = String(error).split(key ?? '\0').join('[REDACTED]').split(runRoot).join('$RUN').split(root).join('$PROJECT');
      console.error(JSON.stringify({ case: item.id, error: result.error }));
    }
    results.push(result);
    persist();
  }
  let cursor = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (cursor < selected.length) await evaluate(selected[cursor++]);
  }));
  const final = report();
  console.log(JSON.stringify(final.summary));
  if (final.summary.errors || final.summary.routes !== selected.length * 4 || final.summary.passedRoutes !== final.summary.routes) process.exitCode = 1;
}
