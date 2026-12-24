import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export interface HostJob {
  harness:'pi'|'dsh'; runtime:string; installation:string; root:string; store:string;
  projectSkills?:boolean; tarball:string; extractedPackage:string; pnpm:string; pnpmStore:string; pnpmCache:string;
}

const sdk = (job:HostJob, file:string):Promise<any> => import(pathToFileURL(join(job.runtime,file)).href);
const dshProfile=(job:HostJob)=>join(job.installation,'dsh-home','profiles','travel');

export async function install(job:HostJob) {
  mkdirSync(job.installation,{recursive:true});
  if(job.harness==='pi') {
    const {DefaultPackageManager}=await sdk(job,'packages/coding-agent/src/core/package-manager.ts');
    const {SettingsManager}=await sdk(job,'packages/coding-agent/src/core/settings-manager.ts');
    const settings=SettingsManager.create(job.root,job.installation);
    settings.setCompactionEnabled(false); settings.setEnableInstallTelemetry(false);settings.setCacheWarmingMode('off');
    const pm=new DefaultPackageManager({cwd:job.root,agentDir:job.installation,settingsManager:settings});
    await pm.installAndPersist(job.extractedPackage); await settings.flush();
    const stored=JSON.parse(readFileSync(join(job.installation,'settings.json'),'utf8')).packages;
    assert(stored.some((item:any)=>resolve(job.installation,typeof item==='string'?item:item.source)===job.extractedPackage));
    return {manager:'Pi DefaultPackageManager.installAndPersist',activation:'persisted package + native resource loader'};
  }
  const profile=dshProfile(job);
  const boot=await sdk(job,'packages/boot/app-boot/src/index.ts');
  const ops=await sdk(job,'packages/boot/plugin-manager/src/operations.ts');
  boot.initProfile(profile,[]);writeFileSync(join(profile,'cordis.yml'),'[]\n');
  const home=join(job.installation,'dsh-home');
  const installAnchor=join(job.runtime,'apps/cli/package.json');
  const output:string[]=[];
  const installEnv={TMPDIR:job.root,TMP:job.root,TEMP:job.root,pnpm_config_pm_on_fail:'ignore'};
  const result=await ops.runPluginCommand({profile:'travel',dir:profile,installAnchor,cwd:job.root,home},
    ['add',job.tarball,'--offline','--cache-dir',job.pnpmCache,'--ignore-scripts','--store-dir',job.pnpmStore],
    {execution:'service',command:job.pnpm,env:installEnv,
      outputBytes:65536,lockWaitMs:5000,lookupTimeoutMs:5000,onOutput:(s:string)=>output.push(s)});
  assert.equal(result.exitCode,0,JSON.stringify({result,output}));
  assert(boot.readProfileManifest('travel',profile).dsh.profile.bundles.includes('agent-go'));
  assert(existsSync(join(profile,'node_modules/agent-go/lib/dsh.js')));
  return {manager:'DSH runPluginCommand (pnpm add release tarball, offline metadata + content store)',activation:'profile bundle patch + Cordis loader'};
}

export interface NativeHost {
  command:(line:string)=>Promise<void>; prompt:(message:string)=>Promise<void>;
  activate:(destination:string)=>void; cwd:()=>string; dispose:()=>Promise<void>;
}

export async function openHost(job:HostJob,cwd:string,endpoint:string):Promise<NativeHost>{
  const modelId='distribution-fixture';
  if(job.harness==='pi'){
    process.env.PI_CODING_AGENT_DIR=job.installation;process.env.PI_OFFLINE='1';
    const {SessionManager}=await sdk(job,'packages/coding-agent/src/core/session-manager.ts');
    const {ModelRuntime}=await sdk(job,'packages/coding-agent/src/core/model-runtime.ts');
    const {AuthStorage}=await sdk(job,'packages/coding-agent/src/core/auth-storage.ts');
    const {createAgentSessionServices,createAgentSessionFromServices}=await sdk(job,'packages/coding-agent/src/core/agent-session-services.ts');
    const {AgentSessionRuntime}=await sdk(job,'packages/coding-agent/src/core/agent-session-runtime.ts');
    const {SettingsManager}=await sdk(job,'packages/coding-agent/src/core/settings-manager.ts');
    const {streamSimple}=await sdk(job,'packages/ai/src/api/openai-completions.ts');
    const model={id:modelId,name:modelId,api:'openai-completions',provider:'travel',baseUrl:endpoint,reasoning:false,input:['text'],
      cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:128000,maxTokens:2048};
    const modelRuntime=await ModelRuntime.create({credentials:AuthStorage.inMemory({travel:{type:'api_key',key:'loopback-fixture'}}),modelsPath:null,allowModelNetwork:false});
    modelRuntime.registerProvider('travel',{api:'openai-completions',baseUrl:endpoint,apiKey:'loopback-fixture',models:[model]});
    async function create(options:any){
      const settings=SettingsManager.create(options.cwd,job.installation);
      if(job.projectSkills)settings.setProjectTrusted(true);
      const services=await createAgentSessionServices({cwd:options.cwd,agentDir:job.installation,modelRuntime,settingsManager:settings,
        resourceLoaderOptions:{noSkills:!job.projectSkills,noPromptTemplates:true,noThemes:true}});
      const result=await createAgentSessionFromServices({services,sessionManager:options.sessionManager,sessionStartEvent:options.sessionStartEvent,model,tools:['read','write']});
      assert.deepEqual(result.extensionsResult.errors,[]);
      result.session.agent.streamFunction=(selected:any,context:any,settings:any)=>streamSimple(selected,context,{...settings,apiKey:'loopback-fixture',maxRetries:0});
      return {...result,services,diagnostics:services.diagnostics};
    }
    let host:any;
    const failures:string[]=[];
    async function bind(session:any){
      const ui=session.extensionRunner.createCommandContext().ui;
      await session.bindExtensions({mode:'tui',uiContext:{...ui,notify:(msg:string,type:string)=>{if(type==='error')failures.push(msg);}},
        commandContextActions:{waitForIdle:()=>host.session.waitForIdle(),switchSession:(path:string,options:any)=>host.switchSession(path,options)},
        onError:(e:any)=>{throw new Error(JSON.stringify(e));}});
      assert(session.extensionRunner.getRegisteredCommands().some((v:any)=>v.name==='cap'));
    }
    const initial=await create({cwd,sessionManager:SessionManager.create(cwd,join(job.root,'sessions'))});
    host=new AgentSessionRuntime(initial.session,initial.services,create);host.setRebindSession(bind);await bind(host.session);
    return {command:async line=>{await host.session.prompt(line);assert.deepEqual(failures,[]);},prompt:async msg=>{
      await host.session.prompt(msg); const last=host.session.agent.state.messages.at(-1);assert.notEqual(last?.stopReason,'error',last?.errorMessage);},
      activate:()=>{},cwd:()=>host.cwd,dispose:async()=>host.session.dispose()};
  }
  const boot=await sdk(job,'packages/boot/app-boot/src/index.ts');
  const llm=await sdk(job,'packages/llm/llm/src/index.ts');
  const {PiAiAdapter}=await sdk(job,'packages/llm/llm-pi-ai/src/adapter.ts');
  const {resolveProfiles}=await sdk(job,'packages/llm/llm-pi-ai/src/config.ts');
  const installAnchor=join(job.runtime,'apps/cli/package.json'), home=join(job.installation,'dsh-home'), dir=dshProfile(job);
  const loaded=boot.loadProfileDirectory('travel',dir,installAnchor);
  const profile={name:'travel',dir,patchPath:join(dir,'cordis.patch.yml'),installAnchor,cwd,home,startedBundles:loaded.layers.map((l:any)=>l.packageName),overlays:[],telemetryDisabledEnv:'1'};
  const resolution=await boot.createRuntimeResolution({installAnchor,profile:loaded,home});
  const ctx=await boot.boot('travel',join(dir,'cordis.yml'),boot.readProfilePatches('travel',profile),async(host:any)=>{
    host.provide('profileContext',profile);await host.plugin(boot.PluginPackages,{resolution});
    const use=async(file:string,cfg?:any)=>{const mod=await sdk(job,file);await host.plugin(mod.default??mod,cfg);};
    await host.plugin(llm.default);await use('packages/core/session/src/index.ts');await use('packages/session/session-projection/src/index.ts');
    await use('packages/core/system-prompt/src/index.ts',{personaPrefix:'Continue the travel project using its native tools.'});
    await use('packages/core/tools/src/index.ts');await use('packages/core/tool-executor-native/src/index.ts');
    await use('packages/fs/fs-local/src/index.ts',{cwd});await use('packages/session/working-directory/src/index.ts',{defaultDirectory:cwd});
    await use('packages/fs/tool-fs/src/index.ts',{readImage:false});await use('packages/core/agent/src/index.ts');
    await use('packages/session/session-persistence-jsonl/src/index.ts',{root:join(job.root,'sessions'),compression:'none'});
    await use('packages/core/agent-loop/src/index.ts',{agents:[]});await use('packages/interaction/commands/src/index.ts');
    if(job.projectSkills){
      await use('packages/skill/skill/src/index.ts');
      await use('packages/skill/skill-filesystem/src/index.ts',{watch:false,dshHome:home,agentsHome:join(home,'agents')});
      await use('packages/skill/tool-skill/src/index.ts');
    }
    const auth={credentials:{read:async()=>undefined,list:async()=>[]},authContext:{env:async()=>undefined,fileExists:async()=>false}};
    host.llm.registerAdapter(['travel'],new PiAiAdapter({profiles:()=>resolveProfiles({travel:{api:'openai-completions',baseURL:endpoint,models:[{id:modelId,contextWindow:128000,maxTokens:2048}]}}),resolveApiKey:async()=>'loopback-fixture',auth}));
  });
  let agent=(await ctx.agents.create({sessionId:'travel-fixture',meta:{cwd},agentOptions:{provider:'travel',model:modelId}})).agent;
  assert(ctx.commands.list(agent).some((command:any)=>command.name==='cap'));
  return {command:async line=>{const res=await ctx.commands.execute(agent,line,[],new AbortController().signal);assert.equal(res?.result.kind,'success',JSON.stringify(res));},
    prompt:async msg=>{agent.followup(llm.createUserMessage({content:[{type:'text',text:msg}],source:{kind:'user'}}));await agent.whenIdle();
      const last=agent.session.snapshotEvents().findLast((row:any)=>row.type==='turn/end');assert.equal(last?.data.reason.kind,'completed',JSON.stringify(last));},
    activate:destination=>{const receipt=JSON.parse(readFileSync(join(destination,'agent-go-session.json'),'utf8'));agent=ctx.agents.get(receipt.sessionId);assert(agent);},
    cwd:()=>agent.session.header.cwd,dispose:async()=>ctx.fiber.dispose()};
}
