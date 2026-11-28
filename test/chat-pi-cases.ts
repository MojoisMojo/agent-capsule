// Invoked inside the installed Pi SDK host and its normal slash dispatcher.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { withBundle } from '../src/bundle-view.ts';
import { codexRecord } from '../src/codex-rollout.ts';
import { auditShare } from '../src/share-audit.ts';

interface PiHost {
  cwd: string;
  session: {
    prompt(text: string): Promise<void>;
    sessionManager: { getCwd(): string; getSessionId(): string };
  };
}
interface Notification { message: string; type: string }

export async function chatPiCases(root: string, host: PiHost, notifications: Notification[],
  payloads: unknown[], plan: (items: Array<'text' | 'write'>) => void) {
  const source = join(root, 'Paper source');
  const student = join(root, 'Student paper');
  const desktop = join(process.env.HOME!, 'Desktop');
  const logs = join(process.env.CODEX_HOME!, 'sessions', '2026', '11', '26');
  mkdirSync(logs, { recursive: true });

  function createCodexSession(cwd: string, title: string) {
    mkdirSync(cwd, { recursive: true });
    const id = randomUUID();
    const timestamp = new Date().toISOString();
    const rows = [
      codexRecord('session_meta', { id, cwd, timestamp, originator: 'Codex Desktop', cli_version: '0.166.0-alpha.6' }),
      codexRecord('event_msg', { type: 'task_started' }),
      codexRecord('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text: title }] }),
      codexRecord('event_msg', { type: 'user_message', message: title }),
      codexRecord('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Start with the strongest claim.' }] }),
      codexRecord('event_msg', { type: 'task_complete' }),
    ];
    writeFileSync(join(logs, 'rollout-' + id + '.jsonl'), rows.map(r => JSON.stringify(r) + '\n').join(''));
  }

  async function command(text: string, success = true) {
    const requests = payloads.length;
    const start = notifications.length;
    await host.session.prompt(text);
    assert.equal(payloads.length, requests, text + ' issued an inference request');
    const shown = notifications.slice(start);
    assert(shown.length, text + ' emitted no UI text');
    assert.equal(shown.some(note => note.type === 'error'), !success, JSON.stringify(shown));
    return shown.at(-1)!.message;
  }

  createCodexSession(source, 'Review the paper in two passes.');
  writeFileSync(join(source, 'main.tex'), 'a private source draft, never a shared resource');
  const recent = await command('/cap recent');
  const selection = /\[(\d+)\].*Review the paper in two passes/.exec(recent);
  assert(selection, recent);

  // Change discovery order after the user has seen the numbered list.
  createCodexSession(student, 'Resume the student project.');
  writeFileSync(join(student, 'student.tex'), 'A DIFFERENT MANUSCRIPT');
  await command('/cap grab ' + selection[1]);
  assert.equal(host.cwd, source);
  assert.equal(host.session.sessionManager.getCwd(), source);
  plan(['write', 'text']);
  const prior = payloads.length;
  await host.session.prompt('Continue the review with a local file.');
  assert.equal(payloads.length - prior, 2);
  assert.match(JSON.stringify(payloads[prior]), /Start with the strongest claim/);
  assert.match(readFileSync(join(source, 'continued.txt'), 'utf8'), /MARKER-ORCHID/);
  assert(!existsSync(join(student, 'continued.txt')));

  const notice=await command('/cap eject --to dsh');
  assert.match(notice,/Waiting for the Capsule Desktop plugin/);
  const id=/session-[a-f0-9-]{36}/.exec(notice)?.[0];assert(id,notice);
  const pending=join(process.env.DSH_HOME!,'capsule-imports','pending',id);
  const job=JSON.parse(readFileSync(join(pending,'request.json'),'utf8'));
  assert.equal(job.workspace,source);assert.equal(job.cross,true);
  assert.match(readFileSync(join(pending,'session.jsonl'),'utf8'),/Start with the strongest claim/);

  const archive = join(desktop, 'paper-reviewer.capsule');
  await command('/cap export paper-reviewer');
  await withBundle(archive, undefined, (store, id) => {
    const report = auditShare(store, id);
    assert(report.passed, JSON.stringify(report.findings));
    assert.equal(store.image(id).workspaceMode, 'skeleton');
  });

  await command('/capsule pull-workspace "' + student + '"');
  assert.equal(host.cwd, student);

  async function checkAttach(instruction: string) {
    const before = host.session.sessionManager.getSessionId();
    await command(instruction);
    assert.notEqual(host.session.sessionManager.getSessionId(), before);
    assert.equal(host.cwd, student);
    assert.equal(host.session.sessionManager.getCwd(), student);
    assert.equal(readFileSync(join(student, 'student.tex'), 'utf8'), 'A DIFFERENT MANUSCRIPT');
    assert(!existsSync(join(student, 'main.tex')));
  }
  await checkAttach('/cap import "' + archive + '"');

  let downloads = 0;
  const server = createServer((request, response) => {
    if (request.url !== '/paper-reviewer.capsule') {
      response.writeHead(404).end();
      return;
    }
    downloads++;
    response.writeHead(200, { 'content-type': 'application/octet-stream' });
    createReadStream(archive).pipe(response);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    await checkAttach('/cap grab http://127.0.0.1:' + address.port + '/paper-reviewer.capsule');
    assert(downloads > 0);
  } finally {
    server.closeAllConnections();
    server.close();
  }

  plan(['text']);
  await host.session.prompt('Record this private remote git@internal.example:lab/draft.git in my notes.');
  const rejected = await command('/cap export unsafe', false);
  assert.match(rejected, /git-remote/);
  assert(!existsSync(join(desktop, 'unsafe.capsule')));
  console.log(JSON.stringify({ stableRecentSelection: true, nativeToolContinuation: true, archiveAudit: true,
    localAndHttpAttach: true, rejectedRiskyExport: true, migrationRequests: 0 }));
}
