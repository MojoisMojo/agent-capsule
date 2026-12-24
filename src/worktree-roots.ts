import {spawnSync} from 'node:child_process';
import {existsSync,lstatSync,realpathSync,statSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';

export function canonicalDirectory(path:unknown):string|undefined {
  if(typeof path!=='string'||!isAbsolute(path))return;
  try{return realpathSync(path);}catch{return;}
}

// An old absolute cwd is still a session lookup key after deletion. Never
// turn an inaccessible directory, dangling link or file into a missing project.
export function sessionDirectory(path:unknown):string|undefined {
  if(typeof path!=='string'||!isAbsolute(path))return;
  try{
    const real=realpathSync(path);
    if(statSync(real).isDirectory())return real;
  }catch(error){
    if((error as NodeJS.ErrnoException).code==='ENOENT' && workspaceMissing(path))return resolve(path);
  }
}

export function sameSessionDirectory(path:string,workspace:string){
  const native=sessionDirectory(path);
  return !!native && native===sessionDirectory(workspace);
}

export function workspaceMissing(path:string){
  return !lstatSync(path,{throwIfNoEntry:false});
}

// NUL-delimited porcelain preserves whitespace and quoted characters in checkout names.
export function worktreeRoots(workspace:string):Set<string> {
  const roots=new Set([workspace]);
  if(!existsSync(join(workspace,'.git')))return roots;
  const commonDirectory=(path:string)=>{
    const git=spawnSync('git',['-C',path,'rev-parse','--git-common-dir'],{encoding:'utf8'});
    return git.status===0?canonicalDirectory(resolve(path,git.stdout.trimEnd())):undefined;
  };
  const list=(args:string[])=>spawnSync('git',['-C',workspace,'worktree','list','--porcelain',...args],{encoding:'utf8'});
  let result=list(['-z']),delimiter='\0';
  if(result.status===129){
    // Older Apple Git only supports newline-delimited porcelain.
    result=list([]);delimiter='\n';
  }
  if (result.status !== 0) return roots;
  const common=delimiter==='\n'?commonDirectory(workspace):undefined;
  for(const field of result.stdout.split(delimiter)){
    if(!field.startsWith('worktree '))continue;
    const path=canonicalDirectory(field.slice(9));if(path && (delimiter==='\0'||common && commonDirectory(path)===common))roots.add(path);
  }
  return roots;
}
