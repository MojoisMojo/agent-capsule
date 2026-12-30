// Loaded only as a dedicated worker by an installed Pi or DSH plugin.
import {parentPort, type MessagePort} from 'node:worker_threads';
import {AsyncLocalStorage} from 'node:async_hooks';
import {progressChannel,isStage,type ProgressEvent} from './progress.ts';
import {diagnosticError} from './diagnostics/privacy.ts';
import {operations, type NativeOperations} from './native-operations.ts';

if(!parentPort)throw new Error('Capsule native I/O requires a worker thread');
const reporting=new AsyncLocalStorage<{port:MessagePort;stage?:string}>();
progressChannel.subscribe(event=>{
  const state=reporting.getStore(),stage=(event as ProgressEvent|undefined)?.stage;
  if(state&&isStage(stage)&&state.stage!==stage){
    state.stage=stage;
    try{state.port.postMessage({stage});}catch{/* A closed diagnostic channel cannot affect the operation. */}
  }
});
parentPort.on('message',async(job:{op:keyof NativeOperations;args:unknown[];port:MessagePort})=>{
  const {port}=job;
  const host=<T>(action:string,value:unknown)=>new Promise<T>((resolve,reject)=>{
    port.once('message',response=>response.ok?resolve(response.result):reject(new Error(response.error)));
    port.postMessage({action,value});
  });
  const handlers=operations({
    registerDsh:request=>host('registerDsh',request),
    activate:recovery=>host('activate',recovery),
    verify:()=>{
      // saveCaptureRecords verifies the live checkpoint immediately before ref
      // publication. Only this worker waits; the host event loop stays available.
      const latch=new Int32Array(new SharedArrayBuffer(4));
      port.postMessage({action:'verify',latch});
      Atomics.wait(latch,0,0,30000);
      if(Atomics.load(latch,0)!==1)throw new Error('The session changed during capture. Wait for the turn to finish and retry.');
    },
  });
  try {
    const run=handlers[job.op] as (...args:unknown[])=>unknown;
    const result=await reporting.run({port},()=>run(...job.args));
    port.postMessage({done:true,ok:true,result});
  }catch(error){
    let diagnostic;
    try{diagnostic=diagnosticError(error);}catch{/* Preserve the original error receipt. */}
    port.postMessage({done:true,ok:false,error:error instanceof Error?error.message:String(error),diagnostic});
  }
  finally{port.close();}
});
