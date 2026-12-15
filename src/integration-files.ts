import {lstatSync,readFileSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

export const name='agent-capsule';
export const packageRoot=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
type Status='installed'|'already-installed'|'skipped'|'locked';
export type Registration={status:Status;restartRequired:boolean;reason?:string};
export function registration(status:Status,reason?:string,restartRequired=status==='installed'):Registration{
  return {status,restartRequired,...(reason?{reason}:{})};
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
