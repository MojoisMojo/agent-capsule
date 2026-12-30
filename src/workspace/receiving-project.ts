import {accessSync,constants,lstatSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {harnessHomes,registeredHarnesses} from '../harnesses/catalog.ts';
import {worktreeRoots} from '../worktree-roots.ts';
import {inside} from '../paths.ts';

export function physicalPath(path:string):string {
  try{return realpathSync(path);}catch{
    const absolute=resolve(path),parent=dirname(absolute);
    return parent===absolute?absolute:join(physicalPath(parent),basename(absolute));
  }
}

/** Inspect a receiving project without creating directories or client state. */
export function receivingProject(path:string,store:string):{project:string;existing:boolean} {
  const requested=resolve(path),existing=!!lstatSync(requested,{throwIfNoEntry:false});
  let project:string;
  if(existing){
    try{
      if(!statSync(requested).isDirectory())throw new Error('Receiving destination must be a project directory');
      project=realpathSync(requested);
    }catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')throw new Error('Receiving project points to a missing directory. Choose an existing project or an unused path.');
      throw error;
    }
  }else{
    try{project=join(realpathSync(dirname(requested)),basename(requested));}
    catch(error){
      if((error as NodeJS.ErrnoException).code==='ENOENT')throw new Error('Receiving project parent does not exist. Create the parent directory or choose an existing project.');
      throw error;
    }
  }
  const home=process.env.HOME??homedir();
  // T3 creates linked checkouts inside its profile. Only an existing checkout
  // listed by Git is a project. Keep userdata, the container and other profiles protected.
  const profiles=registeredHarnesses.flatMap(host=>harnessHomes(host,process.env,home).filter(path=>{
    if(host!=='t3code'||!existing)return true;
    const parent=join(physicalPath(path),'worktrees');
    if(project===parent||!inside(parent,project)||!lstatSync(join(project,'.git'),{throwIfNoEntry:false})?.isFile())return true;
    return ![...worktreeRoots(project)].some(other=>other!==project&&worktreeRoots(other).has(project));
  }));
  const protectedRoots=[store,capsuleHome(),join(home,'.gemini'),...profiles].map(physicalPath);
  if(protectedRoots.some(root=>inside(root,project)||inside(project,root)))
    throw new Error('Choose a destination project separate from receiving profiles and the Capsule store');
  try{accessSync(existing?project:dirname(project),constants.R_OK|constants.W_OK|constants.X_OK);}
  catch(error){
    if(['EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code??''))throw new Error('Receiving project is not writable. Choose a writable project directory or parent.');
    throw error;
  }
  return {project,existing};
}

export interface ReceivingProjectProof {readonly project:string;readonly dev:string;readonly ino:string}

/** Freeze directory identity without treating ordinary project edits as a rebind. */
export function captureReceivingProject(path:string,store:string):ReceivingProjectProof {
  const target=receivingProject(path,store);
  if(!target.existing)throw new Error('Choose an existing receiving project');
  const info=lstatSync(target.project,{bigint:true});
  if(!info.isDirectory())throw new Error('Choose an existing receiving project');
  return {project:target.project,dev:String(info.dev),ino:String(info.ino)};
}

/** Recheck identity and every protected profile immediately before an operation. */
export function assertReceivingProject(proof:ReceivingProjectProof,store:string):void {
  try{
    const target=receivingProject(proof.project,store);
    const info=lstatSync(target.project,{bigint:true});
    if(target.existing&&target.project===proof.project&&info.isDirectory()&&
      String(info.dev)===proof.dev&&String(info.ino)===proof.ino)return;
  }catch{/* Report a stable diagnostic instead of continuing with a different directory. */}
  throw new Error('Receiving project changed or is no longer available. Choose it again before continuing.');
}

/** Freeze either the destination directory or the parent of a planned new one. */
export function planReceivingProject(path:string,store:string) {
  const target=receivingProject(path,store);
  const proof=target.existing?captureReceivingProject(target.project,store):undefined;
  const parent=target.existing?undefined:lstatSync(dirname(target.project),{bigint:true});
  const verify=()=>{
    const current=receivingProject(path,store);
    if(current.project!==target.project || current.existing!==target.existing)
      throw new Error('Receiving project changed during handoff');
    if(proof)assertReceivingProject(proof,store);
    if(parent){
      const now=lstatSync(dirname(current.project),{bigint:true});
      if(!now.isDirectory() || parent.dev!==now.dev || parent.ino!==now.ino)
        throw new Error('Receiving project parent changed during handoff');
    }
  };
  return {...target,proof,verify};
}
