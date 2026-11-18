import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {runSandboxed} from '../../src/sandbox.ts';
import {inside,scrubText} from '../../src/paths.ts';
import {codingCases,replayPlan,type PlannedCall} from './cases.ts';
import {validateCall} from './schema.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{mode:{type:'string',default:'replay'},case:{type:'string'},'work-dir':{type:'string'},output:{type:'string'}}});
assert(values.mode==='replay'||values.mode==='live','Select replay or live');
assert(values['work-dir'],'--work-dir is required');
const work=resolve(values['work-dir']);
assert(!inside(project,work),'Scratch belongs outside the public project');
const runtimes={pi:process.env.AGENT_GO_PI_RUNTIME,dsh:process.env.AGENT_GO_DSH_RUNTIME};
assert(runtimes.pi&&runtimes.dsh,'Set both pinned runtime paths');
const mode=values.mode;
const key=process.env.AGENT_GO_API_KEY;
if(mode==='live')assert(key,'Live coordinator requires AGENT_GO_API_KEY in its environment');
const selected=values.case?codingCases.filter(item=>item.id===values.case):codingCases;
assert(selected.length,'Unknown case');
const runId=`native-${mode}-${Date.now()}-${randomUUID().slice(0,8)}`;
const root=join(work,runId);
mkdirSync(root,{recursive:true});
const output=resolve(values.output??join(root,'report.json'));
const model=mode==='live'?(process.env.AGENT_GO_MODEL??'deepseek-flash'):'scripted-native-provider';
const hash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const sourceFiles=()=>[...readdirSync(join(project,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file),
  ...readdirSync(import.meta.dir).filter(file=>file.endsWith('.ts')).map(file=>'benchmark/native-coding/'+file)].sort();
const hashes=()=>Object.fromEntries(sourceFiles().map(file=>[file,hash(join(project,file))]));
const sourceHashes=hashes();
const harnesses=Object.fromEntries((['pi','dsh'] as const).map(harness=>{
  const directory=resolve(runtimes[harness]!);
  return [harness,{revision:execFileSync('git',['-C',directory,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),
    trackedChanges:execFileSync('git',['-C',directory,'diff','--name-only','HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean)}];
}));
const rgModule=await import(pathToFileURL(join(resolve(runtimes.dsh),'packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js')).href);
const rgPath=rgModule.rgPath as string;
assert(existsSync(rgPath),'Pinned DSH ripgrep binary is unavailable');
interface ProxyTrial {directory:string;plan:Array<PlannedCall|string>;cursor:number;requests:any[];calls:any[];responses:string[];errors:string[]}
const trials=new Map<string,ProxyTrial>();
const sandboxProofs:any[]=[];
const results:any[]=[];
function observedCalls(text:string){
  const calls=new Map<number,any>();
  for(const line of text.split('\n')){
    if(!line.startsWith('data: ')||line.slice(6)==='[DONE]')continue;
    let row:any;
    try{row=JSON.parse(line.slice(6));}catch{continue;}
    for(const part of row.choices?.[0]?.delta?.tool_calls??[]){
      let call=calls.get(part.index??0);
      if(!call){call={id:part.id??'',function:{name:'',arguments:''}};calls.set(part.index??0,call);}
      if(part.id)call.id=part.id;
      call.function.name+=part.function?.name??'';
      call.function.arguments+=part.function?.arguments??'';
    }
  }
  return [...calls.values()];
}
function scripted(response:PlannedCall|string,index:number):string {
  const tool=typeof response!=='string';
  const base={id:`native-${index}`,object:'chat.completion.chunk',created:1,model:'native-coding-fixture'};
  const delta=tool?{role:'assistant',tool_calls:[{index:0,id:`native-call-${index}`,type:'function',function:{name:response.name,arguments:JSON.stringify(response.args)}}]}:{role:'assistant',content:response};
  return `data: ${JSON.stringify({...base,choices:[{index:0,delta,finish_reason:null}]})}\n\ndata: ${JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:tool?'tool_calls':'stop'}]})}\n\ndata: [DONE]\n\n`;
}
const server=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:120,async fetch(request){
  const id=new URL(request.url).pathname.split('/')[1];
  const trial=trials.get(id);
  if(!trial||request.method!=='POST')return new Response('Unknown benchmark route',{status:404});
  try{
    const body=await request.json();
    trial.requests.push(body);
    if(trial.requests.length>32)throw new Error('Per-stage request limit exceeded');
    let text:string;
    if(mode==='live'){
      const upstream=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
        body:JSON.stringify({...body,model,max_tokens:4096,temperature:0,thinking:{type:'disabled'}}),signal:AbortSignal.timeout(90000)});
      text=await upstream.text();
      if(!upstream.ok)throw new Error(`Provider HTTP ${upstream.status} ${scrubText(text).text.slice(0,1000)}`);
    }else{
      const response=trial.plan[trial.cursor++];
      if(response===undefined)throw new Error('Scripted plan exhausted');
      text=scripted(response,trial.cursor);
    }
    for(const call of observedCalls(text))trial.calls.push({request:trial.requests.length,...validateCall(body,call)});
    trial.responses.push(text);
    writeFileSync(join(trial.directory,'http-requests.json'),JSON.stringify(trial.requests,null,2)+'\n');
    writeFileSync(join(trial.directory,'http-responses.json'),JSON.stringify(trial.responses,null,2)+'\n');
    writeFileSync(join(trial.directory,'call-audit.json'),JSON.stringify(trial.calls,null,2)+'\n');
    return new Response(text,{headers:{'content-type':'text/event-stream'}});
  }catch(error){
    const text=scrubText(String(error)).text;
    trial.errors.push(text);
    return new Response(text,{status:502});
  }
}});
function report(){
  const rows=results.flatMap(result=>result.routes??[]);
  return {version:1,benchmark:'Native built-in coding maintenance',runId,date:new Date().toISOString(),mode,model,platform:`${process.platform}-${process.arch}`,harnesses,sourceHashes,
    sourceDrift:JSON.stringify(hashes())!==JSON.stringify(sourceHashes),toolProfile:{pi:['read','bash','edit','write','grep'],dsh:['read','write','edit','grep','glob','bash','skill'],customToolsRegistered:0},
    migrationModelCalls:0,previousAttempts:readdirSync(work,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&entry.name.startsWith('native-')&&entry.name!==runId)
      .flatMap(entry=>{const path=join(work,entry.name,'report.json');if(!existsSync(path))return [];try{const previous=JSON.parse(readFileSync(path,'utf8'));return [{runId:previous.runId,mode:previous.mode,sourceHashes:previous.sourceHashes,sourceDrift:previous.sourceDrift,summary:previous.summary,raw:entry.name}];}catch{return [];}}),
    sandbox:{backend:'srt',version:'0.0.83',harnessProcessesIsolated:true,caseEnvironmentContainsCredentials:false,modelProxy:'trusted coordinator only',policies:sandboxProofs},
    summary:{cases:selected.length,completedCases:results.length,routes:rows.length,passedRoutes:rows.filter(row=>row.passed).length,
      firstToolCalls:rows.reduce((sum,row)=>sum+row.firstToolCalls,0),legalFirstToolCalls:rows.reduce((sum,row)=>sum+row.legalFirstToolCalls,0),
      errors:results.filter(result=>result.error).length,externalLlmRequests:mode==='live'?[...trials.values()].reduce((sum,trial)=>sum+trial.requests.length,0):0},results};
}
const persist=()=>{
  const bytes=JSON.stringify(report(),null,2).split(root).join('$RUN').split(project).join('$PROJECT')+'\n';
  writeFileSync(join(root,'report.json'),bytes);
  if(output!==join(root,'report.json')){mkdirSync(resolve(output,'..'),{recursive:true});writeFileSync(output,bytes);}
};
async function execute(argv:string[],directory:string,localNetwork=false){
  const response=await runSandboxed({argv:[process.execPath,'--no-env-file',...argv],cwd:directory,read:[project,root,resolve(runtimes.pi!),resolve(runtimes.dsh!)],write:[root],localNetwork,timeoutMs:360000});
  sandboxProofs.push({policySha256:response.backend.policySha256,exitCode:response.exitCode,timedOut:response.timedOut});
  const commandDirectory=join(root,'commands');
  mkdirSync(commandDirectory,{recursive:true});
  writeFileSync(join(commandDirectory,`${sandboxProofs.length}.json`),JSON.stringify({argv,stdout:response.stdout,stderr:response.stderr,exitCode:response.exitCode,resources:response.resources},null,2)+'\n');
  if(response.exitCode!==0)throw new Error(`Sandbox child failed ${response.exitCode}\n${response.stderr.slice(-6000)}\n${response.stdout.slice(-2000)}`);
  return JSON.parse(response.stdout.trim());
}
const cli=(directory:string,...args:string[])=>execute([join(project,'src/cli.ts'),...args],directory);
async function runtime(task:any,harness:'pi'|'dsh',stage:'seed'|'continue',directory:string,recovery?:any){
  mkdirSync(directory,{recursive:true});
  const id=randomUUID();
  const trial:ProxyTrial={directory,plan:replayPlan(task,harness,stage),cursor:0,requests:[],calls:[],responses:[],errors:[]};
  trials.set(id,trial);
  const job={caseId:task.id,harness,stage,directory,runtime:resolve(runtimes[harness]!),providerURL:`http://127.0.0.1:${server.port}/${id}/v1`,modelId:mode==='live'?model:'native-coding-fixture',recovery,rgPath};
  const jobFile=join(directory,'job.json');
  writeFileSync(jobFile,JSON.stringify(job));
  try{
    const result=await execute(['--tsconfig-override',join(resolve(runtimes[harness]!),'tsconfig.json'),join(import.meta.dir,'worker.ts'),jobFile],directory,true);
    assert.equal(trial.errors.length,0,JSON.stringify(trial.errors));
    assert(trial.calls.every(call=>call.schemaValid),JSON.stringify(trial.calls.filter(call=>!call.schemaValid)));
    return {result,trial};
  }finally{writeFileSync(join(directory,'proxy-summary.json'),JSON.stringify({requests:trial.requests.length,calls:trial.calls,errors:trial.errors},null,2)+'\n');}
}
try{
  for(const task of selected){
    const result:any={id:task.id,title:task.title,routes:[],baselines:[]};
    try{
      for(const from of ['pi','dsh'] as const){
        const directory=join(root,task.id,from);
        mkdirSync(directory,{recursive:true});
        const seed=await runtime(task,from,'seed',join(directory,'source'));
        const store=join(directory,'images');
        const beforeRequests=[...trials.values()].reduce((sum,trial)=>sum+trial.requests.length,0);
        const saved=await cli(directory,'save','--harness',from,'--runtime',resolve(runtimes[from]!),'--session',seed.result.session,'--workspace',seed.result.workspace,'--resources',seed.result.resources,'--store',store);
        const targets=[];
        for(const to of ['pi','dsh'] as const){
          const into=join(directory,`to-${to}`);
          const targetTools=to==='pi'?'read,bash,edit,write,grep':'read,write,edit,grep,glob,bash,skill';
          const restored=await cli(directory,'load',saved.image,'--store',store,'--into',into,'--target',to,'--target-tools',targetTools);
          targets.push({to,into,restored});
        }
        const afterRequests=[...trials.values()].reduce((sum,trial)=>sum+trial.requests.length,0);
        assert.equal(afterRequests,beforeRequests,'Migration called the provider');
        const baseline=await runtime(task,from,'continue',join(directory,'baseline'),seed.result);
        result.baselines.push({harness:from,passed:baseline.result.testsPassed,requests:baseline.trial.requests.length,calls:baseline.trial.calls.length});
        for(const {to,into,restored}of targets){
          const continued=await runtime(task,to,'continue',join(directory,`next-${to}`),restored);
          const first=continued.trial.calls.filter(call=>call.request===1);
          const normalize=(body:any,workspace:string,resources:string)=>JSON.stringify(body).split(workspace).join('$WORKSPACE').split(resources).join('$RESOURCES');
          const nextPayloadEquivalent=from===to?normalize(baseline.trial.requests[0],seed.result.workspace,seed.result.resources)===normalize(continued.trial.requests[0],restored.workspace,restored.resources):null;
          const operations=Object.fromEntries(Object.keys(seed.result.operations).map(name=>[name,seed.result.operations[name]||continued.result.operations[name]]));
          const route={from,to,passed:false,
            firstToolCalls:first.length,legalFirstToolCalls:first.filter(call=>call.schemaValid).length,allCalls:continued.trial.calls.length,allCallsLegal:continued.trial.calls.every(call=>call.schemaValid),
            unknownToolErrors:continued.trial.calls.filter(call=>call.errors.some((error:string)=>error.startsWith('Unknown'))).length,toolErrors:continued.result.failedResults.length,
            criticalToolErrors:continued.result.criticalToolErrors.length,nextPayloadEquivalent,sourceOperations:seed.result.operations,targetOperations:continued.result.operations,operations,
            operationCoverageComplete:Object.values(operations).every(Boolean),
            testsPassed:continued.result.testsPassed,staged:continued.result.staged,worktree:continued.result.worktree,gitStateMatchesBaseline:continued.result.status===baseline.result.status,
            nativeTools:continued.result.header.tools.map((tool:any)=>tool.name),migrationModelCalls:0,requests:continued.trial.requests.length,
            raw:`${task.id}/${from}/next-${to}`,image:saved.image,changes:restored.changes};
          route.passed=route.testsPassed===true&&route.allCallsLegal&&route.unknownToolErrors===0&&route.criticalToolErrors===0
            &&route.gitStateMatchesBaseline&&route.operationCoverageComplete&&route.firstToolCalls>0&&route.legalFirstToolCalls===route.firstToolCalls&&route.nextPayloadEquivalent!==false;
          result.routes.push(route);
          console.log(JSON.stringify({case:task.id,...route}));
          assert(route.passed,`Route verification failed ${JSON.stringify({from,to,operations,allCallsLegal:route.allCallsLegal,unknownToolErrors:route.unknownToolErrors,criticalToolErrors:route.criticalToolErrors,nextPayloadEquivalent})}`);
        }
      }
    }catch(error){result.error=scrubText(String(error)).text;console.error(JSON.stringify({case:task.id,error:result.error}));}
    results.push(result);persist();
  }
}finally{server.stop(true);persist();}
const final=report();
console.log(JSON.stringify(final.summary));
if(final.sourceDrift||final.summary.errors||final.summary.routes!==selected.length*4||final.summary.passedRoutes!==final.summary.routes)process.exitCode=1;
