import {expect,test} from 'bun:test';
import {resolve} from 'node:path';
import matrix from '../benchmark/capabilities/matrix.json';
import evidence from '../benchmark/capabilities/schema-platform.json';
import {validateSchemaPlatform} from '../benchmark/capabilities/schema-platform-check.ts';

const root=resolve(import.meta.dir,'..');
test('schema and platform claims require reopened refs, the packaged CLI and the correct execution tier',()=>{
  const profile=matrix.schemaPlatform;
  expect(()=>validateSchemaPlatform(profile,evidence,root)).not.toThrow();
  const promoted=structuredClone(profile);
  promoted.architecture['darwin-arm64']='physical-host';
  expect(()=>validateSchemaPlatform(promoted,evidence,root)).toThrow();
  const admitted=structuredClone(evidence);
  admitted.schema[2].observed='preserved-with-warning';
  expect(()=>validateSchemaPlatform(profile,admitted,root)).toThrow();
  const host=structuredClone(evidence);
  host.emulation[0].guest.architecture='x64';
  expect(()=>validateSchemaPlatform(profile,host,root)).toThrow();
  const fabricated=structuredClone(evidence);
  fabricated.nativeCodex.officialHost='codex-cli 0.136.2';
  expect(()=>validateSchemaPlatform(profile,fabricated,root)).toThrow();
});
