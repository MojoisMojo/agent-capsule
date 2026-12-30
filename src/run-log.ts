import {AsyncLocalStorage} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';
import {appendFileSync,closeSync,constants,fchmodSync,fstatSync,lstatSync,mkdirSync,openSync,readSync,readdirSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from './capsule-paths.ts';
import {commandVerb} from './command-verbs.ts';
import {diagnosticError,diagnosticText,type DiagnosticError} from './diagnostics/privacy.ts';
import {isStage,progressChannel,type ProgressEvent,type Stage} from './progress.ts';

const commands=new Set(('version help welcome setup update sessions recall history recent images image save load move pack export import rm remote push pull serve inspect diff audit distill audit-share fork doctor plan rebuild store transport-stdio grab hub clone bundle sync eject migrate preflight-external share status pull-workspace').split(' '));
const surfaces=['cli','pi','dsh'] as const;
type Surface=typeof surfaces[number];
type Phase=Stage|'start'|'worker'|'finish';
type Status='running'|'ok'|'error'|'cancelled';
interface Entry {
  timestamp:string; invocation:string; source:Surface; command:string; phase:Phase;
  elapsedMs:number; status:Status; exitCode?:number; errorCode?:string; error?:DiagnosticError;
}
const currentFile='run.jsonl';
const archivePattern=/^run-\d{13}-[a-f0-9-]{36}\.jsonl$/;
const defaultBytes=512*1024;
const defaultArchives=3;
export const logDirectory=()=>join(capsuleHome(),'logs');

function commandName(raw:string|undefined, fallback:string){
  if(!raw)return fallback;
  const name=commandVerb(raw);
  return commands.has(name)?name:'unknown';
}

/** One append per event; rotation uses unique names so separate CLI processes
 *  and host workers can share the directory. Concurrent in-flight appends can
 *  briefly exceed the threshold; retention is enforced after each append. */
export class RunLog {
  constructor(readonly directory=logDirectory(),private readonly maxBytes=defaultBytes,private readonly archives=defaultArchives){}

  private files(){return readdirSync(this.directory).filter(name=>archivePattern.test(name)).sort().reverse();}
  private open(){
    const fd=openSync(join(this.directory,currentFile),constants.O_CREAT|constants.O_APPEND|constants.O_RDWR|constants.O_NOFOLLOW|constants.O_NONBLOCK,0o600);
    try{
      if(!fstatSync(fd).isFile())throw new Error('Log must be a regular file');
      fchmodSync(fd,0o600);
      return fd;
    }catch(error){closeSync(fd);throw error;}
  }

  private separator(fd:number,size:number){
    if(!size)return '';
    const tail=Buffer.alloc(1);
    return readSync(fd,tail,0,1,size-1)===1&&tail[0]!==10?'\n':'';
  }

  append(entry:Entry){
    try{
      const clean=readEntry(JSON.stringify(entry));
      if(!clean)return;
      let line=JSON.stringify(clean)+'\n';
      // Do not split a JSON record or write oversized diagnostic fields.
      if(Buffer.byteLength(line)>Math.min(this.maxBytes,16*1024)){
        const {error,...metadata}=clean;
        line=JSON.stringify({...metadata,...(error?{error:{type:error.type,code:error.code}}:{})})+'\n';
      }
      const bytes=Buffer.byteLength(line);
      if(bytes>this.maxBytes)return;
      mkdirSync(this.directory,{recursive:true,mode:0o700});
      if(!lstatSync(this.directory).isDirectory())return;
      let fd=this.open();
      try{
        let size=fstatSync(fd).size;
        let separator=this.separator(fd,size);
        if(size+bytes+separator.length>this.maxBytes){
          closeSync(fd);fd=-1;
          try{renameSync(join(this.directory,currentFile),join(this.directory,`run-${Date.now()}-${randomUUID()}.jsonl`));}
          catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
          fd=this.open();
          size=fstatSync(fd).size;
          separator=this.separator(fd,size);
        }
        appendFileSync(fd,separator+line);
      }finally{if(fd!==-1)closeSync(fd);}
      for(const name of this.files().slice(this.archives))rmSync(join(this.directory,name),{force:true});
    }catch{/* Unavailable logging must never affect CLI or host behavior. */}
  }

  recent(limit:number,excludeInvocation?:string){
    const recent:Entry[]=[],errors:Entry[]=[];
    try{
      if(!lstatSync(this.directory).isDirectory())return {recent,errors};
      for(const name of [currentFile,...this.files().slice(0,this.archives)]){
        let fd:number|undefined;
        try{
          fd=openSync(join(this.directory,name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
          const info=fstatSync(fd);
          if(!info.isFile())continue;
          const size=Math.min(info.size,this.maxBytes+16*1024);
          const data=Buffer.alloc(size),offset=info.size-size;
          const read=readSync(fd,data,0,size,offset);
          const lines=data.subarray(0,read).toString('utf8').split('\n');
          if(offset>0)lines.shift();
          for(const line of lines.reverse()){
            const entry=readEntry(line);
            if(!entry||entry.invocation===excludeInvocation)continue;
            if(recent.length<limit)recent.push(entry);
            if(entry.status==='error'&&errors.length<limit)errors.push(entry);
            if(recent.length>=limit&&errors.length>=limit)return {recent,errors};
          }
        }catch{/* Rotation or a malformed local file can race the report. */}
        finally{if(fd!==undefined)closeSync(fd);}
      }
    }catch{/* First run or an unreadable log directory. */}
    return {recent,errors};
  }
}

// Only recover known diagnostic fields, and reapply credential filtering in
// case an older log was produced under a different environment.
function readEntry(line:string):Entry|undefined{
  try{
    const v=JSON.parse(line);
    if(!v||typeof v.timestamp!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.timestamp)||
      typeof v.invocation!=='string'||!/^[0-9a-f-]{36}$/.test(v.invocation)||!surfaces.includes(v.source)||
      (!commands.has(v.command)&&v.command!=='unknown')||(!isStage(v.phase)&&!['start','worker','finish'].includes(v.phase))||
      !['running','ok','error','cancelled'].includes(v.status)||!Number.isFinite(v.elapsedMs)||v.elapsedMs<0)return;
    const entry:Entry={timestamp:v.timestamp,invocation:v.invocation,source:v.source,command:v.command,phase:v.phase,elapsedMs:v.elapsedMs,status:v.status};
    if(Number.isInteger(v.exitCode))entry.exitCode=v.exitCode;
    if(typeof v.errorCode==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(v.errorCode))entry.errorCode=diagnosticText(v.errorCode);
    if(v.error&&typeof v.error.type==='string'){
      const error:DiagnosticError={type:diagnosticText(v.error.type)};
      if(typeof v.error.code==='string')error.code=diagnosticText(v.error.code);
      if(Array.isArray(v.error.stack))error.stack=v.error.stack.filter((frame:unknown)=>typeof frame==='string').map((frame:string)=>diagnosticText(frame));
      if(typeof v.error.path==='string')error.path=diagnosticText(v.error.path);
      if(typeof v.error.destination==='string')error.destination=diagnosticText(v.error.destination);
      entry.error=error;
    }
    return entry;
  }catch{return;}
}

const context=new AsyncLocalStorage<CommandLog>();
const workerErrors=new WeakMap<Error,DiagnosticError>();
export function attachWorkerDiagnostic(error:Error,diagnostic:DiagnosticError){workerErrors.set(error,diagnostic);}

export class CommandLog {
  readonly invocation=randomUUID();
  private readonly started=performance.now();
  private phase:Phase='start';
  private finished=false;
  private cancelled=false;
  private failure?:{error:DiagnosticError;code:string};
  private command:string;
  constructor(private readonly source:Surface,raw:string|undefined,private readonly sink=new RunLog(),fallback='welcome'){
    this.command=commandName(raw,fallback);
    this.emit('running');
  }
  private emit(status:Status,extra:Partial<Entry>={}){
    this.sink.append({timestamp:new Date().toISOString(),invocation:this.invocation,source:this.source,command:this.command,
      phase:this.phase,elapsedMs:Math.round(performance.now()-this.started),status,...extra});
  }
  identify(raw:string){this.command=commandName(raw,this.command);}
  advance(phase:Phase){
    if(this.finished||phase===this.phase)return;
    this.phase=phase;this.emit('running');
  }
  failed(error:unknown,code?:string){
    try{
      const info=(error instanceof Error?workerErrors.get(error):undefined)??diagnosticError(error);
      this.failure={error:info,code:code??info.code??'COMMAND_FAILED'};
    }catch{this.failure={error:{type:'UnknownError'},code:'COMMAND_FAILED'};}
  }
  observedError(error:DiagnosticError){
    if(!this.finished)this.emit('error',{error,errorCode:error.code??'WORKER_FAILED'});
  }
  cancel(){this.cancelled=true;}
  finish(exitCode:number){
    if(this.finished)return;
    this.finished=true;
    if(exitCode===0&&this.cancelled)exitCode=130;
    if(this.phase==='start')this.phase='finish';
    const status=exitCode===0?'ok':exitCode===130?'cancelled':'error';
    this.emit(status,{exitCode,...(this.failure?{error:this.failure.error,errorCode:this.failure.code}:exitCode?{errorCode:exitCode===130?'CANCELLED':'COMMAND_FAILED'}:{})});
  }
}

const observe=(event:unknown)=>{
  const phase=(event as ProgressEvent|undefined)?.stage;
  if(isStage(phase))context.getStore()?.advance(phase);
};

export function startCliLog(raw:string|undefined,fallback:string){
  const log=new CommandLog('cli',raw,undefined,fallback);
  context.enterWith(log);
  progressChannel.subscribe(observe);
  process.once('exit',code=>{log.finish(code);progressChannel.unsubscribe(observe);});
  process.on('uncaughtExceptionMonitor',error=>log.failed(error));
  for(const [signal,code] of [['SIGINT',130],['SIGTERM',143]] as const){
    const interrupt=()=>{
      // Existing prompt, progress, and server handlers own their shutdown.
      if(process.listenerCount(signal)>1)return;
      log.finish(code);
      process.removeListener(signal,interrupt);
      process.kill(process.pid,signal);
    };
    process.on(signal,interrupt);
  }
  return log;
}

let pluginCommands=0;
export async function logPluginCommand<T>(source:'pi'|'dsh',rawInput:string,run:()=>Promise<T>):Promise<T>{
  const log=new CommandLog(source,rawInput.trim().split(/\s+/,1)[0],undefined,'recent');
  if(pluginCommands++===0)progressChannel.subscribe(observe);
  try{
    const result=await context.run(log,run);
    log.finish(0);return result;
  }catch(error){
    log.failed(error);log.finish(error instanceof Error&&error.name==='AbortError'?130:1);throw error;
  }finally{if(--pluginCommands===0)progressChannel.unsubscribe(observe);}
}

export const activeRunLog=()=>context.getStore();
