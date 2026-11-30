// The caller runs before its tool result exists. A completed planner row with
// run_command describes an invocation, not the end of the user's turn.
import {closeSync,ftruncateSync,openSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {CallerTurn,callerTranscriptBytes,type CallerCapture} from '../../caller-checkpoint.ts';
import {assertStamp,fileBuffers,jsonLines,stamp,writeAll} from '../../session-io.ts';
import {humanPreview} from '../../desktop-text.ts';
import type {NativeCaller} from '../types.ts';
import type {RecordValue} from '../../types.ts';
import {conversationIdPattern,verifyAntigravityCaller} from './index-db.ts';
import {antigravityCallerEffects} from './caller-effects.ts';
import {antigravitySessionId} from './source.ts';
import {antigravityHumanBody,isResultType,peripheralSystemStep,orderedAntigravitySteps,resultMatches} from './steps.ts';

function identity(file:string){
  const id=antigravitySessionId(file);
  return {id,cwd:verifyAntigravityCaller(resolve(dirname(file),'../../../..'),id,process.env.ANTIGRAVITY_TRAJECTORY_ID?.trim()).workspace};
}

function scan(session:string,caller:CallerCapture,fd?:number){
  const header=identity(session);
  if(header.id!==caller.id || header.cwd!==caller.nativeCwd)throw new Error('Antigravity caller identity changed');
  function* bytes(){
    for(const chunk of callerTranscriptBytes(session)){
      if(fd!==undefined)writeAll(fd,chunk);
      yield chunk;
    }
  }
  const turn=new CallerTurn(antigravityCallerEffects,caller);
  const pending=new Map<string,string>();
  for(const row of orderedAntigravitySteps(jsonLines(bytes()))){
    if(row.has_subtrajectory || row.truncated_fields!==undefined && (!Array.isArray(row.truncated_fields) || row.truncated_fields.length) || !['DONE','ERROR'].includes(String(row.status)))
      throw new Error('Antigravity has an incomplete or nested step. Finish the conversation before capturing it.');
    if(row.source==='USER_EXPLICIT' && row.type==='USER_INPUT'){
      if(turn.open || pending.size)throw new Error('Antigravity has an unfinished preceding turn');
      turn.next();
      turn.human=typeof row.content==='string' && !!humanPreview(antigravityHumanBody(row.content));
    }else if(row.source==='MODEL' && row.type==='PLANNER_RESPONSE'){
      if(!turn.open || pending.size)throw new Error('Antigravity planner record has no available user turn');
      const calls=row.tool_calls??[];
      if(!Array.isArray(calls))throw new Error('Invalid Antigravity planner tool list');
      for(const [ordinal,item] of calls.entries()){
        const call=item as RecordValue|null;
        if(typeof call?.name!=='string' || !call.args || typeof call.args!=='object' || Array.isArray(call.args))throw new Error('Invalid Antigravity caller tool');
        const id=row.step_index+'-'+ordinal;
        pending.set(id,call.name);
        turn.call(id,call.name,call.args);
      }
      if(!calls.length && row.status==='DONE' && typeof row.content==='string' && row.content.trim())
        turn.completed(row.step_index+1);
    }else if(row.source==='MODEL' && isResultType(row.type)){
      const matches=[...pending].filter(([,tool])=>resultMatches(row.type,tool));
      if(matches.length!==1)throw new Error('Cannot identify the Antigravity tool result unambiguously');
      const id=matches[0][0];
      turn.result(id,row.status==='ERROR');
      pending.delete(id);
    }else if(row.source!=='SYSTEM' || row.type!=='SYSTEM_MESSAGE' && !peripheralSystemStep(row)){
      throw new Error('Antigravity caller history has an unsupported boundary. Finish this turn before capture.');
    }
  }
  return turn;
}

export const antigravityCaller:NativeCaller={
  nativeId(env){
    const id=env.ANTIGRAVITY_CONVERSATION_ID?.trim();
    const trajectory=env.ANTIGRAVITY_TRAJECTORY_ID?.trim();
    if(trajectory && !id)throw new Error('Antigravity did not supply the conversation ID for this trajectory');
    return id;
  },
  validId:id=>conversationIdPattern.test(id),
  fileId:antigravitySessionId,
  header:(_row,file)=>identity(file),
  inspect(session,caller){
    const turn=scan(session,caller);
    return {open:turn.open,...turn.pendingInvocation()};
  },
  checkpoint(session,directory,caller){
    const sourceStamp=stamp(session);
    const path=join(directory,'caller-prefix.jsonl');
    const fd=openSync(path,'wx+',0o600);
    try{
      const turn=scan(session,caller,fd);
      if(!turn.open || turn.pendingInvocation().ambiguous)
        throw new Error('Self-capture requires one running Capsule command in the current Antigravity turn');
      const count=turn.boundary();
      // Keep the host's exact JSON bytes, whitespace and physical order. The
      // reader independently validates the logical indexes of the trimmed file.
      let lines=0,offset=0;
      for(const chunk of fileBuffers(path)){
        for(let i=0;i<chunk.length;i++)if(chunk[i]===10 && ++lines===count){
          ftruncateSync(fd,offset+i+1);
          assertStamp(session,sourceStamp);
          return {path,count,sourceStamp};
        }
        offset+=chunk.length;
      }
      throw new Error('Antigravity caller checkpoint is incomplete');
    }finally{closeSync(fd);}
  },
};
