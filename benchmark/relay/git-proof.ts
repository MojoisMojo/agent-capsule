import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
export function gitProof(cwd: string) {
  const hash = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "core.fsmonitor=false", "--no-pager", "-C", cwd, ...args]);
  const file = join(cwd, "tests/regression.test.mjs");
  return {
    stagedSha256: hash(git("diff", "--cached", "--binary")),
    workingSha256: hash(git("diff", "--binary")),
    regressionSha256: existsSync(file) ? hash(readFileSync(file)) : null,
    status: git("status", "--porcelain").toString(),
  };
}
if (import.meta.main) console.log(JSON.stringify(gitProof(process.argv[2])));
