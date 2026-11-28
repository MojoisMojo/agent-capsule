import {accessSync, constants, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter, join, resolve} from 'node:path';
import type {Harness} from './types.ts';

export function executable(name:string):string|undefined {
  for(const dir of (process.env.PATH ?? '').split(delimiter).filter(Boolean)){
    const file=join(dir,name);
    try{accessSync(file,constants.X_OK);if(statSync(file).isFile())return file;}catch{/* Try the next entry. */}
  }
}

export function hostLocation(name:Harness){
  const home=process.env.HOME || homedir();
  const state=resolve({
    codex:process.env.CODEX_HOME || join(home,'.codex'),
    claude:process.env.CLAUDE_CONFIG_DIR || join(home,'.claude'),
    dsh:process.env.DSH_HOME || join(home,'.dsh'),
    pi:process.env.PI_CODING_AGENT_DIR || join(home,'.pi','agent'),
  }[name]);
  const appName=name==='dsh'?'DeepSeek Harness.app':name==='codex'?'Codex.app':undefined;
  const app=process.platform==='darwin' && appName
    ? [join(home,'Applications',appName),join('/Applications',appName)].find(path=>statSync(path,{throwIfNoEntry:false})?.isDirectory())
    : undefined;
  const binary=executable(name);
  const stateDetected=statSync(state,{throwIfNoEntry:false})?.isDirectory() ?? false;
  return {state,stateDetected,app,binary,detected:!!(binary || app || stateDetected)};
}
