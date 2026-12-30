import {win32,resolve} from 'node:path';
import {chmodSync,closeSync,fsyncSync,openSync,statSync,symlinkSync,lstatSync,mkdirSync,renameSync,rmdirSync} from 'node:fs';

// Publish a complete sibling tree without replacing a pre-existing directory.
// Windows rename rejects an existing directory, including an empty one. POSIX
// rename can replace an empty directory, so reserve the name exclusively first.
export function publishDirectory(staging:string,destination:string){
  if(process.platform==='win32')return renameSync(staging,destination);
  mkdirSync(destination,{mode:0o700});
  const reservation=lstatSync(destination,{bigint:true});
  try{renameSync(staging,destination);}
  catch(error){
    const current=lstatSync(destination,{bigint:true,throwIfNoEntry:false});
    if(current?.dev===reservation.dev && current.ino===reservation.ino)rmdirSync(destination);
    throw error;
  }
}

export function applyDirectoryMode(path:string,mode:number){
  if(process.platform!=='win32')chmodSync(path,mode);
}
export function syncDirectory(path:string){
  // Node on Windows cannot open directory handles for fsync.
  if(process.platform==='win32')return;
  const fd=openSync(path,'r');
  try{fsyncSync(fd);}finally{closeSync(fd);}
}
export function physicalBytes(state:{blocks?:number|bigint;size:number|bigint}){
  return state.blocks==null?Number(state.size):Number(state.blocks)*512;
}
export function linkSpelling(path:string,platform=process.platform){
  return platform==='win32'?path.replaceAll('\\','/').replace(/^[a-z]:/,drive=>drive.toUpperCase()):path;
}
export function createPortableSymlink(target:string,path:string){
  try{
    const directory=process.platform==='win32'&&statSync(resolve(win32.dirname(path),target),{throwIfNoEntry:false})?.isDirectory();
    symlinkSync(target,path,directory?'dir':'file');
  }catch(error){
    if(process.platform==='win32'&&(error as NodeJS.ErrnoException).code==='EPERM')
      throw new Error('Cannot create a symbolic link. Enable Windows Developer Mode or use an elevated terminal.',{cause:error});
    throw error;
  }
}
export function assertHostName(name:string,platform=process.platform){
  if(platform==='win32'&&(/[<>:"|?*]|[. ]$/.test(name)||/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(\.|$)/i.test(name)))
    throw new Error('Invalid Windows path component: '+name);
}
