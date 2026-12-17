import {mkdirSync,readFileSync,rmdirSync,rmSync,statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {isAbsolute,join,resolve} from 'node:path';
import {executable} from '../../host-locations.ts';
import {json,name,object,packageRoot,read,registration,writeAtomic,type Registration} from '../../integration-files.ts';
import type {PluginIntegration} from '../integration-types.ts';

function piPackages(settings:Record<string,any>):unknown[]{
  const items=settings.packages ?? [];
  if(!Array.isArray(items))throw new Error('Pi settings packages must be an array');
  return items;
}
function piSource(item:unknown){
  return typeof item==='string'?item:(item as {source?:unknown}|null)?.source;
}
function extensionsDisabled(item:unknown){
  const filter=item as {extensions?:unknown;autoload?:boolean}|null;
  return Array.isArray(filter?.extensions)?filter.extensions.length===0:filter?.autoload===false;
}
function isPiExtension(directory:string){
  try{
    const pkg=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
    return pkg.name===name && Array.isArray(pkg.pi?.extensions) && pkg.pi.extensions.some((entry:unknown)=>
      typeof entry==='string' && statSync(join(directory,entry),{throwIfNoEntry:false})?.isFile());
  }catch{return false;}
}
function isCapsuleNpm(source:unknown){
  return typeof source==='string' && (source==='npm:'+name || source.startsWith('npm:'+name+'@'));
}
function hasPiPackage(items:unknown[],state:string){
  return items.some(item=>{
    if(extensionsDisabled(item))return false;
    const source=piSource(item);
    if(typeof source!=='string')return false;
    if(isCapsuleNpm(source)){
      if(isPiExtension(join(state,'npm','node_modules',name)))return true;
      // Pi also recognizes installations made before its per-user npm tree.
      const npm=executable('npm');
      if(!npm)return false;
      const global=spawnSync(npm,['root','-g'],{encoding:'utf8',timeout:2000,maxBuffer:8192});
      const dir=global.stdout?.trim();
      return global.status===0 && !!dir && isAbsolute(dir) && isPiExtension(join(dir,name));
    }
    return isPiExtension(isAbsolute(source)?source:resolve(state,source));
  });
}
function registerPi(state:string,development:boolean):Registration{
  mkdirSync(state,{recursive:true,mode:0o700});
  const path=join(state,'settings.json'),lock=path+'.lock';
  // Pi's proper-lockfile uses a sibling directory with realpath:false.
  try{mkdirSync(lock);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return registration('locked','Pi settings are locked by another process. Wait a moment and rerun cap setup --pi, or run pi install npm:agent-capsule.');throw e;}
  try{
    const settings=object(JSON.parse(read(path) ?? '{}'),path),items=piPackages(settings);
    // Only entries installed by this command may be rebound when an npm prefix
    // moves. A separate receipt avoids interpreting another extension's path
    // or rewriting a user's package filters. The settings file commits last.
    const receipt=join(state,'.capsule-extension.json'),previous=read(receipt);
    const record=previous===undefined?{}:object(JSON.parse(previous),receipt);
    const ownedSources=[record.source,record.previousSource].filter(source=>typeof source==='string');
    const disabled=items.some(item=>{
      if(!extensionsDisabled(item))return false;
      const source=piSource(item);
      return typeof source==='string'&&(ownedSources.includes(source)||isCapsuleNpm(source)||isPiExtension(resolve(state,source)));
    });
    if(disabled)return registration('skipped','Capsule extensions are disabled in Pi settings. Enable them there to use /cap.');
    const matches=items.map((item,index)=>{
      const source=piSource(item);
      const local=development && typeof source==='string' && !source.startsWith('npm:') && isPiExtension(resolve(state,source));
      if(typeof source!=='string')return -1;
      return ownedSources.includes(source) || development && (isCapsuleNpm(source) || local) ? index : -1;
    }).filter(i=>i!==-1);
    if(development && matches.length>1)throw new Error('Multiple Capsule entries in Pi settings. Keep one set of package filters and retry.');
    const oldIndex=matches[0] ?? -1;
    const oldSource=oldIndex>=0?piSource(items[oldIndex]):undefined;
    if((oldIndex===-1 && hasPiPackage(items,state)) || (oldIndex>=0 && oldSource===packageRoot))return registration('already-installed');
    if(oldIndex===-1 && items.some(item=>isCapsuleNpm(piSource(item))))
      return registration('skipped','An existing Pi npm registration has no verified local extension. Check its requested version with pi list.');
    const next=[...items];
    if(oldIndex===-1)next.push(packageRoot);
    else if(typeof next[oldIndex]==='string')next[oldIndex]=packageRoot;
    else next[oldIndex]={...object(next[oldIndex],path),source:packageRoot};
    writeAtomic(receipt,json({source:packageRoot,previousSource:oldSource}));
    try{writeAtomic(path,json({...settings,packages:next}));}
    catch(error){
      if(previous===undefined)rmSync(receipt);else writeAtomic(receipt,previous);
      throw error;
    }
    return registration('installed');
  }finally{rmdirSync(lock);}
}
export const piIntegration={
  setupHint:'Run /reload in Pi to load /cap.',
  kind:'plugin',option:'pi',healthField:'piExtension',defaultMode:'detected',
  install:registerPi,
  healthy(state:string){return hasPiPackage(piPackages(object(JSON.parse(read(join(state,'settings.json')) ?? '{}'),'Pi settings')),state);},
} as const satisfies PluginIntegration;
