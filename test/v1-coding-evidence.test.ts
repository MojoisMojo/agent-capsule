import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {validateThreeHarness} from '../benchmark/capabilities/v1-coding-check.ts';
import {validateRelease} from '../benchmark/capabilities/release-check.ts';
const root=resolve(import.meta.dir,'..');
const report=(name:string)=>JSON.parse(readFileSync(join(root,'benchmark/capabilities',name+'.json'),'utf8'));
test('nine native directions require complete cases, schema-legal calls, native execution and independent Live receipts',()=>{
  const reference=report('three-harness-coding');
  for(const alter of [
    (r:any)=>r.replay.routes.pop(),
    (r:any)=>{r.live.mode='replay';},
    (r:any)=>{r.live.modelRequests=0;},
    (r:any)=>{r.replay.routes[0].nativeCalls[0]='project_io';},
    (r:any)=>{r.live.routes[0].legalFirst=0;},
    (r:any)=>{r.replay.routes[0].receiverReceipt['http-responses']='';},
    (r:any)=>{r.replay.routes[0].nextModelViewEqual=false;},
  ]){const copy=structuredClone(reference);alter(copy);expect(()=>validateThreeHarness(copy,root)).toThrow();}
});
test('release includes independently installed archive and complete source, test and report hashes',()=>{
  const release=report('v1-release'),transport=report('heterogeneous-os');
  expect(()=>validateRelease({...release,tarballSha256:'0'.repeat(64)},transport,root)).toThrow('Archive differs');
  delete release.sourceHashes['test/workflow.test.ts'];
  expect(()=>validateRelease(release,transport,root)).toThrow();
});

test('launch documentation can change while the measured mentor runtime is pinned byte for byte', async()=>{
  const {validateMentorRuntime}=await import('../benchmark/capabilities/release-check.ts');
  const file=(name:string)=>JSON.parse(readFileSync(join(root,'benchmark/capabilities',name+'.json'),'utf8'));
  const mentor=file('mentor-live'),release=file('v1-release');
  validateMentorRuntime(mentor,release,root);
  for(const path of ['lib/pi.js','integrations/dsh/cordis.patch.yml','src/cli.ts','examples/unknown-entry.ts']){
    const changed={...release,releaseFiles:{...release.releaseFiles,[path]:'a'.repeat(64)}};
    expect(()=>validateMentorRuntime(mentor,changed,root)).toThrow('Mentor cohort runtime drift');
  }
  expect(()=>validateMentorRuntime({...mentor,releaseSha256:'0'.repeat(64)},release,root)).toThrow('Wrong archive');
});
