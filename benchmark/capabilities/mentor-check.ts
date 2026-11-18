import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const digest = (s: unknown) => assert(typeof s === "string" && /^[0-9a-f]{64}$/.test(s), "Missing SHA-256");
function validateIndividual(report: any, root = resolve(import.meta.dir, "../..")) {
  assert.deepEqual(
    [
      report.format,
      report.mode,
      report.passed,
      report.exitCode,
      report.timedOut,
      report.sourceDrift,
      report.phase,
      report.migrationModelCalls,
    ],
    ["agent-go/mentor-sharing-live/v1", "live", true, 0, false, false, "complete", 0],
  );
  assert.equal(report.model, "deepseek-flash");
  assert.deepEqual(report.revisions, {
    pi: "90ed3e3b14b58c48193a467e4d5af035570ce56d",
    dsh: "39163dd30f703a79079e2d2446545cff3c453738",
  });
  const files = [
    ...readdirSync(join(root, "src"))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => "src/" + f),
    "benchmark/native-coding/runtime.ts",
    "benchmark/domains/native-host.ts",
    "benchmark/domains/host-process.ts",
    "benchmark/sharing/mentor-worker.ts",
    "benchmark/sharing/mentor-live.ts",
  ].sort();
  assert.deepEqual(Object.keys(report.sourceHashes).sort(), files);
  for (const f of files)
    assert.equal(
      report.sourceHashes[f],
      sha(readFileSync(join(root, f))),
      "Mentor evidence source drift " + f,
    );
  assert.deepEqual([report.sandbox.name, report.sandbox.externalDomains], ["srt", []]);
  digest(report.sandbox.policySha256);
  assert(report.requests.filter((r: any) => r.harness === "pi").length >= 5);
  assert(report.requests.filter((r: any) => r.harness === "dsh").length >= 2);
  for (const r of report.requests) {
    assert(["pi", "dsh"].includes(r.harness));
    assert.equal(r.status, 200);
    assert.equal(r.phase, r.harness === "pi" ? "source" : "target");
    digest(r.requestSha256);
    digest(r.responseSha256);
  }
  const r = report.result;
  assert.deepEqual([r.source, r.target], ["pi", "dsh"]);
  assert.deepEqual(r.transport, ["public-agb", "public-registry"]);
  assert.deepEqual(r.keptTeachingTurns, [1, 2, 3]);
  assert.equal(r.removedPrivateTurn, 4);
  assert(r.rejectedSource.includes("deny-term"));
  assert.equal(r.audit.passed, true);
  assert(r.audit.scannedObjects > 0);
  assert.equal(r.physicallyScanned, r.audit.scannedObjects);
  assert.deepEqual(r.audit.findings, []);
  assert.equal(r.privateOccurrences, 0);
  assert.equal(r.originalImageReachable, false);
  for (const key of [
    "sourceImage",
    "template",
    "sourceSessionSha256",
    "targetSessionSha256",
    "studentBeforeSha256",
    "studentAfterSha256",
    "preservedPrefixSha256",
    "preservedSuffixSha256",
  ])
    digest(r[key]);
  assert.notEqual(r.sourceImage, r.template);
  assert.notEqual(r.sourceSessionSha256, r.targetSessionSha256);
  assert.notEqual(r.studentAfterSha256, r.studentBeforeSha256);
  assert.equal(r.studentOriginalPreserved, true);
  assert.equal(r.nativeTurns.length, 5);
  for (const [i, turn] of r.nativeTurns.entries()) {
    assert.equal(turn.harness, i < 4 ? "pi" : "dsh");
    assert.equal(turn.tools.length, turn.successfulResults);
    digest(turn.promptSha256);
  }
  for (const i of [3, 4])
    assert(r.nativeTurns[i].tools.some((name: string) => ["edit", "write", "bash"].includes(name)));
  assert.deepEqual(report.evidenceFromWire, {
    targetTeachingPromptHashes: r.nativeTurns.slice(0, 3).map((t: any) => t.promptSha256),
    targetIncludesPrivateData: false,
    providerModels: ["deepseek-flash"],
  });
  assert.equal(sha(r.targetPrompt), r.nativeTurns[4].promptSha256);
  assert(!/We observed|session handoff|\\mathrm/.test(r.targetPrompt));
  assert.deepEqual(r.ruleChecks, { prefix: true, term: true, unit: true });
  assert(/^We observed\b/.test(r.continuation));
  assert(r.continuation.includes("session handoff"));
  assert(!/\bmigrat(e|ion|ed)\b/i.test(r.continuation));
  assert(
    r.continuation.includes("$12\\,\\mathrm{ms}$") && !/\b12\s*(ms|milliseconds?)\b/i.test(r.continuation),
  );
}

export function validateMentorEvidence(report:any,root=resolve(import.meta.dir,'../..')){
  assert.equal(report.format,'agent-go/mentor-cohort/v1');assert.equal(report.sourceDrift,false);digest(report.releaseSha256);
  assert.deepEqual([report.plan.transfers,report.plan.inPlace,report.plan.initialObserved],[4,2,2]);
  for(const f of ['benchmark/sharing/mentor-controls.ts','benchmark/sharing/mentor-cohort.ts'])assert.equal(report.scorerHashes[f],sha(readFileSync(join(root,f))));
  assert.equal(report.transfers.length,report.plan.transfers);assert.equal(report.inPlace.length,report.plan.inPlace);
  const individual=report.individualPass;assert.equal(individual.description,'Individual passing run');validateIndividual(individual.record,root);
  const pass=report.transfers[individual.attempt-1];assert.equal(pass.paragraph,individual.record.result.continuation);
  assert.equal(pass.evidenceSha256,sha(JSON.stringify(individual.record,null,2)+'\n'));
  const teacher=individual.record.evidenceFromWire.targetTeachingPromptHashes;
  const task=sha(individual.record.result.targetPrompt);
  function checkRules(paragraph:string,rules:any){
    assert.deepEqual(rules,{prefix:/^We observed\b/.test(paragraph),term:paragraph.includes('session handoff')&&!/\bmigrat(e|ion|ed)\b/i.test(paragraph),unit:paragraph.includes('$12\\,\\mathrm{ms}$')&&!/\b12\s*(ms|milliseconds?)\b/i.test(paragraph)});
  }
  const ids=new Set<string>();
  for(const [i,row] of report.transfers.entries()){
    assert.equal(row.attempt,i+1);assert(!ids.has(row.run));ids.add(row.run);
    assert.equal(row.modelCallsDuringMigration,0);assert.equal(row.targetPromptSha256,task);
    assert.deepEqual(row.wire,{targetTeachingPromptHashes:teacher,targetIncludesPrivateData:false,providerModels:['deepseek-flash']});
    assert.deepEqual([row.studentOriginalPreserved,row.publicAuditPassed,row.originalReachable,row.privateOccurrences],[true,true,false,0]);
    assert(row.objectsScanned>0);assert.equal(row.tools.length,row.nativeResults);assert(row.tools.some((n:string)=>['edit','write','bash'].includes(n)));
    digest(row.policySha256);digest(row.evidenceSha256);digest(row.studentSha256);digest(row.sourceImage);digest(row.template);assert.notEqual(row.sourceImage,row.template);
    assert(row.providerRequests>=7);assert.equal(row.requestHashes.length,row.providerRequests);assert.equal(row.responseHashes.length,row.providerRequests);
    [...row.requestHashes,...row.responseHashes].forEach(digest);checkRules(row.paragraph,row.rules);
  }
  assert.equal(new Set(report.inPlace.map((r:any)=>r.evidenceSha256)).size,2);
  for(const row of report.inPlace){
    assert.deepEqual([row.kind,row.harness,row.model,row.sandbox,row.externalDomains,row.restores,row.targetIncludedAllTeaching,row.studentOriginalPreserved],['in-place-native','dsh','deepseek-flash','srt',[],0,true,true]);
    assert.deepEqual(row.teachingPromptHashes,teacher);assert.equal(row.targetPromptSha256,task);assert(row.nativeResults>0);
    assert(row.requests.length>=5);for(const q of row.requests){digest(q.requestSha256);digest(q.responseSha256);assert.equal(q.status,200);}
    digest(row.policySha256);digest(row.evidenceSha256);checkRules(row.text,row.rules);
  }
  const counted=(rows:any[])=>({attempts:rows.length,allThree:rows.filter(r=>Object.values(r.rules).every(Boolean)).length,
    byRule:Object.fromEntries(['prefix','term','unit'].map(k=>[k,rows.filter(r=>r.rules[k]).length]))});
  assert.deepEqual(report.transferSummary,counted(report.transfers));assert.deepEqual(report.inPlaceSummary,counted(report.inPlace));
}
