import {benchmarkOption} from '../environment.ts';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {inside} from '../../src/paths.ts';
import {runSandboxed} from '../../src/sandbox.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{'work-dir':{type:'string'},output:{type:'string'},rounds:{type:'string'},harness:{type:'string'}}});
assert(values['work-dir'],'Set --work-dir outside the public repository');
const root=join(resolve(values['work-dir']),`native-commands-long-${Date.now()}`);
assert(!inside(project,root));
mkdirSync(root,{recursive:true});
const runtimes={pi:benchmarkOption('PI_RUNTIME'),dsh:benchmarkOption('DSH_RUNTIME')};
assert(runtimes.pi&&runtimes.dsh,'Set both pinned runtime paths');
const runtimeRevisions=Object.fromEntries(Object.entries(runtimes).map(([harness,path])=>[harness,
  execFileSync('git',['-c','core.fsmonitor=false','-C',path!,'rev-parse','HEAD'],{encoding:'utf8'}).trim()]));
assert.equal(runtimeRevisions.pi,'90ed3e3b14b58c48193a467e4d5af035570ce56d');
assert.equal(runtimeRevisions.dsh,'39163dd30f703a79079e2d2446545cff3c453738');
const rounds=Number(values.rounds??1000);
assert(Number.isInteger(rounds)&&rounds>=1);
const rgModule=await import(pathToFileURL(join(resolve(runtimes.dsh),'packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js')).href);
const rgPath=rgModule.rgPath as string;
assert(existsSync(rgPath));
const files=[...readdirSync(join(project,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file),
  'integrations/pi/index.ts','integrations/dsh/index.ts','lib/pi.js','lib/dsh.js','benchmark/native-coding/runtime.ts',
  'benchmark/native-coding/cases.ts','benchmark/native-coding/schema.ts','test/native-long-runner.ts','benchmark/probes/native-commands-long.ts'];
const hashes=()=>Object.fromEntries(files.map(file=>[file,createHash('sha256').update(readFileSync(join(project,file))).digest('hex')]));
const sourceHashes=hashes();
const stages:any[]=[];
const results:any[]=[];
async function execute(name:string,job:any){
  const spec=join(root,`${name}.json`);
  writeFileSync(spec,JSON.stringify({...job,rounds,runtime:runtimes[job.harness as 'pi'|'dsh'],rgPath,nativePackage:join(project,`lib/${job.harness}.js`)}));
  const start=performance.now();
  const result=await runSandboxed({argv:[process.execPath,'--no-env-file','--tsconfig-override',join(runtimes[job.harness as 'pi'|'dsh']!,'tsconfig.json'),join(project,'test/native-long-runner.ts'),spec],
    cwd:root,read:[project,resolve(runtimes.pi!),resolve(runtimes.dsh!),dirname(rgPath)],write:[root],localNetwork:true,
    timeoutMs:600000,rssLimitBytes:768*1024**2,monitorIntervalMs:25});
  writeFileSync(join(root,`${name}.log`),result.stdout+'\n'+result.stderr);
  const stage={name,milliseconds:performance.now()-start,exitCode:result.exitCode,timedOut:result.timedOut,resources:result.resources,
    sandbox:{backend:result.backend.name,version:result.backend.version,policySha256:result.backend.policySha256}};
  stages.push(stage);
  writeFileSync(join(root,'stages.json'),JSON.stringify(stages,null,2));
  assert.equal(result.exitCode,0,`${name}\n${result.stderr.slice(-7000)}`);
  assert(!result.resources.rssLimitExceeded&&!result.timedOut);
  const record=JSON.parse(result.stdout.trim().split('\n').at(-1)!);
  assert(record.zeroModelCallsDuringCommands&&record.externalLLMCalls===0);
  results.push({route:name,...record});
  console.log(JSON.stringify({route:name,milliseconds:stage.milliseconds,peakTreeRSSBytes:stage.resources.peakObservedTreeRssBytes}));
  return record;
}
for(const from of ['pi','dsh'] as const){
  if(values.harness&&values.harness!==from)continue;
  const seed=await execute(`${from}-to-${from}`,{harness:from,stage:'seed',directory:join(root,`${from}-source`)});
  const to=from==='pi'?'dsh':'pi';
  await execute(`${from}-to-${to}`,{harness:to,stage:'cross',directory:join(root,`${from}-to-${to}`),store:seed.store,ref:seed.image});
}
const sourceDrift=JSON.stringify(hashes())!==JSON.stringify(sourceHashes);
const report={version:1,profile:'native-commands-long',date:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,
  rounds,runtimeRevisions,sourceHashes,sourceDrift,llmCalls:0,commandInferenceRequests:0,results,stages};
const output=resolve(values.output??join(root,'report.json'));
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,JSON.stringify(report,null,2).split(root).join('$FIXTURE').split(project).join('$PROJECT')
  .split(resolve(runtimes.pi)).join('$PI_RUNTIME').split(resolve(runtimes.dsh)).join('$DSH_RUNTIME')+'\n');
assert(!sourceDrift,'Native command source changed during the probe');
console.log(JSON.stringify({passed:true,routes:results.length,sourceDrift,output}));
