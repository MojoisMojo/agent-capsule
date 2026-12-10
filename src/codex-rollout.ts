import {desktopMessages,humanInput} from './desktop-text.ts';
import {codexBuiltinName,codexBuiltinNames} from './codex-builtins.ts';
import {groupCodexCalls} from './codex-calls.ts';
import {closeSync, existsSync, realpathSync,unlinkSync, openSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,dirname,isAbsolute,join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {inside} from './paths.ts';
import {assertStamp, MAX_SESSION_RECORD_BYTES, rowsFromFile, stamp,writeAll} from './session-io.ts';
import {openMessageOutput,type CaptureSpool} from './session-spool.ts';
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
  while(!existsSync(path)){suffix.unshift(basename(path));path=dirname(path);}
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
export function validateCodexRow(row: unknown, first: boolean): RecordValue {
  if(!record(row)||typeof row.timestamp!=='string'||!Number.isFinite(Date.parse(row.timestamp))||!record(row.payload)) reject('CODEX_INVALID_ENVELOPE','timestamp and payload required');
  const p=row.payload;
  if(first) {
    if(row.type!=='session_meta'||!uuid.test(field(p,'id'))||!field(p,'cwd')||!field(p,'originator')||!field(p,'timestamp')) reject('CODEX_INVALID_HEADER','expected rollout session_meta');
    if (p.history_base!=null) reject('CODEX_EXTERNAL_HISTORY_BASE','rollout depends on an inherited prefix in another file; choose a self-contained checkpoint');
    if (p.schema_version !== undefined || p.rollout_version !== undefined) reject('CODEX_UNKNOWN_FORMAT','unrecognized explicit rollout format');
    if(versionTier('codex',p.cli_version)==='unsupported') reject('CODEX_UNSUPPORTED_VERSION',String(p.cli_version));
  } else if(row.type==='session_meta')reject('CODEX_INVALID_HEADER','duplicate session metadata');
  else if(!['response_item','compacted','turn_context','event_msg','world_state','inter_agent_communication_metadata','token_usage_record'].includes(String(row.type)) && !peripheralMetadata(row.type,p)) reject('CODEX_UNKNOWN_ROLLOUT_ITEM',String(row.type));
  if(row.type==='event_msg'&&!observedEvents.has(String(p.type))&&!metricEvent(p)&&!declarativeItem(p))reject('CODEX_UNSUPPORTED_EVENT',String(p.type));
  if(row.type==='response_item'&&!declarativeItem(p)&&!['message','agent_message','compaction','reasoning','function_call','custom_tool_call','function_call_output','custom_tool_call_output'].includes(String(p.type)))
    reject('CODEX_UNSUPPORTED_RESPONSE_ITEM',String(p.type));
  return p;
}
const observedEvents = new Set(('task_started turn_started task_complete turn_complete token_count agent_message user_message agent_reasoning agent_reasoning_raw_content context_compacted exec_command_begin exec_command_end exec_command_output_delta terminal_interaction patch_apply_begin patch_apply_end turn_diff item_started item_completed plan_update warning error stream_error turn_aborted web_search_begin web_search_end mcp_tool_call_begin mcp_tool_call_end view_image_tool_call agent_reasoning_section_break agent_message_delta model_reroute thread_name_updated thread_goal_updated thread_settings_applied').split(' '));

// Extra event variants have semantics unless their entire shape describes
// numerical telemetry. Opaque history edits and compressed frames stay closed.
function metricEvent(p:RecordValue):boolean {
  return typeof p.type==='string' && /^telemetry[._][a-z][a-z0-9_]{0,63}$/.test(p.type)
    && Object.keys(p).every(key=>key==='type' || key==='metrics') && record(p.metrics)
    && Object.values(p.metrics).every(value=>typeof value==='number' && Number.isFinite(value));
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

export function projectCodexItem(p:RecordValue,pending:Map<string,string>,emit:(value:RecordValue)=>void) {
  const time=0;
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
      return reject('CODEX_UNKNOWN_CONTENT',String(item.type));
    });
    for(const message of desktopMessages([{role:role==='developer'?'system':role,content,timestamp:time,...(role==='user' && p.capsuleCompactionContext===true ? {capsuleCompactionContext:true} : {}),...(role==='assistant'?{stopReason:'stop'}:{})}]))emit(message);
  } else if(p.type==='reasoning'){
    const parts=Array.isArray(p.summary)&&p.summary.length?p.summary:p.content??p.summary??[];
    if(!Array.isArray(parts))reject('CODEX_INVALID_REASONING','expected text blocks');
    const summary=parts.map(item=>record(item)?field(item,'text'):reject('CODEX_INVALID_REASONING','summary text')).join('\n');
    emit({role:'assistant',content:[{type:'thinking',thinking:summary,codexReasoning:p}],timestamp:time,stopReason:'stop'});
  } else if(p.type==='function_call'||p.type==='custom_tool_call') {
    const id=field(p,'call_id'),name=field(p,'name');
    if(!id || !name)reject('CODEX_INVALID_FIELD','tool name and call_id must be nonempty');
    if(pending.has(id))reject('CODEX_DUPLICATE_CALL',id);
    let args:unknown;
    if(p.type==='custom_tool_call') args={input:field(p,'input')};
    else try {args=JSON.parse(field(p,'arguments'));} catch {reject('CODEX_MALFORMED_ARGUMENTS',name);}
    if(!record(args))reject('CODEX_MALFORMED_ARGUMENTS',name);
    const qualified=typeof p.namespace==='string'?p.namespace+'.'+name:name;
    const toolName=codexBuiltinName(qualified) ?? qualified;
    pending.set(id,toolName);
    emit({role:'assistant',content:[{type:'toolCall',id,name:toolName,arguments:args}],timestamp:time,stopReason:'toolUse'});
  } else if(p.type==='function_call_output'||p.type==='custom_tool_call_output') {
    const id=field(p,'call_id'),name=pending.get(id);
    if(!name)reject('CODEX_UNPAIRED_OUTPUT',id);
    pending.delete(id);
    const result=p.output;
    const content=typeof result==='string'?[{type:'text',text:result}]:Array.isArray(result)?result.map(block=>record(block)&&['input_text','output_text'].includes(String(block.type))?{type:'text',text:field(block,'text')}:block):reject('CODEX_INVALID_OUTPUT',id);
    const isError=typeof result==='string'&&(/(?:Process exited with code |^Exit code: )(?!0\b)-?\d+/m.test(result)||/^apply_patch verification failed/.test(result));
    emit({role:'toolResult',toolName:name,toolCallId:id,content,isError,timestamp:time});
  } else reject('CODEX_UNSUPPORTED_RESPONSE_ITEM',String(p.type));
}

export function replacementItems(p:RecordValue):RecordValue[] {
  if(Array.isArray(p.replacement_history) && p.replacement_history.every(record))return p.replacement_history;
  if(p.replacement_history==null && typeof p.message==='string' && p.message.trim())
    return [{type:'message',role:'user',capsuleCompactionContext:true,content:[{type:'input_text',text:p.message}]}];
  return reject('CODEX_LEGACY_COMPACTION','cannot reconstruct compacted context: missing readable summary or valid replacement history');
}

export function captureCodexSpool(session: string, directory: string, originalSession=session): CaptureSpool {
  const sourceStamp=stamp(session), nativePath=join(directory,'native.jsonl'),messagesPath=join(directory,'messages.jsonl');
  const headerPath=join(directory,'header.json'),modelPath=join(directory,'model.json');
  const native=openSync(nativePath,'wx',0o600);
  const ungroupedPath=join(directory,'source-messages.jsonl');
  let messages=openSync(ungroupedPath,'wx',0o600);
  const pending=new Map<string,string>();
  const extensions:{nativeExtensions?:NativeExtension[]}={};
  const notes:string[]=[];
  const peripheral=new PeripheralEventLog();
  let sourceVersion:string=CODEX_VERSION;
  let header:RecordValue|undefined, model:RecordValue={}, openTurn=false;
  const emit=(row:RecordValue)=>writeAll(messages,JSON.stringify(row)+'\n');

  try {
    for(const row of rowsFromFile(session)) {
      const p=validateCodexRow(row,!header);
      writeAll(native,JSON.stringify(row)+'\n');
      if(row.type==='session_meta') {
        sourceVersion=field(p,'cli_version');
        notes.push('Official Codex '+sourceVersion+' rollout. Receiver supplies executable tools and authorization.');
        if(Array.isArray(p.dynamic_tools) && p.dynamic_tools.some(tool=>record(tool) && (tool.annotations!==undefined || tool.annotation!==undefined)))
          recordExtension(extensions,'tool-annotations');
        const dynamic=Array.isArray(p.dynamic_tools)?p.dynamic_tools.filter(record).map(tool=>String(tool.name)):[];
        const base=record(p.base_instructions)?field(p.base_instructions,'text'):'';
        const sessions=dirname(dirname(dirname(dirname(resolve(originalSession)))));
        header={systemPrompt:base,...(sessions.endsWith('/sessions')?{agentGoCodexHome:dirname(sessions)}:{}),agentGoToolDialect:{version:1,harness:'codex',provenance:'pinned-rollout',builtins:[...codexBuiltinNames],custom:dynamic}};
        model={provider:p.model_provider??'openai',api:'openai-responses'};
      } else if(row.type==='turn_context') {
        model={...model,...(typeof p.model==='string'?{modelId:p.model}:{}),...(p.effort?{effort:p.effort}:{})};
      } else if(row.type==='response_item') {
        if(declarativeItem(p)||p.type==='compaction'){
          recordExtension(extensions,'ignorable-event');
          if(!['additional_tools','configuration_update','compaction'].includes(String(p.type)))peripheral.record(String(p.type));
        }
        projectCodexItem(p,pending,emit);
      }
      else if(row.type==='compacted') {
        const replacement=replacementItems(p);
        if(!Array.isArray(p.replacement_history)){
          const note='Legacy compaction provided a readable summary without a replacement list. The cross-harness view resumes from that summary.';
          if(!notes.includes(note))notes.push(note);
        }
        closeSync(messages);messages=openSync(ungroupedPath,'w',0o600);pending.clear();
        for(const item of replacement)projectCodexItem(item,pending,emit);
      } else if(row.type==='event_msg') {
        const kind=field(p,'type');
        if(metricEvent(p))recordExtension(extensions,'telemetry-event');
        else if(!observedEvents.has(kind)){recordExtension(extensions,'ignorable-event');peripheral.record(kind);}
        if(kind==='task_started'||kind==='turn_started')openTurn=true;
        if(['task_complete','turn_complete','turn_aborted'].includes(kind))openTurn=false;
      } else {
        recordExtension(extensions,'ignorable-event');
        if(!['world_state','inter_agent_communication_metadata','token_usage_record'].includes(String(row.type)))peripheral.record(String(row.type));
      }
    }
    notes.push(...peripheral.notes());
    if(!header)reject('CODEX_INVALID_HEADER','empty rollout');
    if(openTurn||pending.size)reject('CODEX_UNFLUSHED_TURN','complete or cancel the active turn before saving');
    assertStamp(session,sourceStamp);
    writeFileSync(headerPath,JSON.stringify(header),{mode:0o600});
    writeFileSync(modelPath,JSON.stringify(model),{mode:0o600});
  } finally {closeSync(native);closeSync(messages);}
  const spool:CaptureSpool={version:1,harness:'codex',harnessVersion:sourceVersion,...extensions,directory,nativePath,messagesPath,headerPath,modelPath,notes,sourceStamp,
    memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'disk-backed',metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  const output=openMessageOutput(spool);
  try {
    for(const row of groupCodexCalls(rowsFromFile(ungroupedPath))){
      if(row.role==='user' && row.capsuleCompactionContext===true){
        const {capsuleCompactionContext,...message}=row;
        output.emit(message,{capsuleCompactionContext:true});
      }else output.emit(row);
    }
  }finally{output.close();}
  unlinkSync(ungroupedPath);
  return spool;
}

// Only host-submitted input identifies a human turn: role=user response
// items can also carry injected environment and project instructions.
export function codexSubmittedUser(event:RecordValue):{text:string;media:boolean}|undefined {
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
  const pending=new Map<string,string>();
  function* flushUser():Generator<RecordValue>{
    if(!submitted)return;
    yield {role:'user',content:[{type:'text',text:submitted.text}],timestamp:0,...(submitted.media?{teachingMedia:true}:{})};
    submitted=undefined;
  }
  for(const row of rows){
    const item=validateCodexRow(row,first);first=false;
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
      projectCodexItem(item,pending,message=>emitted.push(message));
      if(emitted.length){yield* flushUser();yield* emitted;}
    }
  }
  yield* flushUser();
  if(pending.size)reject('CODEX_UNFLUSHED_TURN','incomplete teaching tool lifecycle');
}

export const codexTimestamp='2000-01-01T00:00:00.000Z';
export function codexRecord(type:string,payload:RecordValue):RecordValue {return {timestamp:codexTimestamp,type,payload};}
export function* codexFromView(messages:Iterable<RecordValue>,cwd:string,sessionId:string,changes:string[],desktopTime?:string):Generator<RecordValue> {
  const row=(type:string,payload:RecordValue)=>({timestamp:desktopTime??codexTimestamp,type,payload});
  yield row('session_meta',{id:codexId(sessionId),timestamp:desktopTime??codexTimestamp,cwd,originator:desktopTime?'agent-capsule':'codex_exec',cli_version:CODEX_VERSION,source:desktopTime?'cli':'exec'});
  let turn:string|undefined,ordinal=0;
  const pending=new Map<string,string>();
  for(const message of messages) {
    const role=String(message.role);
    const content:Json=typeof message.content==='string'?[{type:'text',text:message.content}]:message.content;
    if(!Array.isArray(content))reject('CODEX_INVALID_MESSAGE',role);
    const summary=role==='user' && message.capsuleCompactionContext===true;
    const submitted=role==='user' && !summary?humanInput(content):'';
    if(desktopTime && submitted){
      if(turn)yield row('event_msg',{type:'task_complete',turn_id:turn,last_agent_message:null});
      turn=codexId(sessionId+'-turn-'+(++ordinal));
      yield row('event_msg',{type:'task_started',turn_id:turn});
    }
    if(role==='toolResult') {
      const id=field(message,'toolCallId'), kind=pending.get(id);
      if(!kind)reject('CODEX_UNPAIRED_OUTPUT',id);
      pending.delete(id);
      const output=content.map(block=>record(block)&&block.type==='text'?String(block.text):JSON.stringify(block)).join('\n');
      yield row('response_item',{type:kind+'_output',call_id:id,output});continue;
    }
    let texts:Json[]=[];
    function* flush(){if(texts.length){yield row('response_item',{type:'message',role:role==='system'?'developer':role,content:texts,...(summary?{capsuleCompactionContext:true}:{})});texts=[];}}
    for(const block of content) {
      if(!record(block))reject('CODEX_INVALID_CONTENT','expected object');
      if(block.type==='text')texts.push({type:role==='assistant'?'output_text':'input_text',text:field(block,'text')});
      else if(block.type==='toolCall') {
        yield* flush();
        const name=field(block,'name'),id=field(block,'id'),args=block.arguments;
        const kind=name==='apply_patch'?'custom_tool_call':'function_call';
        pending.set(id,kind);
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
    if(submitted)yield row('event_msg',{type:'user_message',message:content.flatMap(part=>record(part) && part.type==='text' ? [humanInput(part.text)].filter(Boolean):[]).join('\n'),local_images:[],text_elements:[]});
  }
  if(turn)yield row('event_msg',{type:'task_complete',turn_id:turn,last_agent_message:null});
  if(pending.size)reject('CODEX_UNFLUSHED_TURN','unresolved imported call');
}
