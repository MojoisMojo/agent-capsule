import {copyFileSync, existsSync, mkdirSync, readFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export interface NativeRuntimeOptions {
  runtime: string;
  harness: 'pi'|'dsh';
  cwd: string;
  resources: string;
  stateRoot: string;
  providerURL: string;
  modelId?: string;
  compression?:'none'|'zstd';
  session?: string;
  sessionId?: string;
  system?: string;
  rgPath?: string;
  extensionFactories?: any[];
  configureDsh?: (ctx:any)=>Promise<void>;
}

/** Compose the pinned harness with its actual file/search/shell tools. */
export async function createNativeRuntime(options: NativeRuntimeOptions): Promise<any> {
  const {harness,cwd,resources,stateRoot}=options;
  const source=(file:string):Promise<any>=>import(pathToFileURL(join(resolve(options.runtime),file)).href);
  const modelId=options.modelId??'native-coding-fixture';
  for(const directory of [cwd,resources,stateRoot])mkdirSync(directory,{recursive:true});
  process.env.NO_PROXY='localhost,127.0.0.1';
  process.env.no_proxy='localhost,127.0.0.1';
  if(harness==='pi'){
    process.env.PI_CODING_AGENT_DIR=resources;
    process.env.PI_OFFLINE='1';
    if(options.rgPath){
      mkdirSync(join(resources,'bin'),{recursive:true});
      if(!existsSync(join(resources,'bin/rg')))copyFileSync(options.rgPath,join(resources,'bin/rg'));
    }
    const {createAgentSession}=await source('packages/coding-agent/src/core/sdk.ts');
    const {SessionManager}=await source('packages/coding-agent/src/core/session-manager.ts');
    const {ModelRuntime}=await source('packages/coding-agent/src/core/model-runtime.ts');
    const {AuthStorage}=await source('packages/coding-agent/src/core/auth-storage.ts');
    const {SettingsManager}=await source('packages/coding-agent/src/core/settings-manager.ts');
    const {DefaultResourceLoader}=await source('packages/coding-agent/src/core/resource-loader.ts');
    const {streamSimple}=await source('packages/ai/src/api/openai-completions.ts');
    const model={id:modelId,name:'Native coding benchmark',api:'openai-completions',provider:'native-benchmark',baseUrl:options.providerURL,
      reasoning:false,input:['text'],cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:128000,maxTokens:4096};
    const modelRuntime=await ModelRuntime.create({credentials:AuthStorage.inMemory({'native-benchmark':{type:'api_key',key:'loopback-fixture'}}),modelsPath:null,allowModelNetwork:false});
    modelRuntime.registerProvider('native-benchmark',{api:'openai-completions',baseUrl:options.providerURL,apiKey:'loopback-fixture',models:[model]});
    const settings=SettingsManager.inMemory({compaction:{enabled:false},retry:{enabled:false},cacheWarming:{mode:'off'},enableInstallTelemetry:false});
    const manager=options.session?SessionManager.open(options.session,undefined,cwd):SessionManager.create(cwd,stateRoot);
    const loader=new DefaultResourceLoader({cwd,agentDir:resources,settingsManager:settings,noExtensions:true,noPromptTemplates:true,noThemes:true,extensionFactories:options.extensionFactories,
      additionalSkillPaths:[join(resources,'skills')],...(options.system?{systemPromptOverride:()=>options.system}: {})});
    await loader.reload();
    const result=await createAgentSession({cwd,agentDir:resources,model,modelRuntime,sessionManager:manager,settingsManager:settings,resourceLoader:loader,
      tools:['read','bash','edit','write','grep']});
    const session=result.session;
    session.agent.streamFunction=(selected:any,context:any,streamOptions:any)=>streamSimple(selected,context,{...streamOptions,apiKey:'loopback-fixture',maxRetries:0});
    return {harness,sessionManager:manager,rawSession:session,sessionFile:manager.getSessionFile(),sessionId:manager.getSessionId(),
      prompt:async(text:string)=>{await session.prompt(text);const last=session.agent.state.messages.at(-1);if(last?.stopReason==='error')throw new Error(last.errorMessage??'Pi provider failed');},
      dispose:async()=>{session.dispose();},
      snapshot:async()=>{
        const entries=manager.getEntries();
        const messages=entries.filter((row:any)=>row.type==='message').map((row:any)=>row.message);
        return {entries,messages,tools:session.agent.state.tools.map((tool:any)=>({name:tool.name,parameters:tool.parameters})),skills:loader.getSkills().skills,
          calls:messages.flatMap((message:any)=>message.role==='assistant'?message.content.filter((block:any)=>block.type==='toolCall').map((block:any)=>({id:block.id,name:block.name,args:block.arguments})):[]),
          results:messages.filter((message:any)=>message.role==='toolResult').map((message:any)=>({id:message.toolCallId,name:message.toolName,isError:!!message.isError,content:message.content}))};
      }};
  }

  const {Context}=await source('vendor/cordis/src/index.ts');
  const llm=await source('packages/llm/llm/src/index.ts');
  const sessions=await source('packages/core/session/src/index.ts');
  const ctx=new Context();
  const plugin=async(file:string,config?:any)=>{const module=await source(file);await ctx.plugin(module.default??module,config);};
  await ctx.plugin(llm.default);
  await ctx.plugin(sessions.default);
  await plugin('packages/session/session-projection/src/index.ts');
  await plugin('packages/core/system-prompt/src/index.ts',{personaPrefix:options.system??'Maintain this software project using the available native tools. Read before editing. Run tests and inspect Git staged and working changes.'});
  await plugin('packages/core/tools/src/index.ts');
  await plugin('packages/core/tool-executor-native/src/index.ts');
  await plugin('packages/fs/fs-local/src/index.ts',{cwd});
  await plugin('packages/session/working-directory/src/index.ts',{defaultDirectory:cwd});
  await plugin('packages/subprocess/subprocess-local/src/index.ts');
  await plugin('packages/shell/shell-env/src/index.ts',{dshHome:join(resources,'dsh-home')});
  await plugin('packages/shell/bash-local/src/index.ts',{cwd,timeoutMs:30000});
  await plugin('packages/fs/tool-fs/src/index.ts',{readImage:false});
  await plugin('packages/fs/tool-fs-search/src/index.ts',{sampleOverCapGlobResults:false});
  await plugin('packages/shell/tool-bash/src/index.ts',{enableRunInBackground:false,promoteOnTimeout:false});
  await plugin('packages/core/agent/src/index.ts');
  await plugin('packages/session/session-persistence-jsonl/src/index.ts',{root:stateRoot,compression:options.compression??'none'});
  await plugin('packages/core/agent-loop/src/index.ts',{agents:[]});
  await plugin('packages/skill/skill/src/index.ts');
  await plugin('packages/skill/skill-filesystem/src/index.ts',{includeDefaultRoots:true,customSkillDirs:[join(resources,'skills')],watch:false,dshHome:join(resources,'dsh-home'),agentsHome:join(resources,'agents-home')});
  await plugin('packages/skill/tool-skill/src/index.ts');
  await options.configureDsh?.(ctx);
  const {PiAiAdapter}=await source('packages/llm/llm-pi-ai/src/adapter.ts');
  const {resolveProfiles}=await source('packages/llm/llm-pi-ai/src/config.ts');
  const credentials=new Map();
  const auth={credentials:{read:async(id:string)=>credentials.get(id),list:async()=>[],modify:async(id:string,fn:Function)=>{const value=await fn(credentials.get(id));credentials.set(id,value);return value;},delete:async(id:string)=>credentials.delete(id)},authContext:{env:async()=>undefined,fileExists:async()=>false}};
  ctx.llm.registerAdapter(['native-benchmark'],new PiAiAdapter({profiles:()=>resolveProfiles({'native-benchmark':{api:'openai-completions',baseURL:options.providerURL,models:[{id:modelId,contextWindow:128000,maxTokens:4096}]} }),resolveApiKey:async()=>'loopback-fixture',auth}));
  const handle=options.sessionId?await ctx.agents.resume({resumeSessionId:options.sessionId,agentOptions:{provider:'native-benchmark',model:modelId}})
    :await ctx.agents.create({sessionId:'native-coding-session',meta:{cwd},agentOptions:{provider:'native-benchmark',model:modelId}});
  const agent=handle.agent;
  const {logPath}=await source('packages/session/session-persistence-jsonl/src/format.ts');
  const sessionFile=options.session??logPath(stateRoot,cwd,String(agent.id),'none');
  return {harness,ctx,agent,rawSession:agent.session,sessionFile,sessionId:String(agent.id),
    prompt:async(text:string)=>{
      agent.followup(llm.createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}));
      await agent.whenIdle();
      const error=agent.session.snapshotEvents().findLast((event:any)=>event.type==='turn/end'&&event.data.reason.kind==='error');
      if(error)throw new Error(JSON.stringify(error));
    },
    dispose:async()=>{await handle.dispose();await ctx.fiber.dispose();},
    snapshot:async()=>{
      const entries=agent.session.snapshotEvents();
      const skills=await ctx.skills.list({scope:agent,cwd});
      return {entries,messages:agent.session.deriveMessages(),tools:ctx.tools.schemas(agent),skills,
        calls:entries.filter((row:any)=>row.type==='tool/call').map((row:any)=>({id:row.data.callId,name:row.data.name,args:JSON.parse(row.data.arguments)})),
        results:entries.filter((row:any)=>row.type==='tool/result').map((row:any)=>({id:row.data.message.toolCallId,isError:!!row.data.message.isError,content:row.data.message.content}))};
    }};
}
