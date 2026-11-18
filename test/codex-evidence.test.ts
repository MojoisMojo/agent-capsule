import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {validateCodexEvidence} from '../benchmark/capabilities/codex-check.ts';

test('Codex evidence distinguishes replay, installation metadata and two physical hosts',()=>{
  const root=resolve(import.meta.dir,'..');
  const base=JSON.parse(readFileSync(join(root,'benchmark/capabilities/codex-equivalence.json'),'utf8'));
  validateCodexEvidence(base,root);
  for(const mutate of [
    (e:any)=>{e.current.darwin.modelInference=true;},
    (e:any)=>{e.current.linux=structuredClone(e.current.darwin);},
    (e:any)=>{e.current.darwin.raw.receiver.request=e.current.darwin.raw.source.request;},
    (e:any)=>{e.current.linux.raw.receiver.toolCalled='project_io';},
    (e:any)=>{e.current.darwin.sourceHashes['src/codex-calls.ts']='0'.repeat(64);},
  ]){
    const modified=structuredClone(base);mutate(modified);
    expect(()=>validateCodexEvidence(modified,root)).toThrow();
  }
});
