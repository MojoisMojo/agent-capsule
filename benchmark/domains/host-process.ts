import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { NativeRuntimeOptions } from "../native-coding/runtime.ts";

export async function startHost(spec: string, options: NativeRuntimeOptions) {
  writeFileSync(spec, JSON.stringify(options), { mode: 0o600 });
  const { harness, runtime } = options;
  const child = spawn(
    process.execPath,
    [
      "--no-install",
      "--no-env-file",
      "--tsconfig-override",
      join(runtime, "tsconfig.json"),
      join(import.meta.dir, "native-host.ts"),
      spec,
    ],
    { stdio: ["ignore", "inherit", "inherit", "ipc"], env: process.env },
  );
  const receive = () =>
    new Promise<any>((ok, fail) => {
      const finish = (e?: Error, value?: unknown) => {
        child.off("message", message);
        child.off("exit", exit);
        e ? fail(e) : ok(value);
      };
      const message = (msg: any) => finish(msg.error ? new Error(msg.error) : undefined, msg.value);
      const exit = (code: number | null) => finish(new Error("Native host exited " + code));
      child.once("message", message);
      child.once("exit", exit);
    });
  const ready = await receive();
  const rpc = (method: string, prompt?: string) => {
    const next = receive();
    child.send({ method, prompt });
    return next;
  };
  return {
    ...ready,
    harness,
    prompt: (p: string) => rpc("prompt", p),
    snapshot: () => rpc("snapshot"),
    dispose: () => rpc("dispose"),
  };
}
