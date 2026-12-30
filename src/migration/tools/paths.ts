import {realpathSync,statSync} from 'node:fs';
import {harnessDialects} from '../../harnesses/tool-catalog.ts';
import {win32,relative,resolve,sep} from 'node:path';
import {archiveFilePath,pathSyntax,rebasePath,withinArchive} from '../../migration-paths.ts';
import {fileURLToPath} from 'node:url';
import {inside} from '../../paths.ts';
import type {Harness,RecordValue} from '../../types.ts';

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
    const root=bindings.sourceCwd??cwd, paths=pathSyntax(root);
    const mappings=bindings.pathMappings??[];
    const homeRelative=path==='~'||path.startsWith('~/')||(paths===win32&&path.startsWith('~\\'));
    if(homeRelative){
      if(!bindings.sourceHome)return{args,audit,unavailable:'Source home binding was not captured; historical home-relative tool path is not executable in the target.'};
      path=paths.resolve(bindings.sourceHome,path==='~'?'.':path.slice(2));
      if(!mappings.some(([from])=>withinArchive(from,path)))return{args,audit,unavailable:'Source home-relative tool path is outside the captured workspace/resources; target HOME was not substituted.'};
    }
    if(source==='pi'&&path.startsWith('file://'))path=archiveFilePath(path);
    // A structured view can already contain receiver paths. Don't interpret
    // those a second time using the sender's drive or path separators.
    const received=mappings.some(([,to])=>withinArchive(to,path));
    if(!received && paths===win32 && /^[A-Za-z]:(?![/\\])/.test(path))
      return{args,audit,unavailable:'Historical drive-relative tool path has no captured drive working directory.'};
    const absolute=received?path:paths.resolve(root,path);
    const mapped=received?absolute:rebasePath(absolute,mappings);
    if(!mapped&&bindings.sourceHome&&withinArchive(bindings.sourceHome,absolute))
      return{args,audit,unavailable:'Historical tool path is inside the source home but outside captured workspace/resources; no target home path was substituted.'};
    if(!mapped&&paths!==pathSyntax(cwd))
      return{args,audit,unavailable:'Historical tool path has no binding on the receiving platform.'};
    const destination=mapped??absolute;
    if(destination!==original){
      if(result===args)result={...args};
      result[key]=destination;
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
  const syntax=stored?pathSyntax(root):{resolve};
  const captured=stored&&syntax===win32?new Map([...stored].map(path=>[path.toLowerCase(),path])):undefined;
  function add(value:string,dir=workspace){
    if(!value || value.includes('\0'))return;
    try{
      const raw=value.replace(/^@/,'');
      const path=raw.startsWith('file://')?(stored?archiveFilePath(raw):fileURLToPath(raw)):raw;
      const absolute=syntax.resolve(dir,path);
      if(stored){
        const base=alias&&withinArchive(alias,absolute)?alias:root;
        if(!withinArchive(base,absolute))return;
        const source=pathSyntax(base);
        const local=source.relative(base,absolute).split(source.sep).join('/');
        const key=captured?.get(local.toLowerCase())??local;
        if(stored.has(key))paths.add(key);
        return;
      }
      if(![workspace,root,alias].some(base=>base && inside(base,absolute)))return;
      const actual=realpathSync(absolute);
      if(!inside(root,actual)||!statSync(actual).isFile())return;
      const local=relative(root,actual);
      if(local.split(sep).some(part=>part.toLowerCase()==='.git'))return;
      paths.add(local.split(sep).join('/'));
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
      const dir=syntax.resolve(workspace,String(args.workdir??args.cwd??'.'));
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
