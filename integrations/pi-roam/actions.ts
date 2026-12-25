import {execFile} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {home} from './home.ts';
import {keyPattern} from './history.ts';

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
  if(action==='load')return ['load',value,'--to','pi-roam'];
  throw new Error('Unknown Capsule action');
}

export async function runAction(instance:string,action:Action,value:string,signal?:AbortSignal){
  const invoke=async(args:string[])=>{
    const {stdout}=await execute(join(home,'bin','cap'),[...args,'--json'],{
      cwd:home,signal,timeout:120000,maxBuffer:4*1024*1024,
      env:{HOME:process.env.HOME,PATH:process.env.PATH,CAPSULE_HOME:home,CAPSULE_PI_ROAM_HOME:instance},
    });
    return JSON.parse(stdout);
  };
  const args=argumentsFor(action,value.trim());
  if(action==='export'||action==='load'){
    const root=action==='load'?projects:join(home,'exports');
    mkdirSync(root,{recursive:true,mode:0o700});
    if(!lstatSync(root).isDirectory())throw new Error('Expected a local Capsule directory');
  }
  if(action==='load'){
    // Resolve the ref once. Reopening the same image from the palette
    // must not allocate a second project or overwrite user edits.
    const {id}=await invoke(['inspect',args[1]]);
    if(typeof id!=='string'||!keyPattern.test(id))throw new Error('Invalid Capsule image ID');
    args[1]=id;
    const folder=createHash('sha256').update(JSON.stringify([instance,id])).digest('hex');
    const project=join(projects,folder);
    const info=lstatSync(project,{throwIfNoEntry:false});
    if(info && !info.isDirectory())throw new Error('Expected a physical Capsule project');
    if(info)args.push('--here','--dir',project);
    else args.push('--into',project);
  }
  const receipt=await invoke(args);
  if(action==='sessions')return receipt.sessions.map((s:{id:string;firstMessage?:string;skipped?:string})=>
    s.id+'  '+(s.skipped??s.firstMessage??'')).join('\n')||'No sessions';
  return JSON.stringify(receipt,null,2);
}
