import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {validateCrossHarnessOS} from '../benchmark/capabilities/heterogeneous-os-check.ts';

const root=resolve(import.meta.dir,'..');
const evidence=()=>JSON.parse(readFileSync(resolve(root,'benchmark/capabilities/heterogeneous-os.json'),'utf8'));
test('a homogeneous or repeated transport receipt cannot qualify for cross-OS heterogeneous support',()=>{
  expect(()=>validateCrossHarnessOS(evidence(),root)).not.toThrow();
  for(const mutate of [
    (r:any)=>{r.routes[0].source=r.routes[0].target;},
    (r:any)=>{r.routes[0].sourceOS=r.routes[0].targetOS;},
    (r:any)=>{r.routes[1]=r.routes[0];},
    (r:any)=>{r.routes[0].transferReceiptSha256='0'.repeat(64);},
    (r:any)=>{r.routes[0].toolResult=false;},
    (r:any)=>{r.routes[0].harnessNoticeObserved=false;},
    (r:any)=>{r.routes[0].migrationModelCalls=1;},
    (r:any)=>{r.origins[0].base=r.origins[0].image;},
  ]){
    const report=evidence();mutate(report);expect(()=>validateCrossHarnessOS(report,root)).toThrow();
  }
});
