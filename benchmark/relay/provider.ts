import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import type { PlannedCall } from "../native-coding/cases.ts";
import {
  chatRequest,
  checkResponsesCall,
  codexItems,
  responsesEvents,
} from "../native-coding/responses-provider.ts";
import { validateCall } from "../native-coding/schema.ts";

export interface Trial {
  directory: string;
  plan: (PlannedCall | string)[];
  requests: any[];
  responses: string[];
  calls: any[];
  errors: string[];
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export function provider(mode: "live" | "replay", model: string, key?: string) {
  const trials = new Map<string, Trial>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 120,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      const trial = trials.get(path.split("/")[1]);
      if (request.method !== "POST" || !trial) return new Response("Unknown relay stage", { status: 404 });
      try {
        const body = await request.json();
        trial.requests.push(body);
        const n = trial.requests.length;
        assert(n <= 32, "Per-stage request cap");
        writeFileSync(join(trial.directory, "http-requests.json"), JSON.stringify(trial.requests));
        const responses = path.endsWith("/responses");
        let steps: (PlannedCall | string)[],
          usage: any = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
        if (mode === "live") {
          const payload = responses
            ? chatRequest(body, model)
            : {
                ...body,
                model,
                stream: false,
                max_tokens: 4096,
                temperature: 0,
                thinking: { type: "disabled" },
              };
          delete payload.stream_options;
          const answer = await fetch("https://api.deepseek.com/chat/completions", {
            method: "POST",
            headers: { "content-type": "application/json", Authorization: "Bearer " + key },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(90000),
            redirect: "error",
          });
          const wire = await answer.json();
          writeFileSync(
            join(trial.directory, "provider-" + n + ".json"),
            JSON.stringify({ request: payload, response: wire }),
          );
          assert(answer.ok, "Provider HTTP " + answer.status);
          const m = wire.choices[0].message;
          steps = m.tool_calls?.length
            ? m.tool_calls.map((c: any) => ({
                name: c.function.name,
                args: JSON.parse(c.function.arguments),
              }))
            : [m.content];
          usage = {
            input_tokens: wire.usage.prompt_tokens,
            output_tokens: wire.usage.completion_tokens,
            total_tokens: wire.usage.total_tokens,
          };
        } else {
          const s = trial.plan[n - 1];
          assert(s !== undefined, "Exhausted scripted steps");
          steps = [s];
        }
        let text: string;
        if (responses) {
          const items = codexItems(steps, n, path.split("/")[1]);
          text = responsesEvents(items, n, usage);
          for (const item of items)
            if (item.type !== "message") trial.calls.push(checkResponsesCall(body, item));
        } else {
          const calls = steps
            .filter((s): s is PlannedCall => typeof s !== "string")
            .map((s, i) => ({
              index: i,
              id: "relay-" + path.split("/")[1].slice(0, 8) + "-" + n + "-" + i,
              type: "function",
              function: { name: s.name, arguments: JSON.stringify(s.args) },
            }));
          const delta = calls.length ? { tool_calls: calls } : { content: steps.join("") };
          const event = (d: object, finish_reason: string | null) =>
            "data: " +
            JSON.stringify({
              id: "relay-" + n,
              object: "chat.completion.chunk",
              created: 1,
              model,
              choices: [{ index: 0, delta: d, finish_reason }],
            }) +
            "\n\n";
          text =
            event({ role: "assistant", ...delta }, null) +
            event({}, calls.length ? "tool_calls" : "stop") +
            "data: [DONE]\n\n";
          for (const c of calls) trial.calls.push(validateCall(body, c));
        }
        trial.responses.push(text);
        writeFileSync(join(trial.directory, "http-responses.json"), JSON.stringify(trial.responses));
        return new Response(text, { headers: { "content-type": "text/event-stream" } });
      } catch (error) {
        trial.errors.push(String(error));
        writeFileSync(join(trial.directory, "provider-errors.json"), JSON.stringify(trial.errors));
        return new Response("Relay provider failed", { status: 502 });
      }
    },
  });
  return {
    trials,
    url: server.url.href,
    stop: () => server.stop(true),
    requestCount: () => [...trials.values()].reduce((n, t) => n + t.requests.length, 0),
    receipts: (trial: Trial) =>
      trial.requests.map((q, i) => ({
        requestSha256: sha(JSON.stringify(q)),
        responseSha256: sha(trial.responses[i]),
        transport: Array.isArray(q.input) ? "responses" : "chat-completions",
      })),
  };
}
