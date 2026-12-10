import { afterEach, expect, mock, test } from 'bun:test';
import { createServer } from 'node:http';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CAPSULE_MAGIC, LEGACY_AGB_MAGIC, createBundle, unbundle } from '../src/bundle.ts';
import { capsuleHome, storeDirectory, storePath } from '../src/cli-paths.ts';
import { distill } from '../src/distill.ts';
import { captureExternalServices, preflightExternal } from '../src/external-services.ts';
import { saveCapture } from '../src/image.ts';
import { loadPolicy } from '../src/policy.ts';
import { contentLength } from '../src/registry-wire.ts';
import { serveRegistry } from '../src/registry-server.ts';
import { auditShare } from '../src/share-audit.ts';
import { pathToFileURL } from 'node:url';
import { Store } from '../src/store.ts';
import type { Capture } from '../src/types.ts';

const project = resolve(import.meta.dir, '..');
const cli = join(project, 'src/cli.ts');
const setup = join(project, 'examples/quickstart/setup.ts');
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDir(prefix = 'capsule-rebrand-') {
  const dir = realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), prefix)));
  roots.push(dir);
  return dir;
}

test('CAPSULE1 (43 41 50 53 55 4c 45 31) and legacy AGB1 dual-magic bundles encode and decode seamlessly', async () => {
  expect(CAPSULE_MAGIC.toString('hex')).toBe('43415053554c4531');
  expect(LEGACY_AGB_MAGIC.toString('hex')).toBe('414742310d0a1a0a');

  const root = tempDir();
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'note.md'), 'Skills are written; Capsules are lived.\n');
  const session = join(root, 'session.jsonl');
  const nativeRows = [
    { type: 'session', version: 3, id: 'cap-magic', cwd: workspace, timestamp: '2026-01-01T00:00:00Z' },
    { type: 'message', id: 'm1', parentId: null, timestamp: '2026-01-01T00:00:01Z', message: { role: 'user', content: [{ type: 'text', text: 'seal this state' }] } },
    { type: 'message', id: 'm2', parentId: 'm1', timestamp: '2026-01-01T00:00:02Z', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'sealed' }] } },
  ];
  const capture: Capture = {
    harness: 'pi',
    harnessVersion: '1.5.2',
    native: nativeRows.map(row => JSON.stringify(row) + '\n').join(''),
    context: { messages: [{ role: 'user', content: 'seal this state' }, { role: 'assistant', content: [{ type: 'text', text: 'sealed' }] }] },
    model: { provider: 'fixture', modelId: 'fixture' },
    notes: [],
  };
  writeFileSync(session, capture.native);
  const store = new Store(join(root, 'store'));
  saveCapture(store, capture, { workspace, session, ref: 'raw' });
  const saved = distill(store, 'raw', { ref: 'v1', workspaceMode: 'skeleton', include: ['note.md'] });

  const capsuleFile = join(root, 'workflow.capsule');
  const agbFile = join(root, 'legacy.agb');
  const createdCap = await createBundle(store, 'v1', capsuleFile);
  const createdAgb = await createBundle(store, 'v1', agbFile);
  expect(createdCap.format).toBe('capsule');
  expect(createdAgb.format).toBe('agb');
  expect(readFileSync(capsuleFile).subarray(0, 8).equals(CAPSULE_MAGIC)).toBe(true);
  expect(readFileSync(agbFile).subarray(0, 8).equals(LEGACY_AGB_MAGIC)).toBe(true);
  // Payload after the 8-byte magic header is byte-for-byte identical.
  expect(readFileSync(capsuleFile).subarray(8).equals(readFileSync(agbFile).subarray(8))).toBe(true);

  const recvA = new Store(join(root, 'recv-a'));
  const recvB = new Store(join(root, 'recv-b'));
  const decodedCap = await unbundle(recvA, capsuleFile, { ref: 'from-capsule' });
  const decodedAgb = await unbundle(recvB, agbFile, { ref: 'from-agb' });
  expect(decodedCap.format).toBe('capsule');
  expect(decodedAgb.format).toBe('agb');
  expect(decodedCap.image).toBe(saved.image);
  expect(decodedAgb.image).toBe(saved.image);
  expect(auditShare(recvA, 'from-capsule').passed).toBe(true);
});

test('capsule pack, open (.capsule, .agb, Hub URL, ref), distill -o and eject --to work end-to-end', async () => {
  const root = tempDir();
  const home = join(root, 'home');
  const repo = join(root, 'repo');
  const codexSessions = join(home, '.codex', 'sessions', '2026', '11', '26');
  const capHome = join(root, 'cap-home');
  const env = { HOME: home, TMPDIR: root, PATH: process.env.PATH, CODEX_HOME: join(home, '.codex'), CAPSULE_HOME: capHome };

  expect(spawnSync(process.execPath, [setup, root], { env, encoding: 'utf8' }).status).toBe(0);
  mkdirSync(repo, { recursive: true });
  mkdirSync(codexSessions, { recursive: true });
  // Rewrite fixture cwd to repo
  const rollout = readFileSync(join(root, 'rollout.jsonl'), 'utf8').replaceAll(join(root, 'project'), repo);
  cpTree(join(root, 'project'), repo);
  writeFileSync(join(codexSessions, 'rollout-1.jsonl'), rollout);

  const runCli = (...args: string[]) => {
    const child = spawnSync(process.execPath, [cli, ...args], { cwd: repo, env, encoding: 'utf8' });
    if (child.status !== 0) throw new Error(`CLI failed (${args.join(' ')}): ${child.stderr || child.stdout}`);
    return JSON.parse(child.stdout);
  };

  // 1. capsule pack -o direct .capsule export
  const archive = join(root, 'exported.capsule');
  const packed = runCli('pack', 'ckpt', '-o', archive);
  expect(packed.ref).toBe('ckpt');
  expect(existsSync(archive)).toBe(true);
  expect(readFileSync(archive).subarray(0, 8).equals(CAPSULE_MAGIC)).toBe(true);
  expect(runCli('inspect', archive).id).toBe(packed.image);

  // 2. capsule distill ... -o review.capsule --public
  const distilledArchive = join(root, 'review.capsule');
  const distilled = runCli('distill', 'ckpt', '--ref', 'teaching', '--turns', '1', '--workspace-mode', 'skeleton', '--public', '-o', distilledArchive);
  expect(existsSync(distilledArchive)).toBe(true);
  expect(readFileSync(distilledArchive).subarray(0, 8).equals(CAPSULE_MAGIC)).toBe(true);
  expect(runCli('audit-share', distilledArchive).passed).toBe(true);

  // 3. capsule open <file.capsule> --attach <existing-project> --to claude in one step
  const cleanHome = join(root, 'clean-receiver');
  const cleanEnv = { HOME: home, TMPDIR: root, PATH: process.env.PATH, CAPSULE_HOME: cleanHome };
  const student = join(root, 'student-paper');
  mkdirSync(student);
  writeFileSync(join(student, 'draft.md'), '# Original draft\n');
  const openedChild = spawnSync(process.execPath, [cli, 'open', distilledArchive, '--attach', student, '--to', 'claude'], {
    cwd: student, env: cleanEnv, encoding: 'utf8',
  });
  if (openedChild.status !== 0) throw new Error(`open failed: ${openedChild.stderr || openedChild.stdout}`);
  const openedFile = JSON.parse(openedChild.stdout);
  expect(openedFile.harness).toBe('claude');
  expect(openedFile.workspace).toBe(student);
  expect(readFileSync(join(student, 'draft.md'), 'utf8')).toBe('# Original draft\n');
  expect(existsSync(join(student, 'CLAUDE.md'))).toBe(true);
  expect(openedFile.resume).toContain('claude --resume');

  // 4. capsule open <https://.../hub/systems-paper-reviewer.capsule> over HTTP static server
  const hubDir = resolve(project, 'test/fixtures/hub');
  const server = createServer((req, res) => {
    const file = join(hubDir, (req.url ?? '').replace(/^\/hub\//, ''));
    if (req.method !== 'GET' || !existsSync(file)) { res.writeHead(404).end(); return; }
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Missing loopback server');
  try {
    const attachUrlDir = join(root, 'url-paper');
    mkdirSync(attachUrlDir);
    writeFileSync(join(attachUrlDir, 'main.tex'), '\\section{Intro}\n');
    const execFileAsync = promisify(execFile);
    const urlOut = await execFileAsync(process.execPath, [
      cli, 'open', `http://127.0.0.1:${addr.port}/hub/systems-paper-reviewer.capsule`, '--attach', attachUrlDir, '--to', 'codex',
    ], { cwd: attachUrlDir, env: { ...cleanEnv, CAPSULE_HOME: join(root, 'url-home') }, encoding: 'utf8' });
    const parsedUrl = JSON.parse(urlOut.stdout);
    expect(parsedUrl.harness).toBe('codex');
    expect(parsedUrl.ref).toBe('systems-paper-reviewer');
    expect(readFileSync(join(attachUrlDir, 'main.tex'), 'utf8')).toBe('\\section{Intro}\n');
    expect(existsSync(join(attachUrlDir, '.agents/skills/evaluation-evidence/SKILL.md'))).toBe(true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
  }

  // 5. capsule eject --to pi / dsh
  const ejectedPi = runCli('eject', '--to', 'pi');
  expect(ejectedPi.restored.harness).toBe('pi');
  expect(ejectedPi.resume).toContain('pi --session ');
  const ejectedDsh = runCli('eject', 'ckpt', '--to', 'dsh');
  expect(ejectedDsh.restored.harness).toBe('dsh');
  expect(ejectedDsh.restored.registration.status).toBe('queued');
  expect(ejectedDsh.resume).toContain('Capsule Desktop plugin');
}, 30_000);

test('home, store, policy, external service and registry headers prioritize Capsule names with legacy fallback', async () => {
  const root = tempDir();
  const prevEnv: Record<string, string | undefined> = {};
  for (const k of ['HOME', 'CAPSULE_HOME', 'AGENT_GO_HOME', 'CAPSULE_STORE', 'AGENT_GO_STORE']) {
    prevEnv[k] = process.env[k];
    delete process.env[k];
  }
  try {
    const fakeHome = join(root, 'user-home');
    mkdirSync(fakeHome);
    process.env.HOME = fakeHome;
    // The default is stable even when either previous home exists.
    expect(capsuleHome()).toBe(join(fakeHome, '.agentcapsule'));
    expect(storePath()).toBe(join(fakeHome, '.agentcapsule', 'store'));
    mkdirSync(join(fakeHome, '.agent-go', 'store'), { recursive: true });
    mkdirSync(join(fakeHome, '.capsule'), { recursive: true });
    const legacyMarker=join(fakeHome,'.capsule','keep.txt');writeFileSync(legacyMarker,'existing data');
    expect(capsuleHome()).toBe(join(fakeHome, '.agentcapsule'));
    expect(readFileSync(legacyMarker,'utf8')).toBe('existing data');
    process.env.CAPSULE_HOME=join(fakeHome,'.capsule');
    expect(capsuleHome()).toBe(join(fakeHome,'.capsule'));
    delete process.env.CAPSULE_HOME;
    // Env precedence: CAPSULE_HOME > AGENT_GO_HOME, CAPSULE_STORE > AGENT_GO_STORE
    process.env.AGENT_GO_HOME = join(root, 'legacy-env');
    expect(capsuleHome()).toBe(join(root, 'legacy-env'));
    process.env.CAPSULE_HOME = join(root, 'primary-env');
    expect(capsuleHome()).toBe(join(root, 'primary-env'));
    process.env.AGENT_GO_STORE = join(root, 'legacy-store');
    expect(storeDirectory()).toBe(join(root, 'legacy-store'));
    process.env.CAPSULE_STORE = join(root, 'primary-store');
    expect(storeDirectory()).toBe(join(root, 'primary-store'));
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  // Policy files: .capsuleignore and .capsule-policy.json + fallback
  const ws = join(root, 'policy-ws');
  mkdirSync(ws);
  writeFileSync(join(ws, '.capsuleignore'), '*.scratch\n');
  writeFileSync(join(ws, '.capsule-policy.json'), JSON.stringify({ version: 1, rules: [{ pattern: 'build/**', action: 'omit' }] }));
  const policy = loadPolicy(ws);
  expect(policy.decide('foo.scratch', 'file').action).toBe('omit');
  expect(policy.decide('foo.scratch', 'file').source.file).toBe('.capsuleignore');
  expect(policy.decide('build/out.bin', 'file').action).toBe('omit');
  expect(policy.decide('build/out.bin', 'file').source.file).toBe('.capsule-policy.json');

  // External services: .capsule-services.json + .well-known/capsule-capabilities (+ fallback)
  writeFileSync(join(ws, '.capsule-services.json'), JSON.stringify({
    version: 1,
    services: [{ id: 'cal', accountScope: 'research', scopes: ['events.read'], timeZone: 'Asia/Shanghai' }],
  }));
  const capturedServices = captureExternalServices(ws);
  expect(capturedServices).toEqual([{ id: 'cal', accountScope: 'research', scopes: ['events.read'], timeZone: 'Asia/Shanghai' }]);

  const store = new Store(join(root, 'svc-store'));
  const session = join(root, 'svc-session.jsonl');
  const native = JSON.stringify({ type: 'session', version: 3, id: 'svc', cwd: ws, timestamp: '2026-01-01T00:00:00Z' }) + '\n';
  writeFileSync(session, native);
  const saved = saveCapture(store, { harness: 'pi', harnessVersion: '1.5.2', native, context: { messages: [] }, model: {}, notes: [] }, { workspace: ws, session });

  for (const wellKnown of ['/.well-known/capsule-capabilities', '/.well-known/agent-go-capabilities']) {
    const srv = createServer((req, res) => {
      if (req.url === wellKnown && req.headers.authorization === 'Bearer test-cap-token') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ version: 1, id: 'cal', accountScope: 'research', scopes: ['events.read'], timeZone: 'UTC' }));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>(done => srv.listen(0, '127.0.0.1', done));
    const port = (srv.address() as { port: number }).port;
    const bindings = join(root, `bindings-${port}.json`);
    writeFileSync(bindings, JSON.stringify({ version: 1, bindings: { cal: { url: `http://127.0.0.1:${port}`, tokenEnv: 'TEST_CAP_SVC_TOKEN' } } }));
    process.env.TEST_CAP_SVC_TOKEN = 'test-cap-token';
    try {
      const preflight = await preflightExternal(store, saved.image, bindings);
      expect(preflight.services[0]?.receiverTimeZone).toBe('UTC');
    } finally {
      delete process.env.TEST_CAP_SVC_TOKEN;
      srv.closeAllConnections();
      await new Promise<void>(done => srv.close(() => done()));
    }
  }

  // Registry object size headers: X-Capsule-Object-Size + X-Agent-Go-Object-Size
  expect(contentLength(new Headers({ 'x-capsule-object-size': '42' }), 1024, true)).toBe(42);
  expect(contentLength(new Headers({ 'x-agent-go-object-size': '42' }), 1024, true)).toBe(42);
  expect(() => contentLength(new Headers({ 'x-capsule-object-size': '42', 'x-agent-go-object-size': '43' }), 1024, true)).toThrow('mismatch');
  store.publish('pub', saved.image, null);
  const reg = serveRegistry(store, { hostname: '127.0.0.1', port: 0 });
  await reg.ready;
  try {
    const res = await fetch(`${reg.url}/v1/graphs/${saved.image}/objects/${saved.image}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-capsule-object-size')).toBeTruthy();
    expect(res.headers.get('x-capsule-object-size')).toBe(res.headers.get('x-agent-go-object-size'));
    await res.body?.cancel();
  } finally {
    reg.stop();
  }
});

test('Pi extension and DSH plugin register /capsule, /cap and legacy /go slash commands', async () => {
  mock.module('@earendil-works/pi-coding-agent', () => ({
    convertToLlm: (items: unknown) => items,
    VERSION: '1.5.2',
  }));
  const piEntry: any = await import(pathToFileURL(join(project, 'lib/pi.js')).href);
  const piRegistered: string[] = [];
  piEntry.default({
    on() {},
    registerCommand(name: string) { piRegistered.push(name); },
  });
  expect(piRegistered).toEqual(['capsule', 'cap', 'go']);

  const dshJs = readFileSync(join(project, 'lib/dsh.js'), 'utf8');
  expect(dshJs).toContain('var name = "agent-capsule"');
  expect(dshJs).toContain('for (const cmd of ["capsule", "cap", "go"])');
  const cordisPatch = readFileSync(join(project, 'integrations/dsh/cordis.patch.yml'), 'utf8');
  expect(cordisPatch).toContain('id: agent-capsule');
  expect(cordisPatch).toContain('name: agent-capsule/dsh');
});

function cpTree(from: string, to: string) {
  mkdirSync(to, { recursive: true });
  for (const entry of ['AGENTS.md', 'draft.md', 'mentor-private.txt', '.pi/skills/evidence-first/SKILL.md']) {
    const src = join(from, entry);
    if (!existsSync(src)) continue;
    const dst = join(to, entry);
    mkdirSync(resolve(dst, '..'), { recursive: true });
    copyFileSync(src, dst);
  }
}
