import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

export function alive(pid:number){
  try{process.kill(pid,0);return true;}catch(e){return (e as NodeJS.ErrnoException).code!=='ESRCH';}
}
export function dshDesktopRunning(home:string):boolean{
  const path=join(home,'profiles','desktop','lock');
  if(!lstatSync(path,{throwIfNoEntry:false})?.isFile())return false;
  let text:string;
  try{text=readFileSync(path,'utf8').trim();}catch(e){
    if((e as NodeJS.ErrnoException).code==='ENOENT')return false;
    throw e;
  }
  return !!text && /^\d+$/.test(text) && Number.isSafeInteger(+text) && +text>0 && alive(+text);
}
