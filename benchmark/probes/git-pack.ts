import {benchmarkOption} from '../environment.ts';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {inside} from '../../src/paths.ts';
import {runSandboxed} from '../../src/sandbox.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{'work-dir':{type:'string'},output:{type:'string'}}});
const piSource = benchmarkOption('PI_RUNTIME');
if(!values['work-dir']||!piSource)throw new Error('Set --work-dir and CAPSULE_PI_RUNTIME');
const root=join(resolve(values['work-dir']),`git-pack-${Date.now()}`);
if(inside(project,root))throw new Error('Fixture belongs outside the project repository');
mkdirSync(root,{recursive:true});
const runtime=resolve(piSource);
const hashes=()=>Object.fromEntries(['src/tree.ts','src/file-stream.ts','src/store.ts','src/cdc.ts',
  'benchmark/probes/git-pack.ts','benchmark/probes/git-pack-case.ts'].map(file=>[file,createHash('sha256').update(readFileSync(join(project,file))).digest('hex')]));
const sourceHashes=hashes();
const stages:any[]=[];
async function stage(name:string,args:string[]){
  const start=performance.now();
  const result=await runSandboxed({argv:[process.execPath,'--no-env-file',join(import.meta.dir,'measured-entry.ts'),...args],cwd:root,
    read:[project,runtime],write:[root],timeoutMs:300000,rssLimitBytes:768*1024**2,monitorIntervalMs:25});
  const record={name,milliseconds:performance.now()-start,exitCode:result.exitCode,timedOut:result.timedOut,resources:result.resources,
    primaryProcessMaximumRSSBytes:Number(result.stderr.match(/AGENT_GO_RUSAGE \{"maximumResidentSetSizeBytes":(\d+)\}/)?.[1]??0),
    sandbox:{backend:result.backend.name,version:result.backend.version,policySha256:result.backend.policySha256},
    result:result.stdout.trim()?JSON.parse(result.stdout):null};
  stages.push(record);
  writeFileSync(join(root,'stages.json'),JSON.stringify(stages,null,2));
  assert.equal(result.exitCode,0,`${name}\n${result.stderr}`);
  assert(!result.resources.rssLimitExceeded&&!result.timedOut);
  console.log(JSON.stringify({stage:name,milliseconds:record.milliseconds,rssBytes:result.resources.peakObservedTreeRssBytes}));
}
const cli=join(project,'src/cli.ts');
await stage('seed',[join(import.meta.dir,'git-pack-case.ts'),'seed',root]);
await stage('save',[cli,'save','--harness','pi','--runtime',runtime,'--session',join(root,'native.jsonl'),
  '--workspace',join(root,'source'),'--store',join(root,'store'),'--ref','packed']);
await stage('sync',[cli,'sync','packed','--store',join(root,'store'),'--to',join(root,'remote'),'--ref','packed']);
await stage('load',[cli,'load','packed','--store',join(root,'remote'),'--into',join(root,'restored')]);
await stage('verify',[join(import.meta.dir,'git-pack-case.ts'),'verify',root]);
assert.deepEqual(hashes(),sourceHashes,'Git plane source drift');
const report={version:1,date:new Date().toISOString(),profile:'native-git-pack',platform:`${process.platform}-${process.arch}`,
  sourceHashes,sourceDrift:false,llmCalls:0,stages};
const output=resolve(values.output??join(root,'report.json'));
mkdirSync(resolve(output,'..'),{recursive:true});
writeFileSync(output,JSON.stringify(report,null,2).split(root).join('$FIXTURE').split(runtime).join('$RUNTIME').split(project).join('$PROJECT')+'\n');
