import {createHash} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {MAX_SESSION_RECORD_BYTES} from '../../session-io.ts';
import {sqliteBlob} from '../../sqlite.ts';
import type {RecordValue} from '../../types.ts';
import {openAntigravityTrajectory} from './index-db.ts';
import {IncompleteMirror,resultMatches,staleGenericStep} from './steps.ts';

const ambiguous=()=>new Error('Parallel Antigravity tool results need unique native call identities');

// Read only the observed protobuf fields. Unknown lengths and truncated or
// repeated singular fields must never turn into a guessed call identity.
function* fields(data:Uint8Array,wanted:number){
  let pos=0;
  function uint(){
    let value=0;
    for(let shift=0;shift<64 && pos<data.length;shift+=7){
      const b=data[pos++];
      if(shift===63 && b>1)throw ambiguous();
      value+=(b&127)*2**shift;
      if(b<128)return value;
    }
    throw ambiguous();
  }
  while(pos<data.length){
    const tag=uint();
    if(tag<8 || tag>0xffffffff)throw ambiguous();
    const field=tag>>>3;
    switch(tag&7){
      case 0:{
        const value=uint();
        if(field===wanted)yield value;
        break;
      }
      case 2:{
        const size=uint();
        if(size>data.length-pos)throw ambiguous();
        if(field===wanted)yield data.subarray(pos,pos+size);
        pos+=size;
        break;
      }
      case 1:case 5:
        pos+=(tag&7)===1?8:4;
        if(pos>data.length || field===wanted)throw ambiguous();
        break;
      default:throw ambiguous();
    }
  }
}
function single(data:Uint8Array,field:number){
  const values=fields(data,field),first=values.next();
  if(first.done || !values.next().done)throw ambiguous();
  return first.value;
}
function bytes(data:Uint8Array,field:number){
  const value=single(data,field);
  if(typeof value==='number')throw ambiguous();
  return value;
}

interface ToolCall {id:string;name:string;args:RecordValue}
type Snapshot=ReturnType<typeof openAntigravityTrajectory>;
const fingerprint=(descriptor:Uint8Array)=>createHash('sha256').update(descriptor).digest('hex');

// A planner stores repeated calls in step_payload.20.7. Each generic result
// repeats the owning call in metadata.4, including the native ID omitted from
// the JSONL mirror. Check the entire descriptor, not the completion order.
function nativeCalls(snapshot:Snapshot,index:number,calls:ToolCall[]){
  const rows=snapshot.db.prepare(`SELECT step_payload FROM steps WHERE idx=? AND step_type=15 AND status=3
    AND step_format=0 AND length(step_payload)<=? LIMIT 2`).all(index,MAX_SESSION_RECORD_BYTES);
  if(rows.length!==1)throw ambiguous();
  const planner=bytes(sqliteBlob(rows[0].step_payload),20);
  const ids=new Set<string>(),byDescriptor=new Map<string,ToolCall>();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(const descriptor of fields(planner,7)){
    const call=calls[ids.size];
    if(!call || typeof descriptor==='number')throw ambiguous();
    const id=decoder.decode(bytes(descriptor,1));
    if(!id || ids.has(id) || decoder.decode(bytes(descriptor,2))!==call.name ||
       !isDeepStrictEqual(JSON.parse(decoder.decode(bytes(descriptor,3))),call.args))throw ambiguous();
    ids.add(id);
    byDescriptor.set(fingerprint(descriptor),call);
  }
  if(ids.size!==calls.length)throw ambiguous();
  return (row:RecordValue)=>{
    const results=snapshot.db.prepare(`SELECT metadata FROM steps WHERE idx=? AND step_type=132 AND status=?
      AND step_format=0 AND length(metadata)<=? LIMIT 2`).all(Number(row.step_index),row.status==='DONE'?3:7,MAX_SESSION_RECORD_BYTES);
    if(results.length!==1 || row.type!=='GENERIC')throw ambiguous();
    const metadata=sqliteBlob(results[0].metadata);
    if(single(bytes(metadata,1),1)!==Math.floor(Date.parse(String(row.created_at))/1000))throw ambiguous();
    return byDescriptor.get(fingerprint(bytes(metadata,4)));
  };
}

export class AntigravityCalls {
  private snapshot?:Snapshot;
  private planner=-1;
  private calls:ToolCall[]=[];
  private pending:ToolCall[]=[];
  private resolve?:(row:RecordValue)=>ToolCall|undefined;
  constructor(private root:string,private id:string){}
  get size(){return this.pending.length;}
  terminal(row:RecordValue):RecordValue{
    if(row.status==='DONE'||row.status==='ERROR')return row;
    const unfinished=()=>new IncompleteMirror('Antigravity step has no verified terminal native result; finish the session before capturing it');
    if(!staleGenericStep(row))throw unfinished();
    try{
      this.snapshot??=openAntigravityTrajectory(this.root,this.id);
      // Only DONE (3) is established as a successful receipt. Other states,
      // including 6, cannot repair a RUNNING mirror.
      const rows=this.snapshot.db.prepare(`SELECT status FROM steps WHERE idx=? AND step_type=132
        AND step_format=0 AND has_subtrajectory=0 LIMIT 2`).all(Number(row.step_index));
      if(rows.length!==1||rows[0].status!==3)throw unfinished();
      const completed={...row,status:'DONE'};
      this.resolve??=nativeCalls(this.snapshot,this.planner,this.calls);
      const call=this.resolve(completed);
      if(!call||!this.pending.includes(call))throw unfinished();
      return completed;
    }catch{
      // Native SQLite/protobuf errors can contain private source values.
      throw unfinished();
    }
  }
  start(row:RecordValue){
    if(this.size)throw new Error('Antigravity tool call has no result before the next model response');
    const calls=row.tool_calls??[];
    if(!Array.isArray(calls))throw new Error('Unrecognized Antigravity tool call list');
    this.planner=Number(row.step_index);
    this.resolve=undefined;
    this.pending=calls.map((call,ordinal)=>{
      if(!call || typeof call!=='object' || Array.isArray(call) || typeof call.name!=='string' || !call.name ||
         !call.args || typeof call.args!=='object' || Array.isArray(call.args))
        throw new Error('Unrecognized Antigravity tool call shape');
      const id='agy-step-'+this.planner+(calls.length===1?'':'-'+ordinal);
      return {id,name:call.name,args:call.args};
    });
    this.calls=this.pending;
    return this.pending;
  }
  finish(row:RecordValue){
    const candidates=this.pending.filter(call=>resultMatches(row.type,call.name));
    if(!candidates.length)throw new Error('Unpaired Antigravity tool result');
    let call=candidates[0];
    if(this.resolve || candidates.length>1){
      if(row.type!=='GENERIC')throw ambiguous();
      try{
        this.snapshot??=openAntigravityTrajectory(this.root,this.id);
        this.resolve??=nativeCalls(this.snapshot,this.planner,this.calls);
        const matched=this.resolve(row);
        if(!matched || !candidates.includes(matched))throw ambiguous();
        call=matched;
      }catch(error){
        // The native decoder and SQLite can include private data in errors.
        if(['EIO','EMFILE','ENFILE'].includes((error as NodeJS.ErrnoException).code??''))throw error;
        throw ambiguous();
      }
    }
    this.pending=this.pending.filter(other=>other!==call);
    return call;
  }
  verify(){
    this.snapshot?.verify();
    return this.snapshot?.files;
  }
  close(){this.snapshot?.close();}
}
