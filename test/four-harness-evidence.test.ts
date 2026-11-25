import {resolve} from 'node:path';
import warm from '../benchmark/capabilities/warm-trials.json';
import {validateWarmTrials} from '../benchmark/capabilities/sprint-check.ts';
import {readFileSync} from 'node:fs';
import {expect,test} from 'bun:test';
import {checkFourHostCoding} from '../benchmark/capabilities/four-harness-check.ts';

const proof=()=>JSON.parse(readFileSync(new URL('../benchmark/capabilities/four-harness-coding.json',import.meta.url),'utf8'));

test('four-host coding counts only independent native case routes and their measured provider class',()=>{
  const data=proof();checkFourHostCoding(data);
  const corrupt=[
    (p:any)=>{p.replay.cases[0].routes.pop();},
    (p:any)=>{const rows=p.replay.cases[0].routes;rows[1]=rows[0];},
    (p:any)=>{const row=p.replay.cases[0].routes.find((r:any)=>r.to==='claude');delete row.officialProcess;},
    (p:any)=>{p.live.cases[0].routes[0].to='claude';},
    (p:any)=>{p.live.anthropicPaid=true;},
    (p:any)=>{p.replay.externalCalls=1;},
    (p:any)=>{p.failover.tasks.pi.statuses=['completed','completed'];},
    (p:any)=>{p.relay[1].host='claude';},
    (p:any)=>{p.protocolStatuses=[200,200,200,200];},
  ];
  for(const change of corrupt){
    const sample=structuredClone(data);change(sample);expect(()=>checkFourHostCoding(sample)).toThrow();
  }
});


test('warm latency needs matched cold reads, zero unchanged objects and a measured incremental write', () => {
  const root = resolve(import.meta.dir,'..');
  validateWarmTrials(warm,root);
  for (const index of [0,1]) {
    const changed = structuredClone(warm);
    const trial = changed.trials[index];
    trial.observations[1] = {...trial.observations[0],phase:'A-unchanged',totalMs:100};
    expect(() => validateWarmTrials(changed,root)).toThrow();
    const empty = structuredClone(warm);
    empty.trials[index].observations[2].objects=0;
    expect(() => validateWarmTrials(empty,root)).toThrow();
  }
});

test('candidate replay is tied to the official Claude binary and the installed capture runtime', async () => {
  const {validateSprint} = await import('../benchmark/capabilities/sprint-check.ts');
  const load = (name:string) => JSON.parse(readFileSync(new URL('../benchmark/capabilities/'+name+'.json',import.meta.url),'utf8'));
  const matrix = load('matrix');
  const reports = {fourHostCoding:proof(),candidateReplay:load('candidate-replay'),warmTrials:warm,sprintPackage:load('sprint-package')};
  const root = resolve(import.meta.dir,'..');
  expect(validateSprint(matrix,reports,root).sourceDrift).toBe(false);
  const fakeProcess = structuredClone(reports);
  fakeProcess.candidateReplay.harnesses.claude.binarySha256 = '0'.repeat(64);
  expect(() => validateSprint(matrix,fakeProcess,root)).toThrow();
  const changed = structuredClone(reports);
  changed.sprintPackage.files['lib/capture-worker.js'] = '0'.repeat(64);
  expect(() => validateSprint(matrix,changed,root)).toThrow('drifted');
  const fabricated = structuredClone(reports);
  delete fabricated.candidateReplay.cohort.cases[0].routes.find((r:any)=>r.to==='claude').officialProcess;
  expect(() => validateSprint(matrix,fabricated,root)).toThrow('official CLI process');
});
