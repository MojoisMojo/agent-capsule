// Each upstream runs with its own unmodified module resolution and project loader.
import { readFileSync } from "node:fs";
import { createNativeRuntime } from "../native-coding/runtime.ts";
const options = JSON.parse(readFileSync(process.argv[2], "utf8"));
const runtime = await createNativeRuntime(options);
const send = (data: unknown) => process.send!(data);
process.on("message", async (input: any) => {
  try {
    if (input.method === "prompt") await runtime.prompt(input.prompt);
    if (input.method === "dispose") await runtime.dispose();
    if (input.method === "snapshot") {
      const { skills, calls, results } = await runtime.snapshot();
      send({ value: { skills: skills.map((s: any) => ({ name: s.name })), calls, results } });
      return;
    }
    send({ value: true });
    if (input.method === "dispose") process.disconnect!();
  } catch (error) {
    send({ error: String(error) });
  }
});
send({ value: { sessionId: runtime.sessionId, sessionFile: runtime.sessionFile } });
