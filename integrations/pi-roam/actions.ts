import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {home} from './home.ts';

const execute=promisify(execFile);
const projects=join(homedir(),'Capsule Projects');
export type Action='sessions'|'save'|'export'|'inspect'|'load';

// An admitted owner can pick an ID or a local ref. No free-form CLI flags,
// shell, receiver path, external registry or working directory from the page.
export function argumentsFor(action:Action,value:string){
  if(action==='sessions')return ['sessions','pi-roam'];
  if(action==='save'){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*@[a-zA-Z0-9._%~-]+:[1-9]\d*$/.test(value))
      throw new Error('Choose the full ID from Capsule Sessions');
    return ['save',value,'--harness','pi-roam','-c','text'];
  }
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value))throw new Error('Expected a local Capsule name or image ID');
  if(action==='inspect')return ['inspect',value];
  if(action==='export')return ['export',value,'-o',join(home,'exports',value+'-'+randomUUID()+'.capsule')];
  if(action==='load')return ['load',value,'--to','pi-roam','--into',join(projects,randomUUID())];
  throw new Error('Unknown Capsule action');
}

export async function runAction(instance:string,action:Action,value:string,signal?:AbortSignal){
  const args=argumentsFor(action,value.trim());
  if(action==='export'||action==='load')
    mkdirSync(action==='load'?projects:join(home,'exports'),{recursive:true,mode:0o700});
  const {stdout}=await execute(join(home,'bin','cap'),[...args,'--json'],{
    cwd:home,signal,timeout:120000,maxBuffer:4*1024*1024,
    env:{HOME:process.env.HOME,PATH:process.env.PATH,CAPSULE_HOME:home,CAPSULE_PI_ROAM_HOME:instance},
  });
  const receipt=JSON.parse(stdout);
  if(action==='sessions')return receipt.sessions.map((s:{id:string;firstMessage?:string;skipped?:string})=>
    s.id+'  '+(s.skipped??s.firstMessage??'')).join('\n')||'No sessions';
  return JSON.stringify(receipt,null,2);
}
