import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createNativeRuntime} from '../benchmark/native-coding/runtime.ts';
import {nativeCall,type PlannedCall} from '../benchmark/native-coding/cases.ts';
import {validateCall} from '../benchmark/native-coding/schema.ts';
import {Store} from '../src/store.ts';
import {rowsFromFile} from '../src/session-io.ts';

// Executed only by benchmark/probes/native-commands-long.ts inside srt.
const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const harness:'pi'|'dsh'=job.harness;
const root=resolve(job.directory);
const source=(file:string):Promise<any>=>import(pathToFileURL(join(job.runtime,file)).href);
let rt:any;
let modelRequests=0;
let plan:Array<PlannedCall|string>=[];
const notifications:Array<{message:string;type:string}>=[];
const operations:any[]=[];
let maximumObservedRSS=0;
const memory=setInterval(()=>{maximumObservedRSS=Math.max(maximumObservedRSS,process.memoryUsage().rss);},10);
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request){
  const body=await request.json();
  modelRequests++;
  const item=plan.shift();
  assert(item!==undefined,'A native /cap command unexpectedly requested inference');
  if(typeof item!=='string')assert(validateCall(body,{id:`call-${modelRequests}`,function:{name:item.name,arguments:JSON.stringify(item.args)}}).schemaValid);
  const base={id:`response-${modelRequests}`,object:'chat.completion.chunk',created:1,model:'native-long'};
  const delta=typeof item==='string'?{role:'assistant',content:item}:{role:'assistant',tool_calls:[{index:0,id:`call-${modelRequests}`,type:'function',function:{name:item.name,arguments:JSON.stringify(item.args)}}]};
  return new Response(`data: ${JSON.stringify({...base,choices:[{index:0,delta,finish_reason:null}]})}\n\ndata: ${JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:typeof item==='string'?'stop':'tool_calls'}]})}\n\ndata: [DONE]\n\n`,{headers:{'content-type':'text/event-stream'}});
}});
const initialCwd=join(root,'workspace');
const resources=join(root,'resources');
const stateRoot=join(root,'state');
const store=job.store??join(root,'store');
for(const path of [root,initialCwd,resources,stateRoot])mkdirSync(path,{recursive:true});
writeFileSync(join(initialCwd,'AGENTS.md'),'Preserve LONG-CONTINUATION. Use the current host native tools.\n');
writeFileSync(join(initialCwd,'answer.txt'),'LONG-CONTINUATION\n');
const entry=await import(pathToFileURL(job.nativePackage).href);
const options=(cwd=initialCwd,session?:string)=>({runtime:job.runtime,harness,cwd,resources,stateRoot,providerURL:`http://127.0.0.1:${server.port}`,
  modelId:'native-long',rgPath:job.rgPath,...(session?{session}:{}),
  ...(harness==='pi'?{extensionFactories:[entry.default]}:{configureDsh:async(ctx:any)=>{
    const commands=await source('packages/interaction/commands/src/index.ts');
    await ctx.plugin(commands.default??commands);
    await ctx.plugin(entry);
  }})});

async function bindPi(){
  const session=rt.rawSession;
  const ui=session.extensionRunner.createCommandContext().ui;
  await session.bindExtensions({mode:'tui',uiContext:{...ui,notify:(message:string,type='info')=>notifications.push({message,type})},
    commandContextActions:{waitForIdle:()=>rt.rawSession.waitForIdle(),switchSession:async(path:string,settings:any)=>{
      // The embedding SDK deliberately delegates replacement to its host. Re-open
      // with the official SDK/resource loader and rebind the fresh command ctx.
      const {SessionManager}=await source('packages/coding-agent/src/core/session-manager.ts');
      const manager=SessionManager.open(path,undefined,settings?.cwdOverride);
      await rt.dispose();
      rt=await createNativeRuntime(options(manager.getCwd(),path));
      await bindPi();
      if(settings?.withSession)await settings.withSession(rt.rawSession.extensionRunner.createCommandContext());
      return {cancelled:false};
    },newSession:()=>{throw new Error('Unexpected newSession');},fork:()=>{throw new Error('Unexpected fork');},
    navigateTree:()=>{throw new Error('Unexpected tree navigation');},reload:()=>{throw new Error('Unexpected reload');}},
    onError:(error:any)=>{throw new Error(JSON.stringify(error));}});
  assert(session.extensionRunner.getRegisteredCommands().some((command:any)=>command.name==='cap'));
}
async function open(session?:string){
  rt=await createNativeRuntime(options(initialCwd,session));
  if(harness==='pi')await bindPi();
  else assert(rt.ctx.commands.list(rt.agent).some((command:any)=>command.name==='cap'));
}
function sessionPath(){return harness==='pi'?rt.sessionManager.getSessionFile():rt.sessionFile;}
function counts(){
  if(harness==='pi'){
    const entries=rt.sessionManager.getEntries();
    return {entries:entries.length,messages:entries.filter((row:any)=>row.type==='message').length,
      completedTurns:entries.filter((row:any)=>row.type==='message'&&row.message.role==='assistant'&&row.message.stopReason==='stop').length};
  }
  const events=rt.agent.session.snapshotEvents();
  return {entries:events.length,messages:rt.agent.session.deriveMessages().length,
    completedTurns:events.filter((event:any)=>event.type==='turn/end').length};
}
async function command(text:string,expected='success'){
  const requests=modelRequests;
  const before=process.memoryUsage();
  const start=performance.now();
  const previous=notifications.length;
  let kind='success';
  if(harness==='pi'){
    await rt.rawSession.prompt(`/cap ${text} --store ${JSON.stringify(store)}`);
    if(notifications.slice(previous).some(item=>item.type==='error'))kind='error';
  }else{
    const result=await rt.ctx.commands.execute(rt.agent,`/cap ${text} --store ${JSON.stringify(store)}`,[],new AbortController().signal);
    kind=result?.result.kind;
  }
  assert.equal(kind,expected,JSON.stringify(notifications.slice(previous)));
  assert.equal(modelRequests,requests,'Native command issued an inference request');
  operations.push({command:text.split(' ')[0],milliseconds:performance.now()-start,inferenceRequests:0,
    rssBeforeBytes:before.rss,rssAfterBytes:process.memoryUsage().rss,kind});
}
async function scriptedRead(){
  plan=[nativeCall(harness,'read',{path:'answer.txt'}),'LONG-CONTINUATION remains ready.'];
  await rt.prompt('Read answer.txt with this host native reader and confirm the saved continuation marker.');
  assert.equal(plan.length,0);
}
async function seed(){
  // One actual native request/tool execution establishes the upstream request
  // header. The long history then uses the upstream validated append APIs.
  await scriptedRead();
  const snapshot=await rt.snapshot();
  const template=snapshot.results[0];
  assert(template&&!template.isError);
  const payload='历史上下文 🌱 '.repeat(job.bodyRepeats??128);
  if(harness==='pi'){
    const manager=rt.sessionManager;
    const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
    for(let round=0;round<job.rounds;round++){
      const id=`long-${round}`;
      manager.appendMessage({role:'user',content:[{type:'text',text:`Turn ${round}. ${payload}`}],timestamp:round});
      manager.appendMessage({role:'assistant',api:'openai-completions',provider:'native-benchmark',model:'native-long',
        content:[{type:'toolCall',id,name:'read',arguments:{path:'answer.txt'}}],usage,stopReason:'toolUse',timestamp:round});
      manager.appendMessage({role:'toolResult',toolCallId:id,toolName:'read',content:template.content,isError:false,timestamp:round});
      manager.appendMessage({role:'assistant',api:'openai-completions',provider:'native-benchmark',model:'native-long',
        content:[{type:'text',text:`Verified round ${round}. ${payload}`}],usage,stopReason:'stop',timestamp:round});
    }
    const file=sessionPath();
    await rt.dispose();
    await open(file);
  }else{
    const llm=await source('packages/llm/llm/src/index.ts');
    const session=rt.agent.session;
    for(let index=0;index<job.rounds;index++){
      const turn=index+2;
      const id=`long-${index}`;
      const argumentsText=JSON.stringify({file_path:'answer.txt'});
      session.append('turn/start',{turn});
      session.append('user/message',llm.createUserMessage({content:[{type:'text',text:`Turn ${index}. ${payload}`}],source:{kind:'user'}}),{surfaceOp:'append'});
      session.append('step/start',{turn,step:1});
      session.append('assistant/message',{turn,step:1,stream:[],message:llm.createAssistantMessage({content:[{type:'tool-call',id,name:'read',arguments:argumentsText}],source:{provider:'native-benchmark',model:'native-long'}})},{surfaceOp:'append'});
      session.append('tool/call',{turn,step:1,callId:id,name:'read',arguments:argumentsText});
      session.append('tool/result',{turn,step:1,message:llm.createToolResultMessage({callId:id,content:template.content,isError:false})},{surfaceOp:'append'});
      session.append('step/end',{turn,step:1});
      session.append('step/start',{turn,step:2});
      session.append('assistant/message',{turn,step:2,stream:[],message:llm.createAssistantMessage({content:[{type:'text',text:`Verified round ${index}. ${payload}`}],source:{provider:'native-benchmark',model:'native-long'}})},{surfaceOp:'append'});
      session.append('step/end',{turn,step:2});
      session.append('turn/end',{turn,reason:{kind:'completed'}});
    }
    assert(await rt.ctx.sessions.flush(session));
  }
}
async function activateAfterLoad(destination:string){
  if(harness==='dsh'){
    const receipt=JSON.parse(readFileSync(join(destination,'agent-go-session.json'),'utf8'));
    rt.agent=rt.ctx.agents.get(receipt.sessionId);
    assert(rt.agent);
    rt.rawSession=rt.agent.session;
    rt.sessionFile=JSON.parse(readFileSync(join(destination,'recovery.json'),'utf8')).session;
    rt.prompt=async(text:string)=>{
      const llm=await source('packages/llm/llm/src/index.ts');
      rt.agent.followup(llm.createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}));
      await rt.agent.whenIdle();
      const last=rt.agent.session.snapshotEvents().findLast((event:any)=>event.type==='turn/end');
      assert(last?.data.reason.kind!=='error',JSON.stringify(last));
    };
  }
  const snap=await rt.snapshot();
  const tools=harness==='pi'?rt.rawSession.agent.state.tools.map((tool:any)=>({name:tool.name,parameters:tool.parameters})):rt.ctx.tools.schemas(rt.agent);
  // Runtime.snapshot closes over the original DSH agent. Inspect the activated
  // Agent directly when validating the rewritten destination history.
  const calls=harness==='pi'?snap.calls:rt.agent.session.snapshotEvents().filter((event:any)=>event.type==='tool/call').map((event:any)=>({id:event.data.callId,name:event.data.name,args:JSON.parse(event.data.arguments)}));
  const audits=calls.map((call:any)=>validateCall({tools},{id:call.id,function:{name:call.name,arguments:JSON.stringify(call.args)}}));
  assert(audits.length>=job.rounds,'Long built-in trajectory was lost');
  assert(audits.every((call:any)=>call.schemaValid),JSON.stringify(audits.filter((call:any)=>!call.schemaValid).slice(0,3)));
  return {calls:audits.length,allCallsLegal:true,counts:counts(),workspaceMarker:readFileSync(join(harness==='pi'?rt.sessionManager.getCwd():rt.agent.session.header.cwd,'answer.txt'),'utf8').trim()};
}

try{
  await open();
  if(job.stage==='seed'){
    await seed();
    assert.equal(counts().completedTurns,job.rounds+1);
    await command('save -t long');
  }
  const sourceRef=job.ref??'long';
  const destination=join(root,'loaded');
  await command(`load ${JSON.stringify(sourceRef)} ${JSON.stringify(destination)}`);
  const loaded=await activateAfterLoad(destination);
  assert.equal(loaded.workspaceMarker,'LONG-CONTINUATION');
  const immediateRequests=modelRequests;
  const targetRequestHeaderReady=harness!=='dsh'||!!rt.agent.session.requestHeader();
  assert(targetRequestHeaderReady,'Native DSH load must establish a target request header without inference');
  await command('save -t recaptured');
  assert.equal(modelRequests,immediateRequests);
  let strictScannerPassed:boolean|undefined;
  if(harness==='dsh'){
    assert(await rt.ctx.sessions.flush(rt.agent.session));
    const {SessionLogScanner}=await source('packages/session/session-persistence-jsonl/src/format.ts');
    const rows=rowsFromFile(sessionPath());
    const scanner=new SessionLogScanner(Buffer.from(JSON.stringify(rows.next().value)+'\n'),'strict');
    for(const row of rows)scanner.write(Buffer.from(JSON.stringify(row)+'\n'));
    const scan=scanner.finish();
    assert(scan.events.length>=job.rounds);
    strictScannerPassed=true;
  }
  const savedStore=new Store(store);
  const image=savedStore.resolve(job.stage==='seed'?'long':sourceRef);
  const recaptured=savedStore.resolve('recaptured');
  const result={harness,stage:job.stage,rounds:job.rounds,image,recaptured,store,
    sessionBytes:statSync(sessionPath()).size,loaded,operations,zeroModelCallsDuringCommands:true,
    scriptedLoopbackRequests:modelRequests,externalLLMCalls:0,targetRequestHeaderReady,strictScannerPassed,
    maximumObservedRSSBytes:Math.max(maximumObservedRSS,process.memoryUsage().rss),
    primaryProcessMaximumRSSBytes:process.resourceUsage().maxRSS*1024,
    memoryContract:harness==='pi'?'Pi SDK retains SessionManager entries and materialized projection/convertToLlm arrays, O(n) in history. Agent Capsule streams CAS/Spool after this host capture boundary.'
      :'DSH SDK retains immutable events/surface arrays and requires an event array at Agent.create, O(n) in history. Agent Capsule uses generators between this host boundary and CAS/Spool.'};
  writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}finally{
  clearInterval(memory);
  await rt?.dispose();
  server.stop(true);
}
