import {mkdirSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {isAbsolute,join,resolve} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {json,object,read,writeAtomic} from '../integration-files.ts';
import {parseEndpoint} from '../ssh.ts';

function validateName(name:string){
  if(!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name))throw new Error('Invalid remote name');
}

function explicit(target:string){
  if(!target || /[\x00-\x1f\x7f]/.test(target))throw new Error('Invalid transfer target');
  if(isAbsolute(target)||/^\.\.?(?:\/|$)/.test(target))return resolve(target);
  if(target.startsWith('ssh://')){
    parseEndpoint(target);
    return target;
  }
  if(/^https?:\/\//.test(target)){
    const url=new URL(target);
    if(url.username||url.password||url.search||url.hash)throw new Error('Use a registry URL without credentials, query or fragment');
    return target;
  }
  if(target.includes('://'))throw new Error('Expected SSH, HTTP(S) or an explicit local path');
}

function endpoint(target:string){
  const value=explicit(target);
  if(value)return value;
  if(/^[\w.-]+@[\w.-]+$/.test(target))return explicit('ssh://'+target)!;
  throw new Error('Use ssh://host, a registry URL or an explicit path such as ./shared');
}

function configPath(){return join(capsuleHome(),'config.json');}

function config(){
  const text=read(configPath());
  const data=object(text===undefined?{}:JSON.parse(text),'Capsule config');
  const remotes=new Map<string,string>();
  for(const [name,target] of Object.entries(object(data.remotes??{},'remotes'))){
    validateName(name);
    if(typeof target!=='string')throw new Error('Invalid remote endpoint');
    remotes.set(name,endpoint(target));
  }
  return {data,remotes};
}

export function listRemotes(){
  return [...config().remotes].sort(([a],[b])=>a.localeCompare(b)).map(([name,target])=>({name,target}));
}

export function updateRemote(name:string,target?:string){
  validateName(name);
  mkdirSync(capsuleHome(),{recursive:true,mode:0o700});
  const file=configPath(),lock=file+'.lock';
  writeFileSync(lock,'',{flag:'wx',mode:0o600});
  try{
    const {data,remotes}=config();
    if(target===undefined){
      if(!remotes.delete(name))throw new Error('Unknown remote: '+name);
    }else{
      if(remotes.has(name))throw new Error('Remote already exists: '+name);
      remotes.set(name,endpoint(target));
    }
    writeAtomic(file,json({...data,remotes:Object.fromEntries(remotes)}));
    return {name,target:remotes.get(name),removed:target===undefined};
  }finally{unlinkSync(lock);}
}

// Require a literal Host entry. A global "Host *" supplies defaults for
// every connection and must not turn a typo into a new destination.
function knownHost(name:string){
  if(!/^[\w.-]+$/.test(name))return false;
  let text:string;
  try{text=readFileSync(join(process.env.HOME||homedir(),'.ssh','config'),'utf8');}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return false;throw error;}
  return text.split(/\r?\n/).some(line=>{
    const hosts=line.split('#')[0].match(/^\s*Host(?:\s*=\s*|\s+)(.+)$/i)?.[1];
    return hosts?.split(/\s+/).some(token=>token.replace(/^"|"$/g,'').toLowerCase()===name.toLowerCase());
  });
}

export function resolveTarget(target:string):string{
  const direct=explicit(target);
  if(direct)return direct;
  const remote=config().remotes.get(target);
  if(remote)return remote;
  if(knownHost(target)||/^[\w.-]+@[\w.-]+$/.test(target))return endpoint('ssh://'+target);
  throw new Error('Unknown target. Check the remote or SSH Host, use ./'+target+' for a local path, or run cap remote add.');
}
