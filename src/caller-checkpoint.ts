// Only the verified prefix can enter the store. Never execute a recorded tool
// to work out what it did, or modify the host's open session.
import {createHash} from 'node:crypto';
import {closeSync,fstatSync,ftruncateSync,openSync,readSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {jsonLines,writeAll} from './session-io.ts';
import {humanPreview} from './desktop-text.ts';
import {codexHasHistoryBase,codexLineageProjectionRows,resolveCodexLineage,type CodexLineage} from './codex-lineage.ts';
import {codexLocalShell,validateCodexRow} from './codex-rollout.ts';
import {ClaudeRateLimitBoundary,claudePeripheralKind,validateClaudeRow} from './claude-checkpoint.ts';
import {callerEffects,type CallerEffect,type CallerCommandContext} from './caller-tools.ts';

export interface CallerCapture {id:string;nativeCwd:string;workspace?:string;args:string[];expectedCallId?:string}
type Host='codex'|'claude';
interface Call {effects:Set<CallerEffect>;done:boolean;failed:boolean}

function failedResult(output:unknown):boolean{
  if(!output)return false;
  if(Array.isArray(output))return output.some(v=>failedResult(v?.text));
  if(typeof output==='object'){
    const code=(output as {exit_code?:unknown}).exit_code;
    return Number.isInteger(code) && code!==0;
  }
  if(typeof output!=='string')return false;
  // Only use the status of the shell/CLI envelope. Arbitrary stdout from a
  // successful command can quote error diagnostics from a different process.
  const header=output.split(/\r?\n(?:Final [Oo]utput|Output):/i,1)[0];
  const status=/^(?:(?:Chunk ID:|Wall time:|Original token count:)[^\n]*\n)*(?:Process exited with code|Exit code:)\s+(-?\d+)\b/.exec(header.trim());
  if(status)return Number(status[1])!==0;
  const frame=output.trim().replace(/^Script completed\s+(?:Wall time:?\s+[\d.]+\s+seconds?\s+)?Output:\s*/i,'');
  try{
    const value=JSON.parse(frame);
    return !!value && typeof value==='object' && !Array.isArray(value) && failedResult(value);
  }catch{return false;}
}

export class CallerTurn {
  closedAt=0;
  open=false;
  human=false;
  private readonly calls=new Map<string,Call>();
  private unattributed=false;
  constructor(private readonly host:Host|((name:unknown,input:unknown,ctx:CallerCommandContext)=>CallerEffect[]),private readonly caller:CallerCapture){}
  next(){this.open=true;this.human=false;this.calls.clear();this.unattributed=false;}
  completed(end:number){this.closedAt=end;this.open=false;this.calls.clear();}
  private record(id:unknown){
    if(typeof id!=='string'||!id){this.unattributed=true;return;}
    const existing=this.calls.get(id);
    if(existing)return existing;
    const entry:Call={effects:new Set(),done:false,failed:false};
    this.calls.set(id,entry);return entry;
  }
  call(id:unknown,tool:unknown,input:unknown){
    if(!this.open)return;
    const record=this.record(id);
    if(!record)return;
    const context={args:this.caller.args,workspace:this.caller.workspace??this.caller.nativeCwd};
    const effects=typeof this.host==='function'?this.host(tool,input,context):callerEffects(this.host,tool,input,context);
    for(const effect of effects)record.effects.add(effect);
  }
  result(id:unknown,failed:boolean){
    if(!this.open)return;
    const record=this.record(id);
    if(record){record.done=true;record.failed ||= failed;}
  }
  pendingInvocation():{pendingCallId?:string;ambiguous:boolean}{
    let pending:string|undefined;
    if(this.open)for(const [id,call] of this.calls){
      if(!call.done && (call.effects.has('caller')||call.effects.has('caller-output'))){
        if(pending)return {ambiguous:true};
        pending=id;
      }
    }
    return {pendingCallId:pending,ambiguous:false};
  }
  boundary(){
    if(!this.closedAt)throw new Error('Self-capture needs a preceding completed business turn. 请先完成至少一轮业务对话。');
    const {pendingCallId:pending}=this.pendingInvocation();
    if(this.caller.expectedCallId && this.caller.expectedCallId!==pending)throw new Error('The active Capsule invocation changed. 当前调用已变化，请重新发起。');
    if(!this.open && this.host!=='claude')return this.closedAt;
    for(const call of this.calls.values())if(call.effects.has('write'))
      throw new Error('This turn includes a file-changing operation. Finish this turn, then ask Capsule to capture it. 本轮有文件修改操作，请先结束本轮，再让 Capsule 保存。');
    if(!this.human || !pending)
      throw new Error('Could not identify the running Capsule command in this conversation. 无法确认当前会话正在执行这条 Capsule 命令，请待本轮完成后重试。');
    for(const [id,call] of this.calls){
      // Duplicate sideband/Responses observations share one native call ID.
      // A previous failed Capsule invocation is ordinary setup for a retry.
      if(!call.effects.size || call.effects.has('unknown') || (id!==pending && call.effects.has('caller-output')) ||
         (id!==pending && (call.effects.has('attempt')||call.effects.has('caller')) && !call.failed))
        this.unattributed=true;
    }
    if(this.unattributed)throw new Error('Capsule could not verify the other work in this turn was read-only. Finish the turn to keep it. 无法确认本轮其他操作均为只读，请先结束本轮，保留完整对话。');
    return this.closedAt;
  }
}

// If the host appends while we read, verify the previously seen prefix, then
// feed the newly appended bytes through the same state machine. The last stable
// stat is the checkpoint time. A busy or rewritten transcript can be retried.
export function* callerTranscriptBytes(path:string,awaitingCall?:()=>boolean):Generator<Buffer>{
  const source=openSync(path,'r');
  try{
    let observed=fstatSync(source,{bigint:true}),offset=0;
    const bytes=Buffer.allocUnsafe(64*1024),digest=createHash('sha256');
    const changed=()=>new Error('Caller transcript changed during self-capture. 请在会话写入完成后重试。');
    let deadline:number|undefined;
    for(let pass=0;pass<3;pass++){
      while(offset<observed.size){
        const n=readSync(source,bytes,0,Math.min(bytes.length,Number(observed.size)-offset),offset);
        if(!n)throw changed();
        offset+=n;const chunk=bytes.subarray(0,n);digest.update(chunk);yield chunk;
      }
      let current=statSync(path,{bigint:true});
      // Claude can dispatch Bash before its JSONL batch reaches disk. Wait
      // only at a stable EOF, then verify the prefix and parse appended rows
      // through the same call/side-effect checks as the first batch.
      if(current.size===observed.size && awaitingCall?.()){
        deadline??=performance.now()+500;
        const signal=new Int32Array(new SharedArrayBuffer(4));
        while(current.size===observed.size && performance.now()<deadline){
          Atomics.wait(signal,0,0,20);
          current=statSync(path,{bigint:true});
        }
      }
      if(current.dev!==observed.dev||current.ino!==observed.ino||current.size<observed.size)throw changed();
      if(current.size===observed.size){
        if(current.mtimeNs!==observed.mtimeNs||current.ctimeNs!==observed.ctimeNs)throw changed();
        return;
      }
      const check=createHash('sha256');
      for(let position=0;position<offset;){
        const n=readSync(source,bytes,0,Math.min(bytes.length,offset-position),position);
        if(!n)throw changed();
        position+=n;check.update(bytes.subarray(0,n));
      }
      if(!check.digest().equals(digest.copy().digest()))throw changed();
      observed=current;
    }
    throw changed();
  }finally{closeSync(source);}
}

function scan(host:Host,session:string,caller:CallerCapture,fd?:number,lineage?:CodexLineage):CallerTurn {
  const turn=new CallerTurn(host,caller),quota=new ClaudeRateLimitBoundary();
  let size=0,headerBytes=0,first=true,claudeParent:string|undefined;
  if(host==='codex'&&!lineage&&codexHasHistoryBase(session))lineage=resolveCodexLineage(session);
  const leafStart=lineage?.segments.at(-1)?.scan.start;
  let waitingAt:number|undefined;
  const awaitingCall=host==='claude' && fd!==undefined ? ()=>{
    if(!turn.open || !turn.human || !turn.closedAt)return false;
    const pending=turn.pendingInvocation();
    if(pending.pendingCallId || pending.ambiguous)return false;
    waitingAt??=turn.closedAt;
    return true;
  } : undefined;
  const rows=lineage?codexLineageProjectionRows(lineage):jsonLines(callerTranscriptBytes(session,awaitingCall));
  for(const entry of rows){
    const row=lineage?entry.row:entry;
    // Replay frozen rows for turn state, never duplicate them in the leaf.
    const inherited=leafStart!==undefined && row.ordinal<leafStart;
    if(!inherited){
      const line=JSON.stringify(row)+'\n';size+=Buffer.byteLength(line);
      if(fd!==undefined)writeAll(fd,line);
    }
    if(host==='codex'){
      const p=validateCodexRow(row,first,!!lineage);
      if(first && (p.id!==caller.id || p.cwd!==caller.nativeCwd))throw new Error('Caller session identity changed');
      if(first)headerBytes=size;
      first=false;
      if(row.type==='event_msg'){
        if(p.type==='task_started'||p.type==='turn_started'){
          if(turn.open)throw new Error('Nested Codex caller turn');
          turn.next();
        }else if(p.type==='task_complete'||p.type==='turn_complete'){
          if(turn.open && turn.human)turn.completed(size);else turn.open=false;
        }else if(p.type==='turn_aborted'){turn.open=false;turn.closedAt=0;}
        else if(p.type==='user_message' && humanPreview(p.message) || p.type==='item_completed' && (p.item as any)?.type==='UserMessage'){
          if(!turn.open)turn.next();
          turn.human=true;
        }else if(p.type==='exec_command_begin')turn.call(p.call_id,'shell',p);
        else if(p.type==='exec_command_end')turn.result(p.call_id,failedResult(p));
        else if(p.type==='patch_apply_begin'||p.type==='patch_apply_updated'||p.type==='patch_apply_end')turn.call(p.call_id??'native-file-change','apply_patch',p);
        else if(p.type==='dynamic_tool_call_request'||p.type==='dynamic_tool_call_response'||p.type==='image_generation_begin'||
          p.type==='image_generation_end'||String(p.type).startsWith('collab_'))turn.call(p.call_id??p.callId,p.type,p);
        else if(p.type==='turn_diff' && p.unified_diff)turn.call('native-turn-diff','apply_patch',p);
        else if(p.type==='mcp_tool_call_begin'||p.type==='mcp_tool_call_end'){
          const invocation=p.invocation as {server?:string;tool?:string;arguments?:unknown}|undefined;
          turn.call(p.call_id,invocation?.server+'.'+invocation?.tool,invocation?.arguments);
          if(p.type==='mcp_tool_call_end')turn.result(p.call_id,!!p.error);
        }else if(p.type==='item_started'||p.type==='item_completed'){
          const item=p.item as {type?:string;id?:string;command?:unknown;cwd?:unknown;exit_code?:number}|undefined;
          if(item?.type==='FileChange')turn.call(item.id??'native-file-change','apply_patch',item);
          if(item?.type && ['DynamicToolCall','CollabAgentToolCall','McpToolCall','ImageGeneration'].includes(item.type))
            turn.call(item.id,item.type,item);
          if(item?.type==='CommandExecution'){
            const input={command:item.command,cwd:item.cwd};
            turn.call(item.id,Array.isArray(item.command)?'shell':'shell_command',input);
            if(p.type==='item_completed')turn.result(item.id,failedResult(item));
          }
        }
      }else if(row.type==='response_item'){
        if(p.role==='user' && p.type==='message' && humanPreview(p.content)){
          if(!turn.open)turn.next();
          turn.human=true;
        }
        if(['function_call','custom_tool_call','local_shell_call','image_generation_call'].includes(String(p.type))&&!turn.open)turn.next();
        if(p.type==='local_shell_call'){
          const shell=codexLocalShell(p);
          turn.call(shell.id,shell.name,shell.args);
        }else if(p.type==='image_generation_call'){
          turn.call(p.id??'native-image-generation','image_generation',p);
        }else if(p.type==='function_call'||p.type==='custom_tool_call'){
          const name=typeof p.namespace==='string'?p.namespace+'.'+p.name:p.name;
          let input=p.input;
          if(p.type==='function_call')try{input=JSON.parse(String(p.arguments));}catch{input=null;}
          turn.call(p.call_id,name,input);
        }else if(p.type==='custom_tool_call_output'||p.type==='function_call_output'&&p.call_id!=null)turn.result(p.call_id,failedResult(p.output));
      }
    }else {
      validateClaudeRow(row);
      if(row.sessionId===undefined)continue; // Validated file undo metadata.
      if(row.type==='continued-in'||row.sessionId!==caller.id || row.cwd && !row.isSidechain && row.cwd!==caller.nativeCwd)throw new Error('Caller session identity changed');
      quota.observe(row);
      if(row.isSidechain)continue;
      const msg=row.message as any;
      if(quota.closed(row)){
        turn.completed(size);claudeParent=String(row.uuid);
      }else if(row.type==='assistant'||row.type==='user'){
        if(turn.closedAt && row.parentUuid!==claudeParent)throw new Error('Caller does not continue the last completed Claude branch');
        claudeParent=String(row.uuid);
        if(!turn.open)turn.next();
        if(row.type==='user' && !row.isMeta && humanPreview(msg.content))turn.human=true;
        for(const part of Array.isArray(msg.content)?msg.content:[]){
          if(part.type==='tool_use')turn.call(part.id,part.name,part.input);
          if(part.type==='tool_result')turn.result(part.tool_use_id,part.is_error===true || failedResult(part.content));
        }
      }else if((row.type==='attachment' || (claudePeripheralKind(row) && row.uuid && row.parentUuid===claudeParent)) && !row.isSidechain)claudeParent=String(row.uuid);
    }
  }
  if(waitingAt!==undefined && turn.closedAt!==waitingAt)throw new Error('Caller turn changed while waiting for the active command');
  // A turn already open in a frozen ancestor cannot be removed by
  // truncating the leaf alone. Never archive part of the capture request.
  if(lineage?.openTurn && turn.closedAt===headerBytes)turn.closedAt=0;
  lineage?.verify();
  return turn;
}

export function inspectCallerTail(host:Host,session:string,caller:CallerCapture){
  const turn=scan(host,session,caller);
  return {closedAt:turn.closedAt,open:turn.open,...turn.pendingInvocation()};
}

export function writeCallerPrefix(host:Host,session:string,directory:string,caller:CallerCapture,lineage?:CodexLineage):string{
  const path=join(directory,'closed-prefix.jsonl'),fd=openSync(path,'wx',0o600);
  try{ftruncateSync(fd,scan(host,session,caller,fd,lineage).boundary());}finally{closeSync(fd);}
  return path;
}
