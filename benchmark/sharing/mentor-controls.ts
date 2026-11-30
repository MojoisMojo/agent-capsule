import {benchmarkOption} from '../environment.ts';
// Two native, in-place DSH controls use the exact teacher messages and the same student prompt observed on the transfer wire.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startHost } from "../domains/host-process.ts";
import { runSandboxed } from "../../src/sandbox.ts";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const [mode, directory, dshArg, sourceArg] = process.argv.slice(2),
  dsh = resolve(dshArg);
const prefix =
    "\\documentclass{article}\n\\begin{document}\n\\section{Field report}\nAll specimens were counted independently.\n",
  suffix = "\\end{document}\n";
if (mode === "worker") {
  const spec = JSON.parse(readFileSync(join(directory, "control.json"), "utf8"));
  const cwd = join(directory, "student");
  mkdirSync(cwd);
  const paper = join(cwd, "student_paper.tex");
  writeFileSync(paper, prefix + suffix);
  const host = await startHost(join(directory, "host.json"), {
    runtime: dsh,
    harness: "dsh",
    cwd,
    resources: join(directory, "resources"),
    stateRoot: join(directory, "state"),
    providerURL: spec.endpoint,
    modelId: spec.model,
    system: "Assist the author by editing their LaTeX paper with your native file tools.",
  });
  try {
    for (const message of spec.teaching) await host.prompt(message);
    const before = await host.snapshot();
    await host.prompt(spec.task);
    const after = await host.snapshot();
    const results = after.results.slice(before.results.length);
    assert(results.length && results.every((r: any) => !r.isError));
    const text = readFileSync(paper, "utf8");
    assert(text.startsWith(prefix) && text.endsWith(suffix));
    writeFileSync(
      join(directory, "result.json"),
      JSON.stringify({
        text: text.slice(prefix.length, -suffix.length).trim(),
        studentOriginalPreserved: true,
        nativeResults: results.length,
        teachingPromptHashes: spec.teaching.map(sha),
        targetPromptSha256: sha(spec.task),
      }),
    );
  } finally {
    await host.dispose();
  }
} else {
  assert.equal(mode, "run");
  assert(benchmarkOption('API_KEY'));
  const model = "deepseek-flash",
    source = resolve(sourceArg);
  const receipt = JSON.parse(readFileSync(join(source, "evidence.json"), "utf8"));
  const index = receipt.requests.findIndex((r: any) => r.phase === "target");
  const messages = JSON.parse(readFileSync(join(source, "request-" + index + ".json"), "utf8")).messages;
  const publicPrompts = messages
    .filter((m: any) => m.role === "user" && typeof m.content === "string")
    .map((m: any) => m.content);
  const teaching = publicPrompts.filter((s: string) =>
    receipt.evidenceFromWire.targetTeachingPromptHashes.includes(sha(s)),
  );
  const task = publicPrompts.find((s: string) =>
    s.startsWith("Read student_paper.tex and insert one result paragraph"),
  );
  assert.equal(teaching.length, 3);
  assert(task);
  const root = resolve(directory);
  mkdirSync(root, { recursive: true });
  const sandbox = join(root, "sandbox");
  mkdirSync(sandbox);
  const requests: any[] = [];
  let finalWire: any;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 120,
    async fetch(request) {
      if (
        request.method !== "POST" ||
        new URL(request.url).pathname !== "/v1/chat/completions" ||
        requests.length >= 32
      )
        return new Response("Unexpected endpoint", { status: 400 });
      const body = await request.json();
      const text = JSON.stringify({
        ...body,
        model,
        max_tokens: 4096,
        temperature: 0,
        thinking: { type: "disabled" },
      });
      const n = requests.length;
      const row = { requestSha256: sha(text), responseSha256: "", status: 0 };
      requests.push(row);
      writeFileSync(join(root, "request-" + n + ".json"), text);
      writeFileSync(join(root,"paper-before-request-"+n+".tex"),readFileSync(join(sandbox,"student/student_paper.tex")));
      if (!finalWire && body.messages.some((m: any) => m.content === task)) finalWire = body;
      const resp = await fetch("https://api.deepseek.com/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer " + benchmarkOption('API_KEY'),
        },
        body: text,
        redirect: "error",
        signal: AbortSignal.timeout(90000),
      });
      const answer = await resp.text();
      row.status = resp.status;
      row.responseSha256 = sha(answer);
      writeFileSync(join(root, "response-" + n + ".txt"), answer);
      return new Response(answer, { status: resp.status, headers: { "content-type": "text/event-stream" } });
    },
  });
  try {
    writeFileSync(
      join(sandbox, "control.json"),
      JSON.stringify({ teaching, task, model, endpoint: server.url.href + "v1" }),
    );
    const p = await runSandboxed({
      argv: [process.execPath, "--no-install", "--no-env-file", import.meta.path, "worker", sandbox, dsh],
      cwd: sandbox,
      read: [resolve(import.meta.dir, "../.."), dsh],
      write: [sandbox],
      localNetwork: true,
      timeoutMs: 300000,
    });
    writeFileSync(join(root, "stdout.txt"), p.stdout);
    writeFileSync(join(root, "stderr.txt"), p.stderr);
    if (p.exitCode) throw Error("In-place DSH control failed (see its raw log)");
    const result = JSON.parse(readFileSync(join(sandbox, "result.json"), "utf8"));
    assert.deepEqual(result.teachingPromptHashes, teaching.map(sha));
    assert.equal(result.targetPromptSha256, sha(task));
    assert(
      teaching.every((r: string) =>
        finalWire.messages.some((m: any) => m.role === "user" && m.content === r),
      ),
    );
    writeFileSync(
      join(root, "control-evidence.json"),
      JSON.stringify(
        {
          harness: "dsh",
          kind: "in-place-native",
          model,
          policySha256: p.backend.policySha256,
          sandbox: p.backend.name,
          externalDomains: p.backend.settings.network.allowedDomains,
          requests,
          targetIncludedAllTeaching: true,
          restores: 0,
          ...result,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    server.stop(true);
  }
}
