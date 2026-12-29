import {openCollection} from './browser-opener.ts';
import {spawn} from 'node:child_process';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {json,packageRoot,read,writeAtomic} from '../integration-files.ts';
import type {WebClient} from './web.ts';

export const webRanges=['since','year','all'] as const;
export type WebRange=typeof webRanges[number];
export function isWebRange(value:string):value is WebRange{
  return webRanges.some(range=>range===value);
}

export function desktopAvailable(){
  return !process.env.SSH_CONNECTION && !process.env.SSH_TTY && !process.env.SSH_CLIENT &&
    (process.platform!=='linux'||!!(process.env.DISPLAY||process.env.WAYLAND_DISPLAY));
}

function privateDirectory(dir:string){
  if(!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir,{mode:0o700});
  const stat=lstatSync(dir);
  if(!stat.isDirectory() || process.getuid && stat.uid!==process.getuid())throw new Error('Unsafe browser directory.');
  return dir;
}

export function browserRoot(home:string){
  mkdirSync(home,{recursive:true,mode:0o700});
  const root=privateDirectory(join(home,'browser'));
  const marker=join(root,'.capsule-browser');
  if(!lstatSync(marker,{throwIfNoEntry:false}))writeFileSync(marker,'',{flag:'wx',mode:0o600});
  return root;
}

// The unpacked extension needs a stable location across upgrades. A local
// public manifest identity keeps its ID independent of drive and path syntax.
// The private half is never saved. No browser profile is opened by Cap.
export function browserDirectory(home=capsuleHome()){
  const source=join(packageRoot,'integrations','browser');
  const directory=privateDirectory(join(browserRoot(home),'extension'));
  privateDirectory(join(directory,'requests'));
  const manifest=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
  const file=join(directory,'manifest.json');
  const previous=read(file);
  const key=previous?JSON.parse(previous).key:generateKeyPairSync('rsa',{modulusLength:2048})
    .publicKey.export({type:'spki',format:'der'}).toString('base64');
  if(typeof key!=='string'||!key.length)throw new Error('Invalid browser extension manifest.');
  const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  for(const name of readdirSync(source)){
    if(!/^[\w-]+\.(html|js|css)$/.test(name))continue;
    const path=join(directory,name),text=readFileSync(join(source,name),'utf8');
    if(read(path)!==text)writeAtomic(path,text);
  }
  const next=json({...manifest,key});
  if(previous!==next)writeAtomic(file,next);
  return {directory,id};
}

export function requireDesktop(){
  if(!desktopAvailable())throw new Error('Web collection needs a local desktop. Collect there once or import an official ZIP or .hcapsule here.');
}

export async function launchBrowser(sites:WebClient[],mode:'collect'|'diagnose'|WebRange='collect',standby=false){
  requireDesktop();
  const home=capsuleHome();
  const {directory,id}=browserDirectory(home);
  const worker=join(packageRoot,'lib','browser-receiver.js');
  // Only the readiness line uses a pipe. The receiver can finish after
  // the terminal exits and never creates its own console on Windows.
  // The default receiver lets the extension choose per site: since
  // its last complete import, or all visible chats on the first run.
  const flags=mode==='collect'||mode==='since'?[]:['--'+mode];
  if(standby)flags.push('--standby');
  const child=spawn(process.execPath,[worker,id,...flags,...sites],{
    // Windows locks the working directory for the lifetime of the receiver.
    // Keep both the caller's project and the Capsule data directory movable.
    detached:true,windowsHide:true,stdio:['ignore','pipe','ignore'],cwd:dirname(process.execPath),
    env:{...process.env,CAPSULE_HOME:home,...(process.versions.electron?{ELECTRON_RUN_AS_NODE:'1'}:{})},
  });
  const url=await new Promise<string>((resolve,reject)=>{
    const fail=()=>{clearTimeout(timer);child.kill();reject(new Error('Could not start the local browser receiver.'));};
    const timer=setTimeout(fail,15000);
    child.once('error',fail);
    child.once('exit',fail);
    let line='';
    child.stdout.on('data',chunk=>{
      line+=chunk;
      if(!line.includes('\n'))return;
      if(!/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{32}\n$/.test(line))return fail();
      clearTimeout(timer);
      child.off('exit',fail);
      child.stdout.destroy();
      child.unref();
      resolve(line.trim());
    });
  });
  const opened=!standby && await openCollection(url);
  return {status:'waiting-for-browser' as const,sites,directory,url,opened,standby,expiresInSeconds:300,...(mode==='diagnose'?{diagnose:true}:mode==='collect'?{}:{range:mode})};
}
