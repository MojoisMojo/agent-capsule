import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
import { pathToFileURL } from "node:url";
import { codingCases, replayPlan, nativeCall } from "../native-coding/cases.ts";
import { codexPlan } from "../native-coding/codex-runtime.ts";
import { runSandboxed } from "../../src/sandbox.ts";
import { provider, type Trial } from "./provider.ts";

const [mode, out, pi, dsh, binary] = process.argv.slice(2);
assert(
  (mode === "live" || mode === "replay") && binary,
  "Usage: bun benchmark/relay/run.ts replay|live PRIVATE_OUTPUT PI_CHECKOUT DSH_CHECKOUT CODEX_BINARY",
);
const key = process.env.AGENT_GO_API_KEY;
if (mode === "live") assert(key, "Live coordinator requires AGENT_GO_API_KEY");
const model = mode === "live" ? "deepseek-flash" : "scripted-native-provider";
const project = resolve(import.meta.dir, "../.."),
  harnesses = { pi: resolve(pi), dsh: resolve(dsh), codex: resolve(binary) };
type Host = keyof typeof harnesses;
const root = resolve(out, mode + "-" + new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(root, { recursive: true });
const hash = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const files = ["src", "benchmark/relay", "benchmark/native-coding"]
  .flatMap((path) =>
    readdirSync(join(project, path))
      .filter((name) => name.endsWith(".ts"))
      .map((name) => path + "/" + name),
  )
  .concat("benchmark/probes/codex-host.ts")
  .sort();
const hashes = () => Object.fromEntries(files.map((f) => [f, hash(readFileSync(join(project, f)))]));
const sourceHashes = hashes(),
  task = codingCases.find((t) => t.id === "slug")!;
const backend = provider(mode, model, key),
  routes: any[] = [],
  policies: any[] = [];
const requiredTools = {
  codex: "exec_command,apply_patch",
  pi: "read,bash,edit,write,grep",
  dsh: "read,write,edit,grep,glob,bash,skill",
};
const rg = (
  await import(
    pathToFileURL(join(harnesses.dsh, "packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js"))
      .href
  )
).rgPath;
const revision = (dir: string) =>
  execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
async function run(dir: string, args: string[], localNetwork = false) {
  const scope = dirname(dir);
  assert.equal(dirname(scope), root, "A relay process must belong to one route");
  const route = basename(scope);
  assert(["codex-pi-dsh", "dsh-pi-codex"].includes(route));
  const proc = await runSandboxed({
    argv: [process.execPath, "--no-env-file", "--no-install", ...args],
    cwd: dir,
    read: [project, ...Object.values(harnesses), scope, ...(process.platform === "darwin" ? ["/etc"] : [])],
    write: [scope],
    localNetwork,
    env: {
      PATH: [
        dirname(rg),
        dirname(process.execPath),
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
      ].join(":"),
    },
    timeoutMs: 300000,
  });
  const n = policies.length;
  writeFileSync(
    join(root, "command-" + n + ".json"),
    JSON.stringify({ argv: args, stdout: proc.stdout, stderr: proc.stderr, exitCode: proc.exitCode }),
  );
  assert(
    !proc.backend.settings.filesystem.allowRead.includes(root) &&
      !proc.backend.settings.filesystem.allowWrite.includes(root),
  );
  policies.push({
    route,
    policySha256: proc.backend.policySha256,
    backend: proc.backend.name,
    exitCode: proc.exitCode,
    localNetwork,
    externalDomains: proc.backend.settings.network.allowedDomains,
  });
  if (proc.exitCode) throw new Error("Sandbox command " + n + " failed: " + proc.stderr.slice(-1150));
  return proc.stdout;
}
const cli = async (dir: string, ...args: string[]) =>
  JSON.parse(await run(dir, [join(project, "src/cli.ts"), ...args]));
async function relay(order: Host[]) {
  const dir = join(root, order.join("-"));
  mkdirSync(dir);
  const route: any = { order, passed: false, legs: [], transfers: [] };
  routes.push(route);
  const store = join(dir, "store");
  let rec: any, previousImage: string | undefined, previousGit: any;
  for (const [i, h] of order.entries()) {
    const leg = join(dir, "leg-" + i);
    mkdirSync(leg);
    const id = randomUUID();
    const stage = i === 0 ? "seed" : "continue";
    const verifyCommand =
      "bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat";
    const plan =
      i === 2
        ? [
            h === "codex"
              ? { name: "exec_command", args: { cmd: verifyCommand } }
              : nativeCall(h, "bash", { command: verifyCommand }),
            "Tests and Git status verified.",
          ]
        : h === "codex"
          ? codexPlan(task, stage)
          : replayPlan(task, h, stage);
    const trial: Trial = { directory: leg, plan, requests: [], responses: [], calls: [], errors: [] };
    backend.trials.set(id, trial);
    const job = {
      caseId: task.id,
      harness: h,
      stage,
      directory: leg,
      runtime: harnesses[h],
      recovery: rec,
      rgPath: rg,
      providerURL: backend.url + id + "/v1",
      modelId: mode === "live" ? model : "native-coding-fixture",
      expectedGit: previousGit,
    };
    const spec = join(leg, "job.json");
    writeFileSync(spec, JSON.stringify(job));
    const worker =
      i === 0
        ? join(import.meta.dir, "seed-worker.ts")
        : i === 2
          ? join(import.meta.dir, "verify-worker.ts")
          : join(project, "benchmark/native-coding/worker.ts");
    await run(
      leg,
      [...(h === "codex" ? [] : ["--tsconfig-override", join(harnesses[h], "tsconfig.json")]), worker, spec],
      true,
    );
    assert.equal(trial.errors.length, 0);
    assert(trial.calls.length && trial.calls.every((c) => c.schemaValid));
    const result = JSON.parse(readFileSync(join(leg, "runtime-result.json"), "utf8"));
    const git = JSON.parse(await run(leg, [join(import.meta.dir, "git-proof.ts"), result.workspace]));
    if (i === 0) assert.deepEqual(result.staged, ["src/slug/core.mjs"]);
    if (i === 1) {
      assert.equal(git.stagedSha256, previousGit.stagedSha256);
      assert(result.testsPassed && result.operations.localEdit && result.operations.write);
    }
    if (i === 2) {
      assert.deepEqual(git, previousGit);
      assert(result.testsPassed);
    }
    const newNames = result.newCalls.map((c: any) => c.name);
    assert.deepEqual(
      trial.calls.map((c) => c.name),
      newNames,
    );
    const sessionBytes = readFileSync(result.session);
    const firstRequest = JSON.stringify(trial.requests[0]);
    const retainedSeed = i === 0 || firstRequest.includes("Stop at this checkpoint");
    const retainedMiddle = i !== 2 || firstRequest.includes("The remaining scope is only");
    assert(retainedSeed && retainedMiddle, "Prior native turn missing on next wire request");
    const nativeResultCount = result.newResults.filter((r: any) => !r.isError).length;
    assert.equal(nativeResultCount, newNames.length);
    route.legs.push({
      harness: h,
      stage: ["investigate", "edit-and-test", "verify"][i],
      nativeCalls: newNames,
      nativeResultCount,
      testsPassed: result.testsPassed ?? null,
      operations: result.operations,
      git,
      retainedSeed,
      retainedMiddle,
      sessionSha256: hash(sessionBytes),
      nativeResultSha256: hash(readFileSync(join(leg, "runtime-result.json"))),
      requests: backend.receipts(trial),
      allCallsSchemaValid: true,
    });
    previousGit = git;
    if (i === 2) break;
    const n = backend.requestCount(),
      target = order[i + 1];
    const saved = await cli(
      leg,
      "save",
      "--harness",
      h,
      "--runtime",
      harnesses[h],
      "--session",
      result.session,
      "--workspace",
      result.workspace,
      "--resources",
      result.resources,
      "--store",
      store,
      ...(previousImage ? ["--parent", previousImage] : []),
    );
    rec = await cli(
      leg,
      "load",
      saved.image,
      "--store",
      store,
      "--into",
      join(dir, "restored-" + i),
      "--target",
      target,
      "--target-tools",
      requiredTools[target],
    );
    const restoredGit = JSON.parse(await run(leg, [join(import.meta.dir, "git-proof.ts"), rec.workspace]));
    assert.deepEqual(restoredGit, git);
    assert.equal(backend.requestCount(), n);
    route.transfers.push({
      from: h,
      to: target,
      image: saved.image,
      parent: previousImage ?? null,
      sourceSessionSha256: hash(sessionBytes),
      restoredSessionSha256: hash(readFileSync(rec.session)),
      git,
      restoredGit,
      modelCalls: backend.requestCount() - n,
    });
    previousImage = saved.image;
  }
  route.passed = true;
}
const orders: Host[][] = [
  ["codex", "pi", "dsh"],
  ["dsh", "pi", "codex"],
];
try {
  for (const route of orders) {
    try {
      await relay(route);
    } catch (e) {
      routes.at(-1).error = String(e).split(root).join("$RUN").split(project).join("$SOURCE");
      console.error("Relay failed", route.join(" -> "), routes.at(-1).error);
    }
  }
} finally {
  backend.stop();
}
const previousAttempts = readdirSync(resolve(out))
  .sort()
  .flatMap((name) => {
    const file = resolve(out, name, "evidence.json");
    if (!existsSync(file)) return [];
    const bytes = readFileSync(file),
      r = JSON.parse(bytes.toString());
    return [
      {
        run: name,
        mode: r.mode,
        passed: r.passed,
        sourceDrift: r.sourceDrift,
        routes: r.routes.map((row: any) => ({ order: row.order, passed: row.passed })),
        sha256: hash(bytes),
      },
    ];
  });
const report = {
  format: "agent-go/tri-harness-relay/v1",
  mode,
  model,
  previousAttempts,
  sourceHashes,
  sourceDrift: JSON.stringify(sourceHashes) !== JSON.stringify(hashes()),
  platform: process.platform + "-" + process.arch,
  caseId: task.id,
  fixtureSha256: hash(JSON.stringify(task)),
  harnesses: {
    pi: revision(harnesses.pi),
    dsh: revision(harnesses.dsh),
    codex: {
      version: "0.135.0",
      binarySha256: hash(readFileSync(harnesses.codex)),
      launcherSha256: hash(
        readFileSync(
          process.env.AGENT_GO_CODEX_LAUNCHER_TARBALL ?? join(dirname(harnesses.codex), "launcher.tgz"),
        ),
      ),
      platformArchiveSha256: hash(
        readFileSync(
          process.env.AGENT_GO_CODEX_PLATFORM_TARBALL ?? join(dirname(harnesses.codex), "darwin.tgz"),
        ),
      ),
    },
  },
  routes,
  policies,
  passed: routes.length === 2 && routes.every((r) => r.passed),
  providerRequests: backend.requestCount(),
  externalModelRequests: mode === "live" ? backend.requestCount() : 0,
};
writeFileSync(join(root, "evidence.json"), JSON.stringify(report, null, 2) + "\n");
console.log(mode, report.passed, "sourceDrift", report.sourceDrift, root);
if (!report.passed || report.sourceDrift) process.exitCode = 1;
