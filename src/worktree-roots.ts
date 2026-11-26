import {spawnSync} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';

export function canonicalDirectory(path:unknown):string|undefined {
  if(typeof path!=='string'||!isAbsolute(path))return;
  try{return realpathSync(path);}catch{return;}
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
  if(result.status!==0)throw new Error('Cannot enumerate Git worktrees: '+(result.error?.message??result.stderr.trim()));
  const common=delimiter==='\n'?commonDirectory(workspace):undefined;
  for(const field of result.stdout.split(delimiter)){
    if(!field.startsWith('worktree '))continue;
    const path=canonicalDirectory(field.slice(9));if(path && (delimiter==='\0'||common && commonDirectory(path)===common))roots.add(path);
  }
  return roots;
}
