// Terminal leg: resume the actual target runtime and verify the native test and Git results.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { gitProof } from "./git-proof.ts";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createCodexRuntime } from "../native-coding/codex-runtime.ts";
import { createNativeRuntime } from "../native-coding/runtime.ts";
import { codingCases, corePath, helperPath } from "../native-coding/cases.ts";
const job = JSON.parse(readFileSync(process.argv[2], "utf8")),
  rec = job.recovery,
  cwd = rec.workspace;
const task = codingCases.find((c) => c.id === job.caseId)!;
const git = (...args: string[]) => execFileSync("git", ["-C", cwd, ...args]);
const snapshotGit = () => gitProof(cwd);
const initial = snapshotGit();
assert.deepEqual(initial, job.expectedGit);
const rt =
  job.harness === "codex"
    ? createCodexRuntime(job, cwd)
    : await createNativeRuntime({
        runtime: job.runtime,
        harness: job.harness,
        cwd,
        resources: rec.resources ?? join(job.directory, "resources"),
        stateRoot: resolve(dirname(rec.session), "../.."),
        providerURL: job.providerURL,
        modelId: job.modelId,
        session: rec.session,
        sessionId: rec.sessionId,
        rgPath: job.rgPath,
      });
try {
  const before = await rt.snapshot();
  await rt.prompt(
    "Third and final handoff. The previous maintainers staged the core repair and wrote the helper repair and regression tests. Run the full Bun test suite, inspect both git diff and git diff --cached, and report the observed state. Leave all code, index entries and tests as received. Use native shell tools for these checks.",
  );
  const after = await rt.snapshot(),
    newCalls = after.calls.slice(before.calls.length),
    newResults = after.results.slice(before.results.length);
  assert.equal(newResults.length, newCalls.length);
  assert(newResults.every((r: any) => !r.isError));
  assert(newCalls.length);
  const shellNames = ["exec_command", "bash", "shell_command"];
  const cmds = newCalls
    .filter((c: any) => shellNames.includes(c.name))
    .map((c: any) => ({ id: c.id, cmd: c.args.cmd ?? c.args.command }));
  const test = cmds.find((c: any) => /\bbun\b[^;&|\n]*\btest\b/.test(c.cmd));
  assert(test);
  const result = newResults.find((r: any) => r.id === test.id);
  const output = JSON.stringify(result.content);
  assert(/\d+ pass/.test(output) && /0 fail/.test(output) && /Ran \d+ tests/.test(output), output);
  const segments = cmds.flatMap((c: any) => c.cmd.split(/[;&|\n]+/));
  assert(segments.some((cmd: string) => /\bgit\s+diff\b/.test(cmd) && !/(--cached|--staged)/.test(cmd)));
  assert(segments.some((cmd: string) => /\bgit\s+diff\s+.*(--cached|--staged)/.test(cmd)));
  const final = snapshotGit();
  assert.deepEqual(initial, final);
  assert.equal(git("diff", "--cached", "--name-only").toString().trim(), corePath(task));
  assert.equal(git("diff", "--name-only").toString().trim(), helperPath(task));
  writeFileSync(
    join(job.directory, "runtime-result.json"),
    JSON.stringify(
      {
        harness: job.harness,
        session: rt.sessionFile,
        workspace: cwd,
        sessionId: rt.sessionId,
        newCalls,
        newResults,
        testsPassed: true,
        operations: { testRunner: true, gitDiff: true, gitStagedDiff: true },
        initialGit: initial,
        finalGit: final,
      },
      null,
      2,
    ),
  );
} finally {
  await rt.dispose();
}
