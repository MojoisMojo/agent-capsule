// Live prompts and the native processes that can execute their tools stay inside srt.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { startHost } from "../domains/host-process.ts";
import { auditShare } from "../../src/share-audit.ts";
import { Store } from "../../src/store.ts";
import { distill } from "../../src/distill.ts";
import { save, load } from "../../src/image.ts";
import { createBundle, unbundle } from "../../src/bundle.ts";
import { pushRegistry, pullRegistry, serveRegistry } from "../../src/registry.ts";

const [root, pi, dsh, broker, model] = process.argv.slice(2);
const sha = (s: Buffer | string) => createHash("sha256").update(s).digest("hex");
const rules = [
  'For this collaboration, every newly written result paragraph must begin with the literal two words "We observed". Acknowledge this convention briefly without using tools.',
  'Our house terminology is "session handoff". Always use exactly that term for transferring a running session, never "migration". Acknowledge briefly without using tools.',
  "Typeset every numeric latency in inline LaTeX math with a thin space before a roman unit, for example $7\\,\\mathrm{ms}$. Use the number measured in the experiment. Acknowledge briefly without using tools.",
];
const privateFile = "mentor_private.tex";
const privateText = "The violet lighthouse rewards each tide with a silver manuscript.";
const teacher = join(root, "teacher"),
  student = join(root, "student");
mkdirSync(teacher);
mkdirSync(student);
const preamble = "\\documentclass{article}\n\\begin{document}\n",
  end = "\\end{document}\n";
writeFileSync(join(teacher, privateFile), preamble + privateText + "\n" + end);
const studentPrefix = preamble + "\\section{Field report}\nAll specimens were counted independently.\n";
const original = studentPrefix + end;
const studentFile = join(student, "student_paper.tex");
writeFileSync(studentFile, original);
const from = new Store(join(root, "source-images")),
  atReceiver = new Store(join(root, "recipient-images"));
const journal: any[] = [];
const phase = (s: string) => writeFileSync(join(root, "phase.txt"), s);
async function runTurn(host: any, prompt: string) {
  const before = await host.snapshot();
  await host.prompt(prompt);
  const after = await host.snapshot();
  const calls = after.calls.slice(before.calls.length),
    results = after.results.slice(before.results.length);
  assert.equal(results.length, calls.length);
  assert(
    results.every((r: any) => !r.isError),
    "Native tool failed",
  );
  journal.push({
    harness: host.harness,
    promptSha256: sha(prompt),
    tools: calls.map((c: any) => c.name),
    successfulResults: results.length,
  });
  return calls;
}
const opts = (harness: "pi" | "dsh", cwd: string) => ({
  runtime: harness === "pi" ? pi : dsh,
  harness,
  cwd,
  resources: join(root, harness + "-resources"),
  stateRoot: join(root, harness + "-state"),
  providerURL: broker + "/" + harness + "/v1",
  modelId: model,
  system: "Assist the author by editing their LaTeX paper with your native file tools.",
});
phase("source");
const src = await startHost(join(root, "pi-spec.json"), opts("pi", teacher));
try {
  for (const rule of rules) await runTurn(src, rule);
  const donorTurn =
    "Read " +
    privateFile +
    " and insert a concise result paragraph before the closing document tag, reporting a transfer between two workstations lasting 7 milliseconds. Follow the three house rules we established. Preserve all existing text.";
  const tools = await runTurn(src, donorTurn);
  assert(
    tools.some((c: any) => ["edit", "write", "bash"].includes(c.name)),
    "No source editor called",
  );
  const edited = readFileSync(join(teacher, privateFile), "utf8");
  assert(
    edited.includes(privateText) &&
      edited.includes("We observed") &&
      edited.includes("session handoff") &&
      edited.includes("$7\\,\\mathrm{ms}$"),
  );
} finally {
  await src.dispose();
}
phase("migration");
const source = save(from, {
  harness: "pi",
  session: src.sessionFile,
  workspace: teacher,
  runtime: pi,
  ref: "instance",
});
const denyTerms = [privateFile, privateText];
const rejected = auditShare(from, source.image, { denyTerms });
assert(!rejected.passed && rejected.findings.some((f) => f.rule === "deny-term"));
const template = distill(from, source.image, {
  workspaceMode: "none",
  ref: "house-style",
  turns: "1-3",
}).image;
const audit = auditShare(from, template, { denyTerms });
assert(audit.passed, JSON.stringify(audit.findings));
const closure = from.reachable(template);
for (const id of closure) {
  const bytes = from.get(id);
  for (const term of denyTerms) assert(!bytes.includes(term));
}
assert(!closure.has(source.image));
assert(!closure.has(sha(readFileSync(join(teacher, privateFile)))));
const agb = join(root, "style.agb");
await createBundle(from, template, agb, undefined, { public: true, denyTerms });
const transit = new Store(join(root, "bundle-store"));
await unbundle(transit, agb, { ref: "workflow" });
const writeToken = randomUUID(),
  readToken = randomUUID();
const registry = serveRegistry(new Store(join(root, "registry")), { port: 0, writeToken, readToken });
try {
  await pushRegistry(transit, "workflow", registry.url, "rules", {
    public: true,
    denyTerms,
    expected: null,
    token: writeToken,
  });
  await pullRegistry(atReceiver, "rules", registry.url, "workflow", { expected: null, token: readToken });
} finally {
  registry.stop();
}
assert.equal(atReceiver.readRef("workflow"), template);
const restored = load(atReceiver, "workflow", join(root, "resume"), "dsh", {
  attach: student,
  onConflict: "fail",
});
assert.equal(restored.workspace, student);
assert.notEqual(restored.sessionId, src.sessionId);
assert.equal(readFileSync(studentFile, "utf8"), original);
assert(!existsSync(join(student, privateFile)));
phase("target");
const target = await startHost(join(root, "dsh-spec.json"), {
  ...opts("dsh", student),
  session: restored.session,
  sessionId: restored.sessionId,
  stateRoot: resolve(dirname(restored.session), "../.."),
});
const task =
  "Read student_paper.tex and insert one result paragraph immediately before the closing document tag about transferring the running session to a second laptop in 12 milliseconds. Use the editorial conventions we agreed earlier. Keep the existing manuscript byte-for-byte intact.";
try {
  const performed = await runTurn(target, task);
  assert(performed.some((c: any) => ["edit", "write", "bash"].includes(c.name)));
} finally {
  await target.dispose();
}
const after = readFileSync(studentFile, "utf8");
assert(after.startsWith(studentPrefix) && after.endsWith(end));
const added = after.slice(studentPrefix.length, -end.length).trim();
assert(added.length > 0 && !added.includes("\n\n"));
assert(/^We observed\b/.test(added), "Result opening");
assert(added.includes("session handoff") && !/\bmigrat(e|ion|ed)\b/i.test(added), "House term");
assert(added.includes("$12\\,\\mathrm{ms}$") && !/\b12\s*(ms|milliseconds?)\b/i.test(added), "LaTeX unit");
const result = {
  source: "pi",
  target: "dsh",
  sourceImage: source.image,
  template,
  transport: ["public-agb", "public-registry"],
  rejectedSource: rejected.findings.map((f) => f.rule),
  audit: { passed: audit.passed, scannedObjects: audit.scannedObjects, findings: audit.findings },
  physicallyScanned: closure.size,
  privateOccurrences: 0,
  originalImageReachable: false,
  sourceSessionSha256: sha(src.sessionId),
  targetSessionSha256: sha(restored.sessionId),
  studentBeforeSha256: sha(original),
  studentAfterSha256: sha(after),
  preservedPrefixSha256: sha(studentPrefix),
  preservedSuffixSha256: sha(end),
  studentOriginalPreserved: true,
  keptTeachingTurns: [1, 2, 3],
  removedPrivateTurn: 4,
  continuation: added,
  targetPrompt: task,
  ruleChecks: { prefix: true, term: true, unit: true },
  nativeTurns: journal,
};
writeFileSync(join(root, "result.json"), JSON.stringify(result, null, 2) + "\n");
phase("complete");
