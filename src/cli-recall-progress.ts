import {Worker} from 'node:worker_threads';
import {Cancelled} from './cli-confirm.ts';
import {clip,type Display} from './cli-ui.ts';
import {harnessCatalog} from './harnesses/catalog.ts';
import type {Receipt,RecallProgress} from './history/collect.ts';
import {chineseUI} from './history/web-coverage.ts';
import type {RecallJob} from './recall-worker.ts';

// The terminal stays in the foreground. Closing it also ends the scan.
// Only the browser receiver is detached, after the scan releases History.
export async function interactiveRecall(job:RecallJob,view:Display,browser:boolean){
  const input=process.stdin,out=process.stderr,chinese=chineseUI();
  const file=new URL(import.meta.url.endsWith('.ts')?'./recall-worker.ts':'./recall-worker.js',import.meta.url);
  const start=Date.now(),raw=input.isRaw,flowing=input.readableFlowing;
  let current:RecallProgress={stage:'start',sessions:0};
  const clear='\r\x1b[2K';
  function render(){
    const {stage,sessions}=current;
    const label=stage==='start'?(chinese?'准备历史库':'Preparing History'):
      stage==='finish'?(chinese?'更新索引':'Updating index'):
      stage==='ssh'?'SSH':harnessCatalog[stage].displayName;
    const elapsed=Math.floor((Date.now()-start)/1000);
    out.write(clear+clip(label+' · '+sessions+(chinese?' 个会话':' chats')+' · '+elapsed+'s',Math.max(1,(out.columns||80)-1)));
  }
  out.write((chinese?'正在收集 · 按 Esc 或 Ctrl+C 停止':'Collecting · Press Esc or Ctrl+C to stop')+
    (browser?(chinese?' · 完成后自动打开浏览器':' · Browser opens after this scan'):'')+'\n');
  const worker=new Worker(file,{workerData:job});
  const timer=view.rich?setInterval(render,500):undefined;
  let cancelled=false;
  const stop=()=>{
    if(cancelled)return;
    cancelled=true;
    out.write((view.rich?clear:'')+(chinese?'正在停止…':'Stopping…')+'\n');
    clearInterval(timer);
    void worker.terminate();
  };
  const key=(bytes:Buffer|string)=>{
    const text=bytes.toString();
    if(text==='\x1b'||text.includes('\x03'))stop();
  };
  try{
    process.once('SIGINT',stop);
    process.once('SIGHUP',stop);
    input.once('end',stop);
    input.once('close',stop);
    input.setRawMode(true);
    input.on('data',key);
    input.resume();
    if(view.rich)render();
    return await new Promise<Receipt>((resolve,reject)=>{
      let result:Receipt|undefined;
      worker.on('message',({update,receipt}:{update?:RecallProgress;receipt?:Receipt})=>{
        if(update && !cancelled){
          const changed=current.stage!==update.stage;
          current=update;
          if(changed && view.rich)render();
        }
        if(receipt)result=receipt;
      });
      worker.once('error',reject);
      worker.once('exit',code=>{
        if(cancelled)reject(new Cancelled());
        else if(!code && result)resolve(result);
        else reject(new Error(chinese?'收集进程意外结束。':'History collection stopped unexpectedly.'));
      });
    });
  }finally{
    clearInterval(timer);
    process.off('SIGINT',stop);
    process.off('SIGHUP',stop);
    input.off('end',stop);
    input.off('close',stop);
    input.off('data',key);
    if(!input.destroyed)input.setRawMode(raw);
    // A pristine stdin has readableFlowing=null. Leaving it resumed on
    // error keeps Node and the Windows launcher alive after the message.
    if(!flowing)input.pause();
    if(view.rich)out.write(clear);
  }
}
