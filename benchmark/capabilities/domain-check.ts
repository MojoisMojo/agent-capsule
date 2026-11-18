import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, join } from "node:path";

const pinned = {
  pi: "90ed3e3b14b58c48193a467e4d5af035570ce56d",
  dsh: "39163dd30f703a79079e2d2446545cff3c453738",
};
export const officeProfile = "Real DOCX/XLSX with tracked review and recalculated formulas (Pi → DSH)";
export const personalProfile =
  "Scoped calendar, preferences and idempotent reminders over loopback HTTP (DSH → Pi)";
const digest = (s: unknown) => assert(typeof s === "string" && /^[a-f0-9]{64}$/.test(s), "Missing SHA-256");
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
function verifyPackage(doc: any, owner: string, final: boolean) {
  const qty = owner === "Mentor" ? 2 : 4;
  for (const field of ["docxSha256", "xlsxSha256", "wordPartSha256", "workbookPartSha256"])
    digest(doc[field]);
  assert.equal(doc.owner, owner);
  assert.equal(doc.stage, final ? "finish" : "checkpoint");
  assert.deepEqual(doc.sheetNames, ["Rates", "Entries", "Review"]);
  assert.deepEqual(doc.styles, ["Title", "Normal", "Heading1", "BodyText", ...(final ? ["Heading2"] : [])]);
  assert.equal(doc.commentAnchored, true);
  assert.equal(doc.trackedInsert, final);
  assert.equal(doc.tableRows, final ? 2 : 1);
  assert.equal(doc.numberFormat, "#,##0.00;[Red](#,##0.00)");
  const formulas = ["=B2*VLOOKUP(A2,Rates!$A$2:$B$3,2,0)"];
  if (final) formulas.push("=B3*VLOOKUP(A3,Rates!$A$2:$B$3,2,0)");
  formulas.push("=SUM(Entries!C2:C" + (final ? 3 : 2) + ")");
  assert.deepEqual(doc.formulas, formulas);
  assert.equal(doc.computedTotal, qty * 11 + (final ? 21 : 0));
  assert.equal(doc.recalculatedTotal, qty * 19 + (final ? 21 : 0));
  assert.deepEqual(
    [doc.docxVersion, doc.openpyxlVersion, doc.formulaEngine],
    ["1.2.0", "3.1.5", "HyperFormula 3.1.0"],
  );
}
function verifyOffice(row: any, attach: boolean) {
  const r = row.result,
    owner = attach ? "Student" : "Mentor";
  assert.deepEqual([r.source, r.target, r.attached, r.skillDiscovered], ["pi", "dsh", attach, true]);
  assert.equal(row.scriptedHTTPRequests, 6);
  assert.deepEqual(
    row.nativeTurns.map((t: any) => [t.harness, t.tools]),
    [
      ["pi", ["read", "bash"]],
      ["dsh", ["read", "bash"]],
    ],
  );
  verifyPackage(r.sourceDocs, "Mentor", false);
  verifyPackage(r.before, owner, false);
  verifyPackage(r.after, owner, true);
  for (const field of ["docxSha256", "xlsxSha256", "wordPartSha256"])
    assert.notEqual(r.before[field], r.after[field]);
  if (attach) {
    assert.equal(r.audit.passed, true);
    assert.equal(r.audit.image, r.image);
    assert(r.audit.scannedObjects > 0);
    assert.deepEqual(r.audit.findings, []);
    assert.deepEqual(r.before, r.studentBefore);
    assert.notEqual(r.before.docxSha256, r.sourceDocs.docxSha256);
    assert.notEqual(r.before.xlsxSha256, r.sourceDocs.xlsxSha256);
    assert.deepEqual(r.removedDocumentObjects, [r.sourceDocs.docxSha256, r.sourceDocs.xlsxSha256]);
  } else {
    assert.deepEqual(r.before, r.sourceDocs);
  }
  digest(r.archiveSha256);
}
function verifyAgenda(row: any) {
  const r = row.result;
  assert.deepEqual([r.source, r.target], ["dsh", "pi"]);
  assert.equal(r.revokedSourceRejected, true);
  assert.equal(r.otherAccountRejected, true);
  assert.equal(r.stateStore, "sqlite-reopened");
  assert.equal(r.sourceCredentialAbsent, true);
  assert(r.checkedObjects > 0);
  assert.deepEqual(r.preflight, {
    image: r.image,
    services: [
      {
        id: "agenda",
        accountScope: "team-demo",
        scopes: ["calendar.read", "preferences.read", "reminders.write"],
        sourceTimeZone: "Asia/Shanghai",
        receiverTimeZone: "America/Los_Angeles",
        timeZoneChanged: true,
      },
    ],
  });
  const before = {
    id: "briefing-17",
    when: "2027-01-21T02:00:00Z",
    title: "Review the morning briefing",
    status: "pending",
  };
  assert.deepEqual(r.queued, { created: 1, reminders: [before], queue: ["briefing-17"], fired: [] });
  assert.deepEqual(r.finished, {
    created: 1,
    reminders: [{ ...before, status: "completed" }],
    queue: [],
    fired: [],
  });
  assert.deepEqual(
    r.requests.map((e: any) => [e.principal, e.method, e.path, e.status]),
    [
      ["source", "GET", "/preferences", 200],
      ["source", "GET", "/calendar", 200],
      ["source", "POST", "/reminders", 201],
      ["unauthorized", "GET", "/.well-known/agent-go-capabilities", 401],
      ["other-account", "GET", "/.well-known/agent-go-capabilities", 200],
      ["receiver", "GET", "/.well-known/agent-go-capabilities", 200],
      ["receiver", "GET", "/preferences", 200],
      ["receiver", "GET", "/calendar", 200],
      ["receiver", "POST", "/reminders", 200],
      ["receiver", "PATCH", "/reminders/briefing-17", 200],
    ],
  );
  assert.equal(row.scriptedHTTPRequests, 10);
  assert.deepEqual(
    row.nativeTurns.map((t: any) => [t.harness, t.tools]),
    [
      ["dsh", ["bash", "bash", "bash"]],
      ["dsh", []],
      ["pi", ["bash", "bash", "bash", "bash"]],
    ],
  );
}
export function validateDomainEvidence(evidence: any, root = resolve(import.meta.dir, "../..")) {
  assert.equal(evidence.format, "agent-go/domain-workflows/v1");
  assert.equal(evidence.sourceDrift, false);
  assert.deepEqual(evidence.runtimes, pinned);
  const inputs = [
    ...readdirSync(join(root, "src"))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => "src/" + f),
    "benchmark/native-coding/runtime.ts",
    ...readdirSync(join(root, "benchmark/domains")).map((f) => "benchmark/domains/" + f),
  ].sort();
  assert.deepEqual(Object.keys(evidence.sourceHashes).sort(), inputs);
  for (const filename of inputs)
    assert.equal(
      evidence.sourceHashes[filename],
      hash(readFileSync(join(root, filename))),
      "Domain evidence source drift " + filename,
    );
  assert.deepEqual(
    evidence.cases.map((r: any) => r.profile),
    ["office-full", "office-attach", "personal"],
  );
  for (const row of evidence.cases) {
    assert.deepEqual(
      [
        row.exitCode,
        row.timedOut,
        row.backend.name,
        row.backend.allowLocalBinding,
        row.backend.externalDomains,
      ],
      [0, false, "srt", true, []],
    );
    digest(row.backend.policySha256);
    assert(row.backend.version);
    digest(row.result.image);
    assert.deepEqual(Object.keys(row.rawHashes).sort(), [
      "provider-requests.json",
      "result.json",
      "stderr.txt",
      "stdout.txt",
    ]);
    for (const value of Object.values(row.rawHashes)) digest(value);
    assert.deepEqual(
      [row.migrationModelCalls, row.externalModelCalls, row.result.historyPreserved],
      [0, 0, true],
    );
    for (const t of row.nativeTurns) {
      digest(t.requestSha256);
      assert.equal(t.successfulResults, t.tools.length);
    }
    if (row.profile === "personal") verifyAgenda(row);
    else verifyOffice(row, row.profile === "office-attach");
  }
}
