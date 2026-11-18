import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {validatePatchEvidence} from '../benchmark/codex/patch-check.ts';
import {digest} from '../benchmark/codex/patch-fixture.ts';

const project=resolve(import.meta.dir,'..');
const record=JSON.parse(readFileSync(join(project,'benchmark/codex/patch-evidence.json'),'utf8'));
test('official composite patch and structured reverse edit evidence matches the checked out implementation',()=>{
  validatePatchEvidence(record,project);
});
test('patch evidence rejects split results, fabricated files, missing native output and unproven reverse execution',()=>{
  for(const alter of [
    (r:any)=>{r.scenarios[0].hosts.pi.history.results=3;},
    (r:any)=>{delete r.scenarios[1].hosts.codex.files['committed.txt'];},
    (r:any)=>{r.scenarios[2].hosts.dsh.returned=[];},
    (r:any)=>{r.reverse[0].receiverReturned=r.reverse[0].sourceReturned;},
  ]){
    const modified=structuredClone(record);
    alter(modified.current);
    modified.attempts.at(-1).reportSha256=digest(JSON.stringify(modified.current,null,2)+'\n');
    expect(()=>validatePatchEvidence(modified,project)).toThrow();
  }
});
