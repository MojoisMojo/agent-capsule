import {auditMessagesStream,defaultClaudeModel,paidClaudeOptions,paidMessagesRequest} from './anthropic-continuation.ts';
import {benchmarkOption} from '../environment.ts';
import {claudePlan,codingTools} from './claude-runtime.ts';
import {messagesEvents,validateReplayHistory} from './messages-provider.ts';
import {codexPlan} from './codex-runtime.ts';
import {chatRequest,checkResponsesCall,codexItems,responsesEvents} from './responses-provider.ts';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {runSandboxed} from '../../src/sandbox.ts';
import {inside,scrubText} from '../../src/paths.ts';
import {codingCases,replayPlan,type PlannedCall} from './cases.ts';
import {validateCall} from './schema.ts';

const project=resolve(import.meta.dir,'../..');
const {values}=parseArgs({options:{'with-codex':{type:'boolean'},'with-claude':{type:'boolean'},'paid-claude-target':{type:'boolean'},'rehearse-claude-target':{type:'boolean'},mode:{type:'string',default:'replay'},case:{type:'string'},'work-dir':{type:'string'},output:{type:'string'}}});
assert(values.mode==='replay'||values.mode==='live','Select replay or live');
const paidClaude=paidClaudeOptions(!!values['paid-claude-target'],values.mode,!!values['with-claude'],values.case);
const rehearsal=!!values['rehearse-claude-target'];
if(rehearsal) assert(values.mode==='replay' && values['with-claude'] && values.case==='slug',
  '--rehearse-claude-target requires --with-claude --mode replay --case slug');
const claudeTargetProfile=!!paidClaude||rehearsal;
assert(values['work-dir'],'--work-dir is required');
const work=resolve(values['work-dir']);
assert(!inside(project,work),'Scratch belongs outside the public project');
const runtimes={pi:benchmarkOption('PI_RUNTIME'),dsh:benchmarkOption('DSH_RUNTIME')};
assert(runtimes.pi&&runtimes.dsh,'Set both pinned runtime paths');
const four=!!values['with-claude'];
const all=four||!!values['with-codex'];
const claude=benchmarkOption('CLAUDE_BINARY');
if(four){assert(claude&&existsSync(claude),'Set CAPSULE_CLAUDE_BINARY');}
const codex=benchmarkOption('CODEX_BINARY');
if(all)assert(codex&&existsSync(codex),'Set CAPSULE_CODEX_BINARY to the pinned binary');
const hosts:Array<'pi'|'dsh'|'codex'|'claude'>=four?['claude','codex','pi','dsh']:all?['pi','dsh','codex']:['pi','dsh'];
const runtimePath=(h:typeof hosts[number])=>resolve(h==='claude'?claude!:h==='codex'?codex!:runtimes[h]!);
const mode=values.mode;
const targetsAvailable=hosts.filter(h=>claudeTargetProfile?h==='claude':mode==='replay'||h!=='claude');
const deepseekLive=mode==='live'&&!paidClaude;
let externalRequests=0;
const key=benchmarkOption('API_KEY');
if(deepseekLive)assert(key,'Live coordinator requires CAPSULE_API_KEY in its environment');
const selected=values.case?codingCases.filter(item=>item.id===values.case):codingCases;
assert(selected.length,'Unknown case');
const runId=`native-${mode}-${Date.now()}-${randomUUID().slice(0,8)}`;
const root=join(work,runId);
mkdirSync(root,{recursive:true});
const output=resolve(values.output??join(root,'report.json'));
const model=paidClaude?.model ?? (deepseekLive?(benchmarkOption('MODEL')??'deepseek-flash'):'scripted-native-provider');
const hash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');
const sourceFiles=()=>[...readdirSync(join(project,'src')).filter(file=>file.endsWith('.ts')).map(file=>'src/'+file),
  ...readdirSync(import.meta.dir).filter(file=>file.endsWith('.ts')).map(file=>'benchmark/native-coding/'+file)].sort();
const hashes=()=>Object.fromEntries([...sourceFiles(),...(all?['benchmark/probes/codex-host.ts']:[]),...(four?['lib/cli.js','lib/pi.js','lib/dsh.js']:[])].map(file=>[file,hash(join(project,file))]));
const sourceHashes=hashes();
const gitOptions={encoding:'utf8' as const,env:{PATH:process.env.PATH,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}};
const harnesses:Record<string,unknown>=Object.fromEntries((['pi','dsh'] as const).map(harness=>{
  const directory=resolve(runtimes[harness]!);
  return [harness,{revision:execFileSync('git',['-C',directory,'rev-parse','HEAD'],gitOptions).trim(),
    trackedChanges:execFileSync('git',['-C',directory,'diff','--name-only','HEAD'],gitOptions).trim().split('\n').filter(Boolean)}];
}));
if(four)harnesses.claude={version:'2.1.332',binarySha256:hash(claude!)};
if(all)harnesses.codex={version:'0.135.0',binarySha256:hash(codex!)};
const rgModule=await import(pathToFileURL(join(resolve(runtimes.dsh),'packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js')).href);
const rgPath=rgModule.rgPath as string;
assert(existsSync(rgPath),'Pinned DSH ripgrep binary is unavailable');
interface ProxyTrial {active:boolean;receiver:boolean;providerReceipts:{messageId:string;model:string;requestId:string|null}[];directory:string;plan:Array<PlannedCall|string>;cursor:number;requests:any[];calls:any[];responses:string[];errors:string[]}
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
  if(!trial?.active||request.method!=='POST')return new Response('Unknown benchmark route',{status:404});
  try{
    const endpoint=new URL(request.url).pathname;
    if(trial.receiver && endpoint!=='/'+id+'/v1/messages' && endpoint!=='/'+id+'/v1/messages/count_tokens')
      return new Response('Unexpected continuation endpoint',{status:404});
    if(new URL(request.url).pathname.endsWith('/messages/count_tokens'))return Response.json({input_tokens:10});
    const body=await request.json();
    trial.requests.push(body);
    writeFileSync(join(trial.directory,'http-requests.json'),JSON.stringify(trial.requests,null,2)+'\n');
    if(trial.requests.length>32)throw new Error('Per-stage request limit exceeded');
    let text:string;
    const isResponses=new URL(request.url).pathname.endsWith('/responses');
    const outbound=trial.receiver?paidMessagesRequest(request.headers,body,paidClaude??{model:defaultClaudeModel,apiKey:'rehearsal-only'}):undefined;
    if(outbound && paidClaude){
      if(trial.requests.length>12)throw new Error('Paid continuation exceeded 12 requests');
      externalRequests++;
      const upstream=await fetch(outbound);
      text=(await upstream.text()).replaceAll(paidClaude.apiKey,'[REDACTED]');
      // Save the wire response even if Anthropic rejects it or the stream ends early.
      writeFileSync(join(trial.directory,'anthropic-'+trial.requests.length+'.json'),JSON.stringify({
        status:upstream.status,requestId:upstream.headers.get('request-id'),body:text}));
      if(!upstream.ok)throw new Error('Anthropic Messages HTTP '+upstream.status);
      const observed=auditMessagesStream(text,body.tools);
      trial.providerReceipts.push({messageId:observed.messageId,model:observed.model,requestId:upstream.headers.get('request-id')});
      for(const call of observed.calls)trial.calls.push({request:trial.requests.length,...call});
    }else if(new URL(request.url).pathname.endsWith('/messages')){
      try {validateReplayHistory(body.messages);}catch(error){
        trial.errors.push(String(error));
        return Response.json({type:'error',error:{type:'invalid_request_error',message:String(error)}},{status:400});
      }
      const step=trial.plan[trial.cursor++];
      if(step===undefined)throw new Error('Messages replay plan exhausted');
      const blockId=id+'-'+trial.cursor;
      if(typeof step!=='string'){
        const catalog={tools:body.tools.map((t:any)=>({name:t.name,parameters:t.input_schema}))};
        trial.calls.push({request:trial.requests.length,...validateCall(catalog,{id:'toolu_'+blockId,function:{name:step.name,arguments:JSON.stringify(step.args)}})});
      }
      text=messagesEvents(step,blockId,body.model);
      if(trial.receiver && rehearsal) assert(auditMessagesStream(text,body.tools).calls.every(call=>call.schemaValid));
    }else if(isResponses){
      let plan:Array<PlannedCall|string>,usage:any={input_tokens:0,output_tokens:0,total_tokens:0};
      if(deepseekLive){
        const payload=chatRequest(body,model);
        externalRequests++;
        const res=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+key},body:JSON.stringify(payload),signal:AbortSignal.timeout(90000)});
        const answer=await res.json();
        writeFileSync(join(trial.directory,'provider-'+trial.requests.length+'.json'),JSON.stringify({request:payload,response:answer}));
        if(!res.ok)throw new Error('Provider HTTP '+res.status);
        const message=answer.choices[0].message;
        plan=message.tool_calls?.length?message.tool_calls.map((c:any)=>({name:c.function.name,args:JSON.parse(c.function.arguments)})):[message.content];
        usage={input_tokens:answer.usage.prompt_tokens,output_tokens:answer.usage.completion_tokens,total_tokens:answer.usage.total_tokens};
      }else{
        const step=trial.plan[trial.cursor++];if(step===undefined)throw new Error('Scripted plan exhausted');plan=[step];
      }
      const items=codexItems(plan,trial.requests.length,id);
      for(const item of items)if(item.type!=='message')trial.calls.push({request:trial.requests.length,...checkResponsesCall(body,item)});
      text=responsesEvents(items,trial.requests.length,usage);
    }else if(deepseekLive){
      externalRequests++;
      const upstream=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${key}`},
        body:JSON.stringify({...body,model,max_tokens:4096,temperature:0,thinking:{type:'disabled'}}),signal:AbortSignal.timeout(90000)});
      text=await upstream.text();
      if(!upstream.ok)writeFileSync(join(trial.directory,'provider-error-'+trial.requests.length+'.json'),JSON.stringify({status:upstream.status,body:text}));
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
    ...(claudeTargetProfile?{profile:paidClaude?'paid-claude-target':'claude-target-rehearsal',sourceProvider:'scripted',baselineProvider:'scripted',
      targetProvider:paidClaude?'Anthropic Messages':'scripted Messages',maxPaidRequestsPerTarget:paidClaude?12:0}:{}),
    sourceDrift:JSON.stringify(hashes())!==JSON.stringify(sourceHashes),toolProfile:{pi:['read','bash','edit','write','grep'],dsh:['read','write','edit','grep','glob','bash','skill'],...(four?{claude:codingTools}:{}),customToolsRegistered:0},
    migrationModelCalls:0,previousAttempts:readdirSync(work,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&entry.name.startsWith('native-')&&entry.name!==runId)
      .flatMap(entry=>{const path=join(work,entry.name,'report.json');if(!existsSync(path))return [];try{const previous=JSON.parse(readFileSync(path,'utf8'));return [{runId:previous.runId,mode:previous.mode,sourceHashes:previous.sourceHashes,sourceDrift:previous.sourceDrift,summary:previous.summary,raw:entry.name}];}catch{return [];}}),
    sandbox:{backend:'srt',version:'0.0.83',harnessProcessesIsolated:true,caseEnvironmentContainsCredentials:false,modelProxy:'trusted coordinator only',policies:sandboxProofs},
    summary:{cases:selected.length,completedCases:results.length,routes:rows.length,passedRoutes:rows.filter(row=>row.passed).length,
      firstToolCalls:rows.reduce((sum,row)=>sum+row.firstToolCalls,0),legalFirstToolCalls:rows.reduce((sum,row)=>sum+row.legalFirstToolCalls,0),
      errors:results.filter(result=>result.error).length,externalLlmRequests:externalRequests},results};
}
const persist=()=>{
  const bytes=JSON.stringify(report(),null,2).split(root).join('$RUN').split(project).join('$PROJECT')+'\n';
  writeFileSync(join(root,'report.json'),bytes);
  if(output!==join(root,'report.json')){mkdirSync(resolve(output,'..'),{recursive:true});writeFileSync(output,bytes);}
};
async function execute(argv:string[],directory:string,localNetwork=false){
  const [caseId,sourceHost]=relative(root,directory).split(sep);
  assert(selected.some(task=>task.id===caseId)&&hosts.includes(sourceHost as typeof hosts[number]),'Missing isolated case directory');
  const fixture=join(root,caseId,sourceHost);
  const response=await runSandboxed({argv:[process.execPath,'--no-env-file',...argv],cwd:directory,read:[project,fixture,resolve(runtimes.pi!),resolve(runtimes.dsh!),...(four?[resolve(claude!)]:[]),...(all?[resolve(codex!),...(process.platform==='darwin'?['/etc']:[])]:[])],write:[fixture],localNetwork,timeoutMs:360000});
  sandboxProofs.push({policySha256:response.backend.policySha256,exitCode:response.exitCode,timedOut:response.timedOut});
  const commandDirectory=join(root,'commands');
  mkdirSync(commandDirectory,{recursive:true});
  writeFileSync(join(commandDirectory,`${sandboxProofs.length}.json`),JSON.stringify({argv,stdout:response.stdout,stderr:response.stderr,exitCode:response.exitCode,resources:response.resources},null,2)+'\n');
  if(response.exitCode!==0)throw new Error(`Sandbox child failed ${response.exitCode}\n${response.stderr.slice(-6000)}\n${response.stdout.slice(-2000)}`);
  return JSON.parse(response.stdout.trim());
}
const cli=(directory:string,...args:string[])=>execute([join(project,four?'lib/cli.js':'src/cli.ts'),...args],directory);
async function runtime(task:any,harness:typeof hosts[number],stage:'seed'|'continue',directory:string,recovery?:any,receiver=false){
  mkdirSync(directory,{recursive:true});
  const id=randomUUID();
  const trial:ProxyTrial={active:true,receiver,providerReceipts:[],directory,plan:harness==='claude'?claudePlan(task,stage,recovery?.workspace??join(directory,'workspace')):harness==='codex'?codexPlan(task,stage):replayPlan(task,harness,stage),cursor:0,requests:[],calls:[],responses:[],errors:[]};
  trials.set(id,trial);
  const job={four,...(claudeTargetProfile && harness==='claude'?{anthropicModel:paidClaude?.model??defaultClaudeModel}:{}),caseId:task.id,harness,stage,directory,runtime:runtimePath(harness),providerURL:`http://127.0.0.1:${server.port}/${id}/v1`,modelId:deepseekLive?model:'native-coding-fixture',recovery,rgPath};
  const jobFile=join(directory,'job.json');
  writeFileSync(jobFile,JSON.stringify(job));
  try{
    const result=await execute([...(['codex','claude'].includes(harness)?[]:['--tsconfig-override',join(runtimePath(harness),'tsconfig.json')]),join(import.meta.dir,'worker.ts'),jobFile],directory,true);
    assert.equal(trial.errors.length,0,JSON.stringify(trial.errors));
    assert(trial.calls.every(call=>call.schemaValid),JSON.stringify(trial.calls.filter(call=>!call.schemaValid)));
    return {result,trial};
  }finally{trial.active=false;writeFileSync(join(directory,'proxy-summary.json'),JSON.stringify({requests:trial.requests.length,calls:trial.calls,errors:trial.errors},null,2)+'\n');}
}
try{
  for(const task of selected){
    const result:any={id:task.id,title:task.title,routes:[],baselines:[]};
    results.push(result);
    try{
      for(const from of hosts){
        try {
          const directory=join(root,task.id,from);
          mkdirSync(directory,{recursive:true});
          const seed=await runtime(task,from,'seed',join(directory,'source'));
          const store=join(directory,'images');
          const beforeRequests=[...trials.values()].reduce((sum,trial)=>sum+trial.requests.length,0);
          const saved=await cli(directory,'save','--harness',from,...(four?[]:['--runtime',runtimePath(from)]),'--session',seed.result.session,'--workspace',seed.result.workspace,'--resources',seed.result.resources,'--store',store);
          const targets=[];
          for(const to of targetsAvailable){
            const into=join(directory,`to-${to}`);
            const targetTools=to==='claude'?codingTools.join(','):to==='codex'?'exec_command,apply_patch':to==='pi'?'read,bash,edit,write,grep':'read,write,edit,grep,glob,bash,skill';
            const restored=await cli(directory,'load',saved.image,'--isolated-state','--store',store,'--into',into,'--target',to,'--target-tools',targetTools);
            targets.push({to,into,restored});
          }
          const afterRequests=[...trials.values()].reduce((sum,trial)=>sum+trial.requests.length,0);
          assert.equal(afterRequests,beforeRequests,'Migration called the provider');
          const baseline=await runtime(task,from,'continue',join(directory,'baseline'),seed.result);
          result.baselines.push({harness:from,passed:baseline.result.testsPassed,requests:baseline.trial.requests.length,calls:baseline.trial.calls.length});
          for(const {to,into,restored}of targets){
            const continued=await runtime(task,to,'continue',join(directory,`next-${to}`),restored,claudeTargetProfile);
            const first=continued.trial.calls.filter(call=>call.request===1);
            const normalize=(body:any,workspace:string,resources:string,codexHome?:string,claudeConfig?:string,hostHome?:string)=>{
              let canonical=body;
              if(to==='codex'){const {client_metadata,...view}=body;canonical=view;}
              if(to==='claude'){
                const identity=JSON.parse(body.metadata.user_id);
                // A new installation allocates its own device identity.
                canonical={...body,metadata:{...body.metadata,user_id:JSON.stringify({...identity,device_id:'$DEVICE'})}};
              }
              let output=JSON.stringify(canonical).split(workspace).join('$WORKSPACE').split(resources).join('$RESOURCES');
              if(codexHome)output=output.split(codexHome).join('$CODEX_HOME');
              if(claudeConfig)output=output.split(claudeConfig).join('$CLAUDE_CONFIG');
              if(hostHome)output=output.split(hostHome).join('$HOST_HOME');
              return output;
            };
            const nextPayloadEquivalent=from===to?normalize(baseline.trial.requests[0],seed.result.workspace,seed.result.resources,seed.result.codexHome,seed.result.claudeHome,seed.result.hostHome)===normalize(continued.trial.requests[0],restored.workspace,restored.resources,restored.codexHome,continued.result.claudeHome,continued.result.hostHome):null;
            const operations=Object.fromEntries(Object.keys(seed.result.operations).map(name=>[name,seed.result.operations[name]||continued.result.operations[name]]));
            const route={from,to,sourceProvider:paidClaude?'replay':from==='claude'?'scripted Messages':mode,targetProvider:paidClaude?'Anthropic Messages':mode,
              ...(paidClaude?{providerReceipts:continued.trial.providerReceipts}:{}),passed:false,
              firstToolCalls:first.length,legalFirstToolCalls:first.filter(call=>call.schemaValid).length,allCalls:continued.trial.calls.length,allCallsLegal:continued.trial.calls.every(call=>call.schemaValid),
              unknownToolErrors:continued.trial.calls.filter(call=>call.errors.some((error:string)=>error.startsWith('Unknown'))).length,toolErrors:continued.result.failedResults.length,
              criticalToolErrors:continued.result.criticalToolErrors.length,nextPayloadEquivalent,sourceOperations:seed.result.operations,targetOperations:continued.result.operations,operations,
              operationCoverageComplete:Object.values(operations).every(Boolean),
              testsPassed:continued.result.testsPassed,staged:continued.result.staged,worktree:continued.result.worktree,gitStateMatchesBaseline:continued.result.status===baseline.result.status,
              nativeTools:continued.result.header.tools.map((tool:any)=>tool.name),migrationModelCalls:0,requests:continued.trial.requests.length,
              raw:`${task.id}/${from}/next-${to}`,image:saved.image,changes:restored.changes};
            route.passed=(!paidClaude || (continued.trial.providerReceipts.length>0 && continued.trial.providerReceipts.length===continued.trial.requests.length))
              &&route.testsPassed===true&&route.allCallsLegal&&route.unknownToolErrors===0&&route.criticalToolErrors===0
              &&route.gitStateMatchesBaseline&&route.operationCoverageComplete&&route.firstToolCalls>0&&route.legalFirstToolCalls===route.firstToolCalls&&route.nextPayloadEquivalent!==false;
            result.routes.push(route);
            console.log(JSON.stringify({case:task.id,...route}));
            if(paidClaude)persist();
            assert(route.passed,`Route verification failed ${JSON.stringify({from,to,operations,allCallsLegal:route.allCallsLegal,unknownToolErrors:route.unknownToolErrors,criticalToolErrors:route.criticalToolErrors,nextPayloadEquivalent})}`);
          }
        } catch(error) {
          if(!claudeTargetProfile) throw error;
          result.error='One or more Claude receiver continuations failed';
          (result.failures??=[]).push({from,to:'claude',error:scrubText(String(error)).text});
          console.error(JSON.stringify({case:task.id,...result.failures.at(-1)}));
          persist();
        }
      }
    }catch(error){result.error=scrubText(String(error)).text;console.error(JSON.stringify({case:task.id,error:result.error}));}
    persist();
  }
}finally{server.stop(true);persist();}
const final=report();
console.log(JSON.stringify(final.summary));
if(final.sourceDrift||final.summary.errors||final.summary.routes!==selected.length*hosts.length*targetsAvailable.length||final.summary.passedRoutes!==final.summary.routes)process.exitCode=1;
