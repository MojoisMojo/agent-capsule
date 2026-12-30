import {theme} from './cli-ui.ts';
import {progressChannel,type ProgressEvent,type Stage} from './progress.ts';

export const stageNames:Record<Stage,string>={
  scan:'Scanning sessions',select:'Selecting session',capture:'Capturing conversation',messages:'Saving messages',
  workspace:'Scanning workspace',git:'Saving Git data',resources:'Saving resources',
  verify:'Verifying image',export:'Exporting archive',import:'Reading archive',
  restore:'Restoring files',convert:'Converting conversation',write:'Writing conversation',
  publish:'Publishing session',index:'Waiting for Codex indexing',register:'Registering with DeepSeek Harness',
  connect:'Checking SSH destination',send:'Sending objects',receive:'Receiving objects',remote:'Waiting for remote restore',
  download:'Downloading archive',
};

export function byteSize(bytes:number){
  const units=['B','KiB','MiB','GiB','TiB'];
  let i=0;
  while(i<units.length-1 && (bytes>=1024 || (i>0 && Number(bytes.toFixed(1))>=1024))){bytes/=1024;i++;}
  return (i?bytes.toFixed(1):String(bytes))+' '+units[i];
}

export function progressLine({stage,count,bytes,total}:ProgressEvent,ms:number,columns:number,color=false) {
  const parts=[stageNames[stage]];
  const completed=stage==='download'?bytes:count;
  if(completed!==undefined && total && completed<=total){
    const length=columns>=80?16:8;
    const filled=Math.floor(length*completed/total);
    const ratio=stage==='download'?byteSize(completed)+'/'+byteSize(total):completed+'/'+total;
    parts.push('['+'='.repeat(filled)+'-'.repeat(length-filled)+'] '+ratio);
  }else if(stage==='scan' && count!==undefined){
    parts.push(count+(count===1?' file checked':' files checked'));
  }else if(count!==undefined){
    const unit=stage==='messages'?'messages':['workspace','resources','git','restore'].includes(stage)?'files':'objects';
    parts.push(count+' '+unit);
  }
  if(bytes!==undefined && !(stage==='download' && total))parts.push(byteSize(bytes));
  const frame='⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[Math.floor(ms/100)%10];
  const elapsed=' · '+(ms/1000).toFixed(1)+'s';
  const width=Math.max(0,columns-1);
  // All dynamic fields are numbers, and the stage labels have a fixed width.
  const body=frame+' '+parts.join(' · ');
  const line=width<24?body.slice(0,width):body.slice(0,width-elapsed.length)+elapsed;
  if(!color)return line;
  const t=theme(true);
  return line.replace(frame,t.accent(frame)).replace(/\[(=*)(-*)\]/,(_,done,remaining)=>
    '['+t.accent('━'.repeat(done.length))+t.dim('─'.repeat(remaining.length))+']').replace(elapsed,t.dim(elapsed));
}

const clear='\r\x1b[2K';

export class CliProgress {
  private start=performance.now();
  private lastDraw=-Infinity;
  private lastStage?:Stage;
  private visible=false;
  private pausedAt?:number;
  private timer?:ReturnType<typeof setInterval>;
  private event?:ProgressEvent;
  private readonly observe=(value:unknown)=>{
    if(value)this.event=value as ProgressEvent;
    this.draw();
  };
  private readonly interrupt=()=>{this.stop();process.exit(130);};

  constructor(private readonly animate:boolean,private readonly color=false){
    progressChannel.subscribe(this.observe);
    if(animate){
      this.timer=setInterval(()=>this.draw(),100);
      this.timer.unref();
      process.once('SIGINT',this.interrupt);
    }
  }
  get stage(){return this.event?.stage;}
  get elapsed(){return (this.pausedAt??performance.now())-this.start;}

  private draw(){
    if(!this.animate || !this.event || this.pausedAt!==undefined)return;
    const ms=this.elapsed;
    if(ms<250 || (this.event.stage===this.lastStage && ms-this.lastDraw<100))return;
    this.lastDraw=ms;
    this.lastStage=this.event.stage;
    process.stderr.write(clear+progressLine(this.event,ms,process.stderr.columns||80,this.color));
    this.visible=true;
  }
  private clear(){
    if(this.visible)process.stderr.write(clear);
    this.visible=false;
  }
  async prompt<T>(operation:()=>Promise<T>){
    this.clear();
    this.pausedAt=performance.now();
    try{return await operation();}
    finally{
      this.start+=performance.now()-this.pausedAt;
      this.pausedAt=undefined;
    }
  }
  stop(){
    progressChannel.unsubscribe(this.observe);
    clearInterval(this.timer);
    process.removeListener('SIGINT',this.interrupt);
    this.clear();
  }
}
