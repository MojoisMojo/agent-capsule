// Receive a cross-device HTTP recording. The transport boundary accepts only GET
// requests for the two demo refs and their content-addressed objects.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {existsSync,mkdirSync,readFileSync,renameSync,statSync,unlinkSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {recorder,put} from './record.ts';
const [root,project,pi,socket,helper]=process.argv.slice(2).map(p=>resolve(p));process.chdir(root);
// A trusted forwarding helper can only GET /v1 from one read-only
// registry. The sandbox uses a request spool and cannot open external sockets.
const spool=join(root,'transport');mkdirSync(spool,{recursive:true});let sequence=0;
const bridge=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
  const id=String(++sequence),file=join(spool,id),url=new URL(req.url),path=url.pathname+url.search;
  if(req.method!=='GET')return new Response('method',{status:405});
  writeFileSync(file+'.tmp',path);renameSync(file+'.tmp',file+'.request');
  const until=Date.now()+120000;
  while(!existsSync(file+'.status')){if(Date.now()>until)return new Response('upstream timeout',{status:504});await Bun.sleep(4);}
  const status=Number(readFileSync(file+'.status','utf8'));unlinkSync(file+'.status');
  const content=readFileSync(file+'.body');unlinkSync(file+'.body');
  return new Response(content,{status,headers:{'content-length':String(content.length)}});
}});
const env={...process.env,REGISTRY:bridge.url.origin,AGENT_GO_REGISTRY_TOKEN:'replay-reader',NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1'};
const cli=join(project,'src/cli.ts');
async function pull(label:string,ref:string){
  const p=Bun.spawn([process.execPath,helper,root,cli,label,'agent-go pull '+ref+' --from "$REGISTRY" --store cas'],{cwd:root,env,stderr:'pipe',stdout:'pipe'});
  const result=await new Response(p.stdout).text(),err=await new Response(p.stderr).text();assert.equal(await p.exited,0,err);return JSON.parse(result);
}
const base=await pull('pull-base','base'),head=await pull('pull-head','head'),repeat=await pull('pull-repeat','head');
assert.equal(repeat.output.transferredBytes,0);bridge.stop();
const load=recorder(root,cli)('load','agent-go load head --store cas --into desk --target pi');
assert.equal(statSync(join(load.output.workspace,'dataset.bin')).size,1024**3);
assert.equal(readFileSync(join(load.output.workspace,'retry.ts'),'utf8'),'export const retryLimit = 3;\n');
const requests:any[]=[];
const service=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
  const body=await req.json();requests.push(body);assert(requests.length<=2);
  const first=requests.length===1;
  const delta=first?{role:'assistant',tool_calls:[{index:0,id:'verified_read',type:'function',function:{name:'read',arguments:'{"path":"retry.ts"}'}}]}:{role:'assistant',content:'The retry limit is three.'};
  const frame=(delta:unknown,finish_reason:string|null)=>'data: '+JSON.stringify({id:'read-receipt',object:'chat.completion.chunk',created:1,model:'native-coding-fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n';
  return new Response(frame(delta,null)+frame({},first?'tool_calls':'stop')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
}});
const {createNativeRuntime}=await import(pathToFileURL(join(project,'benchmark/native-coding/runtime.ts')).href);
const runtime=await createNativeRuntime({runtime:pi,harness:'pi',cwd:load.output.workspace,resources:join(root,'agent-resources'),stateRoot:join(root,'state'),
  providerURL:service.url.href+'v1',session:load.output.session,sessionId:load.output.sessionId});
try{
  const before=await runtime.snapshot();await runtime.prompt('Read retry.ts and verify the saved retry limit.');
  const after=await runtime.snapshot(),calls=after.calls.slice(before.calls.length),results=after.results.slice(before.results.length);
  assert.equal(requests.length,2);assert.equal(calls.length,1);assert.equal(calls[0].name,'read');assert.equal(results[0].isError,false);
  assert(JSON.stringify(requests[0]).includes('Check retry boundary 258.'));assert(JSON.stringify(requests[1]).includes('export const retryLimit = 3;'));
  put(join(root,'receiver-recording.json'),{os:process.platform,arch:process.arch,base,head,repeat,load,calls,results,retainedTurns:258,externalModelCalls:0});
}finally{await runtime.dispose();service.stop();}
