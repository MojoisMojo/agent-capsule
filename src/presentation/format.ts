import {singleLine} from '../display-text.ts';
import {scrubText} from '../paths.ts';

export function displayText(value:string){
  try {
    return singleLine(scrubText(value).text)
      .replace(/(:\/\/)[^/\s@]*:[^/\s@]*@/g,'$1[REDACTED]@')
      .replace(/(\b(?:api[_-]?key|password|secret|token)\s*[:=]\s*)\S+/gi,'$1[REDACTED]');
  }catch{return '[REDACTED]';}
}

export function byteSize(bytes:number){
  const units=['B','KiB','MiB','GiB','TiB'];
  let i=0;
  while(i<units.length-1 && (bytes>=1024 || (i>0 && Number(bytes.toFixed(1))>=1024))){bytes/=1024;i++;}
  return (i?bytes.toFixed(1):String(bytes))+' '+units[i];
}
