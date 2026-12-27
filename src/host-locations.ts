import {spawnSync} from 'node:child_process';
import {accessSync, constants, readdirSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter, join} from 'node:path';
import {instances} from './harnesses/pi-roam/source.ts';
import {harnessCatalog,harnessHome} from './harnesses/catalog.ts';
import {read} from './integration-files.ts';
import type {Harness} from './types.ts';

export function hostVersion(path:string){
  const result = spawnSync(path, ['--version'], { encoding: 'utf8', timeout: 2500, maxBuffer: 32768 });
  return result.status === 0 ? (result.stdout + result.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?\b/)?.[0] : undefined;
}

export function isExecutable(path:string){
  try{accessSync(path,constants.X_OK);return statSync(path).isFile();}catch{return false;}
}
export function* executableLocations(name:string):IterableIterator<string> {
  for(const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)){
    for(const ext of process.platform==='win32'?['.exe','.cmd','.bat','']:['']){
      const file=join(dir,name+ext);
      if(isExecutable(file))yield file;
    }
  }
}
export function executable(name:string):string|undefined {
  return executableLocations(name).next().value;
}

// Only discount the single package written by --pi when our receipt matches.
function capsuleOnlyPiSettings(state:string){
  try{
    const receipt=read(join(state,'.capsule-extension.json'));
    if(!receipt)return false;
    const {source}=JSON.parse(receipt);
    const settings=JSON.parse(read(join(state,'settings.json'))??'{}');
    return typeof source==='string'&&Object.keys(settings).length===1&&
      Array.isArray(settings.packages)&&settings.packages.length===1&&settings.packages[0]===source;
  }catch{return false;}
}

// Explicit integration installs and offline DSH imports can precede the client.
function hasClientState(name:Harness,state:string){
  if(!statSync(state,{throwIfNoEntry:false})?.isDirectory())return false;
  if(name==='t3code')return !!statSync(join(state,'userdata','statev2.sqlite'),{throwIfNoEntry:false})?.isFile();
  if(name==='pi-roam')return !instances(state).next().done;
  if(name!=='codex'&&name!=='claude'&&name!=='dsh'&&name!=='pi')return true;
  try{
    return readdirSync(state,{withFileTypes:true}).some(entry=>{
      if(name==='pi'){
        if(entry.name==='.capsule-extension.json')return false;
        return entry.name!=='settings.json'||!capsuleOnlyPiSettings(state);
      }
      if(!entry.isDirectory())return true;
      if(name==='dsh')return entry.name!=='capsule-imports';
      if(entry.name==='skills')return readdirSync(join(state,entry.name)).some(skill=>
        skill!=='capsule'&&skill!=='cap-t3code'&&(name!=='codex'||skill!=='cap'));
      if(name==='claude'&&entry.name==='commands')
        return readdirSync(join(state,entry.name)).some(file=>file!=='cap.md');
      return true;
    });
  }catch{return false;}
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
  const stateDetected=hasClientState(name,state);
  const cliState='alternateStateDirs' in metadata && metadata.alternateStateDirs.some(dir=>statSync(join(home,dir),{throwIfNoEntry:false})?.isDirectory());
  return {state,stateDetected,app,binary,detected:!!(binary || app || stateDetected || cliState)};
}
