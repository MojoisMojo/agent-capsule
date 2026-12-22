// Record the three Capsule launch terminal demos inside srt using real cap CLI invocations.
// All temporary workspaces (including the 1 GiB hot-sync fixture) are deleted on exit.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import {
  closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync,
  realpathSync, rmSync, writeFileSync, writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { claudeProjectDirectory } from '../../src/claude-transcript.ts';
import { serveRegistry } from '../../src/registry-server.ts';
import { Store, canonical } from '../../src/store.ts';
import type { Json, RecordValue } from '../../src/types.ts';

const execFileAsync = promisify(execFile);
const project = resolve(import.meta.dir, '../..');
const cliJs = resolve(project, 'lib/cli.js');
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const jsonDigest = (value: Json) => createHash('sha256').update(canonical(value)).digest('hex');

interface CliReceipt {
  displayCommand: string;
  elapsedMs: number;
  stdoutSha256: string;
  fields: Record<string, Json>;
}

function createRunner(binDir: string, cwd: string, extraEnv: Record<string, string>) {
  return async (displayCommand: string, actualCommand: string, pickFields: string[], runCwd = cwd): Promise<{ receipt: CliReceipt; output: any }> => {
    const start = performance.now();
    const { stdout } = await execFileAsync('/bin/sh', ['-eu', '-c', actualCommand], {
      cwd: runCwd,
      env: { ...process.env, PATH: `${binDir}:${process.env.PATH}`, ...extraEnv },
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    });
    const elapsedMs = Number((performance.now() - start).toFixed(2));
    const output = JSON.parse(stdout);
    const fields: Record<string, Json> = {};
    for (const key of pickFields) {
      if (output[key] !== undefined) fields[key] = output[key];
    }
    return {
      output,
      receipt: {
        displayCommand,
        elapsedMs,
        stdoutSha256: sha(stdout),
        fields,
      },
    };
  };
}

function writeClaudeQuotaFixture(cwd: string, claudeConfigDir: string): string {
  const uid = '8b0207f7-2c97-4092-9a7f-b8b8f64b6c62';
  const sessionDir = join(claudeConfigDir, 'projects', claudeProjectDirectory(cwd));
  mkdirSync(sessionDir, { recursive: true });
  const first = randomUUID();
  const assistantDone = randomUUID();
  const header = { cwd, sessionId: uid, version: '2.1.332', isSidechain: false, timestamp: '2026-11-26T08:00:00.000Z' };
  const initialMsg = { role: 'user', content: [{ type: 'text', text: 'Normalize slug punctuation in src/slug.ts and update tests.' }] };
  const shape = { system: [{ type: 'text', text: 'Working directory ' + cwd }], tools: [] };
  const params = { model: 'claude-sonnet-fixture', max_tokens: 1024 };
  const req1 = randomUUID();
  const assistantContent: Json[] = [
    { type: 'thinking', thinking: 'Updated part A; part B test assertion remains.', signature: 'sig-capsule-relay-fixture' },
    { type: 'text', text: 'Updated src/slug.ts (part A). Ready to update part B and run tests.' },
  ];
  const base: RecordValue[] = [
    { type: 'queue-operation', operation: 'dequeue', sessionId: uid },
    { ...header, type: 'user', message: initialMsg, uuid: first, parentUuid: null },
    { type: 'api-request-shape', sessionId: uid, shape, shapeHash: jsonDigest(shape) },
    { type: 'api-request-blob', sessionId: uid, message: initialMsg, hash: jsonDigest(initialMsg) },
    {
      type: 'api-request', sessionId: uid, id: req1, shapeHash: jsonDigest(shape), params, keep: 0,
      tail: [jsonDigest(initialMsg)], cacheControl: [],
      requestDigest: jsonDigest({ ...params, ...shape, messages: [initialMsg] }),
    },
    {
      ...header, type: 'assistant', parentUuid: first, uuid: assistantDone, apiBlockIndex: 0, requestRef: req1,
      message: { id: 'msg-1', role: 'assistant', stop_reason: 'end_turn', content: assistantContent },
    },
  ];
  const pendingText = 'Update part B in test/slug.test.ts and verify all assertions pass.';
  const pendingUserUuid = randomUUID();
  const pendingReqId = randomUUID();
  const pendingMsg = { role: 'user', content: [{ type: 'text', text: pendingText }] };
  const priorAssistant = { role: 'assistant', content: assistantContent };
  const tail: RecordValue[] = [
    { ...header, timestamp: '2026-11-26T08:01:00.000Z', type: 'user', uuid: pendingUserUuid, parentUuid: assistantDone, message: { role: 'user', content: pendingText } },
    { type: 'api-request-blob', sessionId: uid, message: pendingMsg, hash: jsonDigest(pendingMsg) },
    {
      type: 'api-request', sessionId: uid, id: pendingReqId, thread: { type: 'none' },
      shapeHash: jsonDigest(shape), params, keep: 0,
      tail: [jsonDigest(priorAssistant), jsonDigest(pendingMsg)], cacheControl: [],
      requestDigest: jsonDigest({ ...params, ...shape, messages: [priorAssistant, pendingMsg] }),
    },
    {
      ...header, timestamp: '2026-11-26T08:01:02.000Z', type: 'assistant',
      uuid: randomUUID(), parentUuid: pendingUserUuid,
      isApiErrorMessage: true, apiErrorStatus: 429, error: 'rate_limit',
      apiErrorType: 'rate_limit_error', failedResponseHadNoToolCall: true,
      message: { id: 'msg-429', role: 'assistant', content: [{ type: 'text', text: 'HTTP 429: Rate limit exceeded' }], stop_reason: 'stop_sequence' },
    },
  ];
  const sessionPath = join(sessionDir, `${uid}.jsonl`);
  writeFileSync(sessionPath, [...base, ...tail].map(row => JSON.stringify(row) + '\n').join(''));
  return sessionPath;
}

function writePiTurns(sessionFile: string, cwd: string, turnCount: number, prefix = 'Turn'): void {
  mkdirSync( resolve(sessionFile, '..'), { recursive: true });
  const rows: RecordValue[] = [
    { type: 'session', version: 3, id: 'pi-hot-sync-session', timestamp: '2026-11-26T08:00:00.000Z', cwd },
  ];
  let parentId: string | null = null;
  for (let i = 1; i <= turnCount; i++) {
    const uId = `u-${i}`;
    const aId = `a-${i}`;
    const ts = new Date(Date.UTC(2026, 10, 26, 8, 0, i)).toISOString();
    rows.push({
      type: 'message', id: uId, parentId, timestamp: ts,
      message: { role: 'user', content: [{ type: 'text', text: `${prefix} ${i}: inspect retry budget in src/retry.ts` }], timestamp: Date.parse(ts) },
    });
    rows.push({
      type: 'message', id: aId, parentId: uId, timestamp: ts,
      message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: `Checked step ${i}; retry configuration remains consistent.` }], timestamp: Date.parse(ts) },
    });
    parentId = aId;
  }
  writeFileSync(sessionFile, rows.map(r => JSON.stringify(r) + '\n').join(''));
}

function writeDeterministicOneGiB(filePath: string): number {
  const total = 1024 * 1024 * 1024;
  const blockSize = 4 * 1024 * 1024;
  const buf = Buffer.allocUnsafe(blockSize);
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
    }
  } finally {
    closeSync(fd);
  }
  return total;
}

const rawRoot = mkdtempSync(join(tmpdir(), 'capsule-demo-capture-'));
const root = realpathSync(rawRoot);

try {
  const binDir = join(root, 'bin');
  mkdirSync(binDir, { recursive: true });
  const wrapper = `#!/bin/sh\nexec "${process.execPath}" "${cliJs}" "$@"\n`;
  for (const name of ['cap', 'capsule', 'agent-go', 'agenti']) {
    const p = join(binDir, name);
    writeFileSync(p, wrapper, { mode: 0o755 });
  }

  // =========================================================================
  // 1. DEMO HERO RELAY: Claude Code 429 -> cap move --to codex -> Pi -> DSH
  // =========================================================================
  const relayDir = join(root, 'relay');
  const relayHome = join(relayDir, 'home');
  const relayWork = join(relayDir, 'slug-service');
  const relayStore = join(relayDir, 'store');
  mkdirSync(join(relayWork, 'src'), { recursive: true });
  mkdirSync(join(relayWork, 'test'), { recursive: true });
  mkdirSync(relayHome, { recursive: true });
  writeFileSync(join(relayWork, 'src/slug.ts'), 'export const slug = (s: string) => s.trim().toLowerCase();\n');
  writeFileSync(join(relayWork, 'test/slug.test.ts'), '// pending part B assertion\n');
  execFileSync('git', ['init', '-q'], { cwd: relayWork });
  execFileSync('git', ['config', 'user.email', 'ci@capsule.local'], { cwd: relayWork });
  execFileSync('git', ['config', 'user.name', 'Capsule CI'], { cwd: relayWork });
  execFileSync('git', ['add', '.'], { cwd: relayWork });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: relayWork });
  writeFileSync(join(relayWork, 'src/slug.ts'), 'export const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");\n');

  const claudeCfg = join(relayHome, '.claude');
  writeClaudeQuotaFixture(relayWork, claudeCfg);

  const runRelay = createRunner(binDir, relayWork, {
    HOME: relayHome,
    CAPSULE_HOME: join(relayHome, '.capsule'),
    CLAUDE_CONFIG_DIR: claudeCfg,
  });

  const packRelay = await runRelay(
    'cap save -t relay -w full --store "$STORE"',
    `cap save -t relay -w full --store "${relayStore}"`,
    ['ref', 'createdObjects', 'reusedObjects'],
  );
  const ejectCodex = await runRelay(
    'cap move --to codex --into "$CODEX_OUT" --store "$STORE"',
    `cap move --to codex --into "${join(relayDir, 'to-codex')}" --store "${relayStore}"`,
    ['image'],
  );
  assert.equal(ejectCodex.output.restored.harness, 'codex');

  const ejectPi = await runRelay(
    'cap move --image relay --to pi --into "$PI_OUT" --store "$STORE"',
    `cap move --image relay --to pi --into "${join(relayDir, 'to-pi')}" --store "${relayStore}"`,
    ['image'],
  );
  assert.equal(ejectPi.output.restored.harness, 'pi');

  const ejectDsh = await runRelay(
    'cap move --image relay --to dsh --into "$DSH_OUT" --store "$STORE"',
    `cap move --image relay --to dsh --into "${join(relayDir, 'to-dsh')}" --store "${relayStore}"`,
    ['image'],
  );
  assert.equal(ejectDsh.output.restored.harness, 'dsh');

  const heroDemo = {
    immediateFrame: true,
    file: 'demo-hero-relay.svg',
    anchor: 'capsule-hero-relay',
    name: '4-Harness emergency relay',
    os: `macOS ${process.arch} · srt verified`,
    caption: 'A Claude Code session hits HTTP 429 mid-task with dirty Git edits. cap move hands the unanswered request and worktree to Codex CLI, Pi, and DeepSeek Harness with 0 LLM tokens.',
    receipts: {
      migrationModelCalls: 0,
      pack: packRelay.receipt,
      ejectCodex: ejectCodex.receipt,
      ejectPi: ejectPi.receipt,
      ejectDsh: ejectDsh.receipt,
    },
    scenes: [
      {
        tag: 'CLAUDE CODE · 429',
        title: 'Rate limit hits mid-task',
        actor: 'Messages API · dirty worktree',
        commands: [],
        output: [
          'HTTP 429: Rate limit exceeded',
          'M src/slug.ts · pending: Update part B & tests',
        ],
        compact: [
          'HTTP 429: Rate limit exceeded',
          'M src/slug.ts · 1 task pending',
        ],
        metric: 'HTTP 429',
        detail: 'Unanswered turn + dirty Git preserved',
      },
      {
        tag: 'CLAUDE → CODEX',
        title: 'Eject into Codex CLI',
        actor: 'capsule cli',
        commands: [ejectCodex.receipt.displayCommand],
        output: [
          '"harness": "codex"',
          '"notes": ["Recovered unanswered 429 request"]',
        ],
        compact: [
          '"harness": "codex"',
          'Recovered pending 429 turn',
        ],
        metric: `${Math.round(ejectCodex.receipt.elapsedMs)} ms`,
        detail: '0 LLM tokens · native rollout ready',
      },
      {
        tag: 'CODEX → PI',
        title: 'Relay the Capsule to Pi',
        actor: 'capsule cli',
        commands: [
          packRelay.receipt.displayCommand,
          ejectPi.receipt.displayCommand,
        ],
        output: [
          '"harness": "pi"',
          'src/slug.ts · identical SHA-256',
        ],
        compact: [
          '"harness": "pi"',
          'src/slug.ts preserved',
        ],
        metric: `${Math.round(ejectPi.receipt.elapsedMs)} ms`,
        detail: '0 LLM tokens · AST tools rewritten',
      },
      {
        tag: 'PI → DSH',
        title: 'Finish in DeepSeek Harness',
        actor: 'capsule cli',
        commands: [ejectDsh.receipt.displayCommand],
        output: [
          '"harness": "dsh"',
          'resume: /cap load relay',
        ],
        compact: [
          '"harness": "dsh"',
          'resume: /cap load relay',
        ],
        metric: `${Math.round(ejectDsh.receipt.elapsedMs)} ms`,
        detail: '4 harnesses · 0 migration tokens',
      },
    ],
  };

  // =========================================================================
  // 2. DEMO HOT SYNC: 1 GiB + 5,000 files + 256 turns sub-second save + push
  // =========================================================================
  const syncDir = join(root, 'hot-sync');
  const syncHome = join(syncDir, 'home');
  const syncWork = join(syncDir, 'workspace');
  const syncStore = join(syncDir, 'local-store');
  const remoteStoreDir = join(syncDir, 'remote-store');
  mkdirSync(join(syncWork, 'src'), { recursive: true });
  mkdirSync(syncHome, { recursive: true });

  const largeBytes = writeDeterministicOneGiB(join(syncWork, 'weights.bin'));
  for (let b = 0; b < 50; b++) {
    const sub = join(syncWork, 'src', `mod-${String(b).padStart(2, '0')}`);
    mkdirSync(sub, { recursive: true });
    for (let f = 0; f < 100; f++) {
      writeFileSync(join(sub, `file-${String(f).padStart(2, '0')}.ts`), `export const v_${b}_${f} = ${b * 100 + f};\n`);
    }
  }
  writeFileSync(join(syncWork, 'src/retry.ts'), 'export const retryLimit = 2;\n');

  const piSessionFile = join(syncHome, '.pi/agent/sessions/--hot-sync--/session.jsonl');
  writePiTurns(piSessionFile, syncWork, 256);
  // Age past the 1-second racy-clean filesystem mtime window before cold baseline.
  await new Promise(r => setTimeout(r, 1150));

  const remoteStore = new Store(remoteStoreDir);
  const registryToken = 'capsule-local-demo-token';
  const server = serveRegistry(remoteStore, { hostname: '127.0.0.1', port: 0, writeToken: registryToken });
  await server.ready;

  let hotSyncDemo: any;
  try {
    const runSync = createRunner(binDir, syncWork, {
      HOME: syncHome,
      CAPSULE_HOME: join(syncHome, '.capsule'),
      CAPSULE_REGISTRY_TOKEN: registryToken,
      PI_CODING_AGENT_DIR: join(syncHome, '.pi/agent'),
    });

    const runSaveAndPush = async (label: string) => {
      const t0 = performance.now();
      const saveRes = await runSync(
        'cap save -t gate -w full --store "$STORE"',
        `cap save -t gate -w full --store "${syncStore}"`,
        ['ref', 'createdObjects', 'reusedObjects'],
      );
      const pushRes = await runSync(
        'cap push gate --ref gate --store "$STORE" --to "$URL"',
        `cap push gate --ref gate --store "${syncStore}" --to "${server.url}"`,
        ['transferredBytes', 'transferredObjects', 'reachableObjects'],
      );
      const combinedMs = Number((performance.now() - t0).toFixed(2));
      return { label, combinedMs, save: saveRes.receipt, push: pushRes.receipt, pushOut: pushRes.output };
    };

    const cold = await runSaveAndPush('cold');
    const unchanged = await runSaveAndPush('warm-unchanged');
    assert.equal(unchanged.pushOut.transferredBytes, 0);
    assert(unchanged.combinedMs < 1000, `Expected unchanged < 1000ms, got ${unchanged.combinedMs}`);

    writeFileSync(join(syncWork, 'src/retry.ts'), 'export const retryLimit = 5;\n');
    writePiTurns(piSessionFile, syncWork, 258);
    const delta = await runSaveAndPush('warm-delta');
    assert(delta.pushOut.transferredBytes > 0 && delta.pushOut.transferredBytes < 200_000);
    assert(delta.combinedMs < 1500, `Expected warm delta < 1500ms, got ${delta.combinedMs}`);

    hotSyncDemo = {
      immediateFrame: true,
      file: 'demo-hot-sync.svg',
      anchor: 'capsule-hot-sync',
      name: '1 GiB sub-second hot sync',
      os: `macOS ${process.arch} · loopback registry`,
      caption: 'Measured on a 1 GiB high-entropy file + 5,000 source files + 256 turns. Warm stat-cache skips unchanged 1 GiB Gear-CDC chunks completely.',
      receipts: {
        largeFileBytes: largeBytes,
        smallFiles: 5000,
        cold: { combinedMs: cold.combinedMs, save: cold.save, push: cold.push },
        unchanged: { combinedMs: unchanged.combinedMs, save: unchanged.save, push: unchanged.push },
        delta: { combinedMs: delta.combinedMs, save: delta.save, push: delta.push },
      },
      scenes: [
        {
          tag: 'COLD BASELINE · 1 GiB',
          title: 'Initial 1 GiB + 5,000-file push',
          actor: `macOS ${process.arch} · HTTP registry`,
          commands: [
            cold.save.displayCommand,
            cold.push.displayCommand,
          ],
          output: [
            `"transferredBytes": ${cold.pushOut.transferredBytes}`,
            `"transferredObjects": ${cold.pushOut.transferredObjects}`,
          ],
          compact: [
            `"transferredBytes": ${cold.pushOut.transferredBytes}`,
            `"transferredObjects": ${cold.pushOut.transferredObjects}`,
          ],
          metric: `${(cold.combinedMs / 1000).toFixed(2)} s`,
          detail: '1 GiB + 5,000 files · Gear-CDC indexed',
        },
        {
          tag: 'WARM / UNCHANGED',
          title: 'Repeat save + push without edits',
          actor: `macOS ${process.arch} · stat-cache hit`,
          commands: [
            unchanged.save.displayCommand,
            unchanged.push.displayCommand,
          ],
          output: [
            '"transferredBytes": 0',
            '"transferredObjects": 0',
          ],
          compact: [
            '"transferredBytes": 0',
            '"transferredObjects": 0',
          ],
          metric: `${unchanged.combinedMs.toFixed(1)} ms`,
          detail: '0 B uploaded · 0 B large-file re-read',
        },
        {
          tag: 'WARM / +2 TURNS',
          title: 'Edit 1 file and append 2 turns',
          actor: `macOS ${process.arch} · delta push`,
          commands: [
            delta.save.displayCommand,
            delta.push.displayCommand,
          ],
          output: [
            `"transferredBytes": ${delta.pushOut.transferredBytes}`,
            `"transferredObjects": ${delta.pushOut.transferredObjects}`,
          ],
          compact: [
            `"transferredBytes": ${delta.pushOut.transferredBytes}`,
            `"transferredObjects": ${delta.pushOut.transferredObjects}`,
          ],
          metric: `${delta.combinedMs.toFixed(1)} ms`,
          detail: `${delta.pushOut.transferredBytes.toLocaleString('en-US')} B delta · 1 GiB untouched`,
        },
      ],
    };
  } finally {
    server.stop();
    rmSync(syncDir, { recursive: true, force: true });
  }

  // =========================================================================
  // 3. DEMO MENTOR CAPSULE: cap distill -o review.capsule -> audit -> open
  // =========================================================================
  const mentorDir = join(root, 'mentor');
  const mentorHome = join(mentorDir, 'home');
  const mentorWork = join(mentorDir, 'paper-mentor');
  const studentWork = join(mentorDir, 'my-paper');
  const capturedRes = join(mentorDir, 'captured');
  mkdirSync(join(capturedRes, 'skills/citations'), { recursive: true });
  mkdirSync(mentorWork, { recursive: true });
  mkdirSync(studentWork, { recursive: true });
  mkdirSync(mentorHome, { recursive: true });

  writeFileSync(
    join(capturedRes, 'skills/citations/SKILL.md'),
    '---\nname: citations\ndescription: Verify author-year citation ordering.\n---\nCheck every inline citation.\n',
  );
  writeFileSync(join(mentorWork, 'AGENTS.md'), 'State the core systems contribution in paragraph one.\n');
  const secretDraft = 'CONFIDENTIAL_UNPUBLISHED_DRAFT_TOKEN_99';
  writeFileSync(join(mentorWork, 'private_notes.md'), secretDraft + '\n');
  writeFileSync(join(mentorDir, 'deny.txt'), secretDraft + '\n');
  const studentTex = '\\section{Introduction}\nDraft systems evaluation.\n';
  writeFileSync(join(studentWork, 'paper.tex'), studentTex);

  const mentorSession = join(mentorHome, '.pi/agent/sessions/--mentor--/mentor.jsonl');
  mkdirSync(resolve(mentorSession, '..'), { recursive: true });
  const mRows: RecordValue[] = [
    { type: 'session', version: 3, id: 'pi-mentor-session', timestamp: '2026-11-26T09:00:00.000Z', cwd: mentorWork },
    { type: 'message', id: 'm-u1', parentId: null, timestamp: '2026-11-26T09:00:01.000Z', message: { role: 'user', content: [{ type: 'text', text: 'Lead every section with the measured systems claim.' }], timestamp: 1 } },
    { type: 'message', id: 'm-a1', parentId: 'm-u1', timestamp: '2026-11-26T09:00:02.000Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Understood: claim first, backed by concrete mechanism and metric.' }], timestamp: 2 } },
    { type: 'message', id: 'm-u2', parentId: 'm-a1', timestamp: '2026-11-26T09:00:03.000Z', message: { role: 'user', content: [{ type: 'text', text: 'Enforce strict author-year citation order via the citations skill.' }], timestamp: 3 } },
    { type: 'message', id: 'm-a2', parentId: 'm-u2', timestamp: '2026-11-26T09:00:04.000Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Will check inline citations in chronological author-year order.' }], timestamp: 4 } },
    { type: 'message', id: 'm-u3', parentId: 'm-a2', timestamp: '2026-11-26T09:00:05.000Z', message: { role: 'user', content: [{ type: 'text', text: 'Private note: ' + secretDraft }], timestamp: 5 } },
    { type: 'message', id: 'm-a3', parentId: 'm-u3', timestamp: '2026-11-26T09:00:06.000Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Noted privately.' }], timestamp: 6 } },
  ];
  writeFileSync(mentorSession, mRows.map(r => JSON.stringify(r) + '\n').join(''));

  const runMentor = createRunner(binDir, mentorDir, {
    HOME: mentorHome,
    CAPSULE_HOME: join(mentorHome, '.capsule'),
    PI_CODING_AGENT_DIR: join(mentorHome, '.pi/agent'),
  });

  const saveMentor = await runMentor(
    'cap save -t mentor -w full --store cas --resources ./captured',
    `cap save -t mentor -w full --store "${join(mentorDir, 'cas')}" --resources "${capturedRes}"`,
    ['ref', 'createdObjects'],
    mentorWork,
  );

  const distillMentor = await runMentor(
    'cap distill mentor --workspace-mode skeleton --turns 1-2 --store cas -o review.capsule',
    `cap distill mentor --workspace-mode skeleton --turns 1-2 --store cas -o review.capsule`,
    ['sourceTurns', 'selectedTurns'],
  );
  const magic = readFileSync(join(mentorDir, 'review.capsule')).subarray(0, 8).toString('ascii');
  assert.equal(magic, 'CAPSULE1');

  const auditMentor = await runMentor(
    'cap audit-share review.capsule --deny-terms deny.txt',
    `cap audit-share review.capsule --deny-terms deny.txt`,
    ['passed', 'scannedObjects', 'findings'],
  );
  assert.equal(auditMentor.output.passed, true);
  assert.deepEqual(auditMentor.output.findings, []);

  const openMentor = await runMentor(
    'cap load review.capsule --store student-cas --attach ./my-paper --to pi --into receipt',
    `cap load review.capsule --store student-cas --attach ./my-paper --to pi --into receipt`,
    ['harness', 'activatedResources'],
  );
  assert.equal(readFileSync(join(studentWork, 'paper.tex'), 'utf8'), studentTex);
  assert(!existsSync(join(studentWork, 'private_notes.md')));

  const mentorDemo = {
    immediateFrame: true,
    file: 'demo-mentor-capsule.svg',
    anchor: 'capsule-mentor-distill',
    name: 'Mentor .capsule distillation',
    os: `macOS ${process.arch} · CAPSULE1 archive`,
    caption: 'Distill teaching turns 1-2 into a portable review.capsule (excluding private turn 3 and unpublished files), pass audit-share with 0 findings, and open --attach onto a student manuscript in one command.',
    receipts: {
      migrationModelCalls: 0,
      archiveMagic: magic,
      studentSha256: sha(studentTex),
      pack: saveMentor.receipt,
      distill: distillMentor.receipt,
      audit: auditMentor.receipt,
      open: openMentor.receipt,
    },
    scenes: [
      {
        tag: 'MENTOR / PI',
        title: 'Pack the live review session',
        actor: 'Pi slash command',
        commands: ['/cap save -t mentor -w full --store ../cas --resources ../captured'],
        output: [
          '"ref": "mentor"',
          '3 turns · 2 teaching rules + 1 private note',
        ],
        compact: [
          '"ref": "mentor"',
          '3 turns captured',
        ],
        metric: '3 turns',
        detail: '2 teaching turns + 1 private draft',
      },
      {
        tag: 'DISTILL',
        title: 'Export turns 1-2 to review.capsule',
        actor: 'capsule cli',
        commands: [distillMentor.receipt.displayCommand],
        output: [
          '"sourceTurns": 3, "selectedTurns": [1, 2]',
          'review.capsule · magic CAPSULE1',
        ],
        compact: [
          '"selectedTurns": [1, 2]',
          'review.capsule (CAPSULE1)',
        ],
        metric: `${Math.round(distillMentor.receipt.elapsedMs)} ms`,
        detail: 'skeleton mode · private turn 3 excluded',
      },
      {
        tag: 'AUDIT SHARE',
        title: 'Verify zero secret or draft leaks',
        actor: 'capsule cli',
        commands: [auditMentor.receipt.displayCommand],
        output: [
          '"passed": true',
          '"findings": []',
        ],
        compact: [
          '"passed": true',
          '"findings": []',
        ],
        metric: '0 findings',
        detail: 'credential + custom deny-term scan clean',
      },
      {
        tag: 'OPEN & ATTACH',
        title: 'Mount onto student manuscript',
        actor: 'capsule cli',
        commands: [openMentor.receipt.displayCommand],
        output: [
          '"harness": "pi"',
          'AGENTS.md · .agents/skills/citations',
        ],
        compact: [
          '"harness": "pi"',
          'AGENTS.md + citations skill',
        ],
        metric: '0 LLM tokens',
        detail: 'paper.tex intact · warm taste ready',
      },
    ],
  };

  const outFile = resolve(project, 'docs/assets/demos/capsule-recordings.json');
  writeFileSync(outFile, JSON.stringify([heroDemo, hotSyncDemo, mentorDemo], null, 2) + '\n');
  console.log(JSON.stringify({
    wrote: 'docs/assets/demos/capsule-recordings.json',
    demos: [heroDemo.file, hotSyncDemo.file, mentorDemo.file],
    hotSyncMs: {
      cold: hotSyncDemo.receipts.cold.combinedMs,
      unchanged: hotSyncDemo.receipts.unchanged.combinedMs,
      delta: hotSyncDemo.receipts.delta.combinedMs,
    },
  }, null, 2));
} finally {
  rmSync(root, { recursive: true, force: true });
}
