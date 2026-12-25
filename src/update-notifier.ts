import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {homedir,networkInterfaces} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import semver from 'semver';
import {remotePrefix} from './ssh-login.ts';
import {capsuleHome} from './capsule-paths.ts';
import {cliVersion,packageRoot} from './integration-files.ts';

export type UpdateChannel='latest'|'next';
export const updateInterval=24*60*60*1000;
const requestTimeout=5000;
type Environment=Record<string,string|undefined>;
type Cache={channel:UpdateChannel;checkedAt:number;version?:string};
export type InstallSource='cli'|'dsh'|'dsh-tui'|'pi'|'pi-project'|'project'|'checkout';

export function updateChannel(version:string):UpdateChannel|undefined {
  if(!semver.valid(version))return;
  return semver.prerelease(version)?'next':'latest';
}

function enabled(value:string|undefined){return value==='1'||value?.toLowerCase()==='true';}
export function hasUpdateNetwork(interfaces=networkInterfaces):boolean {
  try{return Object.values(interfaces()).some(rows=>rows?.some(row=>!row.internal));}
  catch{return false;}
}
export function updateNetworkAllowed(env:Environment,online=hasUpdateNetwork):boolean {
  if(env.CAPSULE_NO_UPDATE_CHECK==='1'||env.CI||enabled(env.CAPSULE_OFFLINE)||
    enabled(env.npm_config_offline)||enabled(env.NPM_CONFIG_OFFLINE))return false;
  // Never probe connectivity over the network. Explicit offline mode also
  // covers disconnected VPNs/proxies which still expose a local interface.
  try{return online();}
  catch{return false;}
}

function readJson(file:string):any {
  try {
    const info=lstatSync(file);
    if(!info.isFile()||info.size>64*1024)return;
    return JSON.parse(readFileSync(file,'utf8'));
  }catch{return;}
}

// Inspect this package's ancestors, not the caller's DSH/Pi environment or cwd.
// A global CLI can be invoked inside either host without being its plugin.
export function updateInstallSource(root:string,read=readJson,exists=existsSync,env:Environment=process.env):InstallSource {
  if(exists(join(root,'.git')))return 'checkout';
  if(root===join(env.HOME||homedir(),remotePrefix,'lib','node_modules','agent-capsule'))return 'cli';
  let projectInstall=false;
  for(let child=root,dir=dirname(root);dir!==child;child=dir,dir=dirname(dir)){
    const manifest=read(join(dir,'package.json'));
    if(Array.isArray(manifest?.dsh?.profile?.bundles)&&manifest.dsh.profile.bundles.includes('agent-capsule'))
      return basename(dir)==='tui'?'dsh-tui':'dsh';
    if(basename(dir)==='npm'){
      const state=dirname(dir),settings=read(join(state,'settings.json'));
      if(Array.isArray(settings?.packages)&&settings.packages.some((item:any)=>{
        const source=typeof item==='string'?item:item?.source;
        return typeof source==='string'&&/^npm:agent-capsule(?:@|$)/.test(source);
      }))return basename(state)==='.pi'&&(!env.PI_CODING_AGENT_DIR||resolve(env.PI_CODING_AGENT_DIR)!==state)?'pi-project':'pi';
    }
    if(manifest?.dependencies?.['agent-capsule']||manifest?.devDependencies?.['agent-capsule'])return 'project';
    if(basename(child)==='node_modules' && manifest)projectInstall=true;
  }
  return projectInstall?'project':'cli';
}

export function updateHint(source:InstallSource,version:string,channel=updateChannel(version)):string {
  // Only validated semver can enter a command or terminal output, even from cache.
  if(!semver.valid(version)||semver.valid(version)!==version)return '';
  const spec='agent-capsule@'+version;
  if(source==='dsh'||source==='dsh-tui')return (source==='dsh-tui'?'Run dsh plugin --profile tui add '+spec:
    'Ask your DSH agent to update this plugin to '+spec+' with the plugin manager, or open Plugins → Add Plugin: '+spec)+'. Confirm replacement, review install-script approval, and reload (exact version avoids pnpm’s 24 hours cooldown).';
  if(source==='pi'||source==='pi-project')return 'Run pi install '+(source==='pi-project'?'-l ':'')+'npm:'+spec+' (keeping your resource filters), then /reload.';
  if(source==='project')return 'Use this project’s package manager to update the dependency providing agent-capsule to '+version+'.';
  if(source==='checkout')return 'Update this checkout to the release for '+version+' from its Git remote, then run bun run build.';
  return 'Run cap update --'+channel+' --yes --expected '+version+' to install '+spec+' and sync integrations.';
}

function cachePath(home:string,channel:UpdateChannel){return join(home,'update-check',channel+'.json');}
function cached(home:string,channel:UpdateChannel,now:number):Cache|undefined {
  const value=readJson(cachePath(home,channel));
  if(value?.channel!==channel||!Number.isSafeInteger(value.checkedAt)||value.checkedAt<0||value.checkedAt>now)return;
  if(value.version!==undefined&&(typeof value.version!=='string'||semver.valid(value.version)!==value.version||
    channel==='latest'&&semver.prerelease(value.version)))return;
  return {channel,checkedAt:value.checkedAt,version:value.version};
}
function fresh(cache:Cache|undefined,now:number){return cache!==undefined&&now-cache.checkedAt<updateInterval;}
function writeCache(home:string,value:Cache){
  const file=cachePath(home,value.channel),temporary=file+'.'+randomUUID()+'.tmp';
  try{
    writeFileSync(temporary,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600});
    renameSync(temporary,file);
  }finally{rmSync(temporary,{force:true});}
}

type RegistryOptions={request?:(url:string,init:RequestInit)=>Promise<Response>;timeoutMs?:number};
async function registryVersion(channel:UpdateChannel,options:RegistryOptions){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),options.timeoutMs??requestTimeout);
  try{
    const response=await (options.request??fetch)('https://registry.npmjs.org/agent-capsule/'+channel,
      {signal:controller.signal,redirect:'error',headers:{accept:'application/json'}});
    if(!response.ok||!response.body)return;
    const reader=response.body.getReader();
    const chunks:Uint8Array[]=[];
    let length=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        length+=value.length;
        if(length>64*1024)return;
        chunks.push(value);
      }
    }finally{await reader.cancel();}
    const metadata=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if(metadata?.name!=='agent-capsule'||typeof metadata.version!=='string'||
      semver.valid(metadata.version)!==metadata.version||channel==='latest'&&semver.prerelease(metadata.version))return;
    return metadata.version as string;
  }catch{return;}finally{clearTimeout(timer);}
}

export async function checkUpdate(options:RegistryOptions & {channel?:UpdateChannel;automatic?:boolean;
  env?:Environment;online?:()=>boolean;home?:string}={}){
  const channel=options.channel??updateChannel(cliVersion)!;
  const env=options.env??process.env;
  const source=updateInstallSource(packageRoot,readJson,existsSync,env);
  const result={currentVersion:cliVersion,channel,source};
  // An explicit check also works in CI. All checks honor the offline switches.
  if(!updateNetworkAllowed(options.automatic?env:{...env,CI:undefined},options.online))
    return {...result,updateAvailable:null,reason:'Update checks are disabled or offline.'} as const;
  let targetVersion:string|undefined;
  if(options.automatic){
    const home=options.home??capsuleHome();
    await refreshUpdateCache({...options,home,channel,env});
    const cache=cached(home,channel,Date.now());
    if(fresh(cache,Date.now()))targetVersion=cache?.version;
  }else targetVersion=await registryVersion(channel,options);
  if(!targetVersion)return {...result,updateAvailable:null,reason:'Could not verify the npm release.'} as const;
  const updateAvailable=semver.gt(targetVersion,cliVersion);
  return {...result,targetVersion,updateAvailable,guidance:updateAvailable?updateHint(source,targetVersion,channel):undefined};
}

export const setupUpdateNotice='Setup syncs integrations to the current Capsule version. It does not upgrade the CLI.';
export type UpdateResult=Awaited<ReturnType<typeof checkUpdate>>;
export function updateText(result:UpdateResult,showGuidance=true){
  const current='Capsule '+result.currentVersion+' ('+result.channel+')';
  if(result.updateAvailable===null)return current+'. '+result.reason;
  if(!result.updateAvailable)return current+' is up to date (published '+result.targetVersion+').';
  return current+' → '+result.targetVersion+' available.'+(showGuidance?'\n'+result.guidance:'');
}

/** A detached worker owns the network and cache writes, including on fast exits. */
export async function refreshUpdateCache(options:{home:string;channel:UpdateChannel;env?:Environment;
  now?:()=>number;online?:()=>boolean} & RegistryOptions) {
  const {home,channel}=options,now=options.now??Date.now;
  const lock=cachePath(home,channel)+'.lock';
  let locked=false;
  try{
    if(!['latest','next'].includes(channel)||!updateNetworkAllowed(options.env??process.env,options.online)||
      fresh(cached(home,channel,now()),now()))return;
    mkdirSync(dirname(lock),{recursive:true,mode:0o700});
    try{mkdirSync(lock);locked=true;}
    catch{
      // A killed worker must not disable checks forever. Leave takeover to the
      // next invocation; an ordinary request finishes well before this lease.
      if(now()-lstatSync(lock).mtimeMs>updateInterval)rmSync(lock,{recursive:true,force:true});
      return;
    }
    if(fresh(cached(home,channel,now()),now()))return;
    // Rate-limit unsuccessful checks too, without retaining a stale notice.
    const result:Cache={channel,checkedAt:now()};
    writeCache(home,result);
    const version=await registryVersion(channel,options);
    if(version)writeCache(home,{...result,version});
  }catch{/* Updates are optional, including on unwritable homes and offline hosts. */}
  finally{if(locked)try{rmSync(lock,{recursive:true,force:true});}catch{}}
}

export function spawnUpdateCheck(home:string,channel:UpdateChannel,launch=spawn){
  const entry=fileURLToPath(new URL(import.meta.url.endsWith('.ts')?'./update-check.ts':'./update-check.js',import.meta.url));
  const child=launch(process.execPath,[entry,channel],{
    detached:true,stdio:'ignore',windowsHide:true,env:{...process.env,CAPSULE_HOME:home},
  });
  child.on('error',()=>{});
  child.unref();
}

export function startUpdateNotifier(options:{version:string;args?:string[];env?:Environment;
  tty?:{stdin:boolean;stdout:boolean;stderr:boolean};online?:()=>boolean;home?:()=>string;
  now?:()=>number;source?:()=>InstallSource;launch?:typeof spawnUpdateCheck;
  onExit?:(callback:(code:number)=>void)=>void;write?:(message:string)=>void}) {
  try{
    const args=options.args??process.argv.slice(2),env=options.env??process.env;
    const tty=options.tty??{stdin:!!process.stdin.isTTY,stdout:!!process.stdout.isTTY,stderr:!!process.stderr.isTTY};
    if(!tty.stdin||!tty.stdout||!tty.stderr||args.some(arg=>/^--json(?:=|$)/.test(arg))||
      args.includes('--allow-active-caller-turn')||args.includes('transport-stdio')||
      !updateNetworkAllowed(env,options.online))return;
    const channel=updateChannel(options.version);
    if(!channel)return;
    const home=(options.home??capsuleHome)(),now=(options.now??Date.now)();
    const cache=cached(home,channel,now);
    if(!fresh(cache,now)){
      (options.launch??spawnUpdateCheck)(home,channel);
      return;
    }
    if(!cache?.version||!semver.gt(cache.version,options.version))return;
    const source=(options.source??(()=>updateInstallSource(packageRoot)))();
    const message='Capsule update available: '+options.version+' → '+cache.version+' ('+channel+').\n'+updateHint(source,cache.version,channel)+'\n';
    // Keep prompts/progress intact, and never mix notices into a failed receipt.
    (options.onExit??(callback=>{process.once('exit',callback);}))(code=>{
      if(code===0)try{(options.write??(text=>{process.stderr.write(text);}))('\n'+message);}catch{}
    });
  }catch{/* A missing cache or unavailable process launcher cannot break the CLI. */}
}
