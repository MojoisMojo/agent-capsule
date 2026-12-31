import {existsSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {unbundle} from './bundle.ts';
import {pullHub} from './transport/static-hub.ts';
import type {Store} from './store.ts';

function storedRef(store:Store,value:string){
  return value && value!=='.' && value!=='..' && !/[/\\\x00-\x1f]/.test(value) ? store.readRef(value) : null;
}

export function hasStoredRef(store:Store,value:string){
  return storedRef(store,value)!==null;
}

export interface LoadSourceOptions {
  cwd:string; destination?:string; ref?:string; expected?:string|null; from?:string;
}

// A local image name (including a number or a .capsule suffix) takes priority
// over a file of the same name. A load never selects a conversation by index.
export async function loadSource(store:Store,selector:string,options:LoadSourceOptions){
  const url=/^https?:\/\//.test(selector);
  const {cwd,destination,ref,expected}=options;
  const file=selector.startsWith('~/')?join(process.env.HOME||homedir(),selector.slice(2)):resolve(cwd,selector);
  if(!url){
    const named=storedRef(store,selector);
    if(named!==null)return {root:named};
    if(/^[a-f0-9]{64}$/.test(selector) && existsSync(store.objectPath(selector)))return {root:selector};
    if(!/\.(?:capsule|agb)$/i.test(selector) && !(existsSync(file)&&statSync(file).isFile()))return {root:store.resolve(selector)};
  }else if(options.from)throw new Error('The archive URL already specifies the origin');
  if(destination && existsSync(destination))throw new Error('Destination already exists');
  const received=await (url?pullHub(store,selector,ref,expected):unbundle(store,file,{ref,expected}));
  return {root:received.image,received};
}
