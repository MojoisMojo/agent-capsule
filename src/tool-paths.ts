import {isAbsolute,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inside,relocateText} from './paths.ts';
import type {Harness,RecordValue} from './types.ts';

export interface ToolPathBindings {
  sourceCwd?:string;
  sourceHome?:string;
  pathMappings?:[string,string][];
}

/** Pinned source input syntax, resolved against captured bindings, never target HOME. */
export function relocateBuiltinPaths(source:Harness,name:string,args:RecordValue,cwd:string,bindings:ToolPathBindings):
  {args:RecordValue;audit:string[];unavailable?:string} {
  const fields = source==='codex' ? (name==='view_image'?['path']:['exec_command','shell_command','shell'].includes(name)?['workdir']:[]) : source==='claude' ? (['Read','Edit','MultiEdit','Write'].includes(name)?['file_path']:['LS','Glob','Grep'].includes(name)?['path']:[]) : source==='pi'
    ? (['read','write','edit','grep','find','ls'].includes(name)?['path']:[])
    : (['read','read_image','write','edit','str_replace_editor'].includes(name)?['file_path',...(name==='str_replace_editor'?['path']:[])]:
      ['grep','glob'].includes(name)?['path']:name==='bash'||name==='pwsh'?['workdir']:name==='working_directory'?['cd']:[]);
  let result=args;
  const audit:string[]=[];
  for(const key of fields){
    const original=args[key];
    if(typeof original!=='string')continue;
    let path=original;
    if(source==='pi'){
      path=path.replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g,' ');
      if(path.startsWith('@'))path=path.slice(1);
    }
    const homeRelative=path==='~'||path.startsWith('~/');
    if(homeRelative){
      if(!bindings.sourceHome)return{args,audit,unavailable:'Source home binding was not captured; historical home-relative tool path is not executable in the target.'};
      path=resolve(bindings.sourceHome,path==='~'?'.':path.slice(2));
      if(!bindings.pathMappings?.some(([root])=>inside(root,path)))return{args,audit,unavailable:'Source home-relative tool path is outside the captured workspace/resources; target HOME was not substituted.'};
    }
    if(source==='pi'&&path.startsWith('file://'))path=fileURLToPath(path);
    const absolute=isAbsolute(path)?resolve(path):resolve(bindings.sourceCwd??cwd,path);
    if(bindings.sourceHome&&inside(bindings.sourceHome,absolute)
      &&!bindings.pathMappings?.some(([from,to])=>inside(from,absolute)||inside(to,absolute))){
      return{args,audit,unavailable:'Historical tool path is inside the source home but outside captured workspace/resources; no target home path was substituted.'};
    }
    const mapped=relocateText(absolute,bindings.pathMappings??[]);
    if(mapped!==original){
      if(result===args)result={...args};
      result[key]=mapped;
      audit.push(`Resolved ${source}.${name} ${key} using captured workspace/home bindings.`);
    }
  }
  return{args:result,audit};
}
