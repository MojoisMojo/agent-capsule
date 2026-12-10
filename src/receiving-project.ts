import {accessSync,constants,lstatSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {capsuleHome} from './cli-paths.ts';
import {harnessHomes,registeredHarnesses} from './harnesses/catalog.ts';
import {inside} from './paths.ts';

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
  const protectedRoots=[store,capsuleHome(),join(home,'.gemini'),...registeredHarnesses.flatMap(host=>harnessHomes(host,process.env,home))].map(physicalPath);
  if(protectedRoots.some(root=>inside(root,project)||inside(project,root)))
    throw new Error('Choose a destination project separate from receiving profiles and the Capsule store');
  try{accessSync(existing?project:dirname(project),constants.R_OK|constants.W_OK|constants.X_OK);}
  catch(error){
    if(['EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code??''))throw new Error('Receiving project is not writable. Choose a writable project directory or parent.');
    throw error;
  }
  return {project,existing};
}
