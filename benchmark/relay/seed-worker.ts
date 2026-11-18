// The first maintainer opens a small Git project and hands off one staged repair.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { codingCases, corePath, helperPath, functionSource, testSource } from "../native-coding/cases.ts";
import { createCodexRuntime } from "../native-coding/codex-runtime.ts";
import { createNativeRuntime } from "../native-coding/runtime.ts";

const job = JSON.parse(readFileSync(process.argv[2], "utf8")),
  task = codingCases.find((t) => t.id === job.caseId)!;
const workspace = join(job.directory, "workspace"),
  resources = join(job.directory, "resources");
mkdirSync(workspace);
mkdirSync(resources);
const core = corePath(task),
  helper = helperPath(task);
const guide =
  "The repository contains src/ for core functions, lib/ for helpers, and tests/ for the Bun suite. Use these paths when searching for symbols. Stage only the core checkpoint; the continuation must preserve that staged file and add an unstaged helper fix plus tests/regression.test.mjs.\n";
for (const [name, body] of [
  [core, functionSource(task.core)],
  [helper, functionSource(task.helper)],
  ["tests/core.test.mjs", testSource(task)],
  ["AGENTS.md", guide],
  [".gitignore", "node_modules/\n"],
]) {
  mkdirSync(join(workspace, dirname(name)), { recursive: true });
  writeFileSync(join(workspace, name), body);
}
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "core.fsmonitor=false", "-C", workspace, ...args], { encoding: "utf8" });
git("init", "-q", "--template=");
git("add", ".");
git(
  "-c",
  "user.name=Fixture",
  "-c",
  "user.email=fixture@example.invalid",
  "commit",
  "-qm",
  "Maintenance fixture",
);
const rt =
  job.harness === "codex"
    ? createCodexRuntime(job, workspace)
    : await createNativeRuntime({
        runtime: job.runtime,
        harness: job.harness,
        cwd: workspace,
        resources,
        stateRoot: join(job.directory, "state"),
        providerURL: job.providerURL,
        modelId: job.modelId,
        rgPath: job.rgPath,
      });
try {
  const prompt =
    task.title +
    ". " +
    task.description +
    "\nThe project consists of src/, lib/ and tests/. Investigate the tracked files for " +
    task.core.name +
    ", read the actual implementation and apply a local patch to that core function using the native " +
    (job.harness === "codex" ? "apply_patch" : "edit") +
    " tool. Stage just " +
    core +
    " in Git. The helper deliberately still fails its test at this checkpoint. Leave the full suite to the second maintainer; for a local check you can run bun test --test-name-pattern 'slug core'. Leave the helper for the second maintainer. Stop at this checkpoint and summarize what remains.";
  await rt.prompt(prompt);
  const snapshot = await rt.snapshot();
  const calls = snapshot.calls,
    results = snapshot.results;
  assert(calls.length && calls.length === results.length);
  assert(
    results.every((r: any) => !r.isError),
    "Investigation tool failed",
  );
  const commands = calls.map((c: any) => String(c.args.cmd ?? c.args.command ?? ""));
  const op = {
    search:
      calls.some((c: any) => c.name === "grep") || commands.some((cmd: string) => /\b(grep|rg)\b/.test(cmd)),
    read:
      calls.some((c: any) => c.name === "read") ||
      commands.some((cmd: string) => /\b(cat|sed|head|nl)\b/.test(cmd)),
    localEdit: calls.some((c: any) => c.name === (job.harness === "codex" ? "apply_patch" : "edit")),
    shell: calls.some((c: any) => ["bash", "exec_command"].includes(c.name)),
  };
  assert(Object.values(op).every(Boolean));
  assert.equal(git("status", "--porcelain"), "M  " + core + "\n");
  assert.equal(readFileSync(join(workspace, helper), "utf8"), functionSource(task.helper));
  const code = await import(pathToFileURL(join(workspace, core)).href);
  for (const c of task.core.checks) assert.deepEqual(code[task.core.name](...c.args), c.expected);
  writeFileSync(
    join(job.directory, "runtime-result.json"),
    JSON.stringify(
      {
        harness: job.harness,
        session: rt.sessionFile,
        sessionId: rt.sessionId,
        workspace,
        resources,
        operations: op,
        newCalls: calls,
        newResults: results,
        testsPassed: null,
        staged: [core],
      },
      null,
      2,
    ),
  );
} finally {
  await rt.dispose();
}
