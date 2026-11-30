import {benchmarkOption} from '../environment.ts';
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runSandboxed } from "../../src/sandbox.ts";

const [outArg, piArg, dshArg] = process.argv.slice(2);
if (!dshArg)
  throw new Error("Usage: bun benchmark/sharing/mentor-live.ts PRIVATE_OUTPUT PI_CHECKOUT DSH_CHECKOUT");
const out = resolve(outArg),
  pi = resolve(piArg),
  dsh = resolve(dshArg),
  project = resolve(import.meta.dir, "../..");
const key = benchmarkOption('API_KEY'),
  model = benchmarkOption('MODEL');
assert(key && model, "The coordinator requires a live provider credential and model ID");
const run = join(out, new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(run, { recursive: true, mode: 0o700 });
const fixture = join(run, "sandbox");
mkdirSync(fixture, { mode: 0o700 });
const route = randomUUID(),
  requests: any[] = [];
const digest = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const inputs = [
  ...readdirSync(join(project, "src"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => "src/" + f),
  "benchmark/native-coding/runtime.ts",
  "benchmark/domains/native-host.ts",
  "benchmark/domains/host-process.ts",
  "benchmark/sharing/mentor-worker.ts",
  "benchmark/sharing/mentor-wire.ts",
  "benchmark/sharing/mentor-live.ts",
].sort();
const hashes = () => Object.fromEntries(inputs.map((f) => [f, digest(readFileSync(join(project, f)))]));
const sourceHashes = hashes();
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 120,
  maxRequestBodySize: 1024 ** 2,
  async fetch(request) {
    const parts = new URL(request.url).pathname.split("/");
    if (
      request.method !== "POST" ||
      parts[1] !== route ||
      !["pi", "dsh"].includes(parts[2]) ||
      parts.slice(3).join("/") !== "v1/chat/completions"
    )
      return new Response(null, { status: 404 });
    const phase = readFileSync(join(fixture, "phase.txt"), "utf8");
    const index = requests.length;
    const entry = { harness: parts[2], phase, status: 0, requestSha256: "", responseSha256: "" };
    requests.push(entry);
    if (index > 35 || phase !== (parts[2] === "pi" ? "source" : "target"))
      return new Response("Unexpected request phase or count", { status: 403 });
    try {
      const body = await request.json();
      const raw = JSON.stringify({
        ...body,
        model,
        max_tokens: 4096,
        temperature: 0,
        thinking: { type: "disabled" },
      });
      entry.requestSha256 = digest(raw);
      writeFileSync(join(run, "request-" + index + ".json"), raw);
      if(phase==="target")writeFileSync(join(run,"paper-before-request-"+index+".tex"),readFileSync(join(fixture,"student/student_paper.tex")));
      const response = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer " + key },
        body: raw,
        signal: AbortSignal.timeout(90000),
        redirect: "error",
      });
      const text = await response.text();
      entry.status = response.status;
      entry.responseSha256 = digest(text);
      writeFileSync(join(run, "response-" + index + ".txt"), text);
      if (!response.ok) return new Response("Provider HTTP " + response.status, { status: 502 });
      return new Response(text, { headers: { "content-type": "text/event-stream" } });
    } catch {
      return new Response("Upstream request failed", { status: 502 });
    }
  },
});
try {
  const proc = await runSandboxed({
    argv: [
      process.execPath,
      "--no-env-file",
      "--no-install",
      join(import.meta.dir, "mentor-worker.ts"),
      fixture,
      pi,
      dsh,
      server.url.href + route,
      model,
    ],
    read: [project, pi, dsh],
    write: [fixture],
    cwd: fixture,
    localNetwork: true,
    timeoutMs: 600000,
  });
  writeFileSync(join(run, "stderr.txt"), proc.stderr);
  writeFileSync(join(run, "stdout.txt"), proc.stdout);
  const phaseFile = join(fixture, "phase.txt"),
    resultFile = join(fixture, "result.json");
  const result = existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, "utf8")) : null;
  const targetIndex = requests.findIndex((r) => r.phase === "target");
  const firstTarget =
    targetIndex < 0 ? null : JSON.parse(readFileSync(join(run, "request-" + targetIndex + ".json"), "utf8"));
  const extract=(m:any)=>typeof m.content==='string'?m.content:(m.content??[]).map((x:any)=>x.text??'').join('');
  const teachingTurns=(firstTarget?.messages??[]).filter((m:any)=>m.role==='user').map(extract).filter((t:string)=>t.startsWith("For this collaboration,")||t.startsWith("Our house terminology")||t.startsWith("Typeset every numeric latency"));
  const evidenceFromWire = {
    targetTeachingPromptHashes: teachingTurns.map((t:string)=>digest(t)),
    targetIncludesPrivateData: firstTarget
      ? JSON.stringify(firstTarget).includes("mentor_private.tex") ||
        JSON.stringify(firstTarget).includes("The violet lighthouse rewards")
      : null,
    providerModels: [
      ...new Set(
        requests.flatMap((r, i) => {
          const name = join(run, "response-" + i + ".txt");
          if (r.status !== 200 || !existsSync(name)) return [];
          return readFileSync(name, "utf8")
            .split("\n")
            .filter((line) => line.startsWith("data: {"))
            .map((line) => JSON.parse(line.slice(6)).model)
            .filter(Boolean);
        }),
      ),
    ],
  };
  const history = readdirSync(out)
    .sort()
    .flatMap((name) => {
      const file = join(out, name, "evidence.json");
      if (!existsSync(file)) return [];
      const bytes = readFileSync(file),
        r = JSON.parse(bytes.toString());
      return [
        {
          run: name,
          passed: r.passed,
          sourceDrift: r.sourceDrift,
          phase: r.phase,
          requests: r.requests.length,
          evidenceSha256: digest(bytes),
        },
      ];
    });
  const results = {
    format: "agent-go/mentor-sharing-live/v1",
    mode: "live",
    model,
    history,
    evidenceFromWire,
    revisions: Object.fromEntries(
      Object.entries({ pi, dsh }).map(([k, p]) => [
        k,
        execFileSync("git", ["-C", p, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      ]),
    ),
    sourceHashes,
    sourceDrift: JSON.stringify(sourceHashes) !== JSON.stringify(hashes()),
    phase: existsSync(phaseFile) ? readFileSync(phaseFile, "utf8") : "startup",
    sandbox: {
      name: proc.backend.name,
      version: proc.backend.version,
      policySha256: proc.backend.policySha256,
      externalDomains: proc.backend.settings.network.allowedDomains,
    },
    migrationIntegrityPassed:proc.exitCode===0&&result!==null,
    observedFinalAllThree:result?Object.values(result.ruleChecks).every(Boolean):null,
    passed: proc.exitCode === 0 && result !== null,
    exitCode: proc.exitCode,
    timedOut: proc.timedOut,
    requests,
    migrationModelCalls: requests.filter((r) => r.phase === "migration").length,
    result,
  };
  writeFileSync(join(run, "evidence.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(
    "Mentor experiment",
    results.passed,
    "phase",
    results.phase,
    "requests",
    requests.length,
    "sourceDrift",
    results.sourceDrift,
    "record",
    run,
  );
  if (!results.passed) {
    console.log(proc.stderr.replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").slice(-1200));
    process.exitCode = 1;
  }
} finally {
  server.stop(true);
}
