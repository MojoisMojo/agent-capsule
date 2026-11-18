import { test, expect } from "bun:test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { validateMentorEvidence } from "../benchmark/capabilities/mentor-check.ts";

test("mentor sharing claims require live provider receipts, audited physical pruning and receiver-only edits", () => {
  const report = JSON.parse(
    readFileSync(join(import.meta.dir, "../benchmark/capabilities/mentor-live.json"), "utf8"),
  );
  validateMentorEvidence(report);
  for(const mistake of [(r:any)=>r.transfers.pop(),(r:any)=>{r.transferSummary.allThree=4;},(r:any)=>{r.transfers[0].rules.term=true;},(r:any)=>{r.inPlace[0].restores=1;},(r:any)=>{r.inPlace[0].teachingPromptHashes=[];},(r:any)=>{r.transfers[1].targetPromptSha256='0'.repeat(64);}]){
    const bad=structuredClone(report);mistake(bad);expect(()=>validateMentorEvidence(bad)).toThrow();
  }
  for(const mutation of [
    (r:any)=>{r.stageCounts.transfer.firstEditAllThree=999;},
    (r:any)=>{r.transfers[0].wireAudit.firstRequestInstructionRole='tool';},
    (r:any)=>{r.transfers[0].wireAudit.steps[0].returnedInNextRequest=false;},
    (r:any)=>{const s=r.transfers[0].wireAudit.steps.find((x:any)=>x.name==='edit');s.proposedRules.term=!s.proposedRules.term;},
    (r:any)=>{const s=r.inPlace[0].wireAudit.steps.find((x:any)=>x.name==='bash');if(s)delete s.shellStatus;else r.inPlace[0].wireAudit.steps=[];},
  ]){const bad=structuredClone(report);mutation(bad);expect(()=>validateMentorEvidence(bad)).toThrow();}
  for (const mutate of [
    (r: any) => {
      r.mode = "replay";
    },
    (r: any) => {
      r.evidenceFromWire.targetTeachingPromptHashes = [];
    },
    (r: any) => {
      r.evidenceFromWire.providerModels = ["scripted"];
    },
    (r: any) => {
      r.evidenceFromWire.targetIncludesPrivateData = true;
    },
    (r: any) => {
      r.result.audit.passed = false;
    },
    (r: any) => {
      r.result.physicallyScanned = 0;
    },
    (r: any) => {
      r.result.studentOriginalPreserved = false;
    },
    (r: any) => {
      r.result.continuation = r.result.continuation.replace("session handoff", "migration");
    },
    (r: any) => {
      r.result.continuation = r.result.continuation.replace("$12\\,\\mathrm{ms}$", "12 ms");
    },
    (r: any) => {
      r.requests[0].phase = "migration";
    },
    (r: any) => {
      r.result.targetPrompt += " Start with We observed.";
    },
  ]) {
    const changed = structuredClone(report);
    mutate(changed.individualPass.record);
    expect(() => validateMentorEvidence(changed)).toThrow();
  }
});
