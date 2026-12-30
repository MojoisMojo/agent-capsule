import {mkdirSync,readFileSync,realpathSync,rmdirSync,rmSync,statSync} from 'node:fs';
import {probeCommandSync as spawnSync} from '../../platform/command.ts';
import {isAbsolute,join,posix,relative,resolve} from 'node:path';
import {executable} from '../../host-locations.ts';
import {alreadyInstalled,cliVersion,disabledRegistration,json,name,needsUpgrade,object,packageRoot,pluginVersion,read,registration,updateMessage,writeAtomic,type Registration} from '../../integration-files.ts';
import type {PluginIntegration} from '../integration-types.ts';

function piPackages(settings:Record<string,any>):unknown[]{
  const items=settings.packages ?? [];
  if(!Array.isArray(items))throw new Error('Pi settings packages must be an array');
  return items;
}
function piSource(item:unknown){
  return typeof item==='string'?item:(item as {source?:unknown}|null)?.source;
}
function extensionEnabled(item:unknown,directory:string,entry:string){
  const filter=item as {extensions?:unknown;autoload?:boolean}|null;
  const patterns=filter?.extensions;
  if(patterns===undefined)return filter?.autoload!==false;
  if(!Array.isArray(patterns) || !patterns.every(p=>typeof p==='string'))return;
  if(!patterns.length)return false;
  // Pi applies includes, glob exclusions, then exact + and - overrides.
  const path=resolve(directory,entry).replaceAll('\\','/');
  const local=relative(directory,resolve(directory,entry)).replaceAll('\\','/');
  const exact=(p:string)=>[local,path].includes(p.replace(/^\.\//,''));
  // Early Node 22 releases lack matchesGlob. Leave filtered entries alone
  // when we cannot establish which paths Pi would load.
  if(typeof posix.matchesGlob!=='function')return;
  const match=(p:string)=>[local,posix.basename(local),path].some(value=>posix.matchesGlob(value,p));
  if(filter?.autoload===false){
    let enabled=false;
    for(const p of patterns){
      const syntax=p[0],target=p.replace(/^[+!-]/,'');
      if(syntax==='+'||syntax==='-'?exact(target):match(target))enabled=syntax!=='-' && syntax!=='!';
    }
    return enabled;
  }
  if(patterns.some(p=>p.startsWith('-')&&exact(p.slice(1))))return false;
  if(patterns.some(p=>p.startsWith('+')&&exact(p.slice(1))))return true;
  const includes=patterns.filter(p=>!/^[-+!]/.test(p));
  return (!includes.length || includes.some(match)) && !patterns.some(p=>p.startsWith('!')&&match(p.slice(1)));
}
function piPackage(directory:string){
  try{
    const pkg=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
    if(pkg.name!==name || !Array.isArray(pkg.pi?.extensions))return;
    const entries:string[]=pkg.pi.extensions.filter((entry:unknown)=>typeof entry==='string');
    const available=entries.filter(entry=>statSync(join(directory,entry),{throwIfNoEntry:false})?.isFile());
    return {directory,entries,available};
  }catch{return;}
}
function isCapsuleNpm(source:string){
  return source==='npm:'+name || source.startsWith('npm:'+name+'@');
}
function installedPackage(state:string,source:string){
  if(!isCapsuleNpm(source))return piPackage(resolve(state,source));
  const local=piPackage(join(state,'npm','node_modules',name));
  if(local)return local;
  // Pi also recognizes installations made before its per-user npm tree.
  const npm=executable('npm');
  if(!npm)return;
  const global=spawnSync(npm,['root','-g'],{encoding:'utf8',timeout:2000,maxBuffer:8192});
  const dir=global.stdout?.trim();
  if(global.status===0 && dir && isAbsolute(dir))return piPackage(join(dir,name));
}
function registrations(items:unknown[],state:string,owned:unknown[]=[]){
  return items.flatMap((item,index)=>{
    const source=piSource(item);
    if(typeof source!=='string')return [];
    const pkg=installedPackage(state,source);
    if(!pkg && !isCapsuleNpm(source) && !owned.includes(source))return [];
    const target=pkg??piPackage(packageRoot);
    const entries=target?.entries.map(entry=>({entry,enabled:extensionEnabled(item,target.directory,entry)}))??[];
    const disabled=entries.length>0 && entries.every(entry=>entry.enabled===false);
    const ready=entries.some(({entry,enabled})=>enabled && pkg?.available.includes(entry));
    return [{index,source,pkg,disabled,enabled:entries.some(entry=>entry.enabled),ready}];
  });
}
function registerPi(state:string,development:boolean):Registration{
  mkdirSync(state,{recursive:true,mode:0o700});
  const path=join(state,'settings.json'),lock=path+'.lock';
  // Pi's proper-lockfile uses a sibling directory with realpath:false.
  try{mkdirSync(lock);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return registration('locked','Pi settings are locked by another process. Wait a moment and rerun cap setup --pi, or run pi install npm:agent-capsule.');throw e;}
  try{
    const settings=object(JSON.parse(read(path) ?? '{}'),path),items=piPackages(settings);
    // The receipt also identifies a moved CLI whose old directory no
    // longer exists. Keep unrelated packages and all resource filters intact.
    const receipt=join(state,'.capsule-extension.json'),previous=read(receipt);
    const record=previous===undefined?{}:object(JSON.parse(previous),receipt);
    const ownedSources=[record.source,record.previousSource].filter(source=>typeof source==='string');
    const matches=registrations(items,state,ownedSources);
    if(matches.length>1)return registration('skipped','Multiple Capsule entries in Pi settings. Keep one set of package filters and retry.');
    const prior=matches[0];
    if(prior?.disabled)return disabledRegistration('Capsule extensions are disabled in Pi settings. Enable them there to use /cap.');
    if(prior && !prior.enabled)return registration('skipped','Cannot verify which Capsule extensions Pi settings enable. Check pi list.');
    const oldIndex=prior?.index??-1,oldSource=prior?.source;
    const version=prior?.pkg && pluginVersion(prior.pkg.directory);
    // npm replaces the extension before setup runs. Its on-disk version alone
    // cannot tell us what an already-open Pi process has loaded.
    if(prior?.ready && prior.pkg && realpathSync(prior.pkg.directory)===packageRoot){
      const changed=record.source===oldSource && record.version!==cliVersion;
      if(changed)writeAtomic(receipt,json({...record,version:cliVersion}));
      if(changed || process.env.CAPSULE_CLI_UPDATED==='1')
        return registration('already-installed','Run /reload or restart any open Pi sessions to load the updated extension.',true);
    }
    if(prior && !development){
      if(version && !needsUpgrade(version))return prior.ready?alreadyInstalled(version):
        registration('skipped','The installed Capsule extension is incomplete. Check pi list.');
      if(!version && (prior.pkg || !ownedSources.includes(oldSource)))
        return registration('skipped','Cannot verify the installed Capsule version. Check pi list.');
    }
    if(oldSource===packageRoot && prior?.ready)return registration('already-installed');
    // Rebind to this exact installation, never to a floating npm spec. An
    // existing allowlist must also admit the extension at its new path.
    const target=piPackage(packageRoot);
    if(!target?.available.some(entry=>extensionEnabled(items[oldIndex],packageRoot,entry)))
      return registration('skipped','The current Capsule extension is missing or disabled by Pi settings.');
    const next=[...items];
    if(oldIndex===-1)next.push(packageRoot);
    else if(typeof next[oldIndex]==='string')next[oldIndex]=packageRoot;
    else next[oldIndex]={...object(next[oldIndex],path),source:packageRoot};
    writeAtomic(receipt,json({source:packageRoot,previousSource:oldSource,version:cliVersion}));
    try{writeAtomic(path,json({...settings,packages:next}));}
    catch(error){
      if(previous===undefined)rmSync(receipt);else writeAtomic(receipt,previous);
      throw error;
    }
    return registration('installed',version && needsUpgrade(version)?updateMessage(version)+' Run /reload in Pi to load /cap.':undefined);
  }finally{rmdirSync(lock);}
}
export const piIntegration={
  setupHint:'Run /reload in Pi to load /cap.',
  kind:'plugin',option:'pi',healthField:'piExtension',defaultMode:'detected',
  install:registerPi,
  healthy(state:string){
    const items=piPackages(object(JSON.parse(read(join(state,'settings.json')) ?? '{}'),'Pi settings'));
    return registrations(items,state).some(({ready})=>ready);
  },
} as const satisfies PluginIntegration;
