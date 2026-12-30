import {previousTurnNote,unansweredNote} from './migration/capture/boundary.ts';
import {desktopMessages,humanInput,humanPreview,submittedText} from './desktop-text.ts';
import {codexExitIndex,codexResult,codexShellName} from './migration/tools/result.ts';
import {omittedShellBody,processReceipt,receiptStatus} from './process-status.ts';
import {DatabaseSync} from './sqlite.ts';
import {codexBuiltinName,codexBuiltinNames} from './harnesses/codex/builtins.ts';
import {groupCodexCalls} from './harnesses/codex/calls.ts';
import {codexBuffers} from './codex-io.ts';
import {closeSync, existsSync, realpathSync,unlinkSync, openSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,dirname,isAbsolute,join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {inside} from './paths.ts';
import {assertStamp, jsonLines, MAX_SESSION_RECORD_BYTES, rowsFromFile, stamp,writeAll} from './session-io.ts';
import {openMessageOutput,type CaptureSpool} from './sessions/spool.ts';
import type {Json, RecordValue} from './types.ts';

import {PeripheralEventLog,peripheralMetadata,recordExtension,verifiedVersions,versionTier,type NativeExtension} from './harness-compatibility.ts';

export const CODEX_VERSION:string = verifiedVersions.codex;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function codexId(id: string): string {
  if (uuid.test(id)) return id;
  const hex = createHash('sha256').update('agent-go/codex/session/'+id).digest('hex');
  return [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-');
}

// Canonicalize existing ancestor links before creating a recovery directory.
export function isolatedCodexDestination(destination:string, host:'Codex'|'Claude'='Codex'):void {
  let path=resolve(destination);
  const suffix:string[]=[];
  while(!existsSync(path)){
    const parent=dirname(path);
    if(parent===path)throw new Error('Destination volume is unavailable');
    suffix.unshift(basename(path));path=parent;
  }
  const target=join(realpathSync(path),...suffix);
  const roots=host==='Codex' ? [join(homedir(),'.codex'),process.env.CODEX_HOME] : [join(homedir(),'.claude'),process.env.CLAUDE_CONFIG_DIR];
  for(const root of roots.filter((s):s is string=>!!s&&isAbsolute(s))) {
    if(inside(existsSync(root)?realpathSync(root):root,target))
      throw new Error('Choose an isolated destination outside the active '+host+' home');
  }
}

export function codexSessionPath(id:string,timestamp:unknown):string {
  const instant=new Date(typeof timestamp==='string'||typeof timestamp==='number'?timestamp:0);
  const iso=Number.isNaN(+instant)?codexTimestamp:instant.toISOString();
  return join('state','codex','sessions',iso.slice(0,4),iso.slice(5,7),iso.slice(8,10),
    'rollout-'+iso.slice(0,19).replaceAll(':','-')+'-'+id+'.jsonl');
}

export class CodexRolloutError extends Error {
  constructor(public code: string, detail: string) { super(code+' '+detail); this.name='CodexRolloutError'; }
}
function reject(code: string, detail: string): never {throw new CodexRolloutError(code,detail);}
function record(value: unknown): value is RecordValue {return value!==null && typeof value==='object' && !Array.isArray(value);}
function field(row: RecordValue, key: string): string {
  const value=row[key];
  if(typeof value!=='string') reject('CODEX_INVALID_FIELD',key);
  return value;
}
const importedContextPrefix='[Imported compacted context: display only]\n';
function importedContextKind(p:RecordValue):'display'|'seal'|undefined {
  if(p.capsuleImportedContext===undefined)return;
  const marker=p.capsuleImportedContext;
  if(!record(marker)||Object.keys(marker).sort().join(',')!=='kind,version'||marker.version!==1)
    reject('CODEX_IMPORTED_CONTEXT','invalid display provenance');
  if(marker.kind==='context-seal'){
    if(p.type!=='context_compacted'||Object.keys(p).sort().join(',')!=='capsuleImportedContext,type')
      reject('CODEX_IMPORTED_CONTEXT','invalid imported-context seal');
    return 'seal';
  }
  if(p.type!=='user_message'||marker.kind!=='compaction-summary'||typeof p.message!=='string'||
    !p.message.startsWith(importedContextPrefix)||!p.message.slice(importedContextPrefix.length).trim()||
    [p.images,p.local_images,p.file_ids,p.text_elements].some(value=>value!==undefined&&(!Array.isArray(value)||value.length)))
    reject('CODEX_IMPORTED_CONTEXT','invalid display provenance');
  return 'display';
}
// Retain one bounded summary record. Comparing the actual text also remains
// valid when a same-client restore relocates both the summary and display copy.
class CodexImportedContext {
  private summary:string|undefined;
  private displayedSummary:string|undefined;
  private sealed=false;
  observe(row:RecordValue,p:RecordValue):void {
    if(row.type==='response_item'&&p.type==='message'&&p.role==='user'&&p.capsuleCompactionContext===true){
      this.summary=Array.isArray(p.content)&&p.content.every(part=>record(part)&&part.type==='input_text'&&typeof part.text==='string')
        ?p.content.map(part=>(part as RecordValue).text).join('\n'):undefined;
    }
    if(row.type==='compacted')this.summary=undefined;
    if(p.capsuleImportedContext!==undefined){
      if(row.type!=='event_msg')reject('CODEX_IMPORTED_CONTEXT','invalid display event');
      if(importedContextKind(p)==='display'){
        if(this.displayedSummary!==undefined)reject('CODEX_IMPORTED_CONTEXT','duplicate display copy');
        this.verify(p);this.displayedSummary=this.summary;
      }else{
        if(this.sealed||this.displayedSummary===undefined)
          reject('CODEX_IMPORTED_CONTEXT','seal does not match a unique displayed source summary');
        this.sealed=true;
      }
    }
  }
  verify(p:RecordValue):void {
    if(this.summary===undefined||p.message!==importedContextPrefix+this.summary)
      reject('CODEX_IMPORTED_CONTEXT','display copy does not match the preceding source summary');
  }
  verifySeal():void {
    if(!this.sealed||this.displayedSummary===undefined)
      reject('CODEX_IMPORTED_CONTEXT','missing verified imported-context seal');
  }
}
export function validateCodexRow(row: unknown, first: boolean, resolvedLineage=false): RecordValue {
  if(!record(row)||typeof row.timestamp!=='string'||!Number.isFinite(Date.parse(row.timestamp))||!record(row.payload)) reject('CODEX_INVALID_ENVELOPE','timestamp and payload required');
  const p=row.payload;
  if(first) {
    if(row.type!=='session_meta'||!uuid.test(field(p,'id'))||!field(p,'cwd')||!field(p,'originator')||!field(p,'timestamp')) reject('CODEX_INVALID_HEADER','expected rollout session_meta');
    if (p.history_base!=null && !resolvedLineage) reject('CODEX_EXTERNAL_HISTORY_BASE','rollout depends on an inherited prefix in another file; choose a self-contained checkpoint');
    if (p.schema_version !== undefined || p.rollout_version !== undefined) reject('CODEX_UNKNOWN_FORMAT','unrecognized explicit rollout format');
    if(versionTier('codex',p.cli_version)==='unsupported') reject('CODEX_UNSUPPORTED_VERSION',String(p.cli_version));
  } else if(row.type==='session_meta')reject('CODEX_INVALID_HEADER','duplicate session metadata');
  else if(!['response_item','compacted','turn_context','event_msg','world_state','inter_agent_communication_metadata','token_usage_record'].includes(String(row.type)) && !peripheralMetadata(row.type,p)) reject('CODEX_UNKNOWN_ROLLOUT_ITEM',String(row.type));
  if(row.type==='event_msg'&&!observedEvents.has(String(p.type))&&!rawResponseCompleted(p)&&!metricEvent(p)&&!declarativeItem(p))reject('CODEX_UNSUPPORTED_EVENT',String(p.type));
  if(row.type==='response_item'&&!nativeResponse(p)&&!declarativeItem(p)&&!['message','agent_message','compaction','reasoning','function_call','custom_tool_call','function_call_output','custom_tool_call_output'].includes(String(p.type)))
    reject('CODEX_UNSUPPORTED_RESPONSE_ITEM',String(p.type));
  if(p.capsuleImportedContext!==undefined){
    if(row.type!=='event_msg')reject('CODEX_IMPORTED_CONTEXT','display provenance requires an event');
    importedContextKind(p);
  }
  return p;
}
const activityEvents = new Set([
  'agent_message','agent_message_delta','agent_reasoning','agent_reasoning_raw_content','agent_reasoning_section_break',
  'exec_command_begin','exec_command_end','exec_command_output_delta','terminal_interaction',
  'patch_apply_begin','patch_apply_updated','patch_apply_end','turn_diff','item_started','item_completed','plan_update',
  'web_search_begin','web_search_end','mcp_tool_call_begin','mcp_tool_call_end','view_image_tool_call',
  'image_generation_begin','image_generation_end','dynamic_tool_call_request','dynamic_tool_call_response',
  'collab_agent_spawn_begin','collab_agent_spawn_end','collab_agent_interaction_begin','collab_agent_interaction_end',
  'collab_waiting_begin','collab_waiting_end','collab_close_begin','collab_close_end','collab_resume_begin','collab_resume_end',
  'sub_agent_activity','context_compacted','error','stream_error',
]);
const observedEvents = new Set([...activityEvents,'task_started','turn_started','task_complete','turn_complete',
  'token_count','user_message','warning','turn_aborted','model_reroute','thread_name_updated','thread_goal_updated','thread_settings_applied']);

// RawResponseCompletedEvent is per-response usage telemetry, not a turn boundary.
// Keep its exact protocol shape separate from the permissive observed event list.
function rawResponseCompleted(p:RecordValue):boolean {
  if(p.type!=='raw_response_completed' || typeof p.response_id!=='string' ||
    !Object.keys(p).every(key=>['type','response_id','token_usage','usage_metadata','guardian'].includes(key)))return false;
  if(p.token_usage!=null){
    const required=['input_tokens','cached_input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
    if(!record(p.token_usage) || !required.every(key=>Number.isSafeInteger((p.token_usage as RecordValue)[key])) ||
      !Object.entries(p.token_usage).every(([key,value])=>[...required,'cache_write_input_tokens'].includes(key)&&Number.isSafeInteger(value)))return false;
  }
  if(p.usage_metadata!=null && (!record(p.usage_metadata) ||
    !Object.keys(p.usage_metadata).every(key=>['amount','metadata'].includes(key)) ||
    p.usage_metadata.amount!=null && typeof p.usage_metadata.amount!=='string'))return false;
  return p.guardian==null || record(p.guardian) && typeof p.guardian.parent_turn_id==='string' && typeof p.guardian.model==='string' &&
    (p.guardian.incomplete_error===undefined || typeof p.guardian.incomplete_error==='boolean') &&
    Object.keys(p.guardian).every(key=>['parent_turn_id','model','incomplete_error'].includes(key));
}

// Extra event variants have semantics unless their entire shape describes
// numerical telemetry. Opaque history edits and compressed frames stay closed.
function metricEvent(p:RecordValue):boolean {
  return typeof p.type==='string' && /^telemetry[._][a-z][a-z0-9_]{0,63}$/.test(p.type)
    && Object.keys(p).every(key=>key==='type' || key==='metrics') && record(p.metrics)
    && Object.values(p.metrics).every(value=>typeof value==='number' && Number.isFinite(value));
}

function validChatMetadata(value:Json|undefined):boolean {
  return value==null || record(value) && Object.keys(value).every(key=>['turn_id','create_time'].includes(key)) &&
    (value.turn_id==null || typeof value.turn_id==='string') &&
    (value.create_time==null || Number.isFinite(value.create_time));
}

function responseFields(p:RecordValue,...fields:string[]):boolean {
  const allowed=['type','id','internal_chat_message_metadata_passthrough',...fields];
  return Object.keys(p).every(key=>allowed.includes(key)) &&
    ['id','status','encrypted_content','call_id'].every(key=>p[key]==null||typeof p[key]==='string') &&
    validChatMetadata(p.internal_chat_message_metadata_passthrough);
}

export function isCodexWebSearchAction(action:Json|undefined):action is RecordValue {
  if(!record(action))return false;
  let fields:string[];
  switch(action.type){
    case 'search': fields=['query','queries'];break;
    case 'open_page': fields=['url'];break;
    case 'find_in_page': fields=['url','pattern'];break;
    case 'other': fields=[];break;
    default: return false;
  }
  for(const [key,value] of Object.entries(action)){
    if(key==='type')continue;
    if(!fields.includes(key) || value!=null && (key==='queries'
      ? !Array.isArray(value) || !value.every(query=>typeof query==='string')
      : typeof value!=='string'))return false;
  }
  return true;
}

// Ignore declarations only when they carry no conversation or history operation.
function customToolFormat(value:unknown):boolean {
  if(!record(value))return false;
  if(value.type==='text')return Object.keys(value).every(key=>key==='type');
  return value.type==='grammar' && ['lark','regex'].includes(String(value.syntax)) &&
    typeof value.definition==='string' && Object.keys(value).every(key=>['type','syntax','definition'].includes(key));
}
function toolDeclaration(value:unknown,depth=0):boolean {
  if(depth>32)return false;
  if(typeof value==='string')return /^[a-zA-Z_][a-zA-Z0-9_.-]{0,127}$/.test(value);
  if(!record(value))return false;
  // Newer Codex logs group declarations by namespace. Inspect their children;
  // an arbitrary nested tools array must not hide history or tool operations.
  if(value.type==='namespace')return typeof value.name==='string' && !!value.name &&
    (value.description===undefined || typeof value.description==='string') &&
    Array.isArray(value.tools) && value.tools.every(tool=>toolDeclaration(tool,depth+1)) &&
    Object.keys(value).every(key=>['type','name','description','tools'].includes(key));
  // Codex accepts flat or nested function declarations. Schema keys (including
  // arbitrary user-supplied property names) live only under parameters.
  const {name,type,description,parameters,input_schema,strict,defer_loading,namespace,format,...rest}=value;
  if(type==='function' && name===undefined && record(rest.function) && Object.keys(value).every(k=>k==='type'||k==='function'))
    return toolDeclaration(rest.function,depth+1);
  return typeof name==='string' && !!name && (type===undefined || ['function','custom'].includes(String(type))) &&
    (description===undefined || typeof description==='string') &&
    (parameters===undefined || record(parameters)) && (input_schema===undefined || record(input_schema)) &&
    (strict===undefined || typeof strict==='boolean') && (defer_loading===undefined || typeof defer_loading==='boolean') &&
    (format===undefined || type==='custom' && customToolFormat(format)) &&
    (namespace===undefined || typeof namespace==='string') && peripheralMetadata('declaration',rest);
}

export function declarativeItem(p:RecordValue):boolean {
  if (['call_id','replacement_history','num_turns','content','arguments','output'].some(k=>k in p)) return false;
  const {type,tools,role,reasoning,...fields}=p;
  if(type==='additional_tools' && (role===undefined||role==='developer') && (tools===undefined || Array.isArray(tools) && tools.every(tool=>toolDeclaration(tool)))){
    const {id,...metadata}=fields;
    return (id===undefined || typeof id==='string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id)) && peripheralMetadata(type,metadata);
  }
  if(type==='configuration_update' && role===undefined && (reasoning===undefined || record(reasoning)))
    return peripheralMetadata(type,{...fields,settings:reasoning});
  return peripheralMetadata(type,p);
}

function shellAction(action:Json):boolean {
  return record(action)&&action.type==='exec'&&Array.isArray(action.command)&&action.command.length>0&&
    action.command.every(arg=>typeof arg==='string')&&
    (action.timeout_ms==null||Number.isSafeInteger(action.timeout_ms)&&Number(action.timeout_ms)>=0)&&
    (action.env==null||record(action.env)&&Object.values(action.env).every(v=>typeof v==='string'))&&
    ['working_directory','user'].every(key=>action[key]==null||typeof action[key]==='string')&&
    Object.keys(action).every(key=>['type','command','timeout_ms','working_directory','env','user'].includes(key));
}

export function codexLocalShell(p:RecordValue){
  const action=p.action as RecordValue;
  // Never transfer process environment values or assume the receiver can
  // reproduce a command run as a different operating system user.
  return {id:String(p.call_id??p.id),name:action.user!=null||action.env!=null?'local_shell_call':'shell',
    args:{command:action.command,workdir:action.working_directory??null,timeout_ms:action.timeout_ms??null}};
}

// Validate both top-level records and items embedded in replacement_history.
// Only the separate compacted row replaces conversation state.
function nativeResponse(p:RecordValue):boolean {
  switch(p.type){
    case 'web_search_call':
      if(!responseFields(p,'status','action','encrypted_content')||p.action!=null&&!isCodexWebSearchAction(p.action))
        reject('CODEX_INVALID_WEB_SEARCH','invalid hosted search record');
      return true;
    case 'image_generation_call':
      if(!responseFields(p,'status','result','revised_prompt','encrypted_content')||typeof p.status!=='string'||
        typeof p.result!=='string'||p.revised_prompt!=null&&typeof p.revised_prompt!=='string')
        reject('CODEX_INVALID_IMAGE_GENERATION','invalid hosted image record');
      return true;
    case 'compaction_trigger':
    case 'context_compaction':
      if(p.type==='compaction_trigger'?Object.keys(p).length!==1:!responseFields(p,'encrypted_content'))
        reject('CODEX_INVALID_COMPACTION','invalid provider marker');
      return true;
    case 'local_shell_call':
      if(!responseFields(p,'status','action','call_id','encrypted_content')||!(p.call_id??p.id)||
        !['completed','in_progress','incomplete'].includes(field(p,'status'))||!shellAction(p.action))
        reject('CODEX_INVALID_SHELL','invalid local shell action');
      return true;
    case 'tool_search_call':
    case 'tool_search_output': {
      const call=p.type==='tool_search_call';
      if(!responseFields(p,'execution','call_id','status',...(call?['arguments','encrypted_content']:['tools']))||
        p.execution!=='client'&&p.execution!=='server'||p.call_id===''||p.execution==='client'&&!p.call_id||
        (call?!record(p.arguments):typeof p.status!=='string'||!Array.isArray(p.tools)||!p.tools.every(tool=>toolDeclaration(tool))))
        reject('CODEX_INVALID_TOOL_SEARCH','invalid tool search record');
      return true;
    }
    default:return false;
  }
}

// A tool search returns declarations. Keep its pending identity separate from
// a regular function named tool_search, which expects function_call_output.
export type CodexPending=Map<string,string|{search:string}>;

export function projectCodexItem(p:RecordValue,pending:CodexPending,emit:(value:RecordValue)=>void,covered=false,row?:RecordValue) {
  const time=0;
  if(nativeResponse(p)&&p.type!=='local_shell_call'){
    if(!covered && typeof p.call_id==='string'){
      const id=p.call_id;
      if(p.type==='tool_search_call'){
        if(pending.has(id))reject('CODEX_DUPLICATE_CALL',id);
        pending.set(id,{search:field(p,'execution')});
      }else{
        const lookup=pending.get(id);
        if(!lookup||typeof lookup==='string'||lookup.search!==p.execution)reject('CODEX_UNPAIRED_OUTPUT',id);
        pending.delete(id);
      }
    }
    return;
  }
  if(declarativeItem(p)) return;
  // A Responses compaction item is an opaque provider input. The rollout's
  // separate compacted record is the operation which replaces local history.
  if(p.type==='compaction' && typeof p.encrypted_content==='string' && !('replacement_history' in p))return;
  if(p.type==='compaction')reject('CODEX_INVALID_COMPACTION','expected provider compaction token; cannot infer replacement history');
  if(p.type==='agent_message') {
    if (!Array.isArray(p.content))reject('CODEX_INVALID_MESSAGE','expected agent_message content');
    // Inter-agent deliveries are transport records, including encrypted text.
    // The source rollout retains them; Codex Desktop does not show an AI reply.
    return;
  }
  if(p.type==='message') {
    const role=field(p,'role');
    if(!['user','assistant','developer','system'].includes(role)||!Array.isArray(p.content))reject('CODEX_INVALID_MESSAGE',role);
    const content=p.content.map(item=>{
      if(!record(item))reject('CODEX_INVALID_CONTENT','expected object');
      if(['input_text','output_text'].includes(String(item.type)))return {type:'text',text:field(item,'text')};
      if(item.type==='input_image')return item;
      if(item.type==='input_audio'){
        const source=item.file_id??item.audio_url;
        if(typeof source!=='string'||!source||Object.keys(item).length!==2)
          reject('CODEX_INVALID_CONTENT','expected one audio source');
        return item;
      }
      return reject('CODEX_UNKNOWN_CONTENT',String(item.type));
    });
    for(const message of desktopMessages([{role:role==='developer'?'system':role,content,timestamp:time,...(role==='user' && p.capsuleCompactionContext===true ? {capsuleCompactionContext:true} : {}),...(role==='assistant'?{stopReason:'stop'}:{})}]))emit(message);
  } else if(p.type==='reasoning'){
    const parts=Array.isArray(p.summary)&&p.summary.length?p.summary:p.content??p.summary??[];
    if(!Array.isArray(parts))reject('CODEX_INVALID_REASONING','expected text blocks');
    const summary=parts.map(item=>record(item)?field(item,'text'):reject('CODEX_INVALID_REASONING','summary text')).join('\n');
    emit({role:'assistant',content:[{type:'thinking',thinking:summary,codexReasoning:p}],timestamp:time,stopReason:'stop'});
  } else if(p.type==='function_call'||p.type==='custom_tool_call'||p.type==='local_shell_call') {
    const local=p.type==='local_shell_call'?codexLocalShell(p):undefined;
    const id=local?.id??field(p,'call_id'),name=local?.name??field(p,'name');
    if(!id || !name)reject('CODEX_INVALID_FIELD','tool name and call_id must be nonempty');
    if(!covered && pending.has(id))reject('CODEX_DUPLICATE_CALL',id);
    let args:unknown;
    if(local)args=local.args;
    else if(p.type==='custom_tool_call') args={input:field(p,'input')};
    else try {args=JSON.parse(field(p,'arguments'));} catch {reject('CODEX_MALFORMED_ARGUMENTS',name);}
    if(!record(args))reject('CODEX_MALFORMED_ARGUMENTS',name);
    const qualified=typeof p.namespace==='string'?p.namespace+'.'+name:name;
    const toolName=codexBuiltinName(qualified) ?? qualified;
    if(!covered)pending.set(id,toolName);
    emit({role:'assistant',content:[{type:'toolCall',id,name:toolName,arguments:args}],timestamp:time,stopReason:'toolUse'});
  } else if(p.type==='function_call_output'||p.type==='custom_tool_call_output') {
    // Named notifications have an item ID instead of a tool call ID. Older
    // covered observations may omit both. Never consume a pending call here.
    if(p.type==='function_call_output' && p.call_id==null && (covered||p.id&&p.name)){
      if(typeof p.name!=='string' || !p.name || typeof p.output!=='string' ||
        ['id','namespace'].some(key=>p[key]!=null&&(typeof p[key]!=='string'||!p[key])) ||
        !Object.keys(p).every(key=>['type','id','call_id','name','namespace','output','internal_chat_message_metadata_passthrough'].includes(key)) ||
        !validChatMetadata(p.internal_chat_message_metadata_passthrough))
        reject('CODEX_INVALID_OUTPUT','invalid named observation');
      return;
    }
    const id=field(p,'call_id'),name=pending.get(id);
    if((!name||typeof name!=='string') && !covered)reject('CODEX_UNPAIRED_OUTPUT',id);
    if(!covered)pending.delete(id);
    const result=p.output;
    const content=typeof result==='string'?[{type:'text',text:result}]:Array.isArray(result)?result.map(block=>record(block)&&['input_text','output_text'].includes(String(block.type))?{type:'text',text:field(block,'text')}:block):reject('CODEX_INVALID_OUTPUT',id);
    // Shell status is resolved after grouping, when late process events and
    // tool provenance are available. Stdout may contain arbitrary examples.
    // A calls-only export can retain an error bit but no exit code. Accept
    // this annotation only on the omitted result of the associated shell call.
    const imported=!!codexShellName(name)&&p.type==='function_call_output'&&row?.agentGoImport===1;
    const receipt=imported?row.capsuleProcessStatus:undefined;
    const omittedError=imported?row.capsuleOmittedError:undefined;
    const omitted=receipt===undefined&&
      record(omittedError)&&omittedError.version===1&&omittedError.callId===id&&Object.keys(omittedError).length===2&&
      omittedShellBody(result);
    // Keep annotations provisional until the actual call and its dialect
    // have been checked. Never overwrite the fields of a custom tool.
    const processStatus=receiptStatus(receipt,id);
    const toolError=omitted||!!processStatus&&record(receipt)&&receipt.toolError===true;
    const isError=name==='apply_patch'&&typeof result==='string'&&
      /^(?:apply_patch verification failed|Exit code: (?!0\b)-?\d+)/.test(result);
    emit({role:'toolResult',toolName:typeof name==='string'?name:'',toolCallId:id,content,isError,timestamp:time,
      ...(processStatus||toolError?{capsuleHistory:{...(processStatus?{processStatus}:{}),toolError}}:{})});
  } else reject('CODEX_UNSUPPORTED_RESPONSE_ITEM',String(p.type));
}

export function replacementItems(p:RecordValue):RecordValue[] {
  if(Array.isArray(p.replacement_history) && p.replacement_history.every(record))return p.replacement_history;
  if(p.replacement_history==null && typeof p.message==='string' && p.message.trim())
    return [{type:'message',role:'user',capsuleCompactionContext:true,content:[{type:'input_text',text:p.message}]}];
  return reject('CODEX_LEGACY_COMPACTION','cannot reconstruct compacted context: missing readable summary or valid replacement history');
}

// Pick a candidate cut only for an explicit new turn or cancellation. A
// dangling tool, bad completion or arbitrary trailing row is not such a signal.
// The retained prefix still has to pass the ordinary checkpoint validator.
export interface CodexQuestion {text:string;timestamp:string;position?:number;preserveNative?:boolean}
export class CodexSaveBoundary {
  completed?:number;
  private unfinished=false;
  private headerEnd?:number;
  private hasMessages=false;
  private started=false;
  private stopped=false;
  private imported=false;
  private response=false;
  private submitted?:CodexQuestion;
  private input?:CodexQuestion;
  get question(){
    // Unmarked legacy conversations can have responses but no turn events.
    // Never replace those histories with their final user message.
    if(this.imported || !this.stopped && (this.completed!==undefined || !this.started && this.response))return;
    const question=this.submitted??this.input;
    if(question?.text && Number.isFinite(Date.parse(question.timestamp))){
      // Legacy input-only logs are already usable. Preserve their native
      // declarations and peripheral metadata without synthesizing events.
      return !this.started && !this.stopped && !this.submitted?{...question,preserveNative:true}:question;
    }
  }
  observe(row:RecordValue,position:number){
    if(!record(row?.payload))return;
    const p=row.payload;
    if(row.type==='session_meta'&&p.history_base!=null)this.headerEnd=position;
    this.imported ||= p.capsuleImportedContext!=null || p.capsuleCompactionContext===true;
    if(row.type==='response_item' || row.type==='compacted'){
      if(row.type==='response_item' && p.type==='message' && p.role==='user' && !p.capsuleCompactionContext){
        const text=submittedText(p.content);
        if(text && !this.stopped && !text.startsWith('<turn_aborted>')){
          this.unfinished=true;
          this.input={text,timestamp:String(row.timestamp),position};
        }
      }else if(p.role!=='developer')this.response=true;
      if(p.type==='message')this.hasMessages=true;
    }
    if(row.type!=='event_msg')return;
    if(p.type==='task_complete'||p.type==='turn_complete'){
      this.completed=position;
      this.unfinished=false;
      this.started=this.stopped=false;
      this.submitted=this.input=undefined;
    }else if(p.type==='task_started'||p.type==='turn_started'){
      this.unfinished=this.started=true;
      this.stopped=false;
      this.submitted=this.input=undefined;
    }else if(p.type==='turn_aborted'){
      this.unfinished=this.stopped=true;
    }else{
      const user=codexSubmittedUser(p);
      if(user && (user.media || humanPreview(user.text))){
        this.submitted={text:submittedText(user.text),timestamp:String(row.timestamp),position};
        if(this.hasMessages||this.headerEnd!==undefined)this.unfinished=true;
      }
    }
  }
  get stoppedQuestion(){return this.stopped?this.question:undefined;}
  get cutoff(){return this.unfinished?this.completed:undefined;}
  get inheritedCutoff(){return this.unfinished&&this.completed===undefined?this.headerEnd:undefined;}
}

export function completeCodexCompaction(p:RecordValue,historyMode:unknown):boolean {
  if(!Array.isArray(p.replacement_history) || !p.replacement_history.every(record) ||
    !Number.isSafeInteger(p.window_number) || Number(p.window_number)<0 ||
    (!record(p.resume_metadata) && historyMode!=='paginated'))return false;
  const allowed=['message','replacement_history','replacement_history_metadata','guardian_history','retained_context','mcp_resource_origins',
    'window_number','first_window_id','previous_window_id','window_id','compaction_response_id','latest_token_usage_record','resume_metadata'];
  if(!Object.keys(p).every(key=>allowed.includes(key)) ||
    p.replacement_history_metadata!=null && (!Array.isArray(p.replacement_history_metadata) ||
      p.replacement_history_metadata.length!==p.replacement_history.length || !p.replacement_history_metadata.every(record)) ||
    p.guardian_history!=null && !Array.isArray(p.guardian_history) ||
    ['retained_context','mcp_resource_origins','latest_token_usage_record','resume_metadata'].some(key=>p[key]!=null&&!record(p[key])))
    reject('CODEX_INVALID_COMPACTION','invalid checkpoint companion metadata');
  return true;
}

export function* codexProjectionRows(path:string,onPrevious?:(end:number)=>void,onQuestion?:(question:CodexQuestion)=>void):Generator<{row:any;covered:boolean}> {
  // Decide the turn boundary before selecting a compaction. A replacement
  // history in the omitted turn must never mask or replace the saved history.
  const turns=new CodexSaveBoundary();
  let index=0,latest,atCompletion,historyMode;
  try{
    for(const row of jsonLines(codexBuffers(path))){
      if(index===0){historyMode=row?.payload?.history_mode;yield {row,covered:false};}
      if(row?.type==='compacted')latest={index,payload:row.payload};
      if(onPrevious){
        turns.observe(row,index);
        if(turns.completed===index)atCompletion=latest;
      }
      index++;
    }
  }catch(error){
    // Without a reliable pre-scan, replay strictly from the start. Never
    // search past malformed JSON for a more convenient checkpoint.
    if(!(error instanceof SyntaxError)||!index)throw error;
    let first=true;
    for(const row of jsonLines(codexBuffers(path))){
      if(!first)yield {row,covered:false};
      first=false;
    }
    throw error;
  }
  const cutoff=turns.cutoff,question=onQuestion && turns.question;
  if(cutoff!==undefined){latest=atCompletion;onPrevious!(cutoff);}
  const boundary=latest&&record(latest.payload)&&completeCodexCompaction(latest.payload,historyMode)?latest.index:0;
  index=0;
  for(const row of jsonLines(codexBuffers(path))){
    if(cutoff!==undefined && index>cutoff)break;
    if(index>0){
      if(question && !question.preserveNative && cutoff===undefined){
        // There is no previous checkpoint. Validate the input envelope even
        // though none of the partial response will enter the saved history.
        const payload=validateCodexRow(row,false);
        if(row.type==='response_item')projectCodexItem(payload,new Map(),()=>{},true);
      }else yield {row,covered:index<boundary};
    }
    index++;
  }
  if(question)onQuestion!(question);
}

export function* codexQuestionRows({timestamp,text}:CodexQuestion):Generator<RecordValue>{
  yield {timestamp,type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}};
  yield {timestamp,type:'event_msg',payload:{type:'user_message',message:text,local_images:[],text_elements:[]}};
}

function dynamicToolNames(value:unknown,prefix=''):string[] {
  if(!Array.isArray(value))return [];
  return value.filter(record).flatMap(tool=>typeof tool.name!=='string'?[]:
    tool.type==='namespace'?dynamicToolNames(tool.tools,prefix+tool.name+'.'):[prefix+tool.name]);
}

// Discovery and inherited capture must agree about the final closed checkpoint.
// Ordinary offline rollout capture retains its existing looser admission contract.
export class CodexTurnCheckpoint {
  private aborted=false;
  private completed:number|undefined;
  private sealedImportedContext:number|undefined;
  private ordinaryUser=false;
  private importedDisplay=false;
  private invalidLegacyCompletion=false;
  constructor(private active=false,private captureErrors=false,private imported=new CodexImportedContext(),private allowLegacyCompletion=false){}
  get hasImportedContext():boolean{return this.importedDisplay;}
  observe(row:RecordValue,p:RecordValue):void {
    this.imported.observe(row,p);
    // Native-only actions are activity even when they emit no portable message.
    if(row.type==='response_item'&&(['web_search_call','image_generation_call','tool_search_call','tool_search_output'].includes(String(p.type))||
      p.type==='function_call_output'&&p.call_id==null))this.response();
    if(row.type==='compacted')this.sealedImportedContext=undefined;
    if(row.type==='response_item'&&p.type==='message'&&p.role==='user'&&p.capsuleCompactionContext!==true&&humanInput(p.content)){
      this.ordinaryUser=true;this.sealedImportedContext=undefined;
    }
  }
  response():void {this.completed=undefined;this.sealedImportedContext=undefined;}
  event(p:RecordValue,timestamp:string,pending:CodexPending):void {
    const importedKind=importedContextKind(p);
    if(importedKind){
      if(importedKind==='display')this.imported.verify(p);else this.imported.verifySeal();
      this.importedDisplay=true;
      if(this.invalidLegacyCompletion)reject('CODEX_IMPORTED_CONTEXT','display copy follows an invalid turn checkpoint');
      if(importedKind==='seal'&&!this.ordinaryUser&&!this.active&&!this.aborted&&!pending.size)this.sealedImportedContext=Date.parse(timestamp);
      return;
    }
    if(this.importedDisplay&&activityEvents.has(String(p.type)))this.response();
    const user=codexSubmittedUser(p);
    if(user&&(user.media||humanPreview(user.text))){this.ordinaryUser=true;this.completed=undefined;this.sealedImportedContext=undefined;}
    if(p.type==='task_started'||p.type==='turn_started'){this.active=true;this.aborted=false;this.completed=undefined;this.sealedImportedContext=undefined;}
    if(p.type==='turn_aborted'){this.active=false;this.aborted=true;this.completed=undefined;this.sealedImportedContext=undefined;}
    if(p.type==='task_complete'||p.type==='turn_complete'){
      if(!this.active||pending.size){
        // Preserve ordinary offline capture's existing admission rules. A
        // provenance-bearing import may never use those rules to seal bad turns.
        if(this.allowLegacyCompletion&&!this.importedDisplay){this.invalidLegacyCompletion=true;this.active=false;this.completed=undefined;return;}
        if(this.captureErrors&&pending.size)reject('CODEX_UNFLUSHED_TURN','complete or cancel the active turn before saving');
        throw new Error('unpaired turn completion or outstanding tool call');
      }
      this.active=false;this.completed=Date.parse(timestamp);this.sealedImportedContext=undefined;
    }
  }
  finish(pending:CodexPending):number {
    if(this.aborted)throw new Error('last turn was aborted');
    if(this.active||pending.size)throw new Error('open turn or outstanding tool call');
    if(this.completed===undefined&&this.sealedImportedContext===undefined)throw new Error('open turn or no completed checkpoint');
    return this.completed??this.sealedImportedContext!;
  }
}

/** Imported provenance spans segments. Ordinary archives may expose a trusted boundary without changing admission. */
export interface CodexReceiverCheckpoint {row:number;kind:'seal'|'completed-turn'}
export function inspectCodexReceiverCheckpoint(rows:Iterable<RecordValue>,continuation=false):CodexReceiverCheckpoint|undefined {
  const checkpoint=new CodexTurnCheckpoint(),pending:CodexPending=new Map();
  let first=true,marked=false,historyMode:unknown,projectionError:unknown,validationError:unknown;
  let position=0,boundary:CodexReceiverCheckpoint|undefined;
  for(const row of rows){
    const p=validateCodexRow(row,first&&!continuation);
    if(first)historyMode=p.history_mode;
    first=false;
    marked ||= p.capsuleImportedContext!==undefined;
    checkpoint.observe(row,p);
    // A complete native compaction replaces the earlier tool surface. Defer
    // lifecycle errors until that replacement boundary is known, as capture does.
    if(row.type==='compacted'){
      try{if(completeCodexCompaction(p,historyMode))projectionError=undefined;}catch(error){validationError??=error;}
    }
    if(row.type==='response_item'){
      try{projectCodexItem(p,new Map(),()=>{},true);}catch(error){validationError??=error;}
    }
    try{
      if(row.type==='response_item')projectCodexItem(p,pending,()=>checkpoint.response());
      else if(row.type==='compacted'){
        pending.clear();
        for(const item of replacementItems(p))projectCodexItem(item,pending,()=>{});
      }
    }catch(error){projectionError??=error;}
    if(row.type==='event_msg'){
      try{checkpoint.event(p,field(row,'timestamp'),pending);}catch(error){validationError??=error;}
      if(activityEvents.has(String(p.type)))boundary=undefined;
      if(importedContextKind(p)==='seal')boundary={row:position,kind:'seal'};
      else if(p.type==='task_complete'||p.type==='turn_complete')boundary={row:position,kind:'completed-turn'};
    }
    position++;
  }
  if(first)throw new Error('Missing Codex rollout header');
  if(marked){
    if(validationError)throw validationError;
    if(projectionError)throw projectionError;
    checkpoint.finish(pending);
    return boundary;
  }
  if(!validationError&&!projectionError&&boundary){
    try{checkpoint.finish(pending);return boundary;}catch{/* Legacy shape-only admission remains unchanged. */}
  }
}

export function captureCodexSpool(session: string, directory: string, originalSession=session, lineage?:{openTurn:boolean;question?:CodexQuestion;rows?:Iterable<{row:any;covered:boolean}>}): CaptureSpool {
  const sourceStamp=stamp(session), nativePath=join(directory,'native.jsonl'),messagesPath=join(directory,'messages.jsonl');
  const headerPath=join(directory,'header.json'),modelPath=join(directory,'model.json');
  const native=openSync(nativePath,'wx',0o600);
  const ungroupedPath=join(directory,'source-messages.jsonl');
  let messages=openSync(ungroupedPath,'wx',0o600);
  const pending:CodexPending=new Map();
  const extensions:{nativeExtensions?:NativeExtension[]}={};
  const notes:string[]=[];
  let previousTurn=false,aborted=false,question=lineage?.question,hasExitEvents=false;
  let ordinal:number|undefined,metadata:RecordValue|undefined;
  const peripheral=new PeripheralEventLog();
  let sourceVersion:string=CODEX_VERSION;
  let header:RecordValue|undefined, model:RecordValue={}, openTurn=lineage?.openTurn??false;
  const imported=new CodexImportedContext();
  const checkpoint=new CodexTurnCheckpoint(lineage?.openTurn??false,!!lineage,imported,!lineage);
  const emit=(row:RecordValue)=>writeAll(messages,JSON.stringify(row)+'\n');
  const emitResponse=(row:RecordValue)=>{checkpoint?.response();emit(row);};

  try {
    for(const {row,covered} of lineage?.rows??codexProjectionRows(session,lineage?undefined:()=>{previousTurn=true;},
        lineage || originalSession!==session?undefined:value=>{question=value;})) {
      const p=validateCodexRow(row,!header,!!lineage);
      ordinal=Number.isSafeInteger(row.ordinal)?row.ordinal:undefined;
      checkpoint.observe(row,p);
      // Delay the header until we know whether a native prefix survived.
      // A first-turn text rescue needs identity, not the original tool
      // declarations and model instructions embedded in session_meta.
      if(metadata){writeAll(native,JSON.stringify(metadata)+'\n');metadata=undefined;}
      if(row.type==='session_meta')metadata=row;
      else writeAll(native,JSON.stringify(row)+'\n');
      if(row.type==='session_meta') {
        sourceVersion=field(p,'cli_version');
        notes.push('Official Codex '+sourceVersion+' rollout. Receiver supplies executable tools and authorization.');
        if(Array.isArray(p.dynamic_tools) && p.dynamic_tools.some(tool=>record(tool) && (tool.annotations!==undefined || tool.annotation!==undefined)))
          recordExtension(extensions,'tool-annotations');
        const dynamic=dynamicToolNames(p.dynamic_tools);
        const base=record(p.base_instructions)?field(p.base_instructions,'text'):'';
        const sessions=dirname(dirname(dirname(dirname(resolve(originalSession)))));
        header={systemPrompt:base,...(basename(sessions)==='sessions'?{agentGoCodexHome:dirname(sessions)}:{}),agentGoToolDialect:{version:1,harness:'codex',provenance:'pinned-rollout',builtins:[...codexBuiltinNames],custom:dynamic}};
        model={provider:p.model_provider??'openai',api:'openai-responses'};
      } else if(row.type==='turn_context') {
        model={...model,...(typeof p.model==='string'?{modelId:p.model}:{}),...(p.effort?{effort:p.effort}:{})};
      } else if(row.type==='response_item') {
        if(declarativeItem(p)||p.type==='compaction'){
          recordExtension(extensions,'ignorable-event');
          if(!['additional_tools','configuration_update','compaction'].includes(String(p.type)))peripheral.record(String(p.type));
        }
        projectCodexItem(p,pending,covered?()=>{}:emitResponse,covered,row);
      }
      else if(row.type==='compacted') {
        if(covered)continue;
        const replacement=replacementItems(p);
        if(!Array.isArray(p.replacement_history)){
          const note='Legacy compaction provided a readable summary without a replacement list. The cross-harness view resumes from that summary.';
          if(!notes.includes(note))notes.push(note);
        }
        closeSync(messages);messages=openSync(ungroupedPath,'w',0o600);pending.clear();
        hasExitEvents=false;
        for(const item of replacement)projectCodexItem(item,pending,emit);
        if(record(p.resume_metadata)){
          const settings=p.resume_metadata.previous_turn_settings;
          if(record(settings))model={...model,...(typeof settings.model==='string'?{modelId:settings.model}:{}),...(settings.effort?{effort:settings.effort}:{})};
          const dynamic=p.resume_metadata.dynamic_tools;
          if(header && record(dynamic) && Array.isArray(dynamic.tools) && record(header.agentGoToolDialect))
            header.agentGoToolDialect={...header.agentGoToolDialect,custom:dynamicToolNames(dynamic.tools)};
        }
      } else if(row.type==='event_msg') {
        const kind=field(p,'type');
        // Even a lone malformed completion must suppress stale success
        // receipts and fallback frames. Match the index admission rule.
        if(kind==='exec_command_end'&&!covered&&typeof p.call_id==='string')hasExitEvents=true;
        checkpoint?.event(p,row.timestamp,pending);
        if(metricEvent(p)||rawResponseCompleted(p))recordExtension(extensions,'telemetry-event');
        else if(!observedEvents.has(kind)){recordExtension(extensions,'ignorable-event');peripheral.record(kind);}
        if(kind==='task_started'||kind==='turn_started'){openTurn=true;aborted=false;}
        if(kind==='turn_aborted')aborted=true;
        if(['task_complete','turn_complete','turn_aborted'].includes(kind))openTurn=false;
      } else {
        recordExtension(extensions,'ignorable-event');
        if(!['world_state','inter_agent_communication_metadata','token_usage_record'].includes(String(row.type)))peripheral.record(String(row.type));
      }
    }
    notes.push(...peripheral.notes());
    if(!header)reject('CODEX_INVALID_HEADER','empty rollout');
    if(openTurn||pending.size)reject('CODEX_UNFLUSHED_TURN','complete or cancel the active turn before saving');
    if(lineage||checkpoint.hasImportedContext||previousTurn||aborted)checkpoint.finish(pending);
    if(metadata){
      if(question && !question.preserveNative && !lineage && !previousTurn){
        const {id,cwd,originator,timestamp,cli_version}=metadata.payload as RecordValue;
        metadata={type:'session_meta',timestamp:metadata.timestamp,payload:{id,cwd,originator,timestamp,cli_version},
          ...(ordinal!==undefined?{ordinal}:{})};
        header={systemPrompt:''};
        model={};
        delete extensions.nativeExtensions;
      }
      writeAll(native,JSON.stringify(metadata)+'\n');
    }
    if(question){
      if(!question.preserveNative)for(const row of codexQuestionRows(question)){
        if(ordinal!==undefined)row.ordinal=++ordinal;
        writeAll(native,JSON.stringify(row)+'\n');
        if(row.type==='response_item')projectCodexItem(row.payload as RecordValue,pending,emit);
      }
      notes.push(unansweredNote);
    }else if(previousTurn)notes.push(previousTurnNote);
    assertStamp(session,sourceStamp);
    writeFileSync(headerPath,JSON.stringify(header),{mode:0o600});
    writeFileSync(modelPath,JSON.stringify(model),{mode:0o600});
  } finally {closeSync(native);closeSync(messages);}
  const spool:CaptureSpool={version:1,harness:'codex',harnessVersion:sourceVersion,...extensions,directory,nativePath,messagesPath,headerPath,modelPath,notes,sourceStamp,
    memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'disk-backed',metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  const output=openMessageOutput(spool);
  let db:DatabaseSync|undefined;
  try {
    // Read the validated, selected snapshot, never the live (possibly growing)
    // source. Logs without typed process events need no additional scan.
    if(hasExitEvents){
      db=new DatabaseSync('');
      db.exec('BEGIN');
    }
    const exit=db?codexExitIndex(db,rowsFromFile(nativePath),true):undefined;
    db?.exec('COMMIT');
    const calls=new Map<string,RecordValue[]>();
    const dialect=header.agentGoToolDialect as RecordValue|undefined;
    for(const row of groupCodexCalls(rowsFromFile(ungroupedPath))){
      if(row.role==='assistant'){
        // A completed ID can be reused while a parallel sibling is still
        // pending. The grouped results retain their original order.
        const content=row.content as RecordValue[];
        for(let i=content.length-1;i>=0;i--){
          const part=content[i];
          if(part.type!=='toolCall')continue;
          const id=String(part.id),stack=calls.get(id);
          if(stack)stack.push(part);else calls.set(id,[part]);
        }
      }
      if(row.role==='toolResult'){
        const id=String(row.toolCallId),stack=calls.get(id),call=stack?.pop();
        if(!call)reject('CODEX_UNPAIRED_OUTPUT',id);
        if(!stack?.length)calls.delete(id);
        output.emit(codexResult(call,row,dialect,exit?.(id)));
        continue;
      }
      if(row.role==='user' && row.capsuleCompactionContext===true){
        const {capsuleCompactionContext,...message}=row;
        output.emit(message,{capsuleCompactionContext:true});
      }else output.emit(row);
    }
  }finally{
    try{db?.close();}finally{output.close();}
  }
  unlinkSync(ungroupedPath);
  return spool;
}

// Only host-submitted input identifies a human turn: role=user response
// items can also carry injected environment and project instructions.
export function codexSubmittedUser(event:RecordValue):{text:string;media:boolean}|undefined {
  if(importedContextKind(event))return;
  if(event.type==='user_message')return {text:field(event,'message'),
    media:[event.images,event.local_images,event.file_ids].some(items=>Array.isArray(items)&&items.length>0)};
  const item=event.item;
  if(event.type!=='item_completed'||!record(item)||item.type!=='UserMessage'||!Array.isArray(item.content))return;
  return {text:item.content.filter(part=>record(part)&&part.type==='text').map(part=>String((part as RecordValue).text??'')).join('\n'),
    media:item.content.some(part=>!record(part)||part.type!=='text')};
}

export function* codexTeachingMessages(rows:Iterable<RecordValue>):Generator<RecordValue> {
  let first=true,active=false;
  let submitted:{text:string;media:boolean;event:Json}|undefined;
  const pending:CodexPending=new Map();
  const imported=new CodexImportedContext();
  function* flushUser():Generator<RecordValue>{
    if(!submitted)return;
    yield {role:'user',content:[{type:'text',text:submitted.text}],timestamp:0,...(submitted.media?{teachingMedia:true}:{})};
    submitted=undefined;
  }
  for(const row of rows){
    const item=validateCodexRow(row,first);first=false;
    imported.observe(row,item);
    const user=row.type==='event_msg'?codexSubmittedUser(item):undefined;
    if(user && !user.media && !humanInput(user.text))continue;
    if(user){
      if(pending.size)reject('CODEX_UNFLUSHED_TURN','new teaching turn with outstanding tools');
      // Some releases emit both representations of the same submitted input.
      if(submitted && submitted.event!==item.type && submitted.text===user.text){
        submitted.media ||= user.media;
      }else{
        yield* flushUser();submitted={...user,event:item.type};
      }
      active=true;
    }else if(row.type==='event_msg'&&['task_complete','turn_complete','task_started','turn_started','turn_aborted'].includes(String(item.type))){
      yield* flushUser();
      if(pending.size)reject('CODEX_UNFLUSHED_TURN','incomplete teaching tool lifecycle');
      if(active&&item.type==='turn_aborted')yield {role:'abortedCodexTurn',content:[]};
      active=false;
    }else if(active&&row.type==='response_item'){
      if(item.type==='agent_message'||item.type==='reasoning'||item.type==='message'&&item.role!=='assistant')continue;
      const emitted:RecordValue[]=[];
      projectCodexItem(item,pending,message=>emitted.push(message),false,row);
      if(emitted.length){yield* flushUser();yield* emitted;}
    }
  }
  yield* flushUser();
  if(pending.size)reject('CODEX_UNFLUSHED_TURN','incomplete teaching tool lifecycle');
}

export const codexTimestamp='2000-01-01T00:00:00.000Z';
export function codexRecord(type:string,payload:RecordValue):RecordValue {return {timestamp:codexTimestamp,type,payload};}
/** Insert before a validated source boundary, or the final boundary of a new conversion. */
export function* insertCodexReceiverContext(rows:Iterable<RecordValue>,context:Iterable<RecordValue>,checkpoint?:CodexReceiverCheckpoint):Generator<RecordValue>{
  if(!checkpoint){
    // Fresh conversions end in a generated completion or imported-context seal.
    // Retain only the final row; do not convert twice or alter earlier turns.
    let tail:RecordValue|undefined;
    for(const row of rows){if(tail)yield tail;tail=row;}
    const p=tail&&record(tail.payload)?tail.payload:undefined;
    if(!tail||tail.type!=='event_msg'||!p||
      !(p.type==='task_complete'||p.type==='turn_complete'||importedContextKind(p)==='seal'))
      reject('CODEX_IMPORTED_CONTEXT','missing final checkpoint before receiver context');
    yield* context;yield tail;return;
  }
  let inserted=false,position=0;
  for(const row of rows){
    const p=record(row.payload)?row.payload:undefined;
    const seal=row.type==='event_msg'&&p&&importedContextKind(p)==='seal';
    if(position===checkpoint.row){
      if(inserted||row.type!=='event_msg'||!p||(checkpoint.kind==='completed-turn'
        ?p.type!=='task_complete'&&p.type!=='turn_complete':!seal))
        reject('CODEX_IMPORTED_CONTEXT','receiver context checkpoint changed');
      yield* context;inserted=true;
    }
    yield row;position++;
  }
  if(!inserted)reject('CODEX_IMPORTED_CONTEXT','missing final checkpoint before receiver context');
}
export function* codexFromView(messages:Iterable<RecordValue>,cwd:string,sessionId:string,changes:string[],desktopTime?:string,importedContextOnly=false):Generator<RecordValue> {
  const row=(type:string,payload:RecordValue)=>({timestamp:desktopTime??codexTimestamp,type,payload});
  yield row('session_meta',{id:codexId(sessionId),timestamp:desktopTime??codexTimestamp,cwd,originator:desktopTime?'agent-capsule':'codex_exec',cli_version:CODEX_VERSION,source:desktopTime?'cli':'exec'});
  let turn:string|undefined,ordinal=0;
  let importedContextDisplayed=false;
  const pending=new Map<string,{kind:string;name:string}>();
  for(const message of messages) {
    const role=String(message.role);
    const content:Json=typeof message.content==='string'?[{type:'text',text:message.content}]:message.content;
    if(!Array.isArray(content))reject('CODEX_INVALID_MESSAGE',role);
    const summary=role==='user' && message.capsuleCompactionContext===true;
    const images=content.filter(part=>record(part)&&part.type==='image'&&typeof part.data==='string'&&typeof part.mimeType==='string') as RecordValue[];
    const imageInput=(part:RecordValue):RecordValue=>({type:'input_image',image_url:'data:'+field(part,'mimeType')+';base64,'+field(part,'data')});
    const submitted=role==='user' && !summary&&(humanInput(content)||images.length>0);
    if(submitted&&desktopTime&&importedContextOnly)reject('CODEX_IMPORTED_CONTEXT','source preflight does not match its submitted human input');
    if(desktopTime && submitted){
      if(turn)yield row('event_msg',{type:'task_complete',turn_id:turn,last_agent_message:null});
      turn=codexId(sessionId+'-turn-'+(++ordinal));
      yield row('event_msg',{type:'task_started',turn_id:turn});
    }
    if(role==='toolResult') {
      const id=field(message,'toolCallId'), call=pending.get(id);
      if(!call)reject('CODEX_UNPAIRED_OUTPUT',id);
      const {kind,name}=call;
      pending.delete(id);
      const output=images.length?content.map(block=>record(block)&&block.type==='image'?imageInput(block):
        {type:'input_text',text:record(block)&&block.type==='text'?String(block.text):JSON.stringify(block)}):
        content.map(block=>record(block)&&block.type==='text'?String(block.text):JSON.stringify(block)).join('\n');
      let annotation:RecordValue={};
      const shell=codexShellName(name);
      if(kind==='function_call'&&shell&&shell===codexShellName(message.toolName)){
        annotation=processReceipt(message,true);
        if(message.isError===true&&omittedShellBody(output)&&
          (!annotation.capsuleProcessStatus||record(annotation.capsuleProcessStatus)&&annotation.capsuleProcessStatus.state==='unknown'))
          annotation={capsuleOmittedError:{version:1,callId:id}};
        if(Object.keys(annotation).length)annotation.agentGoImport=1;
      }
      yield {...row('response_item',{type:kind+'_output',call_id:id,output}),...annotation};continue;
    }
    let texts:Json[]=[];
    function* flush(){if(texts.length){
      const text=summary?texts.map(part=>field(part as RecordValue,'text')).join('\n'):undefined;
      yield row('response_item',{type:'message',role:role==='system'?'developer':role,content:texts,...(summary?{capsuleCompactionContext:true}:{})});texts=[];
      if(desktopTime&&importedContextOnly&&!importedContextDisplayed&&text?.trim()){
        yield row('event_msg',{type:'user_message',message:importedContextPrefix+text,local_images:[],text_elements:[],
          capsuleImportedContext:{version:1,kind:'compaction-summary'}});
        importedContextDisplayed=true;
        changes.push('Published imported compacted context as a marked display copy for Codex history listing. Model response items are unchanged.');
      }
    }}
    for(const block of content) {
      if(!record(block))reject('CODEX_INVALID_CONTENT','expected object');
      if(block.type==='text')texts.push({type:role==='assistant'?'output_text':'input_text',text:field(block,'text')});
      else if(block.type==='image'&&role==='user')texts.push(imageInput(block));
      else if(block.type==='toolCall') {
        yield* flush();
        const name=field(block,'name'),id=field(block,'id'),args=block.arguments;
        const kind=name==='apply_patch'?'custom_tool_call':'function_call';
        pending.set(id,{kind,name});
        yield row('response_item',{type:kind,name,call_id:id,...(kind==='custom_tool_call'&&record(args)?{input:field(args,'input')}:{arguments:JSON.stringify(args)})});
      } else if(block.type==='thinking') {
        yield* flush();
        if(record(block.codexReasoning))yield row('response_item',block.codexReasoning);
        else {
          const summary=typeof block.thinking==='string'?block.thinking:'';
          if(summary)yield row('response_item',{type:'reasoning',summary:[{type:'summary_text',text:summary}]});
          changes.push('Original provider reasoning metadata stays in source-native.jsonl. Readable summary retained.');
        }
        // Codex's legacy history reader hydrates UI reasoning from events,
        // independently of the provider-facing response_item kept above.
        if(desktopTime && typeof block.thinking==='string' && block.thinking.trim())
          yield row('event_msg',{type:'agent_reasoning',text:block.thinking});
      } else reject('CODEX_UNKNOWN_CONTENT',String(block.type));
    }
    yield* flush();
    if(desktopTime && role==='assistant'){
      const text=content.filter(part=>record(part)&&part.type==='text').map(part=>(part as RecordValue).text).join('\n');
      if(text)yield row('event_msg',{type:'agent_message',message:text});
    }
    if(submitted)yield row('event_msg',{type:'user_message',message:content.flatMap(part=>record(part) && part.type==='text' ? [humanInput(part.text)].filter(Boolean):[]).join('\n'),
      ...(images.length?{images:images.map(part=>imageInput(part).image_url)}:{}),local_images:[],text_elements:[]});
  }
  if(turn)yield row('event_msg',{type:'task_complete',turn_id:turn,last_agent_message:null});
  if(pending.size)reject('CODEX_UNFLUSHED_TURN','unresolved imported call');
  if(importedContextDisplayed)yield row('event_msg',{type:'context_compacted',capsuleImportedContext:{version:1,kind:'context-seal'}});
}
