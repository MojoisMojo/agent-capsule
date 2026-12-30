// Invoked inside the installed Pi SDK host and its normal slash dispatcher.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, truncateSync, rmSync } from 'node:fs';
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
    const file=join(logs,'rollout-'+id+'.jsonl');
    writeFileSync(file,rows.map(r=>JSON.stringify(r)+'\n').join(''));
    return {id,file};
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

  const paper=createCodexSession(source, 'Review the paper in two passes.');
  writeFileSync(join(source, 'main.tex'), 'a private source draft, never a shared resource');
  const original=host.session.sessionManager.getSessionId();
  // No prior /cap command, global launcher, or file-based Skill is needed.
  plan(['text']);
  await host.session.prompt('用 cap 帮我汇总所有机器上的聊天记录，如果机器太多让我选择并确认。');
  const first=JSON.stringify(payloads.at(-1));
  assert(first.includes('lib/cli.js'));
  assert.equal(first.match(/skills\/agent-capsule\/recall\/README\.md/g)?.length,1);
  assert(!first.includes('sandbox_permissions') && !first.includes('ask_user_question'));
  assert(first.includes('MARKER-ORCHID'));
  assert(!first.includes('Review the paper'));
  assert(!existsSync(join(process.env.CAPSULE_HOME!,'history')));
  const recall=await command('/cap recall --local');
  assert(recall.includes(join(process.env.CAPSULE_HOME!,'history')),recall);
  assert(!recall.includes('Review the paper'),recall);
  plan(['text']);
  await host.session.prompt('Where was history collected?');
  const next=JSON.stringify(payloads.at(-1));
  assert(next.includes(join(process.env.CAPSULE_HOME!,'history')));
  assert(!next.includes('Review the paper'));
  assert(next.includes('lookup'));
  assert((await command('/cap history "review the paper" --role user')).includes('Review the paper'));
  assert((await command('/cap recall export -o pi.hcapsule')).includes('Exported'));
  assert((await command('/cap recall import pi.hcapsule')).includes('duplicates'));
  const scope=await command('/cap sessions --harness codex');
  assert(!scope.includes('Review the paper'),scope);
  const listing=await command('/cap sessions -a --grep "review the paper" --harness codex -n 1');
  const prefix=/^1 +([a-f0-9-]{6,}) +codex .*Review the paper/m.exec(listing)?.[1];
  assert(prefix && paper.id.startsWith(prefix) && !/^[1-9]\d*$/.test(prefix),listing);
  await command('/cap load 1',false);
  await command('/cap save 1 -t wrong --harness claude',false);
  await command('/cap save 1 -t wrong --dir .',false);
  assert.equal(host.session.sessionManager.getSessionId(),original);
  const backup=join(root,'paper backup.capsule');
  await command('/cap save 1 -t draft -o "'+backup+'"');
  await withBundle(backup,undefined,(store,id)=>{
    assert.equal(store.image(id).cwd,source);
    assert.equal(store.image(id).workspaceMode,'used');
  });
  const copied=join(root,'copy.capsule');
  const exportResult=await command('/cap export draft -o "'+copied+'"');
  await withBundle(copied,undefined,(_store,id)=>assert(exportResult.includes(id)));
  await command('/cap move 1 --image draft --to pi',false);
  await command('/cap move 1 --to pi --workspace all',false);
  const fresh=join(root,'new project');
  const moved=await command('/cap mv 1 --to pi --into "'+fresh+'"');
  assert(moved.includes('new project'),moved);
  assert.equal(readFileSync(join(fresh,'main.tex'),'utf8'),readFileSync(join(source,'main.tex'),'utf8'));
  await command('/cap move --image draft --to pi --into "'+fresh+'"');
  await command('/cap save '+paper.id+' -t by-id --dir "'+source+'" --workspace none');
  const push='/cap push by-id --to "'+join(root,'other store')+'" --expected absent';
  await command(push);
  await command(push,false);
  await command('/cap fork by-id --ref copy-of-selection');
  assert.match(await command('/cap images'),/copy-of-selection/);
  await command('/cap import -i "'+copied+'" --ref imported-copy');
  assert.match(await command('/cap images'),/imported-copy/);
  await command('/cap pull by-id --from "'+join(root,'other store')+'" --ref pulled');
  assert.match(await command('/cap images'),/pulled/);
  assert.equal(host.session.sessionManager.getSessionId(),original);
  const changed=createCodexSession(student,'This conversation will change.');
  await command('/cap sessions -a --grep "conversation will change"');
  writeFileSync(changed.file,readFileSync(changed.file,'utf8')+'\n');
  await command('/cap save 1 -t stale',false);
  await command('/cap move 1 --to pi',false);
  assert.doesNotMatch(await command('/cap images'),/stale/);
  for(const verb of ['commit','open','pack','switch','eject','recent']){
    const error=await command('/cap '+verb,false);
    assert(error.includes('Unknown command /cap '+verb),error);
  }
  const recent = await command('/cap');
  const selection = /\[(\d+)\] Codex .*Review the paper in two passes/.exec(recent);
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

  const planOutput=await command('/cap plan --workspace none --include main.tex');
  assert.match(planOutput,/"workspaceMode": "none"/);
  assert.match(planOutput,/main.tex/);
  const active=join(root,'current.capsule');
  await command('/cap save -t current -o "'+active+'" --workspace none');
  await withBundle(active,undefined,(store,id)=>{
    assert.equal(store.image(id).harness,'pi');
    assert.equal(store.image(id).workspaceMode,'none');
  });
  const notice=await command('/cap move --to dsh');
  assert.match(notice,/Waiting for the Capsule Desktop or Web plugin/);
  const id=/session-[a-f0-9-]{36}/.exec(notice)?.[0];assert(id,notice);
  const pending=join(process.env.DSH_HOME!,'capsule-imports','pending',id);
  const job=JSON.parse(readFileSync(join(pending,'request.json'),'utf8'));
  assert.equal(job.workspace,source);assert.equal(job.cross,true);
  assert.match(readFileSync(join(pending,'session.jsonl'),'utf8'),/Start with the strongest claim/);

  const archive = join(desktop, 'paper-reviewer.capsule');
  const missing=await command('/cap export missing -o "'+archive+'"',false);
  assert.match(missing,/Image not found/);
  await command('/cap export paper-reviewer',false);
  assert(!existsSync(archive));
  await command('/cap share paper-reviewer',false);
  mkdirSync(desktop,{recursive:true});
  await command('/cap save --share -t paper-reviewer -o "'+archive+'"');
  const distilled=join(root,'teaching.capsule');
  await command('/cap save --from current --share -t teaching --workspace none -o "'+distilled+'"');
  assert.match(await command('/cap audit "'+distilled+'"'),/"passed": true/);
  const cache=join(source,'fc-deltabox-probe','.venv'),bin=join(cache,'bin');
  mkdirSync(bin,{recursive:true});
  symlinkSync('/usr/bin/true',join(bin,'python'));
  for(let n=0;n<2000;n++)writeFileSync(join(cache,'cached-'+n),'unused');
  const large=join(cache,'cache.bin');
  writeFileSync(large,'');truncateSync(large,256*1024*1024);
  const fixture=join(source,'.agents','skills','review-fixture');
  mkdirSync(fixture,{recursive:true});
  writeFileSync(join(fixture,'SKILL.md'),'# Reviewer resources\nReview the public reference notes.\n');
  const external='.agents/skills/review-fixture/interpreter';
  symlinkSync('/usr/bin/true',join(source,external));
  // A kept resource exercises real CAS, audit and archive I/O after the venv
  // is pruned. Timers in the installed Pi host must run throughout that work.
  writeFileSync(join(fixture,'examples.txt'),'Public review example.\n'.repeat(512*1024));
  const noticeStart=notifications.length;
  const started=performance.now(),ticks=[started];
  const ticker=setInterval(()=>ticks.push(performance.now()),10);
  let exported:string;
  try{exported=await command('/cap save --share -o '+JSON.stringify(join(desktop,'paper-bulk.capsule')));}finally{clearInterval(ticker);}
  ticks.push(performance.now());
  const elapsed=ticks.at(-1)!-started;
  const maxGap=Math.max(...ticks.slice(1).map((value,i)=>value-ticks[i]));
  assert.match(notifications[noticeStart].message,/Exporting capsule/);
  assert.match(exported,/Skipped \d+ external symlink/);
  assert(exported.includes(external),exported);
  assert(ticks.length>4 && maxGap<Math.max(150,elapsed/2),JSON.stringify({elapsed,maxGap,ticks:ticks.length}));
  console.log(JSON.stringify({exportMs:Math.round(elapsed),maxTimerGapMs:Math.round(maxGap),ticks:ticks.length}));
  assert(existsSync(join(desktop,'paper-bulk.capsule')));
  const strict=await command('/cap save --share --strict-symlinks -o '+JSON.stringify(join(desktop,'strict.capsule')),false);
  assert.match(strict,/Remove --strict-symlinks/);
  assert(!existsSync(join(desktop,'strict.capsule')));
  rmSync(cache,{recursive:true});rmSync(fixture,{recursive:true});
  await withBundle(archive, undefined, (store, id) => {
    const report = auditShare(store, id);
    assert(report.passed, JSON.stringify(report.findings));
    assert.equal(store.image(id).workspaceMode, 'none');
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
  const beforeImport=host.session.sessionManager.getSessionId();
  const imported=await command('/cap import "'+archive+'"');
  assert.match(imported,/Ref paper-reviewer/);
  assert.equal(host.session.sessionManager.getSessionId(),beforeImport);
  assert.match(await command('/cap images'),/paper-reviewer/);
  await command('/cap load paper-reviewer',false);
  await checkAttach('/cap load paper-reviewer --attach .');
  await checkAttach('/cap load "'+archive+'" --here');
  await checkAttach('/cap load @"'+archive+'" --here');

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
    await checkAttach('/cap load http://127.0.0.1:' + address.port + '/paper-reviewer.capsule --here');
    await checkAttach('/cap grab http://127.0.0.1:' + address.port + '/paper-reviewer.capsule');
    assert(downloads > 0);
  } finally {
    server.closeAllConnections();
    server.close();
  }

  plan(['text']);
  await host.session.prompt('Record this private remote git@internal.example:lab/draft.git in my notes.');
  await command('/cap save --share -t clean');
  assert.match(await command('/cap audit clean'),/"passed": true/);
  const warning=await command('/cap save --share -p remap -t unsafe');
  assert.match(warning,/Git remote addresses/);
  assert.doesNotMatch(warning,/internal\.example/);
  const review=await command('/cap audit unsafe');
  assert.match(review,/git-remote/);
  await command('/cap export unsafe -o '+JSON.stringify(join(desktop,'unsafe.capsule')));
  assert(existsSync(join(desktop,'unsafe.capsule')));
  console.log(JSON.stringify({ stableRecentSelection: true, nativeToolContinuation: true, archiveAudit: true,
    localAndHttpAttach: true, optionalAudit: true, migrationRequests: 0 }));
}
