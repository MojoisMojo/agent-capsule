import {lstatSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import semver from 'semver';
import {version} from '../package.json' with {type:'json'};
import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const name='agent-capsule';
export const packageRoot=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
export const cliVersion=version;

// Inspect the package the host will actually load, never a requested range in
// settings, and never import code from an installed plugin to learn its version.
export function pluginVersion(directory:string){
  try{
    if(realpathSync(directory)===packageRoot)return cliVersion;
    const pkg=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
    if(pkg.name===name)return semver.valid(pkg.version)??undefined;
  }catch{/* Missing or unreadable package. */}
}
export function needsUpgrade(installed:string){
  return semver.lt(installed,cliVersion);
}
export function updateMessage(previous:string){
  return 'Updated '+name+' from '+previous+' to '+cliVersion+'.';
}
type Status='installed'|'already-installed'|'skipped'|'locked';
export type Registration={status:Status;restartRequired:boolean;reason?:string;disabled?:true};
export function registration(status:Status,reason?:string,restartRequired=status==='installed'):Registration{
  return {status,restartRequired,...(reason?{reason}:{})};
}
export function disabledRegistration(reason:string):Registration{
  return {status:'skipped',disabled:true,restartRequired:false,reason};
}
export function alreadyInstalled(version:string){
  return registration('already-installed',semver.gt(version,cliVersion)?'Installed plugin '+version+' is newer than the CLI.':undefined);
}
export function read(path:string):string|undefined{
  const info=lstatSync(path,{throwIfNoEntry:false});
  if(!info)return;
  if(!info.isFile())throw new Error('Expected a regular file: '+path);
  return readFileSync(path,'utf8');
}
export function writeAtomic(path:string,text:string){
  const temp=join(dirname(path),'.capsule-'+randomUUID());
  try{
    writeFileSync(temp,text,{flag:'wx',mode:lstatSync(path,{throwIfNoEntry:false})?.mode ?? 0o600});
    renameSync(temp,path);
  }finally{rmSync(temp,{force:true});}
}
export function json(value:unknown){return JSON.stringify(value,null,2)+'\n';}

export function object(value:unknown,label:string):Record<string,any>{
  if(!value || typeof value!=='object' || Array.isArray(value))throw new Error('Expected an object in '+label);
  return value as Record<string,any>;
}
