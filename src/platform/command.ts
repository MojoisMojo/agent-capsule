import {win32} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import spawn from 'cross-spawn';
import type {SpawnSyncOptions,SpawnSyncOptionsWithStringEncoding} from 'node:child_process';

// Only for fixed host commands without workspace-relative arguments. Run
// batch shims in their own directory so CMD never parses the directory name.
export function hostCommand(file:string){
  if(process.platform==='win32' && /\.(cmd|bat)$/i.test(file) && win32.isAbsolute(file))
    return {command:win32.basename(file),cwd:win32.dirname(file)};
  return {command:file};
}
export function probeCommandSync(file:string,args:string[],options:SpawnSyncOptionsWithStringEncoding){
  if(process.platform!=='win32')return spawnSync(file,args,options);
  const {command,cwd}=hostCommand(file);
  return spawn.sync(command,args,{...options,cwd:cwd??options.cwd});
}
export function execCommandSync(command:string,args:string[],options:SpawnSyncOptions){
  if(process.platform!=='win32')return execFileSync(command,args,options);
  const result=spawn.sync(command,args,options);
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error('Command failed: '+command+' ('+(result.signal??result.status)+')');
  return result.stdout;
}
