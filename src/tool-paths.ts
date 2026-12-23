import {realpathSync,statSync} from 'node:fs';
import {harnessDialects} from './harnesses/tool-catalog.ts';
import {isAbsolute,relative,resolve} from 'node:path';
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
  const fields=harnessDialects[source].pathFields(name);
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

// Read only arguments of actual tool calls. A path mentioned in user text,
// tool output or a patch body is not authorization to collect that file.
export function usedWorkspacePaths(workspace:string,messages:Iterable<RecordValue>,alias?:string,stored?:ReadonlySet<string>){
  const root=stored?workspace:realpathSync(workspace);
  const paths=new Set<string>();
  function add(value:string,dir=workspace){
    if(!value || value.includes('\0'))return;
    try{
      const path=value.startsWith('file://')?fileURLToPath(value):value.replace(/^@/,'');
      const absolute=resolve(dir,path);
      if(![workspace,root,alias].some(base=>base && inside(base,absolute)))return;
      if(stored){
        const base=alias&&inside(alias,absolute)?alias:root;
        const path=relative(base,absolute);
        if(stored.has(path))paths.add(path);
        return;
      }
      const actual=realpathSync(absolute);
      if(!inside(root,actual)||!statSync(actual).isFile())return;
      const local=relative(root,actual);
      if(local.split('/').some(part=>part.toLowerCase()==='.git'))return;
      paths.add(local);
    }catch{/* A referenced file may have been removed or may be inaccessible. */}
  }
  for(const message of messages){
    if(message.role!=='assistant'||!Array.isArray(message.content))continue;
    for(const call of message.content){
      if(!call||typeof call!=='object'||Array.isArray(call)||call.type!=='toolCall')continue;
      let args=call.arguments;
      if(typeof args==='string'){
        try{args=JSON.parse(args);}catch{args={input:args};}
      }
      if(!args||typeof args!=='object'||Array.isArray(args))continue;
      const dir=resolve(workspace,String(args.workdir??args.cwd??'.'));
      for(const [key,value] of Object.entries(args)){
        if(/^(?:file_?paths?|paths?|files?|filename|target_?file|source|destination)$/i.test(key)){
          for(const item of Array.isArray(value)?value:[value])if(typeof item==='string')add(item,dir);
        }
        if(typeof value!=='string')continue;
        if(/^(patch|input|patchText|patch_text|cmd|command)$/.test(key)){
          for(const line of value.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm))add(line[1].trim(),dir);
        }
        if((key==='cmd'||key==='command') && !value.includes('*** Begin Patch')){
          for(const token of value.matchAll(/"([^"]+)"|'([^']+)'|([^\s|;<>;&"']+)/g)){
            const word=token[1]??token[2]??token[3];
            if(!word.startsWith('-') && token.index!==0)add(word,dir);
          }
        }
      }
    }
  }
  return [...paths].sort();
}
