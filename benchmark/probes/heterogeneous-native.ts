// Run with the released package inside srt on the physical source or receiver.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {chmodSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,readlinkSync,symlinkSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {openHost,type HostJob} from './distribution-host.ts';
import {runCodexTurn,codexSse} from './codex-host.ts';

type Harness='codex'|'pi'|'dsh';
type Job=Omit<HostJob,'harness'> & {harness:Harness; source:Harness;sourceOS:'darwin'|'linux';binary:string;stage:'seed'|'load'};
const job:Job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const {Store}=await import(pathToFileURL(join(job.extractedPackage,'src/store.ts')).href);
const {save,load}=await import(pathToFileURL(join(job.extractedPackage,'src/image.ts')).href);
const store=new Store(job.store);
const hash=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const first='Prepare the team travel checkpoint.';
const extra=['Keep the pending review in the case log.','Resume by using the receiver native writer.'];
const next='Continue TRAVEL-83 with the native write tool.';
const text='TRAVEL-83 completed on the receiving workspace.\n';
const content='first line\r\n旅行 🌱\r\n';
const payloads:any[]=[],answers:any[]=[];
const raw=join(job.root,'http.json');
let unexpected=0;
const server=createServer(async(req,res)=>{
  try{
    const buffers=[];for await(const chunk of req)buffers.push(Buffer.from(chunk));
    const request=JSON.parse(Buffer.concat(buffers).toString());payloads.push(request);
    const item=answers.shift();if(!item){unexpected++;throw new Error('Unexpected request');}
    res.writeHead(200,{'content-type':'text/event-stream'});
    if(job.harness==='codex'){
      const id='msg_'+payloads.length;
      const output=typeof item==='string'?{type:'message',id,status:'completed',role:'assistant',content:[{type:'output_text',text:item,annotations:[]}]}:
        {type:'custom_tool_call',id:'ct_1',call_id:'distribution-write',name:'apply_patch',input:'*** Begin Patch\n*** Add File: continued.txt\n+'+text.trimEnd()+'\n*** End Patch'};
      res.end(await codexSse(output,payloads.length).text());
    }else{
      const tool=typeof item!=='string';
      const delta=tool?{role:'assistant',tool_calls:[{index:0,type:'function',id:'distribution-write',function:{name:'write',arguments:JSON.stringify({[job.harness==='pi'?'path':'file_path']:'continued.txt',content:text})}}]}:{role:'assistant',content:item};
      const frame=(delta:any,reason:string|null)=>'data: '+JSON.stringify({id:'distribution-response',object:'chat.completion.chunk',created:1,model:'distribution-fixture',choices:[{index:0,delta,finish_reason:reason}]})+'\n\n';
      res.end(frame(delta,null)+frame({},tool?'tool_calls':'stop')+'data: [DONE]\n\n');
    }
  }catch(e){res.statusCode=500;res.end(String(e));}
});
server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert(address&&typeof address==='object');
const endpoint='http://127.0.0.1:'+address.port;
const root=join(job.root,'original');mkdirSync(root,{recursive:true});
let active=root,sessionId:string|undefined,home=join(job.root,'codex-home');
const host=job.harness==='codex'?undefined:await openHost(job as HostJob,root,endpoint);
let commands=0;
const offline=async(action:()=>unknown)=>{const before=payloads.length;await action();assert.equal(payloads.length,before);commands++;};
const prompt=async(message:string)=>{
  if(host){await host.prompt(message);return;}
  const result=await runCodexTurn({binary:job.binary,home,cwd:active,resume:sessionId,endpoint:endpoint+'/v1',prompt:message});
  sessionId=result.id;return result.session;
};
try {
  assert.equal(process.env.AGENT_GO_TRAVEL_HOST,process.platform);assert.equal(process.arch,'x64');
  let receipt:any;
  if(job.stage==='seed'){
    assert.equal(job.harness,'codex');
    writeFileSync(join(active,'AGENTS.md'),'Preserve TRAVEL-83 across devices.\n');
    mkdirSync(join(active,'project-data'));chmodSync(join(active,'project-data'),0o750);
    writeFileSync(join(active,'project-data/note.txt'),'warm');
    writeFileSync(join(active,'lines.txt'),content);chmodSync(join(active,'lines.txt'),0o751);
    symlinkSync('lines.txt',join(active,'travel-link'));writeFileSync(join(active,'.env'),'EXAMPLE=fixture-local-only\n');
    const data=Buffer.alloc(1024*1024);for(let i=0;i<data.length;i+=32)data.set(createHash('sha256').update(String(i)).digest(),i);
    writeFileSync(join(active,'payload.bin'),data);
    answers.push('TRAVEL-83 checkpoint ready.');let session=await prompt(first);
    await offline(()=>save(store,{harness:'codex',session,workspace:active,runtime:'',ref:'base'}));
    for(const [i,question] of extra.entries()){answers.push('Pending review recorded '+i+'.');session=await prompt(question);}
    await offline(()=>save(store,{harness:'codex',session,workspace:active,runtime:'',ref:'travel'}));
  }else{
    assert.notEqual(job.harness,job.source);assert.notEqual(process.platform,job.sourceOS);
    const destination=join(job.root,'restored');
    if(host){
      await offline(()=>host.command('/cap load travel '+JSON.stringify(destination)+' --store '+JSON.stringify(job.store)));
      host.activate(destination);
    }else{await offline(()=>load(store,'travel',destination,'codex'));}
    receipt=JSON.parse(readFileSync(join(destination,'recovery.json'),'utf8'));
    const image=store.image(store.resolve('travel'));assert.equal(image.harness,job.source);
    assert.deepEqual(image.platform,{os:job.sourceOS,arch:'x64'});
    active=receipt.workspace;home=receipt.codexHome;sessionId=receipt.sessionId;
    assert.equal(receipt.handoff.sourceHarness,job.source);assert.equal(receipt.handoff.targetHarness,job.harness);
    assert.equal(receipt.platform.changed,true);assert.equal(receipt.platform.target.os,process.platform);
    if(host)assert.equal(host.cwd(),active);
  }
  assert.equal(lstatSync(join(active,'lines.txt')).mode&0o777,0o751);assert.equal(lstatSync(join(active,'project-data')).mode&0o777,0o750);
  assert.equal(readlinkSync(join(active,'travel-link')),'lines.txt');assert.equal(readFileSync(join(active,'travel-link'),'utf8'),content);
  assert(readdirSync(active).includes('AGENTS.md'));assert(!readdirSync(active).includes('agents.md'));
  const caseInsensitiveVolume=existsSync(join(active,'agents.md'));
  const start=payloads.length;answers.push({write:true},'TRAVEL-83 complete.');await prompt(next);
  assert.equal(payloads.length-start,2);assert.equal(answers.length+unexpected,0);
  const request=payloads[start],after=payloads[start+1],body=JSON.stringify(request);
  for(const phrase of [first,...extra,next])assert(body.includes(phrase),'Missing saved user turn');
  if(receipt){assert(!existsSync(join(active,'.env')));assert(body.includes(receipt.platform.notice),'Missing receiving OS notice');
    assert.equal(receipt.handoff.platformNotice,receipt.platform.notice);
    assert(!body.includes('[Capsule environment handoff]'),'Harness audit was injected into the model payload');}
  assert(!body.includes('fixture-local-only'));
  const tool=job.harness==='codex'?'apply_patch':'write';
  assert(request.tools.some((t:any)=>t.name===tool||t.function?.name===tool));
  const toolResult=job.harness==='codex'?after.input.some((m:any)=>m.type==='custom_tool_call_output'&&m.call_id==='distribution-write'):
    after.messages.some((m:any)=>m.role==='tool'&&m.tool_call_id==='distribution-write');
  assert(toolResult);assert.equal(readFileSync(join(active,'continued.txt'),'utf8'),text);
  writeFileSync(raw,JSON.stringify({workspace:active,request,after},null,2));
  writeFileSync(join(job.root,'report.json'),JSON.stringify({stage:job.stage,source:job.source,target:job.harness,sourceOS:job.sourceOS,targetOS:process.platform,
    arch:process.arch,image:store.resolve('travel'),commands,migrationModelCalls:0,continuationRequests:2,tool,toolResult,
    ...(receipt?{harnessReceiptVerified:true,platformNoticeObserved:true,credentialOmitted:true}:{}),
    nativeFileMode:0o751,nativeDirectoryMode:0o750,relativeSymlink:'lines.txt',exactCase:true,caseInsensitiveVolume,crlfSha256:hash(content),
    payloadSha256:hash(readFileSync(join(active,'payload.bin'))),writeSha256:hash(text),requestSha256:hash(body),toolResultRequestSha256:hash(JSON.stringify(after)),
  },null,2)+'\n');
}finally{if(!existsSync(raw))writeFileSync(raw,JSON.stringify({payloads,unexpected},null,2));await host?.dispose();server.closeAllConnections();server.close();}
