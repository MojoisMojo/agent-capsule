import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

const bindings=['src/adapter.ts','src/codex-calls.ts','src/codex-patch.ts','src/codex-rollout.ts','src/convert-stream.ts',
  'src/dialect-stream.ts','src/image.ts','src/json-admission.ts','src/paths.ts','src/session-io.ts','src/tool-dialects.ts',
  'benchmark/probes/codex-host.ts','benchmark/probes/codex-equivalence.ts'];
export function validateCodexEvidence(evidence:any,project:string){
  assert.deepEqual(evidence.pin,{package:'@openai/codex',version:'0.135.0',revision:'4daceea869704f9f35e0a3949fc34711ef978a4e',
    launcherSha256:'58ad17eb08ad645c967abfcaa233be391a0bda432f9b3c9bcf4c6c66d0b8fba7',
    darwinNativeTarSha256:'0d1413b2ef4114382cc185bc8adb44ebf146ed4aa8a8d69b097e5f5505e639e2',
    linuxNativeTarSha256:'015b01a54ed3495190bba391096791949b68c60e0f147a88c389a042cbaacbbf'});
  assert.deepEqual(Object.keys(evidence.current).sort(),['darwin','linux']);
  for(const [host,report] of Object.entries(evidence.current) as [string,any][]){
    assert.equal(report.codexVersion,evidence.pin.version);
    assert.deepEqual(report.system,{os:host,arch:'x64'});
    assert.equal(report.modelInference,false);assert.equal(report.migrationRequests,0);
    assert.equal(report.projectInstructionsObserved,true);
    assert.equal(report.installationIndependentModelView,true);assert.equal(report.controlledFullRequestEqual,true);
    assert.equal(report.independentFullRequestEqual,false);
    assert.deepEqual(Object.keys(report.sourceHashes).sort(),[...bindings].sort());
    for(const path of bindings){
      const hash=createHash('sha256').update(readFileSync(join(project,path))).digest('hex');
      assert.equal(report.sourceHashes[path],hash,'Codex probe source drift '+path);
    }
    const {source,receiver,controlled}=report.raw;
    for(const run of [source,receiver,controlled]){
      assert.equal(run.requests,2);assert.equal(run.toolCalled,'exec_command');assert.equal(run.workspaceResult,'SAPPHIRE');
      for(const hash of [run.view,run.request])assert.match(hash,/^[a-f0-9]{64}$/);
      assert.equal(run.view,source.view);
    }
    assert.equal(source.request,controlled.request);assert.notEqual(source.request,receiver.request);
    const proof=evidence.attempts.find((run:any)=>run.system===host&&run.name===evidence.latest[host]);
    assert(proof&&proof.passed);
    assert.equal(proof.reportSha256,createHash('sha256').update(JSON.stringify(report,null,2)+'\n').digest('hex'));
    assert.deepEqual(Object.keys(proof.requests).sort(),['controlled-http-1','controlled-http-2','receiver-http-1','receiver-http-2','seed-http-1','seed-http-2','source-http-1','source-http-2']);
  }
  assert(evidence.attempts.some((run:any)=>run.passed===false),'Missing historical negative run');
}
