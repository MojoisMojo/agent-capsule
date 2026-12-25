import {lstatSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {dirname,isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {assertStamp,rowsFromFile,SessionChangedError,stamp,type SourceStamp} from '../../session-io.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';
import {harnessHome,harnessCatalog} from '../catalog.ts';
import type {HarnessAdapter} from '../types.ts';
import type {NativeBinding,Thread} from './database.ts';

export interface NativeBridge {
  harness:NativeBinding['harness'];
  id:string;
  session:string;
  source:SourceStamp;
  settings?:SourceStamp;
}

const settingsFile=(database:string)=>join(dirname(database),'settings.json');
function settingsStamp(database:string){
  const path=settingsFile(database);
  const info=lstatSync(path,{throwIfNoEntry:false});
  if(!info)return;
  if(!info.isFile()||info.size>4*1024*1024)throw new Error('Invalid T3 settings');
  return stamp(path);
}

// Resolve only the selected instance's profile. Never pass the settings,
// environment or credentials into an Image, a child process or a receipt.
function profile(database:string,binding:NativeBinding,env:NodeJS.ProcessEnv,userHome:string,settings?:SourceStamp){
  const {instance,harness,driver}=binding;
  const variable=harnessCatalog[harness].homeVariable;
  const config=settings?JSON.parse(readFileSync(settingsFile(database),'utf8')):{};
  const instances=config.providerInstances??{};
  const selected=Object.hasOwn(instances,instance)?instances[instance]:undefined;
  if(!selected&&instance!==driver)return;
  if(selected&&selected.driver!==driver)return;
  const values=(selected?.environment??[]).filter((entry:{name:string})=>entry.name===variable);
  if(values.length>1||values[0]?.sensitive||values[0]?.secret||values[0]?.valueRedacted)return;
  const home=selected?.config?.homePath||values[0]?.value;
  if(home!==undefined&&(typeof home!=='string'||!isAbsolute(home)&&!home.startsWith('~/')))return;
  if(selected?.config?.shadowHomePath)return;
  return harnessHome(harness,home?{[variable]:home}:env,userHome);
}

export function checkBridge(database:string,thread:Thread,bridge:NativeBridge){
  if(bridge.harness!==thread.native?.harness||bridge.id!==thread.native.id||
    JSON.stringify(settingsStamp(database))!==JSON.stringify(bridge.settings))throw new SessionChangedError();
  assertStamp(bridge.session,bridge.source);
}

function covers(thread:Thread,session:string,adapter:HarnessAdapter){
  const directory=mkdtempSync(join(tmpdir(),'capsule-t3-bridge-'));
  try{
    const spool=adapter.parse({session,original:session,directory});
    if(spool.sourceDependencies?.length||spool.messagePositionsPath)return false;
    let next=0;
    for(const row of adapter.visibleMessages(rowsFromFile(spool.messagesPath))){
      if(row.role!=='assistant'&&row.role!=='user')continue;
      const text=typeof row.content==='string'?row.content:Array.isArray(row.content)?
        row.content.flatMap(block=>block&&typeof block==='object'&&!Array.isArray(block)&&
          block.type==='text'&&typeof block.text==='string'?[block.text]:[]).join('\n'):'';
      if(!text.trim())continue;
      const expected=thread.messages[next++];
      if(expected?.role!==row.role||expected.text!==text)return false;
    }
    return next===thread.messages.length;
  }finally{rmSync(directory,{recursive:true,force:true});}
}

// Index the relevant native profile at most once per discovery pass.
export function nativeLookup(env:NodeJS.ProcessEnv,userHome:string){
  const profiles=new Map<string,Map<string,string|null>>();
  return async(database:string,thread:Thread):Promise<NativeBridge|undefined>=>{
    const binding=thread.native;
    if(!binding||thread.messages.some(m=>m.attachments.length))return;
    try{
      const settings=settingsStamp(database);
      const home=profile(database,binding,env,userHome,settings);
      if(!home)return;
      const {getHarnessAdapter}=await import('../registry.ts');
      const adapter=getHarnessAdapter(binding.harness);
      const key=JSON.stringify([binding.harness,home]);
      let files=profiles.get(key);
      if(!files){
        files=new Map();
        for(const file of adapter.files(home,false)){
          if(typeof file!=='string')continue;
          const id=adapter.caller!.fileId(file);
          if(id)files.set(id,files.has(id)?null:file);
        }
        profiles.set(key,files);
      }
      const session=files.get(binding.id),cwd=canonicalDirectory(thread.cwd);
      if(!session||!cwd)return;
      const source=stamp(session);
      const row=await adapter.discover(session,cwd,new Set([cwd]),false);
      if(!row||row.skipped||row.kind||row.hasCompactionContext||row.id!==binding.id||
        canonicalDirectory(row.nativeCwd)!==cwd||!covers(thread,session,adapter))return;
      const bridge={harness:binding.harness,id:binding.id,session,source,settings};
      checkBridge(database,thread,bridge);
      return bridge;
    }catch{
      // Ambiguous, missing, unsupported or changing native data is never
      // substituted for logical history. The read-only projection still works.
      return;
    }
  };
}
