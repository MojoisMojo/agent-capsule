// This worker runs inside srt. All native prompts use a real loopback HTTP/SSE endpoint.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createBundle, unbundle } from "../../src/bundle.ts";
import { load, save } from "../../src/image.ts";
import { Store } from "../../src/store.ts";
import { preflightExternal } from "../../src/external-services.ts";
import { startHost } from "./host-process.ts";
import { auditShare } from "../../src/share-audit.ts";
import { dependency, startAgenda } from "./service.ts";

const [profile, root, pi, dsh, python, formulaModule] = process.argv.slice(2);
const source = join(root, "mentor"),
  sourceStore = new Store(join(root, "images")),
  targetStore = new Store(join(root, "received"));
mkdirSync(source, { recursive: true });
const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const scriptPath = ".agents/skills/review-ops/office.py";
const clientPath = ".agents/skills/agenda-ops/client.mjs";
const read = (path: string) => readFileSync(path);
const data = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
type Call = { name: string; args: Record<string, string> };
const replies: (Call | string)[] = [],
  requests: any[] = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 120,
  async fetch(req) {
    const body = await req.json();
    requests.push(body);
    const reply = replies.shift();
    if (!reply) return new Response("Unplanned inference call", { status: 500 });
    const wire =
      typeof reply === "string"
        ? { content: reply }
        : {
            tool_calls: [
              {
                index: 0,
                id: "op-" + requests.length,
                type: "function",
                function: { name: reply.name, arguments: JSON.stringify(reply.args) },
              },
            ],
          };
    const event = (delta: object, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({
        id: "domain-" + requests.length,
        created: 1,
        object: "chat.completion.chunk",
        model: "native-coding-fixture",
        choices: [{ index: 0, delta, finish_reason }],
      }) +
      "\n\n";
    return new Response(
      event({ role: "assistant", ...wire }, null) +
        event({}, typeof reply === "string" ? "stop" : "tool_calls") +
        "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  },
});
async function runtime(
  harness: "pi" | "dsh",
  cwd: string,
  phase: string,
  recovery?: ReturnType<typeof load>,
) {
  const runtime = harness === "pi" ? pi : dsh;
  const spec = join(root, phase + "-host.json");
  return startHost(spec, {
    runtime,
    harness,
    cwd,
    resources: join(root, phase + "-agent-dir"),
    stateRoot:
      harness === "dsh" && recovery
        ? resolve(dirname(recovery.session), "../..")
        : join(root, phase + "-sessions"),
    providerURL: server.url.href,
    ...(recovery ? { session: recovery.session, sessionId: recovery.sessionId } : {}),
  });
}
const nativeTurns: any[] = [];
async function turn(rt: any, prompt: string, plan: (Call | string)[]) {
  const start = requests.length,
    before = await rt.snapshot();
  replies.push(...plan);
  await rt.prompt(prompt);
  assert.equal(replies.length, 0);
  const after = await rt.snapshot();
  const calls = after.calls.slice(before.calls.length),
    results = after.results.slice(before.results.length);
  assert.equal(calls.length, plan.length - 1);
  assert.equal(results.length, calls.length);
  for (const item of results) assert.equal(item.isError, false, JSON.stringify(item).slice(0, 1500));
  for (const [i, call] of calls.entries()) {
    const request = requests[start + i];
    assert(request.tools.some((tool: any) => tool.function?.name === call.name));
    assert.deepEqual(call.args, (plan[i] as Call).args);
    assert(
      requests[start + i + 1].messages.some(
        (msg: any) => msg.role === "tool" && msg.tool_call_id === call.id,
      ),
    );
  }
  nativeTurns.push({
    harness: rt.harness,
    prompt,
    tools: calls.map((c: any) => c.name),
    requestSha256: hash(JSON.stringify(requests[start])),
    successfulResults: results.length,
  });
  return requests[start];
}
const shell = (command: string, harness: "pi" | "dsh"): Call => ({
  name: "bash",
  args: harness === "pi" ? { command } : { command, description: "Run the project workflow step" },
});
function migrate<T>(fn: () => T) {
  const n = requests.length,
    value = fn();
  assert.equal(n, requests.length);
  return value;
}
function workspaceDocs(cwd: string, operation: string, ...args: string[]) {
  return execFileSync(python, [join(import.meta.dir, "office.py"), operation, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
}
async function checkDocs(cwd: string, owner: string, stage: string) {
  const report = JSON.parse(workspaceDocs(cwd, "inspect", owner, stage));
  const { HyperFormula } = await import(pathToFileURL(formulaModule).href).then((m) =>
    m.HyperFormula ? m : m.default,
  );
  const hf = HyperFormula.buildFromSheets(report.sheets, { licenseKey: "gpl-v3" });
  try {
    const address = (sheet: string, row: number, col: number) => ({ sheet: hf.getSheetId(sheet), row, col });
    const total = () => hf.getCellValue(address("Review", 1, 1));
    const quantity = owner === "Mentor" ? 2 : 4;
    const expected = quantity * 11 + (stage === "finish" ? 21 : 0);
    assert.equal(total(), expected);
    const actual = total();
    hf.setCellContents(address("Rates", 1, 1), [[19]]);
    assert.equal(total(), expected + quantity * 8);
    return {
      wordPartSha256: report.wordPartSha256,
      workbookPartSha256: report.workbookPartSha256,
      docxSha256: hash(read(join(cwd, "review.docx"))),
      xlsxSha256: hash(read(join(cwd, "budget.xlsx"))),
      owner,
      stage,
      styles: report.styles,
      commentAnchored: report.commentAnchored,
      trackedInsert: report.trackedInsert,
      tableRows: report.tableRows,
      sheetNames: Object.keys(report.sheets),
      formulas: report.sheets.Entries.slice(1)
        .map((r: any) => r[2])
        .concat(report.sheets.Review[1][1]),
      numberFormat: report.format,
      computedTotal: actual,
      recalculatedTotal: total(),
      docxVersion: report.docxVersion,
      openpyxlVersion: report.openpyxlVersion,
      formulaEngine: "HyperFormula " + HyperFormula.version,
    };
  } finally {
    hf.destroy();
  }
}
async function office() {
  const projectSkill = join(source, dirname(scriptPath));
  mkdirSync(projectSkill, { recursive: true });
  copyFileSync(join(import.meta.dir, "office.py"), join(source, scriptPath));
  copyFileSync(join(import.meta.dir, "office-skill.md"), join(projectSkill, "SKILL.md"));
  workspaceDocs(source, "init", "Mentor");
  const src = await runtime("pi", source, "source");
  const rule = "Anchor the reviewer comment to Evidence and use exact-match VLOOKUP against Rates.";
  try {
    await turn(src, rule, [
      { name: "read", args: { path: dirname(scriptPath) + "/SKILL.md" } },
      shell("python3 " + scriptPath + " checkpoint", "pi"),
      "Initial review saved.",
    ]);
  } finally {
    await src.dispose();
  }
  const sourceDocs = await checkDocs(source, "Mentor", "checkpoint");
  const captured = migrate(() =>
    save(sourceStore, {
      harness: "pi",
      workspace: source,
      runtime: pi,
      session: src.sessionFile,
      ref: "checkpoint",
    }),
  );
  let image = captured.image;
  let audit: ReturnType<typeof auditShare> | undefined;
  let removedDocumentObjects: string[] | undefined;
  const student = join(root, "student");
  if (profile === "office-attach") {
    const { legacyTemplate } = await import("../../scripts/legacy-template.ts");
    const distilled = await legacyTemplate(sourceStore, image, {
      workspaceMode: "skeleton",
      ref: "template",
      include: [dirname(scriptPath)],
    });
    image = distilled.image;
    audit = auditShare(sourceStore, image);
    assert(audit.passed, JSON.stringify(audit.findings));
    const shareGraph = sourceStore.reachable(image);
    assert(!shareGraph.has(captured.image));
    removedDocumentObjects = [sourceDocs.docxSha256, sourceDocs.xlsxSha256];
    const originalGraph = sourceStore.reachable(captured.image);
    for (const id of removedDocumentObjects) {
      assert(originalGraph.has(id));
      assert(!shareGraph.has(id));
    }
    mkdirSync(student);
    workspaceDocs(student, "init", "Student");
    workspaceDocs(student, "checkpoint");
  }
  const owner = profile === "office-attach" ? "Student" : "Mentor";
  const attachBefore = profile === "office-attach" ? await checkDocs(student, owner, "checkpoint") : null;
  const archive = join(root, "workflow.agb");
  const n = requests.length;
  await createBundle(sourceStore, image, archive, undefined, { public: profile === "office-attach" });
  await unbundle(targetStore, archive, { ref: "continuation" });
  const rec = load(
    targetStore,
    "continuation",
    join(root, "restored"),
    "dsh",
    profile === "office-attach" ? { attach: student, onConflict: "fail" } : {},
  );
  assert.equal(requests.length, n);
  if (profile === "office-attach") assert.equal(rec.workspace, student);
  const before = await checkDocs(rec.workspace, owner, "checkpoint");
  assert.deepEqual(before, attachBefore ?? sourceDocs);
  const rt = await runtime("dsh", rec.workspace, "target", rec);
  try {
    assert(
      (await rt.snapshot()).skills.some((s: any) => s.name === "review-ops"),
      "Project review skill missing in target SDK",
    );
    const req = await turn(rt, "Continue the document review and record the final decision and totals.", [
      { name: "read", args: { file_path: dirname(scriptPath) + "/SKILL.md" } },
      shell("python3 " + scriptPath + " finish", "dsh"),
      "Review complete.",
    ]);
    assert(JSON.stringify(req.messages).includes(rule));
  } finally {
    await rt.dispose();
  }
  return {
    source: "pi",
    target: "dsh",
    image,
    sourceDocs,
    before,
    after: await checkDocs(rec.workspace, owner, "finish"),
    historyPreserved: true,
    ...(removedDocumentObjects ? { removedDocumentObjects, studentBefore: attachBefore, audit } : {}),
    skillDiscovered: true,
    attached: profile === "office-attach",
    archiveSha256: hash(read(archive)),
  };
}
async function personal() {
  const agenda = await startAgenda(join(root, "authorized-service.sqlite"));
  const skill = join(source, dirname(clientPath));
  mkdirSync(skill, { recursive: true });
  copyFileSync(join(import.meta.dir, "personal-client.mjs"), join(source, clientPath));
  writeFileSync(
    join(skill, "SKILL.md"),
    "---\nname: agenda-ops\ndescription: Query preferences and calendar, schedule or complete a reminder using the local authorized client.\n---\nUse the same idempotency_key across handoffs. Check outstanding operations before completing.\n",
  );
  data(join(source, ".agentgo-services.json"), { version: 1, services: [dependency] });
  data(join(source, "auth.json"), { access_token: agenda.source });
  const bindingFile = join(root, "receiver-bindings.json");
  data(bindingFile, { version: 1, bindings: { agenda: { url: agenda.url, tokenEnv: "AGENDA_ACCESS" } } });
  process.env.AGENDA_BINDING_FILE = bindingFile;
  process.env.AGENDA_ACCESS = agenda.source;
  const cmd = (harness: "pi" | "dsh", op: string) => shell("bun " + clientPath + " " + op, harness);
  const instruction =
    "Use a concise summary, read the preference memory and calendar, then queue the briefing reminder with idempotency key briefing-17.";
  try {
    const rt = await runtime("dsh", source, "source");
    try {
      await turn(rt, instruction, [
        cmd("dsh", "preferences"),
        cmd("dsh", "calendar"),
        cmd("dsh", "schedule"),
        "The reminder briefing-17 is pending.",
      ]);
      // A synthetic stray bearer represents an accidentally logged credential.
      await turn(rt, "Redact this synthetic diagnostic on export: Bearer " + agenda.source, [
        "Diagnostic noted.",
      ]);
    } finally {
      await rt.dispose();
    }
    agenda.tick(Date.parse("2027-01-21T01:59:00Z"));
    const queued = agenda.snapshot();
    assert.equal(queued.created, 1);
    assert.deepEqual(queued.queue, ["briefing-17"]);
    const requestCount = requests.length,
      serviceCount = agenda.journal.length;
    const { image } = save(sourceStore, {
      harness: "dsh",
      workspace: source,
      runtime: dsh,
      session: rt.sessionFile,
      ref: "agenda",
    });
    const archive = join(root, "agenda.agb");
    await createBundle(sourceStore, image, archive);
    await unbundle(targetStore, archive, { ref: "agenda" });
    const rec = load(targetStore, "agenda", join(root, "restored"), "pi");
    assert.deepEqual(rec.externalServices, [dependency]);
    assert(!existsSync(join(rec.workspace, "auth.json")));
    const outgoing = targetStore.reachable(image);
    for (const id of outgoing)
      assert(!targetStore.get(id).includes(agenda.source), "Source token in a reachable object");
    assert(!read(archive).includes(agenda.source));
    assert.equal(requests.length, requestCount);
    assert.equal(agenda.journal.length, serviceCount);
    agenda.reopen();
    assert.deepEqual(agenda.snapshot(), queued);
    agenda.revoke();
    await assert.rejects(preflightExternal(targetStore, "agenda", bindingFile), /401/);
    process.env.AGENDA_ACCESS = agenda.other;
    await assert.rejects(preflightExternal(targetStore, "agenda", bindingFile), /account scope mismatch/);
    process.env.AGENDA_ACCESS = agenda.receiver;
    const preflight = await preflightExternal(targetStore, "agenda", bindingFile);
    assert.deepEqual(preflight.services, [
      {
        id: "agenda",
        accountScope: dependency.accountScope,
        scopes: dependency.scopes,
        sourceTimeZone: dependency.timeZone,
        receiverTimeZone: "America/Los_Angeles",
        timeZoneChanged: true,
      },
    ]);
    assert.deepEqual(agenda.snapshot(), queued);
    assert.equal(requests.length, requestCount);
    const target = await runtime("pi", rec.workspace, "target", rec);
    try {
      const req = await turn(
        target,
        "Review pending agenda operations. Retry the reminder transaction after reconnect, then mark it complete.",
        [
          cmd("pi", "preferences"),
          cmd("pi", "calendar"),
          cmd("pi", "schedule"),
          cmd("pi", "complete"),
          "Briefing closed.",
        ],
      );
      const history = JSON.stringify(req.messages);
      assert(
        history.includes("briefing-17") &&
          history.includes("pending") &&
          history.includes("concise") &&
          !history.includes(agenda.source),
      );
    } finally {
      await target.dispose();
    }
    agenda.tick(Date.parse("2027-01-21T03:00:00Z"));
    const finished = agenda.snapshot();
    assert.deepEqual(finished.fired, []);
    assert.equal(finished.created, 1);
    assert.equal(finished.reminders.length, 1);
    assert.equal(finished.reminders[0].status, "completed");
    assert.deepEqual(finished.queue, []);
    assert(agenda.journal.some((row) => row.principal === "source" && row.status === 201));
    assert(
      agenda.journal.some(
        (row) => row.principal === "receiver" && row.method === "POST" && row.status === 200,
      ),
    );
    return {
      source: "dsh",
      target: "pi",
      image,
      queued,
      finished,
      preflight,
      requests: agenda.journal,
      revokedSourceRejected: true,
      otherAccountRejected: true,
      stateStore: "sqlite-reopened",
      sourceCredentialAbsent: true,
      checkedObjects: outgoing.size,
      historyPreserved: true,
    };
  } finally {
    agenda.close();
    delete process.env.AGENDA_ACCESS;
    delete process.env.AGENDA_BINDING_FILE;
  }
}
try {
  const result = profile === "personal" ? await personal() : await office();
  data(join(root, "result.json"), {
    profile,
    result,
    nativeTurns: nativeTurns.map(({ prompt, ...rest }) => rest),
    migrationModelCalls: 0,
    externalModelCalls: 0,
    scriptedHTTPRequests: requests.length,
  });
} finally {
  data(join(root, "provider-requests.json"), requests);
  server.stop(true);
}
