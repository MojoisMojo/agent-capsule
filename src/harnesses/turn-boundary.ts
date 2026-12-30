import {appendFileSync,truncateSync} from 'node:fs';
import {inspectPiEntry} from '../pi-view.ts';
import {submittedText} from '../desktop-text.ts';
import {boundedJson,fileBuffers,positionedRows,reverseNativeRows} from '../session-io.ts';
import {previousTurnNote,unansweredNote} from '../migration/capture/boundary.ts';
import type {CaptureSpool} from '../sessions/spool.ts';

export function milliseconds(value:unknown):number|undefined{
  const time=typeof value==='number'?value:typeof value==='string'?Date.parse(value):NaN;
  return Number.isFinite(time)?time:undefined;
}

export class DshTurnBoundary {
  private active?:number;
  private pending?:{text:string;turn:number;time:number;id:string;position?:number};
  private nextSeq=0;
  get question(){
    return this.active===undefined || this.completedAtMs===undefined?this.pending:undefined;
  }
  questionRows(){
    const question=this.question;
    if(!question)return [];
    const {turn,time,text,id}=question,seq=this.nextSeq;
    return [
      {type:'turn/start',seq,time,data:{turn}},
      {type:'user/message',seq:seq+1,time,surfaceOp:'append',
        data:{id,role:'user',source:{kind:'user'},content:[{type:'text',text}]}},
      {type:'turn/end',seq:seq+2,time,data:{turn,reason:{kind:'interrupted'}}},
    ];
  }
  completedAtMs?:number;
  previousTurn=false;
  end?:number;

  observe(row:any,end?:number){
    if(row.type==='turn/start'){
      if(this.active!==undefined||!Number.isInteger(row.data?.turn))throw new Error('invalid turn start');
      this.active=row.data.turn;
      this.pending=undefined;
      this.previousTurn=this.completedAtMs!==undefined;
    }
    if(row.surfaceOp && row.surfaceOp!=='append')this.pending=undefined;
    if(this.active!==undefined && row.type==='user/message' && row.data?.source?.kind==='user'){
      const text=submittedText(row.data.content);
      this.pending=text && row.data.role==='user' && typeof row.data.id==='string' && row.data.id &&
        row.surfaceOp==='append' && Number.isFinite(row.time)?{text,id:row.data.id,turn:this.active,time:row.time,position:end}:undefined;
    }
    if(row.type==='turn/end'){
      if(this.active===undefined||row.data?.turn!==this.active)throw new Error('unpaired turn end');
      this.active=undefined;
      const kind=row.data?.reason?.kind;
      if(kind==='completed'){
        this.completedAtMs=milliseconds(row.time);
        this.end=end;
        this.pending=undefined;
        this.nextSeq=row.seq+1;
        this.previousTurn=false;
      }else if(!['aborted','interrupted','error'].includes(kind)){
        this.pending=undefined;
        this.completedAtMs=undefined;
        this.previousTurn=false;
      }
    }
  }
}

// Walk only the current ancestry. A newer physical sibling may belong to a
// different branch. The native snapshot must end at the same selected leaf.
export function piBoundary(path:string,visit?:(row:any,retained:boolean)=>void){
  let ancestor:string|undefined,completedAtMs:number|undefined,cutoff:number|undefined;
  let unfinished=false,stopped=false,seenUser=false,edited=false;
  let question:{id:string;text:string;time:number;timestamp?:string;position:number}|undefined,parentId:string|null=null;
  for(const {row,end} of reverseNativeRows(path)){
    if(!row||typeof row.id!=='string')return;
    if(ancestor!==undefined&&row.id!==ancestor)continue;
    if(completedAtMs===undefined && ['context_edit','compaction','branch_summary'].includes(row.type))edited=true;
    if(completedAtMs===undefined && row.type==='message'){
      inspectPiEntry(row,{});
      const message=row.message;
      if(message?.role==='assistant'){
        if(!Array.isArray(message.content))return;
        if(message.stopReason==='stop'&&!message.content.some((item:any)=>item.type==='toolCall')){
          completedAtMs=milliseconds(row.timestamp??message.timestamp);
          if(completedAtMs===undefined)return;
          if(unfinished){cutoff=end;parentId=row.id;}
        }else if(['aborted','error','toolUse','length','stop'].includes(message.stopReason)){
          if(!unfinished)stopped=['aborted','error','length'].includes(message.stopReason);
          unfinished=true;
        }else return;
      }else if(message?.role==='user'){
        if(!seenUser && !edited){
          const text=submittedText(message.content);
          if(text && row.id)question={id:row.id,text,position:end,time:milliseconds(message.timestamp)??0,timestamp:row.timestamp};
        }
        seenUser=unfinished=true;
      }else if(message?.role==='toolResult')unfinished=true;
    }
    visit?.(row,completedAtMs!==undefined);
    if(row.parentId===null){
      if(question && (stopped || completedAtMs===undefined))
        return {completedAtMs:completedAtMs??0,cutoff,question:{...question,parentId}};
      return completedAtMs===undefined?undefined:{completedAtMs,cutoff};
    }
    if(typeof row.parentId!=='string')return;
    ancestor=row.parentId;
  }
}

// The worker has already copied and decompressed the source into a private
// spool. Trim that file before the pinned projector reads even its first row.
export function trimTurnSnapshot(spool:CaptureSpool){
  let cutoff:number|undefined,tail:object[]=[];
  if(spool.harness==='pi'&&!spool.leafId){
    const checkpoint=piBoundary(spool.nativePath);
    cutoff=checkpoint?.cutoff;
    if(checkpoint?.question){
      const {id,parentId,time,timestamp,text}=checkpoint.question;
      tail=[{type:'message',id,parentId,timestamp,message:{role:'user',content:text,timestamp:time}}];
    }
  }else if(spool.harness==='dsh'){
    const turns=new DshTurnBoundary();
    for(const {row,end} of positionedRows(fileBuffers(spool.nativePath)))turns.observe(row,end);
    if(turns.previousTurn)cutoff=turns.end;
    tail=turns.questionRows();
  }
  if(tail.length && cutoff===undefined){
    // With no previous turn, keep just the original session header.
    for(const {end} of positionedRows(fileBuffers(spool.nativePath))){cutoff=end;break;}
  }
  if(cutoff!==undefined){
    truncateSync(spool.nativePath,cutoff);
    for(const row of tail)appendFileSync(spool.nativePath,boundedJson(row,'Saved question')+'\n');
    spool.notes.push(tail.length?unansweredNote:previousTurnNote);
  }
  return tail.length>0;
}
