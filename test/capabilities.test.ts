import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateMatrix, renderMatrix } from '../benchmark/capabilities/check.ts';

const source = () => JSON.parse(readFileSync(resolve(import.meta.dir,'../benchmark/capabilities/matrix.json'),'utf8'));

test('capability views are generated from intact evidence and retain all dimensions', () => {
  const matrix = source();
  const reports = validateMatrix(matrix);
  expect(renderMatrix(matrix,reports)).toBe(readFileSync(resolve(import.meta.dir,'../docs/MIGRATION-MATRIX.md'),'utf8'));
  expect(matrix.scenarios).toHaveLength(4);
  expect(matrix.dimensions).toHaveLength(6);
});

test('capability checker rejects evidence changes and expanded route/platform claims', () => {
  const changed = source();
  changed.evidence.replay.sha256 = '0'.repeat(64);
  expect(() => validateMatrix(changed)).toThrow('Changed evidence');
  const cross = source();
  cross.routes.find((route: any) => route.from !== route.to).assertions.push('next-payload-exact');
  expect(() => validateMatrix(cross)).toThrow('Unproven assertion');
  const arm = source();
  arm.routes[0].targetArch = 'arm64';
  expect(() => validateMatrix(arm)).toThrow();
  const scale = source();
  scale.fileEvidence[1].operation = 'capture-sync';
  expect(() => validateMatrix(scale)).toThrow();
  const personal = source();
  personal.scenarios[2].status = 'scoped';
  personal.scenarios[2].evidence = ['replay'];
  expect(() => validateMatrix(personal)).toThrow('Scenario has no evaluated profile');
  const linux = source();
  linux.platformEvidence[0].operation = 'native-continuation';
  expect(() => validateMatrix(linux)).toThrow('Unproven platform operation');
});

test('streaming scale declarations remain bound to their measured harness and size',()=>{
  const dsh=source();
  dsh.streamingProfile.workspaceHarness='dsh';
  expect(()=>validateMatrix(dsh)).toThrow();
  const larger=source();
  larger.streamingProfile.workspaceBytes=2*1024**3;
  expect(()=>validateMatrix(larger)).toThrow();
  const longer=source();
  longer.streamingProfile.historyRounds=20000;
  expect(()=>validateMatrix(longer)).toThrow();
});
