import {benchmarkOption} from '../environment.ts';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {runSandboxed} from '../../src/sandbox.ts';
import {inside,scrubText} from '../../src/paths.ts';
import {validateCall} from '../native-coding/schema.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{mode:{type:'string',default:'replay'},'work-dir':{type:'string'},output:{type:'string'},harness:{type:'string'}}});
assert(values.mode==='replay'||values.mode==='live','Select --mode replay or live');
assert(!values.harness||['pi','dsh'].includes(values.harness),'Select --harness pi or dsh');
assert(values['work-dir'],'Set --work-dir');
const mode=values.mode;
const work=resolve(values['work-dir']);
assert(!inside(project,work),'Scratch belongs outside project');
const runtimes={pi:benchmarkOption('PI_RUNTIME'),dsh:benchmarkOption('DSH_RUNTIME')};
assert(runtimes.pi&&runtimes.dsh,'Set both runtimes');
const key=benchmarkOption('API_KEY');
if(mode==='live')assert(key,'Live coordinator requires CAPSULE_API_KEY');
const model=mode==='live'?(benchmarkOption('MODEL')??'deepseek-flash'):'scripted-native-provider';
const runId=`complex-${mode}-${Date.now()}-${randomUUID().slice(0,8)}`;
const root=join(work,runId);
mkdirSync(root,{recursive:true});
const output=resolve(values.output??join(root,'report.json'));
const rgModule=await import(pathToFileURL(join(resolve(runtimes.dsh),'packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js')).href);
const rgPath=rgModule.rgPath as string;
assert(existsSync(rgPath));
const sourceFiles=[...readdirSync(join(project,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file),
  ...readdirSync(join(project,'benchmark/native-coding')).filter(file=>file.endsWith('.ts')).map(file=>'benchmark/native-coding/'+file),
  'benchmark/probes/complex-fixture.ts','benchmark/probes/complex-case.ts','benchmark/probes/complex-coding.ts'].sort();
const hash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const hashes=()=>Object.fromEntries(sourceFiles.map(file=>[file,hash(join(project,file))]));
const sourceHashes=hashes();
const harnesses=Object.fromEntries((['pi','dsh'] as const).map(harness=>[harness,{
  revision:execFileSync('git',['-C',runtimes[harness]!,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  trackedChanges:execFileSync('git',['-C',runtimes[harness]!,'diff','--name-only','HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean),
}]));
const previousAttempts=readdirSync(work,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&entry.name.startsWith('complex-')&&entry.name!==runId)
  .map(entry=>{
    const path=join(work,entry.name,'report.json');
    if(!existsSync(path))return {runId:entry.name,reportAvailable:false,raw:entry.name};
    try{const prior=JSON.parse(readFileSync(path,'utf8'));return {runId:prior.runId??entry.name,mode:prior.mode,sourceDrift:prior.sourceDrift,summary:prior.summary,raw:entry.name};}
    catch{return {runId:entry.name,reportAvailable:false,raw:entry.name};}
  });
const stages:any[]=[];
const results:any[]=[];
const trials=new Map<string,{directory:string;requests:number;calls:any[];errors:string[]}>();
let externalLlmRequests=0;
let error:string|undefined;
const clean=(value:unknown)=>{
  const text=scrubText(String(value)).text;
  return key?text.replaceAll(key,'[REDACTED]'):text;
};
function observedCalls(text:string){
  const calls=new Map<number,any>();
  for(const line of text.split('\n')){
    if(!line.startsWith('data: ')||line.slice(6)==='[DONE]')continue;
    let row:any;try{row=JSON.parse(line.slice(6));}catch{continue;}
    for(const part of row.choices?.[0]?.delta?.tool_calls??[]){
      let call=calls.get(part.index??0);
      if(!call){call={id:part.id??'',function:{name:'',arguments:''}};calls.set(part.index??0,call);}
      if(part.id)call.id=part.id;
      call.function.name+=part.function?.name??'';call.function.arguments+=part.function?.arguments??'';
    }
  }
  return [...calls.values()];
}
// Only this trusted coordinator has the model credential. Every case gets a loopback URL.
const server=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:120,async fetch(request){
  const id=new URL(request.url).pathname.split('/')[1];
  const trial=trials.get(id);
  if(mode!=='live'||!trial||request.method!=='POST')return new Response('Unknown complex probe route',{status:404});
  try{
    const body=await request.json();
    trial.requests++;
    writeFileSync(join(trial.directory,`${trial.requests}-request.json`),JSON.stringify(body,null,2)+'\n');
    if(trial.requests>48)throw new Error('Live continuation request limit exceeded');
    externalLlmRequests++;
    const response=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
      body:JSON.stringify({...body,model,max_tokens:4096,temperature:0,thinking:{type:'disabled'}}),signal:AbortSignal.timeout(100000)});
    const text=await response.text();
    writeFileSync(join(trial.directory,`${trial.requests}-response.txt`),text);
    if(!response.ok)throw new Error(`Provider HTTP ${response.status} ${clean(text).slice(0,1000)}`);
    for(const call of observedCalls(text))trial.calls.push({request:trial.requests,...validateCall(body,call)});
    writeFileSync(join(trial.directory,'call-audit.json'),JSON.stringify(trial.calls,null,2)+'\n');
    return new Response(text,{headers:{'content-type':'text/event-stream'}});
  }catch(failure){const text=clean(failure);trial.errors.push(text);return new Response(text,{status:502});}
}});
function report(){
  const routes=results.flatMap(row=>row.routes??[]);
  return {version:2,profile:'complex-native-coding',runId,mode,model,date:new Date().toISOString(),platform:`${process.platform}-${process.arch}`,
    sourceHashes,sourceDrift:JSON.stringify(hashes())!==JSON.stringify(sourceHashes),harnesses,previousAttempts,
    historyConstruction:'scripted native loops; 120 investigation turns, two compressions, five real branches, selected branch 2',
    continuation:mode==='live'?'real model chooses native tools and follows the skill closure on the selected branch; other branches use native reader replay':'native tool replay on all branches',
    migrationModelCalls:0,externalLlmRequests,customToolsRegistered:0,
    sandbox:{backend:'srt',harnessProcessesIsolated:true,caseEnvironmentContainsCredentials:false,modelProxy:'trusted coordinator only'},
    summary:{sourceHarnesses:results.length,routes:routes.length,passedRoutes:routes.filter(row=>row.passed).length,
      branches:routes.reduce((sum,row)=>sum+row.branchChecks.length,0),verifiedBranches:routes.reduce((sum,row)=>sum+row.branchChecks.filter((branch:any)=>branch.verified).length,0),
      liveContinuations:routes.reduce((sum,row)=>sum+row.branchChecks.filter((branch:any)=>branch.mode==='live').length,0),errors:results.filter(row=>row.error).length+(error?1:0)},
    results,stages,...(error?{error}:{})};
}
function persist(){
  const portable=JSON.stringify(report(),null,2).split(root).join('$FIXTURE').split(project).join('$PROJECT')
    .split(resolve(runtimes.pi!)).join('$PI_RUNTIME').split(resolve(runtimes.dsh!)).join('$DSH_RUNTIME');
  writeFileSync(join(root,'report.json'),portable+'\n');
  if(output!==join(root,'report.json')){mkdirSync(dirname(output),{recursive:true});writeFileSync(output,portable+'\n');}
}
writeFileSync(join(root,'attempt-manifest.json'),JSON.stringify({runId,mode,startedAt:new Date().toISOString(),output,
  pathMap:{$FIXTURE:root,$PROJECT:project,$PI_RUNTIME:resolve(runtimes.pi),$DSH_RUNTIME:resolve(runtimes.dsh)},sourceHashes},null,2)+'\n');
async function execute(name:string,argv:string[],network=false){
  const start=performance.now();
  const result=await runSandboxed({argv,cwd:root,read:[project,root,resolve(runtimes.pi!),resolve(runtimes.dsh!),dirname(rgPath)],write:[root],
    env:{},localNetwork:network,timeoutMs:600000,rssLimitBytes:768*1024**2,monitorIntervalMs:25});
  writeFileSync(join(root,`${name}.log`),result.stdout+'\n'+result.stderr);
  stages.push({name,milliseconds:performance.now()-start,exitCode:result.exitCode,timedOut:result.timedOut,resources:result.resources,
    sandbox:{backend:result.backend.name,version:result.backend.version,policySha256:result.backend.policySha256}});
  writeFileSync(join(root,'stages.json'),JSON.stringify(stages,null,2));
  persist();
  assert.equal(result.exitCode,0,`${name}\n${result.stderr.slice(-5000)}`);
  assert(!result.timedOut&&!result.resources.rssLimitExceeded);
  return result.stdout.trim();
}
const cli=async(name:string,...args:string[])=>{
  const before=externalLlmRequests;
  const result=JSON.parse(await execute(name,[process.execPath,'--no-env-file',join(project,'src/cli.ts'),...args]));
  assert.equal(externalLlmRequests,before,'Migration called the model proxy');
  return result;
};
async function runtime(name:string,job:any){
  const path=join(root,`${name}.json`);
  const live=mode==='live'&&job.stage==='continue';
  const id=randomUUID();
  const directory=join(root,`${name}-proxy`);mkdirSync(directory,{recursive:true});
  const trial={directory,requests:0,calls:[] as any[],errors:[] as string[]};
  if(live)trials.set(id,trial);
  writeFileSync(path,JSON.stringify({...job,mode:live?'live':'replay',runtime:runtimes[job.harness as 'pi'|'dsh'],rgPath,
    ...(live?{providerURL:`http://127.0.0.1:${server.port}/${id}/v1`,modelId:model}:{})}));
  try{
    const stdout=await execute(name,[process.execPath,'--no-env-file','--tsconfig-override',join(runtimes[job.harness as 'pi'|'dsh']!,'tsconfig.json'),join(import.meta.dir,'complex-case.ts'),path],true);
    const result=JSON.parse(stdout.split('\n').at(-1)!);
    assert.equal(trial.errors.length,0,JSON.stringify(trial.errors));
    assert(trial.calls.every(call=>call.schemaValid),JSON.stringify(trial.calls.filter(call=>!call.schemaValid)));
    if(live)assert(trial.requests>0,'Live continuation did not call the real provider');
    return {...result,externalLlmRequests:trial.requests,raw:job.directory.slice(root.length+1)};
  }finally{writeFileSync(join(directory,'proxy-summary.json'),JSON.stringify({requests:trial.requests,calls:trial.calls,errors:trial.errors},null,2)+'\n');}
}
try{
  for(const from of ['pi','dsh'] as const){
    if(values.harness&&values.harness!==from)continue;
    const result:any={from,routes:[]};results.push(result);
    try{
      const seed=await runtime(`${from}-seed`,{harness:from,stage:'seed',directory:join(root,`${from}-source`)});
      result.seed=seed;
      assert.equal(seed.branches.length,5);assert.equal(seed.compressions,2);assert.equal(seed.skillCount,5);assert(seed.closureDepth>=3);
      assert(seed.historicalTurns>=100&&seed.selectedBranch!==seed.branches.length-1);
      const store=join(root,`${from}-store`);
      const images=[];
      for(const [index,branch]of seed.branches.entries()){
        const saved=await cli(`${from}-save-${index}`,'save','--harness',from,'--runtime',runtimes[from]!,
          '--session',branch.session,'--workspace',seed.workspace,'--resources',seed.resources,'--store',store,'--ref',branch.label,
          ...(branch.leaf?['--leaf',branch.leaf]:[]));
        images.push(saved.image);
      }
      for(const to of ['pi','dsh'] as const){
        const targetStore=join(root,`${from}-to-${to}-store`);
        for(let branch=0;branch<images.length;branch++)await cli(`${from}-${to}-sync-${branch}`,'sync',images[branch],
          '--store',store,'--to',targetStore,'--ref',seed.branches[branch].label);
        const route:any={from,to,passed:false,branchChecks:[],selectedBranch:seed.selectedBranch};result.routes.push(route);
        for(let branch=0;branch<images.length;branch++){
          const restored=await cli(`${from}-${to}-load-${branch}`,'load',images[branch],'--store',targetStore,
            '--into',join(root,`${from}-to-${to}-branch-${branch}`),'--target',to,
            '--target-tools',to==='pi'?'read,bash,edit,write,grep':'read,write,edit,grep,glob,bash,skill,todo_write');
          const next=await runtime(`${from}-${to}-branch-next-${branch}`,{harness:to,stage:branch===seed.selectedBranch?'continue':'branch',
            directory:join(root,`${from}-to-${to}-next-${branch}`),recovery:restored,branchIndex:branch,expectedHashes:seed.fileHashes});
          const sourceArchive=restored.source?.archive;
          if(from!==to)assert(sourceArchive&&existsSync(sourceArchive),'Cross restore must preserve source native archive');
          route.branchChecks.push({branch,selected:branch===seed.selectedBranch,...next,sourceArchivePreserved:from===to||!!sourceArchive});
          persist();
        }
        assert(route.branchChecks.every((branch:any)=>branch.verified&&branch.allCallsLegal&&branch.closureHashesExact&&branch.targetCatalogExact));
        route.passed=true;persist();
        console.log(JSON.stringify({runId,from,to,mode,branches:route.branchChecks.length,passed:true}));
      }
    }catch(failure){result.error=clean(failure);console.error(JSON.stringify({runId,from,error:result.error}));}
    persist();
  }
}catch(failure){error=clean(failure);}
finally{server.stop(true);persist();}
const final=report();
const expectedRoutes=values.harness?2:4;
const passed=!final.sourceDrift&&!final.summary.errors&&final.summary.routes===expectedRoutes&&final.summary.passedRoutes===expectedRoutes;
console.log(JSON.stringify({runId,passed,mode,...final.summary,sourceDrift:final.sourceDrift}));
if(!passed)process.exitCode=1;
