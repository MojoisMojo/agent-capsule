import {accessSync, constants, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter, join} from 'node:path';
import {harnessCatalog,harnessHome} from './harnesses/catalog.ts';
import type {Harness} from './types.ts';

export function isExecutable(path:string){
  try{accessSync(path,constants.X_OK);return statSync(path).isFile();}catch{return false;}
}
export function executable(name:string):string|undefined {
  for(const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)){
    const file=join(dir,name);
    if(isExecutable(file))return file;
  }
}

export function hostLocation(name:Harness){
  const home=process.env.HOME || homedir();
  const state=harnessHome(name,process.env,home);
  const metadata=harnessCatalog[name];
  const app=process.platform==='darwin'
    ? metadata.appNames.flatMap(appName=>[join(home,'Applications',appName),join('/Applications',appName)])
        .find(path=>statSync(path,{throwIfNoEntry:false})?.isDirectory())
    : undefined;
  const binary=metadata.binaryNames.map(executable).find(Boolean);
  const stateDetected=statSync(state,{throwIfNoEntry:false})?.isDirectory() ?? false;
  const cliState='alternateStateDirs' in metadata && metadata.alternateStateDirs.some(dir=>statSync(join(home,dir),{throwIfNoEntry:false})?.isDirectory());
  return {state,stateDetected,app,binary,detected:!!(binary || app || stateDetected || cliState)};
}
