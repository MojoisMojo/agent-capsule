// The receiving profile's own runtime registers imports through its native APIs.
import {copyFileSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,renameSync,rmSync,watch,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {dshDesktopRunning} from './harnesses/dsh/profile-lock.ts';
import {writeAtomic} from './integration-files.ts';
import {setTimeout as delay} from 'node:timers/promises';

export type DshProfile='desktop'|'web';
export function dshProfile(value:unknown):DshProfile{
  if(value!=='desktop'&&value!=='web')throw new Error('Choose the DSH desktop or web profile.');
  return value;
}
export interface DshReceipt {status:'queued'|'registered'|'failed';sessionId:string;workspace:string;profile?:DshProfile;submittedAt?:number;registeredAt?:number;session?:string;provider?:string;model?:string;error?:string}
export const dshJobId=/^session-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const physicalHome=(home:string)=>existsSync(home)?realpathSync(home):resolve(home);
const inbox=(home:string)=>join(physicalHome(home),'capsule-imports');
export const dshImportWriterPath=(home:string)=>join(inbox(home),'import-writer');
function profileInbox(home:string,profile:DshProfile){
  return profile==='desktop'?inbox(home):join(inbox(home),'profiles',dshProfile(profile));
}
function jobLocation(job:string):{home:string;profile:DshProfile}{
  if(basename(dirname(job))!=='pending')throw new Error('Invalid DSH import queue path');
  const root=dirname(dirname(resolve(job)));
  if(basename(root)==='capsule-imports')return {home:dirname(root),profile:'desktop'};
  if(basename(dirname(root))==='profiles'&&basename(dirname(dirname(root)))==='capsule-imports')
    return {home:dirname(dirname(dirname(root))),profile:dshProfile(basename(root))};
  throw new Error('Invalid DSH import queue path');
}
export function dshReceiptPath(job:string):string{
  jobLocation(job);
  return join(dirname(dirname(job)),'receipts',basename(job)+'.json');
}
export function saveDshProfile(home:string,profile:DshProfile){
  const root=inbox(home);mkdirSync(root,{recursive:true,mode:0o700});
  writeAtomic(join(root,'receiver.json'),JSON.stringify({version:1,profile:dshProfile(profile)})+'\n');
}
export function configuredDshProfile(home:string):DshProfile|undefined{
  const selected=join(inbox(home),'receiver.json');
  if(!existsSync(selected))return;
  if(!lstatSync(selected).isFile())throw new Error('DSH receiver selection must be a regular file');
  const value=JSON.parse(readFileSync(selected,'utf8'));
  if(value.version!==1)throw new Error('Unknown DSH receiver selection version');
  return dshProfile(value.profile);
}
export function selectDshProfile(home:string,explicit?:DshProfile):DshProfile{
  if(explicit!==undefined)return dshProfile(explicit);
  const configured=configuredDshProfile(home);
  if(configured)return configured;
  const live=dshLiveProfiles(home);
  if(live.length>1)throw new Error('Multiple DSH profiles are running. Choose --dsh-profile desktop or web.');
  return live[0]??'desktop';
}
export function submitDshImport(home:string,id:string,workspace:string,native:string,cross:boolean,profile:DshProfile='desktop'){
  dshProfile(profile);
  if(!dshJobId.test(id))throw new Error('Invalid DSH import identity');
  const queue=join(profileInbox(home,profile),'pending');
  mkdirSync(queue,{recursive:true,mode:0o700});
  const stage=mkdtempSync(join(queue,'.stage-')),job=join(queue,id);
  try{
    copyFileSync(native,join(stage,'session.jsonl'));
    writeFileSync(join(stage,'request.json'),JSON.stringify({version:1,profile,home:physicalHome(home),workspace,cross,submittedAt:Date.now()}),{mode:0o600});
    renameSync(stage,job);
  }finally{rmSync(stage,{recursive:true,force:true});}
  return job;
}

function hasLiveListener(home:string,profile:DshProfile):boolean{
  const listeners=join(profileInbox(home,profile),'listeners');
  if(!existsSync(listeners))return false;
  for(const entry of readdirSync(listeners,{withFileTypes:true})){
    const match=/^([1-9]\d*)-[A-Za-z0-9]+$/.exec(entry.name);
    if(!entry.isDirectory()||!match)continue;
    const pid=Number(match[1]);
    if(!Number.isSafeInteger(pid)||pid>0x7fffffff)continue;
    const marker=join(listeners,entry.name,'listener.json');
    if(existsSync(marker)){
      try{
        const value=JSON.parse(readFileSync(marker,'utf8'));
        if(value.profile!==profile||value.home!==physicalHome(home))continue;
      }catch{continue;}
    }else if(profile!=='desktop')continue;
    try{process.kill(pid,0);return true;}catch(error){
      if((error as NodeJS.ErrnoException).code==='EPERM')return true;
      if((error as NodeJS.ErrnoException).code==='ESRCH')rmSync(join(listeners,entry.name),{recursive:true,force:true});
    }
  }
  return false;
}
export function dshLiveProfiles(home:string):DshProfile[]{
  return (['desktop','web'] as const).filter(profile=>hasLiveListener(home,profile));
}
export async function importReceipt(job:string,id:string,workspace:string,options:{wait?:boolean}={}):Promise<DshReceipt>{
  const receipt=dshReceiptPath(job),{home,profile}=jobLocation(job);
  const deadline=performance.now()+(options.wait!==false&&(hasLiveListener(home,profile)||profile==='desktop'&&dshDesktopRunning(home))?3000:0);
  for(;;){
    if(existsSync(receipt)){
      const result=JSON.parse(readFileSync(receipt,'utf8')) as DshReceipt;
      if(result.sessionId!==id||result.workspace!==workspace&&!(result.status==='failed'&&result.workspace==='')||dshProfile(result.profile??'desktop')!==profile)
        throw new Error('DSH import receipt does not match its destination profile, session and workspace');
      return {...result,profile};
    }
    const remaining=deadline-performance.now();
    if(remaining<=0)break;
    await delay(Math.min(75,remaining));
  }
  return {status:'queued',sessionId:id,workspace,profile};
}

export type DshImportExclusive=(operation:()=>Promise<void>)=>Promise<void>;
export function watchDshImports(home:string,consume:(job:string,id:string)=>Promise<DshReceipt>,report:(message:string)=>void,
  profile:DshProfile='desktop',exclusive:DshImportExclusive=operation=>operation()){
  dshProfile(profile);
  const root=profileInbox(home,profile),queue=join(root,'pending');mkdirSync(queue,{recursive:true,mode:0o700});
  const receipts=join(root,'receipts'),failed=join(root,'failed');
  mkdirSync(receipts,{recursive:true,mode:0o700});
  const listeners=join(root,'listeners');mkdirSync(listeners,{recursive:true,mode:0o700});
  const listener=mkdtempSync(join(listeners,process.pid+'-'));
  writeFileSync(join(listener,'listener.json'),JSON.stringify({profile,home:physicalHome(home)}),{mode:0o600});
  let busy=false,changed=false,closed=false;
  async function scan(){
    if(busy){changed=true;return;}busy=true;
    try{
      await exclusive(async()=>{
        do{
          changed=false;
          if(closed)return;
          for(const entry of readdirSync(queue,{withFileTypes:true})){
            if(closed)return;
            if(!entry.isDirectory()||!dshJobId.test(entry.name))continue;
            const job=join(queue,entry.name),receipt=dshReceiptPath(job);
            let request:{profile?:unknown;home?:unknown;workspace?:unknown}|undefined;
            try{
              const value=JSON.parse(readFileSync(join(job,'request.json'),'utf8'));
              if(value&&typeof value==='object'&&!Array.isArray(value))request=value;
            }catch{/* A malformed request fails only its own queued job. */}
            // Legacy requests belong to Desktop only. Never consume another
            // profile's job, even if it was placed in the wrong directory.
            if(request&&((request.profile??'desktop')!==profile||request.home!==undefined&&request.home!==physicalHome(home)))continue;
            if(existsSync(receipt)){rmSync(job,{recursive:true,force:true});continue;}
            let result:DshReceipt;
            try{
              if(!request)throw new Error('Invalid Capsule import request');
              result={...await consume(job,entry.name),profile};
            }catch(error){result={status:'failed',sessionId:entry.name,workspace:typeof request?.workspace==='string'?request.workspace:'',profile,error:error instanceof Error?error.message:String(error)};}
            writeFileSync(join(receipts,entry.name+'.tmp'),JSON.stringify(result)+'\n',{mode:0o600});
            renameSync(join(receipts,entry.name+'.tmp'),receipt);
            if(result.status==='registered')rmSync(job,{recursive:true,force:true});
            else{
              mkdirSync(failed,{recursive:true,mode:0o700});
              const previous=join(failed,entry.name);rmSync(previous,{recursive:true,force:true});renameSync(job,previous);
            }
          }
        }while(changed&&!closed);
      });
    }catch(error){report(String(error));}finally{busy=false;}
  }
  let debounce:ReturnType<typeof setTimeout>|undefined;
  function schedule(){
    if(closed||debounce)return;
    debounce=setTimeout(()=>{debounce=undefined;void scan();},15);debounce.unref();
  }
  let watcher:ReturnType<typeof watch>|undefined;
  try{watcher=watch(queue,{persistent:false},schedule);watcher.on('error',error=>report(String(error)));}
  catch(error){report(String(error));}
  const timer=setInterval(schedule,200);timer.unref();void scan();
  return ()=>{closed=true;clearInterval(timer);clearTimeout(debounce);watcher?.close();rmSync(listener,{recursive:true,force:true});};
}
