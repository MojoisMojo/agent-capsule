import {benchmarkOption} from '../environment.ts';
import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {runSandboxed} from '../../src/sandbox.ts';
import {inside} from '../../src/paths.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{'work-dir':{type:'string'},output:{type:'string'}}});
const piSource = benchmarkOption('PI_RUNTIME');
if(!values['work-dir']||!piSource)throw new Error('Set --work-dir outside the project and CAPSULE_PI_RUNTIME');
const runtime=resolve(piSource);
const root=join(resolve(values['work-dir']),`agent-go-pressure-${Date.now()}`);
if(inside(project,root))throw new Error('Pressure fixtures belong outside the project Git directory');
mkdirSync(root,{recursive:true});
const caseFile=join(import.meta.dir,'streaming-case.ts');
const cli=join(project,'src/cli.ts');
const steps:any[]=[];
const sourceFiles=[...readdirSync(join(project,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file),
  'integrations/pi/index.ts','integrations/dsh/index.ts','test/runtime-runner.ts','scripts/test.ts',
  ...readdirSync(import.meta.dir).filter(file=>file.endsWith('.ts')).map(file=>'benchmark/probes/'+file)];
const hashes=()=>Object.fromEntries(sourceFiles.map(file=>[file,createHash('sha256').update(readFileSync(join(project,file))).digest('hex')]));
const sourceHashes=hashes();
async function step(name:string,args:string[]) {
  const start=performance.now();
  const result=await runSandboxed({argv:[process.execPath,'--no-env-file',join(import.meta.dir,'measured-entry.ts'),...args],cwd:root,
    read:[project,runtime,import.meta.dir],write:[root],timeoutMs:600000,rssLimitBytes:768*1024*1024,monitorIntervalMs:25});
  const maximum=Number(result.stderr.match(/AGENT_GO_RUSAGE \{"maximumResidentSetSizeBytes":(\d+)\}/)?.[1]??0);
  const record={name,milliseconds:performance.now()-start,exitCode:result.exitCode,timedOut:result.timedOut,
    resources:{...result.resources,maximumResidentSetSizeBytes:maximum},sandbox:{name:result.backend.name,version:result.backend.version,platform:result.backend.platform,policySha256:result.backend.policySha256},
    result:result.stdout.trim()?JSON.parse(result.stdout):null,stderr:result.stderr};
  steps.push(record);
  writeFileSync(join(root,'stages.json'),JSON.stringify(steps,null,2));
  console.log(JSON.stringify({stage:name,milliseconds:record.milliseconds,resources:record.resources,exitCode:result.exitCode}));
  assert.equal(result.exitCode,0,`${name} failed\n${result.stderr}`);
  assert(!result.timedOut&&!result.resources.rssLimitExceeded);
  assert(result.resources.monitorSamples>0&&maximum>0);
  return record;
}
await step('seed',[caseFile,'seed',root]);
const base=['--store',join(root,'store')];
const capture=['--harness','pi','--runtime',runtime,'--session',join(root,'native.jsonl'),'--workspace',join(root,'source'),'--ref','pressure'];
await step('plan',[cli,'plan','--workspace',join(root,'source')]);
await step('save',[cli,'save',...base,...capture]);
await step('sync',[cli,'sync','pressure',...base,'--to',join(root,'remote'),'--ref','pressure']);
const repeat=await step('unchanged-sync',[cli,'sync','pressure',...base,'--to',join(root,'remote'),'--ref','pressure']);
assert.equal(repeat.result.transferredBytes,0);
await step('load',[cli,'load','pressure','--store',join(root,'remote'),'--into',join(root,'restored')]);
await step('verify',[caseFile,'verify',root]);
const report={date:'2026-11-17',platform:process.platform,architecture:process.arch,runtime:`Bun ${Bun.version}`,llmCalls:0,
  sourceHashes,sourceDrift:false,
  monitoring:'External watchdog samples aggregate process-tree RSS every25ms, kills over768MiB; process.resourceUsage records kernel per-process maximum RSS for the CLI/fixture process. Sampling can miss between-sample transients.',steps};
assert.deepEqual(hashes(),sourceHashes,'Source changed during pressure run');
const output=resolve(values.output??join(project,'benchmark/capabilities/streaming-pressure.json'));
const portable=JSON.stringify(report,null,2).split(root).join('$FIXTURE').split(runtime).join('$RUNTIME').split(project).join('$PROJECT');
mkdirSync(resolve(output,'..'),{recursive:true});
writeFileSync(output,portable+'\n');
console.log('PRESSURE GATE PASSED');
