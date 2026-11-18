import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateRelayEvidence } from "../benchmark/capabilities/relay-check.ts";

test("three-host relay requires native completion and an independent second capture in both directions", () => {
  for (const mode of ["replay", "live"] as const) {
    const report = JSON.parse(
      readFileSync(join(import.meta.dir, "../benchmark/capabilities/relay-" + mode + ".json"), "utf8"),
    );
    validateRelayEvidence(report, mode);
    for (const mutate of [
      (r: any) => r.routes.pop(),
      (r: any) => {
        r.routes[1].order = ["codex", "pi", "dsh"];
      },
      (r: any) => {
        r.routes[0].transfers[1].image = r.routes[0].transfers[0].image;
      },
      (r: any) => {
        r.routes[0].transfers[1].parent = null;
      },
      (r: any) => {
        r.routes[0].legs[1].nativeResultCount = 0;
      },
      (r: any) => {
        r.routes[0].legs[2].operations.testRunner = false;
      },
      (r: any) => {
        r.routes[0].transfers[1].git.status = "";
      },
      (r: any) => {
        r.routes[1].legs[2].retainedMiddle = false;
      },
      (r: any) => {
        r.routes[1].transfers[0].modelCalls = 1;
      },
      (r: any) => {
        r.harnesses.codex.platformArchiveSha256 = "0".repeat(64);
      },
      (r: any) => {
        r.routes[0].legs[0].requests[0].transport = "chat-completions";
      },
      (r: any) => {
        r.policies[0].backend = "host";
      },
      (r: any) => {
        r.policies[0].route = "all-routes";
      },
    ]) {
      const changed = structuredClone(report);
      mutate(changed);
      expect(() => validateRelayEvidence(changed, mode)).toThrow();
    }
  }
});
