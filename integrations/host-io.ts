// A warm worker per plugin installation keeps filesystem traversal, CAS and
// archive I/O off the host dispatcher. Each request owns its callback port.
import {MessageChannel,Worker} from 'node:worker_threads';
import {createWriteStream} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {Activate,HostGrabOptions,NativeOperations,CaptureDescriptor} from '../src/native-operations.ts';
import type {CaptureRecords} from '../src/image.ts';
import type {Harness,Json} from '../src/types.ts';
import {boundedJson} from '../src/session-io.ts';
import {activeRunLog,attachWorkerDiagnostic} from '../src/run-log.ts';
import {isStage} from '../src/progress.ts';

type Hooks={verify?:()=>void;activate?:Activate;registerDsh?:HostGrabOptions['registerDsh']};
let current:Worker|undefined;
let owners=0;
const retiring=new WeakSet<Worker>();

// Native runtimes may share one loaded extension module across sessions. Let
// the last owner release its worker after outstanding activation/rollback RPCs.
export function retainHostIO(){
  // Start the module loader while the host activates. No conversation is read until a request arrives.
  connection();
  owners++;
  let released=false;
  return ()=>{
    if(released)return;
    released=true;
    if(--owners!==0 || !current)return;
    const worker=current;
    current=undefined;
    retiring.add(worker);
    if(!active.get(worker)?.size)void worker.terminate();
  };
}
const active=new Map<Worker,Set<(error:Error)=>void>>();
function connection(){
  if(current)return current;
  const worker=new Worker(new URL('../lib/native-io.js',import.meta.url));
  current=worker;
  const jobs=new Set<(error:Error)=>void>();
  active.set(worker,jobs);
  const close=(err:Error)=>{
    if(current===worker)current=undefined;
    for(const fail of [...jobs])fail(err);
    active.delete(worker);
  };
  worker.on('error',close);
  worker.on('exit',code=>close(new Error('Capsule I/O worker stopped ('+code+'). Retry the command.')));
  worker.unref();
  return worker;
}
export function hostRequest<K extends keyof NativeOperations>(op:K,args:Parameters<NativeOperations[K]>,hooks:Hooks={}):Promise<Awaited<ReturnType<NativeOperations[K]>>> {
  const log=activeRunLog();
  log?.advance('worker');
  const worker=connection(),jobs=active.get(worker)!;
  const {port1,port2}=new MessageChannel();
  return new Promise((resolve,reject)=>{
    let verifyError:unknown;
    const finish=()=>{
      port1.close();jobs.delete(fail);
      if(!jobs.size){worker.unref();if(retiring.has(worker))void worker.terminate();}
    };
    const fail=(error:Error)=>{finish();reject(error);};
    jobs.add(fail);worker.ref();
    port1.on('message',async message=>{
      if(isStage(message.stage)){log?.advance(message.stage);return;}
      if(message.done){
        finish();
        if(message.ok)resolve(message.result);
        else{
          const error=new Error(message.error);
          if(message.diagnostic){
            log?.observedError(message.diagnostic);
            attachWorkerDiagnostic(error,message.diagnostic);
          }
          reject(verifyError??error);
        }
        return;
      }
      if(message.action==='verify'){
        try{hooks.verify?.();Atomics.store(message.latch,0,1);}catch(error){verifyError=error;Atomics.store(message.latch,0,2);}
        Atomics.notify(message.latch,0);return;
      }
      const callback=message.action==='activate'?hooks.activate:message.action==='registerDsh'?hooks.registerDsh:undefined;
      try{
        if(!callback)throw new Error('Host callback unavailable: '+message.action);
        port1.postMessage({ok:true,result:await callback(message.value)});
      }catch(error){port1.postMessage({ok:false,error:error instanceof Error?error.message:String(error)});}
    });
    try{worker.postMessage({op,args,port:port2},[port2]);}
    catch(error){port2.close();fail(error as Error);}
  });
}
export const hostIO={
  recent:(...args:Parameters<NativeOperations['recent']>)=>hostRequest('recent',args),
  grab:(root:string,input:string,target:Harness,cwd:string,options:HostGrabOptions={})=>{
    const {registerDsh,...params}=options;
    return hostRequest('grab',[root,input,target,cwd,params,!!registerDsh],{registerDsh});
  },
};

async function spool(path:string,rows:Iterable<Json>){
  function* lines(){for(const row of rows)yield boundedJson(row,'Native session record')+'\n';}
  await pipeline(Readable.from(lines(),{objectMode:false}),createWriteStream(path,{flags:'wx',mode:0o600}));
}

export async function withHostCapture<T>(capture:CaptureRecords,run:(descriptor:CaptureDescriptor,verify?:()=>void)=>Promise<T>){
  const {verifySource,native,messages,...metadata}=capture;
  verifySource?.();
  const directory=await mkdtemp(join(tmpdir(),'capsule-host-'));
  try{
    // Sequential order preserves lazy projection notes produced by DSH.
    await spool(join(directory,'native'),native);
    await spool(join(directory,'messages'),messages);
    return await run({...metadata,directory},verifySource);
  }finally{await rm(directory,{recursive:true,force:true});}
}
export function skippedLinks(paths:readonly string[]|undefined){
  return paths?.length?'\nSkipped '+paths.length+' external symlink(s), e.g. '+paths[0]:'';
}
export function hostCommandError(command:string,error:unknown){
  const message=error instanceof Error?error.message:String(error);
  if(/external symbolic link/i.test(message))return 'Capsule '+command+' stopped. '+message+'. Remove --strict-symlinks to skip external links safely.';
  if(/EACCES|EPERM/i.test(message))return 'Capsule '+command+' could not access a required file. Check folder permissions and retry. '+message;
  if(/^Attach (?:file\/directory )?conflict:/.test(message))return 'Capsule '+command+': '+message+'. Resolve the conflicting path or open the capsule in a fresh folder.';
  if(/Destination already exists|EEXIST/.test(message))return 'Capsule '+command+': '+message+'. Choose a new destination name and retry.';
  return 'Capsule '+command+': '+message;
}
