import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import { codingCases } from "../native-coding/cases.ts";

const sha = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
const digest = (s: unknown) => assert(typeof s === "string" && /^[a-f0-9]{64}$/.test(s), "Missing SHA-256");
const seedStatus = "M  src/slug/core.mjs\n";
const completedStatus = " M lib/slug/format.mjs\nM  src/slug/core.mjs\n?? tests/regression.test.mjs\n";
export function validateRelayEvidence(
  report: any,
  mode: "replay" | "live",
  root = resolve(import.meta.dir, "../.."),
) {
  assert.deepEqual(
    [
      report.format,
      report.mode,
      report.model,
      report.platform,
      report.caseId,
      report.passed,
      report.sourceDrift,
    ],
    [
      "agent-go/tri-harness-relay/v1",
      mode,
      mode === "replay" ? "scripted-native-provider" : "deepseek-flash",
      "darwin-x64",
      "slug",
      true,
      false,
    ],
  );
  assert.equal(report.fixtureSha256, sha(JSON.stringify(codingCases.find((t) => t.id === "slug"))));
  const files = ["src", "benchmark/relay", "benchmark/native-coding"]
    .flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((f) => f.endsWith(".ts"))
        .map((f) => dir + "/" + f),
    )
    .concat("benchmark/probes/codex-host.ts")
    .sort();
  assert.deepEqual(Object.keys(report.sourceHashes).sort(), files);
  for (const file of files)
    assert.equal(
      report.sourceHashes[file],
      sha(readFileSync(join(root, file))),
      "Relay source drift " + file,
    );
  assert.deepEqual(report.harnesses, {
    pi: "90ed3e3b14b58c48193a467e4d5af035570ce56d",
    dsh: "39163dd30f703a79079e2d2446545cff3c453738",
    codex: {
      version: "0.135.0",
      binarySha256: "891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692",
      launcherSha256: "58ad17eb08ad645c967abfcaa233be391a0bda432f9b3c9bcf4c6c66d0b8fba7",
      platformArchiveSha256: "0d1413b2ef4114382cc185bc8adb44ebf146ed4aa8a8d69b097e5f5505e639e2",
    },
  });
  assert.deepEqual(
    report.routes.map((r: any) => r.order),
    [
      ["codex", "pi", "dsh"],
      ["dsh", "pi", "codex"],
    ],
  );
  let count = 0;
  for (const r of report.routes) {
    assert.equal(r.passed, true);
    assert.equal(r.legs.length, 3);
    assert.equal(r.transfers.length, 2);
    for (const [i, l] of r.legs.entries()) {
      assert.equal(l.harness, r.order[i]);
      assert.equal(l.stage, ["investigate", "edit-and-test", "verify"][i]);
      assert(l.nativeCalls.length > 0);
      assert.equal(l.nativeResultCount, l.nativeCalls.length);
      assert(l.requests.length >= 2);
      count += l.requests.length;
      for (const req of l.requests) {
        digest(req.requestSha256);
        digest(req.responseSha256);
        assert.equal(req.transport, l.harness === "codex" ? "responses" : "chat-completions");
      }
      assert.equal(l.allCallsSchemaValid, true);
      assert.equal(l.retainedSeed, true);
      assert.equal(l.retainedMiddle, true);
      digest(l.sessionSha256);
      digest(l.nativeResultSha256);
      digest(l.git.stagedSha256);
      digest(l.git.workingSha256);
      assert.equal(l.git.status, i === 0 ? seedStatus : completedStatus);
      assert.equal(l.testsPassed, i === 0 ? null : true);
      if (i === 0) {
        assert.equal(l.git.regressionSha256, null);
        assert.equal(l.operations.search, true);
        assert.equal(l.operations.localEdit, true);
        assert(l.nativeCalls.includes(l.harness === "codex" ? "apply_patch" : "edit"));
      }
      if (i === 1) {
        digest(l.git.regressionSha256);
        assert.equal(l.git.stagedSha256, r.legs[0].git.stagedSha256);
        assert.equal(l.operations.write, true);
        assert.equal(l.operations.localEdit, true);
        assert.equal(l.operations.testRunner, true);
        assert(l.nativeCalls.includes("edit") && l.nativeCalls.includes("write"));
      }
      if (i === 2) {
        assert.deepEqual(l.git, r.legs[1].git);
        for (const field of ["testRunner", "gitDiff", "gitStagedDiff"])
          assert.equal(l.operations[field], true);
      }
    }
    for (const [i, t] of r.transfers.entries()) {
      assert.deepEqual([t.from, t.to], [r.order[i], r.order[i + 1]]);
      assert.equal(t.parent, i ? r.transfers[i - 1].image : null);
      digest(t.image);
      digest(t.restoredSessionSha256);
      assert.equal(t.modelCalls, 0);
      assert.equal(t.sourceSessionSha256, r.legs[i].sessionSha256);
      assert.deepEqual(t.git, r.legs[i].git);
      assert.deepEqual(t.restoredGit, t.git);
    }
    assert.notEqual(r.transfers[0].image, r.transfers[1].image);
  }
  assert.equal(report.providerRequests, count);
  assert.equal(report.externalModelRequests, mode === "replay" ? 0 : count);
  assert.equal(report.policies.filter((p: any) => p.localNetwork).length, 6);
  assert(report.policies.some((p: any) => !p.localNetwork));
  for (const r of report.routes)
    assert.equal(
      report.policies.filter((p: any) => p.localNetwork && p.route === r.order.join("-")).length,
      3,
    );
  for (const p of report.policies) {
    assert(["codex-pi-dsh", "dsh-pi-codex"].includes(p.route));
    digest(p.policySha256);
    assert.deepEqual([p.backend, p.exitCode, p.externalDomains], ["srt", 0, []]);
  }
}
