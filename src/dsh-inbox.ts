// Only the Desktop process that owns the workspace registry consumes these jobs.
// Atomically rename a complete request on the same filesystem; a closed app
// can finish it on its next startup, without a second writer to workspace.json.
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,watch,writeFileSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {dshDesktopRunning} from './harnesses/dsh/profile-lock.ts';
import {setTimeout as delay} from 'node:timers/promises';

export interface DshReceipt {status:'queued'|'registered'|'failed';sessionId:string;workspace:string;submittedAt?:number;registeredAt?:number;session?:string;provider?:string;model?:string;error?:string}
export const dshJobId=/^session-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const inbox=(home:string)=>join(home,'capsule-imports');
export function dshReceiptPath(job:string):string{
  return join(dirname(dirname(job)),'receipts',basename(job)+'.json');
}
export function submitDshImport(home:string,id:string,workspace:string,native:string,cross:boolean) {
  const queue=join(inbox(home),'pending');
  mkdirSync(queue,{recursive:true,mode:0o700});
  const stage=mkdtempSync(join(queue,'.stage-')),job=join(queue,id);
  try{
    copyFileSync(native,join(stage,'session.jsonl'));
    writeFileSync(join(stage,'request.json'),JSON.stringify({version:1,workspace,cross,submittedAt:Date.now()}),{mode:0o600});
    renameSync(stage,job);
  }finally{rmSync(stage,{recursive:true,force:true});}
  return job;
}

// Desktop's native profile lock is transient. Advertise the long-lived
// consumer separately so external CLI processes can wait even between writes.
function hasLiveListener(home:string):boolean {
  const listeners=join(inbox(home),'listeners');
  if(!existsSync(listeners))return false;
  for(const entry of readdirSync(listeners,{withFileTypes:true})){
    const match=/^([1-9]\d*)-[A-Za-z0-9]+$/.exec(entry.name);
    if(!entry.isDirectory()||!match)continue;
    const pid=Number(match[1]);
    if(!Number.isSafeInteger(pid) || pid>0x7fffffff)continue;
    try{process.kill(pid,0);return true;}catch(error){
      if((error as NodeJS.ErrnoException).code==='EPERM')return true;
      if((error as NodeJS.ErrnoException).code==='ESRCH')rmSync(join(listeners,entry.name),{recursive:true,force:true});
    }
  }
  return false;
}

export async function importReceipt(job:string,id:string,workspace:string):Promise<DshReceipt>{
  const receipt=dshReceiptPath(job), home=dirname(dirname(dirname(job)));
  const deadline=performance.now()+((hasLiveListener(home)||dshDesktopRunning(home))?3000:0);
  for(;;){
    if(existsSync(receipt))return JSON.parse(readFileSync(receipt,'utf8'));
    const remaining=deadline-performance.now();
    if(remaining<=0)break;
    await delay(Math.min(75,remaining));
  }
  return {status:'queued',sessionId:id,workspace};
}

export function watchDshImports(home:string,consume:(job:string,id:string)=>Promise<DshReceipt>,report:(message:string)=>void) {
  const queue=join(inbox(home),'pending');mkdirSync(queue,{recursive:true,mode:0o700});
  const receipts=join(inbox(home),'receipts'),failed=join(inbox(home),'failed');
  mkdirSync(receipts,{recursive:true,mode:0o700});
  const listeners=join(inbox(home),'listeners');
  mkdirSync(listeners,{recursive:true,mode:0o700});
  const listener=mkdtempSync(join(listeners,process.pid+'-'));
  let busy=false,changed=false,closed=false;
  async function scan(){
    if(busy){changed=true;return;}
    busy=true;
    try{
      do{
        changed=false;
        for(const entry of readdirSync(queue,{withFileTypes:true})){
          if(closed)return;
          if(!entry.isDirectory()||!dshJobId.test(entry.name))continue;
          const job=join(queue,entry.name),receipt=dshReceiptPath(job);
          if(existsSync(receipt)){rmSync(job,{recursive:true,force:true});continue;}
          let result:DshReceipt;
          try{result=await consume(job,entry.name);}
          catch(error){result={status:'failed',sessionId:entry.name,workspace:'',error:error instanceof Error?error.message:String(error)};}
          writeFileSync(join(receipts,entry.name+'.tmp'),JSON.stringify(result)+'\n',{mode:0o600});
          renameSync(join(receipts,entry.name+'.tmp'),receipt);
          if(result.status==='registered')rmSync(job,{recursive:true,force:true});
          else{
            mkdirSync(failed,{recursive:true,mode:0o700});
            const previous=join(failed,entry.name);
            rmSync(previous,{recursive:true,force:true});
            renameSync(job,previous);
          }
        }
      }while(changed&&!closed);
    }catch(error){report(String(error));}finally{busy=false;}
  }
  let debounce:ReturnType<typeof setTimeout>|undefined;
  function schedule(){
    if(closed || debounce)return;
    debounce=setTimeout(()=>{debounce=undefined;void scan();},15);
    debounce.unref();
  }
  // Native watchers can miss a directory rename or lose their watched inode.
  // Poll only the inbox. Keep delivering even if the OS refuses a watch.
  let watcher:ReturnType<typeof watch>|undefined;
  try{
    watcher=watch(queue,{persistent:false},schedule);
    watcher.on('error',error=>report(String(error)));
  }catch(error){report(String(error));}
  const timer=setInterval(schedule,200);timer.unref();
  void scan();
  return ()=>{closed=true;clearInterval(timer);clearTimeout(debounce);watcher?.close();rmSync(listener,{recursive:true,force:true});};
}
