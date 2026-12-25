// Run by desktop-pool.test.ts under SRT with the pinned DSH tsconfig.
import {antigravityCallerFixture,business,confirmed} from './regression-corpus/RC-006-active-caller-multi-step-probe-and-retry/antigravity.ts';
import {createHeavyProject} from './regression-corpus/RC-001-venv-external-symlink-and-heavy-dir/fixture.ts';
import {installMessages,messagesReply,model,provider,verifyComplexResume,writeComplexRollout} from './deepseek-messages-host.ts';
import assert from 'node:assert/strict';
import {verifyCodexSkillWorkflows} from './codex-skill-workflows.ts';
import {spawn,spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {chmodSync,existsSync,mkdirSync,readFileSync,readdirSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Store} from '../src/store.ts';
import {setupCapsule} from '../src/host-setup.ts';
import type {TreeNode} from '../src/types.ts';
import {dshReceiptPath,submitDshImport} from '../src/dsh-inbox.ts';
import {createNativeRuntime} from '../benchmark/native-coding/runtime.ts';
import {codexRecord,codexId} from '../src/codex-rollout.ts';
const [root,runtime]=process.argv.slice(2);
const project=join(root,'paper_α-1.0'),home=join(root,'home'),dh=join(home,'.dsh');
process.env.HOME=home;process.env.DSH_HOME=dh;process.env.CODEX_HOME=join(home,'.codex');
process.env.CLAUDE_CONFIG_DIR=join(home,'.claude');process.env.CAPSULE_HOME=join(home,'.capsule');
process.env.PI_CODING_AGENT_DIR=join(home,'.pi','agent');
const source=(file:string)=>import(pathToFileURL(join(runtime,file)).href);
// DSH lowercases BCP 47 tags and falls back through zh before en. Exercise
// its actual document selection instead of relying on the host filesystem case.
const detail = await source('packages/util/plugin-detail/src/index.ts');
const detailFiles = detail.localFiles(resolve(import.meta.dir,'..'),'test');
for (const [language,page] of [['en-US','README.md'],['zh-CN','README.zh-CN.md'],['zh','README.zh-CN.md']]) {
  const selected = await detail.readPackageDocument(detailFiles,'',detail.languageChain(language),65536,new AbortController().signal);
  assert.equal(selected?.origin,'locale');
  assert.equal(selected?.path,'integrations/dsh/'+page);
  assert.doesNotMatch(selected.markdown,/!\[|<img/i);
}
const old='session-11111111-2222-4333-8444-555555555555';
const logs=join(home,'.codex/sessions/2026/11/26');
mkdirSync(project,{recursive:true});mkdirSync(logs,{recursive:true});
writeFileSync(join(project,'package.json'),'{}');
writeFileSync(join(project,'paper.tex'),'Original manuscript.\n');
const rows=[codexRecord('session_meta',{id:codexId('desktop'),cwd:project,timestamp:new Date().toISOString(),originator:'Codex Desktop',source:'vscode',cli_version:'0.166.0-alpha.6',model_provider:'custom'}),
  codexRecord('turn_context',{cwd:project,model:'gpt-6-astra'}),
  codexRecord('event_msg',{type:'task_started'}),codexRecord('response_item',{type:'additional_tools',tools:[]}),
  ...['# AGENTS.md instructions for /example\n<INSTRUCTIONS>Use LaTeX.</INSTRUCTIONS>',
    '<environment_context>desktop</environment_context>', '<permissions instructions>local</permissions instructions>',
    '<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>', 'Polish the manuscript'
  ].map(text=>codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text}]})),
  codexRecord('event_msg',{type:'user_message',message:'Polish the manuscript'}),
  codexRecord('response_item',{type:'function_call',namespace:'functions',name:'exec_command',arguments:'{"cmd":"pwd"}',call_id:'pwd'}),
  codexRecord('response_item',{type:'function_call_output',call_id:'pwd',output:'done'}),
  codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'The introduction is ready.'}]}),
  codexRecord('event_msg',{type:'task_complete'})];
writeFileSync(join(logs,'rollout-paper.jsonl'),rows.map(v=>JSON.stringify(v)+'\n').join(''));
// Load the current checkout in this synthetic native profile.
const installation=setupCapsule({dshDesktop:true,skills:true,pi:true,developmentCheckout:true});
assert.equal(installation.dshDesktop.status,'installed');assert.equal(installation.pi.status,'installed');
const boot=await source('packages/boot/app-boot/src/profile.ts');
const loadedProfile=boot.loadProfile('dsh','desktop',join(runtime,'apps/cli/package.json'),dh);
assert.deepEqual(loadedProfile.skippedBundles,[]);
const configuredEntry=boot.composeEntries([...loadedProfile.layers.map((layer:any)=>layer.patches),loadedProfile.patches])
  .find((entry:any)=>entry.id==='agent-capsule');
assert(configuredEntry && !configuredEntry.disabled,'DSH profile did not enable the installed Capsule entry');
const pluginFile=createRequire(loadedProfile.patchPath).resolve(configuredEntry.name);
const requests:any[]=[];
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request){
  const payload=await request.json();requests.push(payload);
  assert.equal(new URL(request.url).pathname,'/v1/messages');
  return messagesReply(payload);
}});
const stateRoot=join(dh,'sessions');
const rt=await createNativeRuntime({harness:'dsh',runtime,cwd:project,resources:join(root,'resources'),stateRoot,compression:'zstd',modelId:'paper-model',
  providerURL:'http://127.0.0.1:'+server.port,configureDsh:async ctx=>{
    ctx.provide('profileContext',{name:'desktop',home:dh,dir:join(dh,'profiles','desktop')});
    async function plugin(file:string,options?:any){const m=await source(file);await ctx.plugin(m.default??m,options);}
    await installMessages(ctx,source,'http://127.0.0.1:'+server.port);
    await plugin('packages/storage/storage/src/index.ts');
    await plugin('packages/storage/storage-json/src/index.ts',{root:join(dh,'storages')});
    await plugin('packages/storage/storage-domain/src/index.ts',{backend:'json'});
    await plugin('packages/workspace/workspace/src/index.ts');
    await plugin('packages/typert/registry/src/index.ts');
    await plugin('packages/api/remote-access/src/index.ts');
    await plugin('packages/api/workspace-controller/src/index.ts',{documentsDirectory:project});
    await plugin('packages/interaction/commands/src/index.ts');
    await plugin('packages/core/agent-default-model/src/index.ts',{provider,model});
    await plugin('packages/client/connection/src/index.ts');
    await plugin('packages/attachment/attachment-local/src/index.ts');
    await plugin('packages/client/file-upload/src/index.ts');
    await plugin('packages/api/gateway/src/index.ts');
    await plugin('packages/session-query/session-query/src/index.ts');
    await plugin('packages/session/session-title/src/index.ts',{fallbackMaxWords:5,fallbackMaxBytes:40,maxTitleBytes:80});
    await plugin('packages/session/session-projection-cache/src/index.ts',{writeEveryEvents:200,writeIntervalMs:5000});
    await plugin('packages/api/session-controller/src/index.ts',{nativeOpen:false});
    await ctx.plugin(await import(pathToFileURL(pluginFile).href));
  }});
async function cli(...args:string[]){
  const child=spawn(process.env.AGENT_GO_NODE24??process.execPath,[resolve(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:project,env:{...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),CAPSULE_HOME:join(home,'.capsule'),DSH_HOME:dh},stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',v=>stdout+=v);child.stderr.on('data',v=>stderr+=v);
  const status=await new Promise(resolve=>child.on('close',resolve));assert.equal(status,0,stderr);return JSON.parse(stdout);
}
try{
  const ctx=rt.ctx;
  assert(ctx.commands.list(rt.agent).some((command:any)=>command.name==='cap'),'Capsule plugin was not activated');
  assert(existsSync(join(dh,'capsule-imports')),'Desktop plugin watcher did not start');
  const original=await ctx.sessionPersistence.create({version:4,id:old,createdAt:1,cwd:project,isSeeded:false});
  const seed=(seq:number,type:string,data:unknown,surface=false)=>({seq,time:1,type,data,...(surface?{surfaceOp:'append'}:{})});
  await original.append([seed(0,'turn/start',{turn:1}),seed(1,'step/start',{turn:1,step:1}),
    seed(2,'user/message',{id:'prior-user',role:'user',source:{kind:'user'},content:[{type:'text',text:'Existing desktop conversation'}]},true),
    seed(3,'assistant/message',{turn:1,step:1,stream:[],message:{id:'prior-assistant',role:'assistant',source:{kind:'model',provider:'native-benchmark',model:'paper-model'},content:[{type:'text',text:'Ready.'}]}},true),
    seed(4,'step/end',{turn:1,step:1}),seed(5,'turn/end',{turn:1,reason:{kind:'completed'}})]);
  await original.flush();await original.close();
  const work=await ctx.workspaceRegistry.create(project);
  await work.attachSession(old);
  const before=await ctx.workspaceController.create({path:project});assert(before.workspace.sessionIds.includes(old));
  const oldFile=(await ctx.sessionPersistence.stat(old)).location.path;
  const originalBytes=readFileSync(oldFile);assert.equal(originalBytes.readUInt32LE(0),0xfd2fb528);
  const signal=new AbortController();
  const feed=ctx.workspaceController.follow(signal.signal)[Symbol.asyncIterator]();
  assert.equal((await feed.next()).value.type,'baseline');
  const update=feed.next();
  const {SessionManager}=await source('packages/api/session-controller/src/client/sessions/manager.ts');
  const client=new SessionManager({});
  const added:any[]=[];
  ctx.on('api-session/added',(row:any)=>{client.handleSessionAdded(row);added.push(row);});
  const result=await cli('move','--harness','codex','--to','dsh');
  const recovery=result.restored,id=recovery.sessionId;
  const reg=recovery.registration;
  assert.equal(reg.status,'registered',JSON.stringify(reg));
  const latency=Date.now()-reg.submittedAt;
  assert(latency>=0 && latency<1000,JSON.stringify(reg));
  const frame=(await Promise.race([update,Bun.sleep(1000).then(()=>{throw new Error('Missing live workspace update');})])).value;
  assert(frame.type==='upsert' && frame.workspace.sessionIds.includes(id));
  signal.abort();await feed.return();
  assert.equal(client.resolveTarget(id),id);
  const sidebar=added.find(row=>row.sessionId===id);
  assert(sidebar && !sidebar.blank && JSON.stringify(sidebar.projections).includes('Polish the manuscript'),JSON.stringify(sidebar));
  assert.equal(reg.provider,provider);assert.equal(reg.model,model);
  assert.equal(requests.length,0);
  assert.equal(readFileSync(join(project,'paper.tex'),'utf8'),'Original manuscript.\n');
  const items=await ctx.sessionPersistence.list();assert(items.some((x:any)=>x.header.id===old));
  assert(items.some((x:any)=>x.header.id===id&&x.header.createdAt>0));
  const ws=(await ctx.workspaceController.create({path:project})).workspace;
  assert(ws.sessionIds.includes(old)&&ws.sessionIds.includes(id));
  const format=await source('packages/session/session-persistence-jsonl/src/format.ts');
  assert.equal(reg.session,format.logPath(stateRoot,project,id,'zstd'));
  assert.match(id,/^session-[\da-f-]{36}$/);
  assert.equal(readFileSync(reg.session).readUInt32LE(0),0xfd2fb528);
  const reader=await ctx.sessionPersistence.open(id,'read');
  const events=(await reader.read()).events;await reader.close();
  assert(events.some((e:any)=>e.type==='session/title'&&e.data.title==='Polish the manuscript'));
  assert(!JSON.stringify(events).includes('<external_codex_apps_open_page>'));
  assert(events.some((e:any)=>e.type==='tool/call'&&e.data.name==='bash'));
  const replies=events.filter((e:any)=>e.type==='assistant/message');
  assert(replies.length>0);
  for(const reply of replies)assert.deepEqual(reply.data.message.source,{kind:'model',provider,model});
  // A model choice is not a past request. An empty tool baseline causes
  // older DSH releases to defer every tool on the first DeepSeek call.
  assert(!events.some((e:any)=>e.type==='request/header'));
  assert.deepEqual(events.slice(-3).map((e:any)=>e.type),['turn/end','model/selection','session/title']);
  assert.deepEqual(events.at(-2).data,{provider,model});
  assert.equal(events.at(-3).data.reason.kind,'completed');
  events.forEach((event:any,index:number)=>assert.equal(event.seq,index));
  assert(!recovery.changes.join('\n').includes('Source registration is unavailable'));
  const agent=await ctx.agents.resume({resumeSessionId:id});
  try{
    // Saving before the first reply must preserve the pending model without
    // manufacturing a request or calling the provider.
    const early=new Store(join(home,'before-resume'));
    const saved=await ctx.commands.execute(agent.agent,'/cap save -t draft --workspace none --store '+JSON.stringify(early.root),[],new AbortController().signal);
    assert.equal(saved.result.kind,'success',JSON.stringify(saved.result));
    assert.deepEqual(early.json(early.image(early.resolve('draft')).view.model),{provider,model});
    const disk=await cli('save','-t','before-resume','--session',reg.session,'--harness','dsh','--workspace','none','--store',early.root);
    assert.deepEqual(early.json(early.image(disk.image).view.model),{provider,model});
    assert.equal(requests.length,0);
    const llm=await source('packages/llm/llm/src/index.ts');
    agent.agent.followup(llm.createUserMessage({content:[{type:'text',text:'Continue editing.'}],source:{kind:'user'}}));
    await agent.agent.whenIdle();
    const first=agent.agent.session.snapshotEvents().find((e:any)=>e.type==='request/header');
    assert.equal(first?.data.reason,'initial');
    assert(first.data.header.tools.some((t:any)=>t.name==='write' && !t.deferLoading));
    assert.equal(requests.length,2,JSON.stringify(agent.agent.session.snapshotEvents().at(-1)));
    assert.equal(requests[0].model,model);
    assert(JSON.stringify(requests[0].messages).includes('The introduction is ready.'));
    assert(requests[0].tools.some((t:any)=>t.name==='write'));
    assert(requests[0].tools.some((t:any)=>!t.defer_loading),'DeepSeek requires at least one non-deferred tool on first resume');
    assert.equal(readFileSync(join(project,'continued.txt'),'utf8'),'continued');
  }finally{await agent.dispose();}
  const bad='session-33333333-3333-4333-8333-333333333333';
  const invalid=join(root,'incomplete.jsonl');
  writeFileSync(invalid,[{type:'session',version:4,id:bad,cwd:project,isSeeded:false,createdAt:1,delegationDepth:0},
    {seq:0,time:1,type:'request/header',data:{reason:'initial',header:{config:{provider:'native-benchmark',model:'paper-model'}}}}].map(e=>JSON.stringify(e)+'\n').join(''));
  const rejected=submitDshImport(dh,bad,project,invalid,true);
  for(let i=0;i<100&&!existsSync(dshReceiptPath(rejected));i++)await Bun.sleep(50);
  assert.equal(JSON.parse(readFileSync(dshReceiptPath(rejected),'utf8')).status,'failed');
  assert.equal(await ctx.sessionPersistence.stat(bad),undefined);
  assert(!added.some(row=>row.sessionId===bad),'Reject invalid history before announcing a sidebar entry');
  assert.equal((await ctx.workspaceController.create({path:project})).workspace.sessionIds.length,2);
  const packed=await cli('save','-w','all','--pick',id);
  assert.equal(packed.source.harness,'dsh');
  for(const host of ['codex','pi','claude']){
    const result=await cli('load',packed.ref,'--to',host);
    assert.equal(result.workspace,project);
    const pool=host==='pi'?join(home,'.pi/agent/sessions'):host==='claude'?join(home,'.claude/projects'):join(home,'.codex/sessions');
    assert(result.session.startsWith(pool+'/'));
    const saved=readFileSync(result.session,'utf8');
    assert(saved.includes('introduction is ready'));
    const lines=saved.trimEnd().split('\n').map(line=>JSON.parse(line));
    if(host==='pi')assert(lines.some(row=>row.type==='session_info' && row.name==='Polish the manuscript'));
    if(host==='claude')assert(lines.some(row=>row.type==='custom-title' && row.customTitle==='Polish the manuscript'));
    if(host==='codex')assert.equal(lines.find(row=>row.type==='event_msg' && row.payload.type==='user_message')?.payload.message,'Polish the manuscript');
  }
  const flat=await cli('move','--image',packed.image,'--to','pi','--into',join(root,'flat'));
  assert.equal(flat.restored.workspace,join(root,'flat'));assert(!existsSync(join(root,'flat','workspace')));
  assert.equal(readFileSync(join(root,'flat','continued.txt'),'utf8'),'continued');
  assert(originalBytes.equals(readFileSync(oldFile)));
  // The receiving chat stays in its existing workspace. No source-side pack.
  const external=join(root,'external paper');
  mkdirSync(external);writeFileSync(join(external,'main.tex'),'draft');
  const log=join(logs,'rollout-external.jsonl'),sourceId=codexId('external');
  const externalRows=JSON.stringify(rows).replaceAll(project,external).replaceAll(String(codexId('desktop')),sourceId)
    .replaceAll('Polish the manuscript','Revise the external abstract');
  writeFileSync(log,JSON.parse(externalRows).map((row:unknown)=>JSON.stringify(row)+'\n').join(''));
  const chat=async(text:string,storeName='chat-store')=>{
    const r=await ctx.commands.execute(rt.agent,text+' --store '+JSON.stringify(join(home,storeName)),[],new AbortController().signal);
    assert.equal(r.result.kind,'success',JSON.stringify(r.result));
    return r.result.text as string;
  };
  createHeavyProject(external);
  writeFileSync(join(external,'AGENTS.md'),'Preserve references and citations.\n');
  const skill=join(external,'.agents/skills/paper');
  mkdirSync(skill,{recursive:true});writeFileSync(join(skill,'SKILL.md'),'# House style\n');
  symlinkSync('/usr/bin/true',join(skill,'external-tool'));
  // First slash command, empty store and no cached discovery or source images.
  const coldStart=performance.now();
  const cold=await chat('/cap grab '+JSON.stringify(external),'cold-chat-store');
  const coldPathMs=performance.now()-coldStart;
  assert(cold.includes('Revise the external abstract'),cold);
  const scoped=await chat('/cap sessions --harness codex');
  assert(!scoped.includes('Revise the external abstract'),scoped);
  const all=await chat('/cap sessions -a --grep "Revise the external abstract" --harness codex');
  assert(all.includes('Revise the external abstract'),all);
  const numberOne=await chat('/cap save 1 -t review --workspace none');
  assert(numberOne.includes('Saved image review'),numberOne);
  assert.match(await chat('/cap images'),/review/);
  const archived=join(root,'review.capsule');
  await chat('/cap export review -o '+JSON.stringify(archived));
  const beforeImport=(await ctx.sessionPersistence.list()).length;
  await chat('/cap import '+JSON.stringify(archived),'import-store');
  assert.match(await chat('/cap images','import-store'),/review/);
  assert.equal((await ctx.sessionPersistence.list()).length,beforeImport);
  const restoredReview=await chat('/cap load review --here','import-store');
  assert.match(restoredReview,/session-[a-f0-9-]{36}/);
  assert.equal((await ctx.sessionPersistence.list()).length,beforeImport+1);
  // Desktop inserts an @ reference for files picked outside the workspace.
  const picked=await chat('/cap load @"'+archived+'" --here','picked-store');
  assert.match(picked,/session-[a-f0-9-]{36}/);
  assert.equal((await ctx.sessionPersistence.list()).length,beforeImport+2);
  const recent=await chat('/cap');
  const number=/^\[(\d+)\] Codex .*Revise the external abstract/m.exec(recent)?.[1];
  assert(number,recent);
  assert(!recent.includes('# AGENTS.md'),recent);
  const count=added.length;
  // An unrelated, inaccessible business directory catches accidental traversal
  // even if default Python environment exclusions would hide the large fixture.
  const sealedBusiness=join(external,'private-business-data');
  mkdirSync(sealedBusiness);chmodSync(sealedBusiness,0o000);
  let grabMs:number;
  try {
    const start=performance.now();
    const importedText=await chat('/capsule grab '+number);
    grabMs=performance.now()-start;
    assert(importedText.includes('Revise the external abstract') && importedText.includes('external paper'),importedText);
  }finally{chmodSync(sealedBusiness,0o700);}
  const imported=added.slice(count).find(item=>item.cwd===external);
  assert(imported && client.resolveTarget(imported.sessionId)===imported.sessionId);
  const importedReceipt=join(dh,'capsule-imports/receipts',imported.sessionId+'.json');
  assert(!existsSync(importedReceipt),'in-process registration must bypass the external queue');
  const recoveryDir=join(home,'.capsule/restores');
  const receipt=readdirSync(recoveryDir).map(name=>JSON.parse(readFileSync(join(recoveryDir,name,'recovery.json'),'utf8')))
    .find(record=>record.sessionId===imported.sessionId);
  assert(receipt && receipt.workspace===external);
  const store=new Store(join(home,'chat-store')),image=store.image(receipt.image);
  assert.equal(image.workspaceMode,'none');
  assert.equal(image.git,undefined);
  assert.deepEqual(store.json<TreeNode>(image.workspace).entries,[]);
  const resources=store.json<TreeNode>(image.resources!);
  assert(resources.entries.some(entry=>entry.name==='AGENTS.md'));
  const skills=resources.entries.find(entry=>entry.name==='skills');
  assert(skills && store.json<TreeNode>(skills.id!).entries.some(entry=>entry.name==='paper'));
  assert(!existsSync(join(receipt.directory,'workspace')));
  const member=await ctx.workspaceController.create({path:external});
  assert(member.workspace.sessionIds.includes(imported.sessionId));
  const warmStart=performance.now();
  const other=await chat('/cap pull-workspace '+JSON.stringify(external));
  const pathGrabMs=performance.now()-warmStart;
  assert(other.includes('external paper'));
  await chat('/cap setup');
  assert(existsSync(join(home,'.codex/skills/capsule/SKILL.md')));
  assert(existsSync(join(home,'.claude/commands/cap.md')));
  let ejectMs:number;
  const shareAgent=await ctx.agents.resume({resumeSessionId:imported.sessionId});
  try{
    mkdirSync(join(home,'Desktop'),{recursive:true});
    const share=await ctx.commands.execute(shareAgent.agent,'/cap save --share -t reviewer -o '+JSON.stringify(join(home,'Desktop','reviewer.capsule'))+' --store '+JSON.stringify(join(home,'chat-store')),[],new AbortController().signal);
    assert.equal(share.result.kind,'success',JSON.stringify(share.result));
    assert(share.result.text.includes('Skipped 1 external symlink(s), e.g. .agents/skills/paper/external-tool'),share.result.text);
    assert(existsSync(join(home,'Desktop','reviewer.capsule')));
    const ejectStart=performance.now();
    const ejected=await ctx.commands.execute(shareAgent.agent,'/cap move --to codex --store '+JSON.stringify(join(home,'chat-store')),[],new AbortController().signal);
    ejectMs=performance.now()-ejectStart;
    assert.equal(ejected.result.kind,'success',JSON.stringify(ejected.result));
    const id=/codex resume ([a-f0-9-]{36})/.exec(ejected.result.text)?.[1];assert(id);
    const pool=join(home,'.codex','sessions');

    const newFile=readdirSync(pool,{recursive:true,encoding:'utf8'}).find(file=>file.endsWith('-'+id+'.jsonl'));
    assert(newFile,'The ejected session must be in the target Codex pool');
    const [header,...history]=readFileSync(join(pool,newFile),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
    assert.equal(header.payload.cwd,external);
    assert(history.some(row=>JSON.stringify(row).includes('Revise the external abstract')));

  }finally{await shareAgent.dispose();}
  assert.equal(requests.length,2);
  const complex=join(root,'desktop-console');
  const answer=writeComplexRollout(logs,complex);
  const offset=added.length;
  await chat('/cap grab '+JSON.stringify(complex));
  const item=added.slice(offset).find(s=>s.cwd===complex);assert(item);
  assert.equal(requests.length,2,'migration must be offline');
  await verifyComplexResume(ctx,item.sessionId,source,complex,requests,answer);
  const skillProject=join(root,'codex-skill-project');
  const priorRequests=requests.length;
  const activeCallers=await verifyCodexSkillWorkflows(home,skillProject,async id=>{
    const {workspace}=await ctx.workspaceController.create({path:skillProject});
    assert(workspace.sessionIds.includes(id));assert.equal(client.resolveTarget(id),id);
    const reader=await ctx.sessionPersistence.open(id,'read');
    try{return JSON.stringify((await reader.read()).events);}finally{await reader.close();}
  });
  const agyRoot=join(root,'active-agy'),agyProject=join(agyRoot,'fixture-project');
  const agy=antigravityCallerFixture(agyRoot,agyProject,'safe',home);
  const {restored:agySession}=await agy.run();
  assert.equal(agySession.registration.status,'registered');
  const {workspace:agyWorkspace}=await ctx.workspaceController.create({path:agyProject});
  assert(agyWorkspace.sessionIds.includes(agySession.sessionId));
  const agyReader=await ctx.sessionPersistence.open(agySession.sessionId,'read');
  try{
    const events=JSON.stringify((await agyReader.read()).events);
    assert(events.includes(business) && events.includes(confirmed));
    assert(!events.includes('fixture-typo') && !events.includes('Move this chat'));
  }finally{await agyReader.close();}
  assert.equal(requests.length,priorRequests,'Self-capture and live sidebar registration must stay offline');
  console.log(JSON.stringify({codexSkillScenarios:4,antigravityCallerRegistered:true,activeCallers,coldPathMs,grabMs,ejectMs,pathGrabMs,liveRegistrationMs:latency,workspaceMembers:ws.sessionIds.length,provider:reg.provider,model:reg.model,nativeTool:'write',continuationRequests:requests.length,deepSeekMessages:true,migrationRequests:0}));
}finally{await rt.dispose();server.stop(true);}
