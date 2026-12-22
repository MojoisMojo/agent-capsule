// Run in srt on each OS. The model endpoint emits fixed SSE responses over HTTP.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {chmodSync,existsSync,lstatSync,mkdirSync,readFileSync,readlinkSync,symlinkSync,writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {Store} from '../../src/store.ts';
import {install,openHost,type HostJob} from './distribution-host.ts';

type Job=HostJob & {stage:'install'|'seed'|'load'; sourceOS:'linux'|'darwin'};
const job:Job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const result=(data:object)=>writeFileSync(join(job.root,'report.json'),JSON.stringify({harness:job.harness,platform:process.platform,arch:process.arch,node:process.version,...data},null,2)+'\n');
const hash=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
mkdirSync(job.root,{recursive:true});
if(job.stage==='install'){
  result({stage:job.stage,...await install(job),releaseSha256:hash(readFileSync(job.tarball)),installed:true});
} else {
  const cwd=join(job.root,'original');mkdirSync(cwd,{recursive:true});
  const first='Prepare the team travel checkpoint.';
  const extra=['Keep the pending review in the case log.','Resume by using the receiver native writer.'];
  const next='Continue TRAVEL-83 with the native write tool.';
  const text='TRAVEL-83 completed on the receiving workspace.\n';
  const content='first line\r\n旅行 🌱\r\n';
  const fixture='fixture-local-only';
  assert.equal(process.env.AGENT_GO_TRAVEL_HOST,process.platform);
  type Answer={text:string}|{name:string;args:Record<string,string>};
  const script:Answer[]=[];const payloads:any[]=[];let unexpected=0;
  const server=createServer(async(req,res)=>{
    const bytes=[];for await(const chunk of req)bytes.push(Buffer.from(chunk));
    payloads.push(JSON.parse(Buffer.concat(bytes).toString('utf8')));
    const item=script.shift();if(!item){unexpected++;res.writeHead(500);res.end();return;}
    const tool='name' in item;
    const delta=tool?{role:'assistant',tool_calls:[{index:0,type:'function',id:'distribution-write',function:{name:item.name,arguments:JSON.stringify(item.args)}}]}:{role:'assistant',content:item.text};
    const base={id:'distribution-response',object:'chat.completion.chunk',created:1,model:'distribution-fixture'};
    const frame=(delta:any,finish_reason:string|null)=>'data: '+JSON.stringify({...base,choices:[{index:0,delta,finish_reason}]})+'\n\n';
    res.writeHead(200,{'content-type':'text/event-stream'});res.end(frame(delta,null)+frame({},tool?'tool_calls':'stop')+'data: [DONE]\n\n');
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert(address&&typeof address==='object');
  let host:Awaited<ReturnType<typeof openHost>>|undefined;
  try{
    if(job.stage==='seed'){
      writeFileSync(join(cwd,'AGENTS.md'),'Preserve TRAVEL-83 across devices.\n');
      mkdirSync(join(cwd,'project-data'));chmodSync(join(cwd,'project-data'),0o750);writeFileSync(join(cwd,'project-data','note.txt'),'warm');
      writeFileSync(join(cwd,'lines.txt'),content);chmodSync(join(cwd,'lines.txt'),0o751);
      symlinkSync('lines.txt',join(cwd,'travel-link'));writeFileSync(join(cwd,'.env'),'EXAMPLE='+fixture+'\n');
      const data=Buffer.alloc(1024*1024);for(let i=0;i<data.length;i+=32)data.set(createHash('sha256').update(String(i)).digest(),i);
      writeFileSync(join(cwd,'payload.bin'),data);
    }
    host=await openHost(job,cwd,'http://127.0.0.1:'+address.port);
    let commands=0;
    async function command(line:string){const prior=payloads.length;await host!.command('/cap '+line+' --store '+JSON.stringify(job.store));assert.equal(prior,payloads.length);commands++;}
    const store=new Store(job.store);let notice:string|undefined;
    if(job.stage==='seed'){
      script.push({text:'TRAVEL-83 checkpoint ready.'});await host.prompt(first);await command('save -t base');
      for(let i=0;i<extra.length;i++){script.push({text:'Pending review recorded '+i+'.'});await host.prompt(extra[i]);}
      await command('save -t travel');assert.deepEqual(store.image(store.resolve('travel')).platform,{os:process.platform,arch:process.arch});
    }else{
      const destination=join(job.root,'restored');await command('load travel '+JSON.stringify(destination));host.activate(destination);
      assert.equal(host.cwd(),join(destination,'workspace'));
      const receipt=JSON.parse(readFileSync(join(destination,'recovery.json'),'utf8'));
      assert.deepEqual(receipt.platform.source,{os:job.sourceOS,arch:'x64'});assert.deepEqual(receipt.platform.target,{os:process.platform,arch:'x64'});
      assert.equal(receipt.platform.changed,true);assert.equal(typeof receipt.platform.notice,'string');notice=receipt.platform.notice;
      assert(notice?.includes('[Capsule host change]'));assert(notice?.includes(job.sourceOS+'/x64'));assert(notice?.includes(process.platform+'/x64'));
      assert(!existsSync(join(host.cwd(),'.env')));
    }
    const active=host.cwd();assert.equal(lstatSync(join(active,'lines.txt')).mode&0o777,0o751);
    assert.equal(readlinkSync(join(active,'travel-link')),'lines.txt');assert.equal(readFileSync(join(active,'travel-link'),'utf8'),content);
    const directoryMode=lstatSync(join(active,'project-data')).mode&0o777;assert.equal(directoryMode,0o750);
    const payloadHash=hash(readFileSync(join(active,'payload.bin')));
    script.push({name:'write',args:{[job.harness==='pi'?'path':'file_path']:'continued.txt',content:text}},{text:'TRAVEL-83 complete.'});
    const start=payloads.length;await host.prompt(next);assert.equal(start+2,payloads.length);assert.equal(script.length,0);assert.equal(unexpected,0);
    const request=payloads[start],body=JSON.stringify(request);
    for(const s of [first,...extra,next])assert(body.includes(s),'Missing saved dialogue: '+s);
    assert(!body.includes(fixture));if(notice)assert(body.includes(notice),'Missing receiver platform notice in actual HTTP');
    assert(request.tools.some((tool:any)=>tool.function?.name==='write'));
    const after=payloads[start+1];assert(after.messages.some((m:any)=>m.role==='tool'&&m.tool_call_id==='distribution-write'));
    assert.equal(readFileSync(join(active,'continued.txt'),'utf8'),text);
    // Only raw local artifacts carry endpoint paths. Public evidence uses digests.
    writeFileSync(join(job.root,'http.json'),JSON.stringify({workspace:active,installation:job.installation,request,after},null,2));
    result({stage:job.stage,sourceOS:job.sourceOS,nativeCommands:commands,commandInferenceRequests:0,externalModelRequests:0,scriptedHTTPRequests:payloads.length,
      image:store.resolve('travel'),...(job.stage==='seed'?{base:store.resolve('base')}:{}),firstRequestSha256:hash(body),toolResultRequestSha256:hash(JSON.stringify(after)),
      noticeObserved:!!notice,fileMode:0o751,directoryMode,relativeSymlink:'lines.txt',crlfSha256:hash(content),payloadSha256:payloadHash,
      receiptSha256:hash(text),nativeTool:'write',targetEnvironment:process.env.AGENT_GO_TRAVEL_HOST,credentialFileOmitted:job.stage==='load',toolResultObserved:true});
  }finally{await host?.dispose();server.closeAllConnections();server.close();}
}
