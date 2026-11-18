import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateDomainEvidence } from "../benchmark/capabilities/domain-check.ts";
import { validateExternalServices } from "../src/external-services.ts";

test("office and agenda claims require native binary semantics, identity-preserving overlay and a real receiver transaction", () => {
  const evidence = JSON.parse(
    readFileSync(join(import.meta.dir, "../benchmark/capabilities/domain-workflows.json"), "utf8"),
  );
  validateDomainEvidence(evidence);
  const alterations: ((report: any) => void)[] = [
    (report) => {
      delete report.cases[0].result.after.wordPartSha256;
    },
    (report) => {
      report.cases[0].result.after.formulas = ["=43"];
    },
    (report) => {
      report.cases[0].result.after.recalculatedTotal = 43;
    },
    (report) => {
      report.cases[1].result.studentBefore = report.cases[1].result.sourceDocs;
    },
    (report) => {
      report.cases[1].result.removedDocumentObjects = [];
    },
    (report) => {
      report.cases[1].result.audit.passed = false;
    },
    (report) => {
      report.cases[2].result.requests = report.cases[2].result.requests.filter((r: any) => r.status !== 401);
    },
    (report) => {
      report.cases[2].result.finished.created = 2;
    },
    (report) => {
      report.cases[2].result.preflight.services[0].accountScope = "another-user";
    },
    (report) => {
      report.cases[2].result.finished.fired = ["briefing-17"];
    },
    (report) => {
      report.cases[2].nativeTurns[2].successfulResults = 0;
    },
    (report) => {
      report.cases[0].backend.externalDomains = ["*"];
    },
    (report) => {
      delete report.cases[0].rawHashes["provider-requests.json"];
    },
  ];
  for (const alter of alterations) {
    const changed = structuredClone(evidence);
    alter(changed);
    expect(() => validateDomainEvidence(changed)).toThrow();
  }
});

test("portable service declarations admit capability metadata only", () => {
  const valid = { id: "agenda", accountScope: "team", scopes: ["read", "write"], timeZone: "UTC" };
  expect(validateExternalServices([valid])).toEqual([valid]);
  for (const invalid of [
    [valid, valid],
    [{ ...valid, accountScope: "sk-" + "a".repeat(32) }],
    [{ ...valid, url: "https://calendar.example" }],
    [{ ...valid, secret: "fixture" }],
    [{ ...valid, timeZone: "Moon/Tycho" }],
    [{ ...valid, scopes: ["read", "read"] }],
    [{ ...valid, scopes: [] }],
  ]) {
    expect(() => validateExternalServices(invalid)).toThrow();
  }
});
