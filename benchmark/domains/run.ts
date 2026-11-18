// Run from the repository with Bun. The scenario worker and all native tools run inside srt.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { runSandboxed } from "../../src/sandbox.ts";
const [outputArg, piArg, dshArg, pythonArg, formulaArg, ...requested] = process.argv.slice(2);
if (!formulaArg)
  throw new Error(
    "Usage: bun benchmark/domains/run.ts OUTPUT PI_SOURCE DSH_SOURCE PYTHON HYPERFORMULA_CJS [office-full|office-attach|personal ...]",
  );
const [output, pi, dsh, python, formula] = [outputArg, piArg, dshArg, pythonArg, formulaArg].map((p) =>
  resolve(p),
);
const project = resolve(import.meta.dir, "../.."),
  profiles = requested.length ? requested : ["office-full", "office-attach", "personal"];
if (profiles.some((p) => !["office-full", "office-attach", "personal"].includes(p)))
  throw new Error("Unknown domain profile");
const run = join(output, new Date().toISOString().replace(/[:.]/g, "-"));
mkdirSync(run, { recursive: true });
const inputs = [
  ...readdirSync(join(project, "src"))
    .filter((f) => f.endsWith(".ts"))
    .map((f) => "src/" + f),
  "benchmark/native-coding/runtime.ts",
  ...readdirSync(import.meta.dir).map((f) => "benchmark/domains/" + f),
].sort();
const sha = (buffer: Buffer | string) => createHash("sha256").update(buffer).digest("hex");
const hashes = () => Object.fromEntries(inputs.map((f) => [f, sha(readFileSync(join(project, f)))]));
const sourceHashes = hashes();
const version = (p: string) =>
  execFileSync("git", ["-C", p, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const runtimes = { pi: version(pi), dsh: version(dsh) };
const cases: any[] = [];
for (const profile of profiles) {
  const dir = join(run, profile);
  mkdirSync(dir);
  const proc = await runSandboxed({
    argv: [
      process.execPath,
      "--no-env-file",
      "--no-install",
      "--tsconfig-override",
      join(dsh, "tsconfig.json"),
      join(import.meta.dir, "workflows.ts"),
      profile,
      dir,
      pi,
      dsh,
      python,
      formula,
    ],
    cwd: dir,
    read: [
      project,
      pi,
      dsh,
      resolve(python, "../.."),
      resolve(realpathSync(python), "../.."),
      resolve(formula, "../../../.."),
    ],
    write: [dir],
    env: {
      PATH: [
        dirname(python),
        dirname(process.execPath),
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        "/usr/sbin",
        "/sbin",
      ].join(":"),
      PYTHONDONTWRITEBYTECODE: "1",
    },
    localNetwork: true,
    timeoutMs: 180000,
  });
  writeFileSync(join(dir, "stderr.txt"), proc.stderr);
  writeFileSync(join(dir, "stdout.txt"), proc.stdout);
  const settings = proc.backend.settings;
  const rawHashes = Object.fromEntries(
    ["stdout.txt", "stderr.txt", "provider-requests.json", "result.json"]
      .filter((name) => existsSync(join(dir, name)))
      .map((name) => [name, sha(readFileSync(join(dir, name)))]),
  );
  const entry = {
    profile,
    rawHashes,
    exitCode: proc.exitCode,
    timedOut: proc.timedOut,
    backend: {
      name: proc.backend.name,
      version: proc.backend.version,
      policySha256: proc.backend.policySha256,
      platform: proc.backend.platform,
      externalDomains: settings.network.allowedDomains,
      allowLocalBinding: settings.network.allowLocalBinding,
    },
    ...(existsSync(join(dir, "result.json"))
      ? JSON.parse(readFileSync(join(dir, "result.json"), "utf8"))
      : {}),
  };
  cases.push(entry);
  console.log(
    profile,
    proc.exitCode,
    proc.exitCode ? proc.stderr.replace(/sk-[a-z0-9]+/gi, "[redacted]").slice(-2500) : "passed",
  );
}
const previousAttempts = readdirSync(output)
  .sort()
  .flatMap((name) => {
    const file = join(output, name, "evidence.json");
    if (!existsSync(file)) return [];
    const bytes = readFileSync(file),
      previous = JSON.parse(bytes.toString());
    return [
      {
        recorded: previous.recorded,
        evidenceSha256: sha(bytes),
        sourceDrift: previous.sourceDrift,
        cases: previous.cases.map((item: any) => ({ profile: item.profile, exitCode: item.exitCode })),
      },
    ];
  });
const evidence = {
  previousAttempts,
  format: "agent-go/domain-workflows/v1",
  recorded: new Date().toISOString(),
  sourceHashes,
  runtimes,
  sourceDrift: JSON.stringify(hashes()) !== JSON.stringify(sourceHashes),
  cases,
};
writeFileSync(join(run, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("Evidence saved to", join(run, "evidence.json"));
if (cases.some((entry) => entry.exitCode !== 0) || evidence.sourceDrift) process.exitCode = 1;
