// Run inside scripts/sandbox-test.ts --local-network. Each output directory is
// one immutable attempt, including failed requests and process diagnostics.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {chmodSync,closeSync,ftruncateSync,mkdirSync,mkdtempSync,openSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {grab} from '../../src/chat-pull.ts';
import {requireReceiver} from '../../src/harnesses/catalog.ts';
import {Store} from '../../src/store.ts';
import {createNativeRuntime} from '../native-coding/runtime.ts';
import {messagesEvents,validateReplayHistory} from '../native-coding/messages-provider.ts';
import {codexSse} from './codex-host.ts';
import {installMessages,model,messagesReply,provider} from '../../test/deepseek-messages-host.ts';
import {writeAntigravityFixture} from '../../test/antigravity-fixture.ts';

const question='Answer one synthetic test.',answer='Fixture response.',followup='Continue the synthetic test.';
// Extra argument: DSH accepts "recent" to exercise the numbered chat picker.
// Claude requires the absolute sdk.mjs path from @anthropic-ai/claude-agent-sdk.
const [target,runtimePath,receiptDir,option]=process.argv.slice(2);
requireReceiver(target);
if(!process.env.AGENT_GO_TEST_TMP)throw new Error('Run this probe inside the srt sandbox.');
const runtime=realpathSync(runtimePath);
const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP!,'outbound-')));
const out=resolve(receiptDir);
mkdirSync(out); // Preserve every attempt rather than replacing its evidence.
const project=join(root,'project'),home=join(root,'home'),state=join(home,'.dsh');
Object.assign(process.env,{HOME:home,CAPSULE_HOME:join(home,'.capsule'),PI_CODING_AGENT_DIR:join(home,'.pi','agent'),
  DSH_HOME:state,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_ANTIGRAVITY_HOME:join(home,'antigravity')});
mkdirSync(project,{recursive:true});mkdirSync(home);
const rawFixture=readFileSync(join(import.meta.dir,'../../test/fixtures/antigravity/sdk-0.1.24-parallel.jsonl'),'utf8');
const fixture=rawFixture.trimEnd().split('\n').map(line=>JSON.parse(line.replaceAll('/fixture/project',project)));
writeAntigravityFixture(process.env.CAPSULE_ANTIGRAVITY_HOME!,project,fixture);
const business=join(project,'untouched'),file=join(project,'continued.txt');
mkdirSync(business);
const fd=openSync(join(business,'large-data'),'wx');
ftruncateSync(fd,256*1024*1024);closeSync(fd);chmodSync(business,0);
const digest=(data:string|Buffer)=>createHash('sha256').update(data).digest('hex');
const source=(file:string)=>import(pathToFileURL(join(runtime,file)).href);
const store=new Store(join(process.env.CAPSULE_HOME!,'store'));
const requests:any[]=[];
const summary:Record<string,unknown>={source:'antigravity',target,os:process.platform,arch:process.arch,
  sourceFixture:'Official SDK 0.1.24 transcript, synthetic Desktop summary index',sourceSha256:digest(rawFixture),
  probeSha256:digest(readFileSync(import.meta.path)),fixtureStepCount:fixture.length,
  receiverVersion:execFileSync(target==='pi'||target==='dsh'?'git':runtime,target==='pi'||target==='dsh'
    ? ['-C',runtime,'rev-parse','HEAD']:['--version'],{encoding:'utf8'}).trim(),
  grab:target==='dsh'&&option==='recent'?'chat /cap recent + /cap grab 1':target==='dsh'?'chat /cap grab path':'grab path',
  provider:'loopback-replay',nativeList:false,nativeResume:false,nativeTool:false};
const server=Bun.serve({port:0,hostname:'127.0.0.1',idleTimeout:90,async fetch(req){
  const body=await req.json() as any;
  if(new URL(req.url).pathname.endsWith('/count_tokens'))return Response.json({input_tokens:10});
  requests.push(body);const i=requests.length;
  writeFileSync(join(out,'request-'+i+'.json'),JSON.stringify(body));
  if(i>2)return new Response('Unexpected extra request',{status:500});
  if(target==='dsh')return messagesReply(body);
  let response:string;
  if(target==='codex')return codexSse(i===1?{type:'custom_tool_call',id:'ct_1',call_id:'write_fixture',name:'apply_patch',
    input:'*** Begin Patch\n*** Add File: continued.txt\n+continued\n*** End Patch'}:
    {type:'message',id:'m1',status:'completed',role:'assistant',content:[{type:'output_text',text:'Done.',annotations:[]}]},i);
  if(target==='claude'){
    validateReplayHistory(body.messages);
    response=messagesEvents(i===1?{name:'Write',args:{file_path:file,content:'continued'}}:'Done.','receive'+i,body.model);
  }else{
    const delta=i===1?{role:'assistant',tool_calls:[{index:0,type:'function',id:'write_fixture',function:{name:'write',arguments:JSON.stringify({path:'continued.txt',content:'continued'})}}]}:{role:'assistant',content:'Done.'};
    const frame=(delta:unknown,finish_reason:string|null)=>'data: '+JSON.stringify({id:'recv',object:'chat.completion.chunk',created:1,model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n';
    response=frame(delta,null)+frame({},i===1?'tool_calls':'stop')+'data: [DONE]\n\n';
  }
  return new Response(response,{headers:{'content-type':'text/event-stream'}});
}});
const endpoint=server.url.origin;
let rt:any;
const prompt='Continue editing.';

async function codexList(id:string) {
  const child=spawn(runtime,['app-server','--listen','stdio://'],{cwd:project,env:process.env,stdio:['pipe','pipe','pipe']});
  let errors='';child.stderr.on('data',v=>errors+=v);
  const iterator=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  let n=0;
  async function rpc(method:string,params:unknown){
    child.stdin.write(JSON.stringify({id:++n,method,params})+'\n');
    for(;;){
      const next=await iterator.next();
      assert(!next.done,'Codex app-server closed before replying');
      const result=JSON.parse(next.value);
      if(result.id!==n)continue;
      assert(!result.error,JSON.stringify(result.error));
      return result.result;
    }
  }
  try{
    await rpc('initialize',{clientInfo:{name:'capsule_receiver',version:'1'},capabilities:{experimentalApi:true}});
    const page=await rpc('thread/list',{cwd:project,modelProviders:[]});
    assert(page.data.some((row:any)=>row.id===id),'Imported session missing in Codex thread/list');
    const {thread}=await rpc('thread/read',{threadId:id,includeTurns:true});
    assert.equal(thread.id,id);
    assert(JSON.stringify(thread).includes(answer),'Codex thread/read missing source reply');
    summary.nativeList=true;
  }finally{child.stdin.end();child.kill();writeFileSync(join(out,'app-server.stderr'),errors);}
}

try{
  if(target==='codex'){
    mkdirSync(process.env.CODEX_HOME!,{recursive:true});
    writeFileSync(join(process.env.CODEX_HOME!,'config.toml'),[
      'model_provider="fixture"','model="gpt-5.4"','approval_policy="never"','sandbox_mode="danger-full-access"',
      'check_for_update_on_startup=false','[features]','shell_snapshot=false','[model_providers.fixture]',
      'name="Fixture"','base_url='+JSON.stringify(endpoint+'/v1'),'wire_api="responses"','requires_openai_auth=false',
      'supports_websockets=false','stream_max_retries=0','request_max_retries=0',
      '[projects.'+JSON.stringify(project)+']','trust_level="trusted"','',
    ].join('\n'));
  }
  if(target==='dsh'){
    const plugins=['packages/storage/storage/src/index.ts','packages/storage/storage-json/src/index.ts','packages/storage/storage-domain/src/index.ts',
      'packages/workspace/workspace/src/index.ts','packages/typert/registry/src/index.ts','packages/api/remote-access/src/index.ts',
      'packages/api/workspace-controller/src/index.ts','packages/interaction/commands/src/index.ts','packages/core/agent-default-model/src/index.ts',
      'packages/client/connection/src/index.ts','packages/attachment/attachment-local/src/index.ts','packages/client/file-upload/src/index.ts',
      'packages/api/gateway/src/index.ts','packages/session-query/session-query/src/index.ts','packages/session/session-title/src/index.ts',
      'packages/session/session-projection-cache/src/index.ts','packages/api/session-controller/src/index.ts'];
    const settings:any[]=[undefined,{root:join(state,'storages')},{backend:'json'},undefined,undefined,undefined,
      {documentsDirectory:project},undefined,{provider,model},undefined,undefined,undefined,undefined,undefined,
      {fallbackMaxWords:5,fallbackMaxBytes:40,maxTitleBytes:80},{writeEveryEvents:200,writeIntervalMs:5000},{nativeOpen:false}];
    rt=await createNativeRuntime({harness:'dsh',runtime,cwd:project,resources:join(root,'resources'),stateRoot:join(state,'sessions'),
      providerURL:endpoint,compression:'zstd',configureDsh:async ctx=>{
        await installMessages(ctx,source,endpoint);
        for(const [i,path] of plugins.entries()){const mod=await source(path);await ctx.plugin(mod.default??mod,settings[i]);}
        await ctx.plugin(await import(pathToFileURL(resolve(import.meta.dir,'../../lib/dsh.js')).href));
      }});
    const slash=(command:string)=>rt.ctx.commands.execute(rt.agent,command,[],new AbortController().signal);
    if(option==='recent'){
      const start=performance.now(),recent=await slash('/cap recent');
      summary.recentMs=performance.now()-start;
      assert.equal(recent?.result.kind,'success');assert(recent.result.text.includes(question),recent.result.text);
    }
    const start=performance.now();
    const result=await slash('/cap grab '+(option==='recent'?'1':JSON.stringify(project)));
    summary.inPlaceGrabMs=performance.now()-start;
    assert.equal(result?.result.kind,'success',JSON.stringify(result));
    assert(result.result.text.includes(question),result.result.text);
    const ws=(await rt.ctx.workspaceController.create({path:project})).workspace;
    const list=await rt.ctx.sessionPersistence.list();
    const imported=list.find((r:any)=>ws.sessionIds.includes(r.header.id)&&r.header.id!==rt.agent.id);
    assert(imported);summary.nativeList=true;
    const handle=await rt.ctx.agents.resume({resumeSessionId:imported.header.id});
    try{
      const llm=await source('packages/llm/llm/src/index.ts');
      assert.equal(requests.length,0);summary.migrationRequests=0;
      handle.agent.followup(llm.createUserMessage({content:[{type:'text',text:prompt}],source:{kind:'user'}}));
      await handle.agent.whenIdle();summary.nativeResume=true;
      assert.equal(handle.agent.session.snapshotEvents().findLast((r:any)=>r.type==='turn/end')?.data.reason.kind,'completed');
    }finally{await handle.dispose();}
  }else{
    const start=performance.now(),result=await grab(store,project,target,project);
    summary.inPlaceGrabMs=performance.now()-start;
    assert.equal(result.restored.workspace,project);assert.equal(result.turns,2);
    assert.equal(store.image(result.image).workspaceMode,'none');
    assert.equal(requests.length,0);summary.migrationRequests=0;
    const recovery=result.restored;
    if(target==='pi'){
      const {SessionManager}=await source('packages/coding-agent/src/core/session-manager.ts');
      assert((await SessionManager.list(project,dirname(recovery.session))).some((s:any)=>s.id===recovery.sessionId));
      summary.nativeList=true;
      rt=await createNativeRuntime({harness:'pi',runtime,cwd:project,resources:join(root,'resources'),stateRoot:dirname(recovery.session),session:recovery.session,providerURL:endpoint});
      await rt.prompt(prompt);
    }else if(target==='codex'){
      await codexList(recovery.sessionId);
      const child=Bun.spawn([runtime,'exec','resume','--skip-git-repo-check','--json',recovery.sessionId,prompt],{
        cwd:project,env:{...process.env,TMPDIR:root,NO_PROXY:'localhost,127.0.0.1'},stdout:'pipe',stderr:'pipe'});
      const [exit,events,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
      writeFileSync(join(out,'codex.events.jsonl'),events);writeFileSync(join(out,'codex.stderr'),stderr);
      assert.equal(exit,0,stderr);
      const started=events.trim().split('\n').map(s=>JSON.parse(s)).find(row=>row.type==='thread.started');
      assert.equal(started?.thread_id,recovery.sessionId);
    }else{
      if(!option)throw new Error('Supply the Claude Agent SDK sdk.mjs path to check the native session picker.');
      const sdk=await import(pathToFileURL(realpathSync(option)).href);
      summary.pickerSdk=JSON.parse(readFileSync(join(dirname(option),'package.json'),'utf8')).version;
      const listed=await sdk.listSessions({dir:project,includeProgrammatic:false});
      assert(listed.some((s:any)=>s.sessionId===recovery.sessionId),'Claude native picker did not list the imported session');
      assert(JSON.stringify(await sdk.getSessionMessages(recovery.sessionId,{dir:project})).includes(answer));
      summary.nativeList=true;
      const child=Bun.spawn([runtime,'-p','--output-format','json','--strict-mcp-config','--mcp-config','{"mcpServers":{}}',
        '--permission-mode','acceptEdits','--tools','Write','--allowedTools','Write','--model','claude-sonnet-4-6','--resume',recovery.sessionId,prompt],{cwd:project,
        env:{PATH:process.env.PATH,HOME:home,CLAUDE_CONFIG_DIR:process.env.CLAUDE_CONFIG_DIR,TMPDIR:root,CLAUDE_CODE_TMPDIR:root,
          ANTHROPIC_API_KEY:'loopback-fixture',ANTHROPIC_BASE_URL:endpoint,CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',TERM:'dumb'},stdout:'pipe',stderr:'pipe'});
      const [exit,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
      writeFileSync(join(out,'claude-process.json'),JSON.stringify({exit,stdout,stderr}));
      assert.equal(exit,0,stderr);
    }
    summary.nativeResume=true;
  }
  assert.equal(requests.length,2);
  const first=JSON.stringify(requests[0]),second=JSON.stringify(requests[1]);
  for(const marker of [question,answer,followup,'Observable synthetic file content.'])assert(first.includes(marker),'Missing source context: '+marker);
  assert(!first.includes('<ADDITIONAL_METADATA>'));
  assert(first.includes(prompt));assert(second.includes(target==='codex'?'function_call_output':target==='pi'?'"tool"':'tool_result')||second.includes('custom_tool_call_output'));
  assert.equal(readFileSync(file,'utf8').trim(),'continued');
  summary.nativeTool=true;summary.requests=requests.length;summary.bodySha256=requests.map(r=>digest(JSON.stringify(r)));
  summary.tool=target==='codex'?'apply_patch':target==='claude'?'Write':'write';
  summary.outputSha256=digest(readFileSync(file));summary.passed=true;
}catch(e){summary.passed=false;summary.failure=e instanceof Error?e.message:String(e);throw e;}
finally{
  chmodSync(business,0o700);await rt?.dispose();server.stop(true);
  writeFileSync(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));
}
