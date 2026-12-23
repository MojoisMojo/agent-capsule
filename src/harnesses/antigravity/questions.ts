// Recover only the human request and the last finished, tool-free answer to
// that request. Never infer tool success from the existence of a later answer.
import {desktopMessages,humanPreview,sessionTitle,submittedText} from '../../desktop-text.ts';
import {rowsFromFile} from '../../session-io.ts';
import type {RecordValue} from '../../types.ts';
import {antigravityHumanBody,isResultType,orderedAntigravitySteps,peripheralSystemStep} from './steps.ts';

const user=(row:RecordValue)=>row?.source==='USER_EXPLICIT' && row.type==='USER_INPUT';
const text=(row:RecordValue)=>typeof row.content==='string'?antigravityHumanBody(row.content):'';

// Some mirrors append consecutive edits to a request at the same index.
// Collapse identical requests. Different versions cannot identify which
// question the reply answers. Keep the slot but omit the ambiguous pair.
function* requests(path:string):Generator<RecordValue>{
  let pending:RecordValue|undefined;
  for(const row of rowsFromFile(path)){
    if(pending && pending.step_index===row?.step_index && user(row)){
      if(text(pending)!==text(row)||row.status!=='DONE'||row.has_subtrajectory||row.truncated_fields?.length)
        pending={...pending,content:''};
      continue;
    }
    if(pending)yield pending;
    pending=user(row)?row:undefined;
    if(!pending)yield row;
  }
  if(pending)yield pending;
}

export function recoverQuestions(path:string,indexedCount:number,reason:Error,emit?:(native:RecordValue,message:RecordValue)=>void){
  let question:RecordValue|undefined,answer:RecordValue|undefined;
  let stopped=false,ambiguousReply=false;
  let count=0,completedAtMs=0,retained=0,lastReply=-1,lastActivity=-1;
  let firstMessage:string|undefined,lastMessage:string|undefined;
  function flush(){
    if(!question||!answer)return;
    const pair=[question,answer];
    const visible=[...desktopMessages(pair.map(row=>({
      role:user(row)?'user':'assistant',timestamp:Date.parse(String(row.created_at)),
      content:[{type:'text',text:row.content}],...(user(row)?{}:{stopReason:'stop'}),
    })))];
    if(visible.length!==2)return;
    const title=sessionTitle(question.content);
    firstMessage??=title;lastMessage=title;
    completedAtMs=Date.parse(String(answer.created_at));
    lastReply=Number(answer.step_index);
    for(const [index,row] of pair.entries()){
      const native={step_index:retained++,source:row.source,type:row.type,status:'DONE',created_at:row.created_at,content:row.content};
      emit?.(native,visible[index]);
    }
  }
  for(const row of orderedAntigravitySteps(requests(path))){
    if(typeof row.created_at!=='string'||!Number.isFinite(Date.parse(row.created_at))||row.has_subtrajectory||
        !['DONE','ERROR','RUNNING','CANCELED','CANCELLED'].includes(String(row.status)))throw reason;
    // The index may stop immediately before a submitted, canceled request.
    // No unindexed answer can complete a pair or replace a verified reply.
    if(row.step_index===indexedCount && !user(row))throw reason;
    count++;
    if(row.source==='SYSTEM'){
      if(!['SYSTEM_MESSAGE','ERROR_MESSAGE','CHECKPOINT'].includes(String(row.type))&&!peripheralSystemStep(row))throw reason;
      if(row.type==='CHECKPOINT' && !answer)question=undefined;
      continue;
    }
    lastActivity=row.step_index;
    const intact=row.status==='DONE' &&
      (row.truncated_fields===undefined||Array.isArray(row.truncated_fields)&&!row.truncated_fields.length);
    const complete=intact && row.step_index<indexedCount;
    if(user(row)){
      flush();
      const body=submittedText(text(row));
      question=intact && row.step_index<=indexedCount && humanPreview(body)?{...row,content:body}:undefined;
      answer=undefined;stopped=false;ambiguousReply=false;
    }else if(row.source==='MODEL'&&row.type==='PLANNER_RESPONSE'){
      ambiguousReply ||= !!answer || !complete && row.status==='DONE' && !!row.content && !row.tool_calls;
      stopped=['CANCELED','CANCELLED','ERROR'].includes(String(row.status));
      answer=undefined;
      if(!complete || typeof row.content!=='string'||!row.content.trim()||
          row.tool_calls!=null&&(!Array.isArray(row.tool_calls)||row.tool_calls.length))continue;
      if(question)answer=row;
    }else if(row.source==='MODEL'&&isResultType(row.type)){
      stopped=['CANCELED','CANCELLED'].includes(String(row.status));
      answer=undefined;
    }else throw reason;
  }
  flush();
  if(count<indexedCount)throw reason;
  // A live follow-up yields to the previous reply. An explicitly stopped
  // follow-up keeps its question, but never any partial planner output.
  if(question && !answer && !ambiguousReply && (stopped || !retained && Number(question.step_index)<indexedCount)){
    const {source,type,created_at,content}=question;
    const [message]=desktopMessages([{role:'user',timestamp:Date.parse(String(created_at)),content:[{type:'text',text:content}]}]);
    if(message){
      emit?.({step_index:retained,source,type,status:'DONE',created_at,content},message);
      lastMessage=sessionTitle(content);
      return {completedAtMs,firstMessage:firstMessage??lastMessage,lastMessage,unanswered:true,position:retained?undefined:Number(question.step_index),
        ...(retained?{questionsOnly:true}:{}),cutoff:undefined};
    }
  }
  if(!retained)throw reason;
  return {completedAtMs,firstMessage,lastMessage,questionsOnly:true,position:undefined,cutoff:lastActivity>lastReply?lastReply:undefined};
}
