// Register the restored conversation as an interactive thread of the receiving
// Codex installation. Preserve the original metadata in its source capsule.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parse} from 'smol-toml';
import {isCodexWebSearchAction} from '../../codex-rollout.ts';
import {canonical} from '../../object-format.ts';
import type {Json,RecordValue} from '../../types.ts';

function configuredProvider(home:string):string {
  let text:string;
  try {text=readFileSync(join(home,'config.toml'),'utf8');}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return 'openai';throw error;}
  // Only the provider identifier enters the rollout. A parser error can contain
  // an excerpt of the user's configuration, so do not relay its text.
  let config;
  try {config=parse(text);} catch {throw new Error('Cannot read Codex config.toml. Repair its TOML syntax and retry the import.');}
  const profile=typeof config.profile==='string'?config.profile:undefined;
  const named=profile && typeof config.profiles==='object' && config.profiles!==null && Object.hasOwn(config.profiles,profile)
    ? (config.profiles as Record<string,unknown>)[profile]:undefined;
  const provider=(named && typeof named==='object' && 'model_provider' in named ? named.model_provider:undefined) ?? config.model_provider ?? 'openai';
  if(typeof provider!=='string' || !provider.trim())throw new Error('Codex config.toml needs a nonempty model_provider identifier.');
  return provider;
}

function object(value:Json|undefined):value is RecordValue{
  return !!value && typeof value==='object' && !Array.isArray(value);
}

// Earlier sanitizers could insert a credential marker into a Fernet token.
// Codex rejects that token on continuation. Keep the archived source intact
// and omit the affected opaque reasoning item only in the receiver rollout.
function corruptedReasoning(item:Json|undefined):boolean {
  return object(item) && item.type==='reasoning' && typeof item.encrypted_content==='string' &&
    /^gAAAA[A-Za-z0-9_-]*(?:\[REDACTED\][A-Za-z0-9_-]*)+={0,2}$/.test(item.encrypted_content);
}

export function repairCodexReasoningRow(row:RecordValue,changes:string[]):RecordValue|undefined {
  const payload=row.payload;
  const note='Omitted previously redacted Codex reasoning ciphertext from the receiver history. The saved image retains the original reasoning record.';
  if(row.type==='response_item' && corruptedReasoning(payload)){
    if(!changes.includes(note))changes.push(note);
    // Frozen paginated ancestors require continuous row ordinals. Keep a
    // native warning in that slot; it has no model-history contribution.
    return row.ordinal===undefined?undefined:{...row,type:'event_msg',payload:{type:'warning',message:note}};
  }
  if(row.type==='compacted' && object(payload) && Array.isArray(payload.replacement_history)){
    const items=payload.replacement_history.filter(item=>!corruptedReasoning(item));
    if(items.length!==payload.replacement_history.length){
      if(!items.length)throw new Error('Cannot restore a Codex checkpoint containing only damaged reasoning');
      if(!changes.includes(note))changes.push(note);
      const metadata=payload.replacement_history_metadata;
      const retained=Array.isArray(metadata)?metadata.filter((_,index)=>!corruptedReasoning((payload.replacement_history as Json[])[index])):undefined;
      return {...row,payload:{...payload,replacement_history:items,...(retained?{replacement_history_metadata:retained}:{})}};
    }
  }
  return row;
}
export function* repairCodexReasoningRows(rows:Iterable<RecordValue>,changes:string[]){
  for(const row of rows){
    const repaired=repairCodexReasoningRow(row,changes);
    if(repaired)yield repaired;
  }
}

const toolDisplays=new Set(['web_search_end','patch_apply_end','mcp_tool_call_end','image_generation_end','view_image_tool_call']);

function fileChange(change:Json):boolean {
  if(!object(change))return false;
  if(change.type==='add'||change.type==='delete')return typeof change.content==='string';
  return change.type==='update'&&typeof change.unified_diff==='string'&&
    (change.move_path==null||typeof change.move_path==='string');
}

function toolEvent(item:RecordValue,turn:Json):RecordValue|undefined {
  const {id,status,duration}=item;
  if(typeof id!=='string'||!id)return;
  const identity={call_id:id,...(typeof turn==='string'?{turn_id:turn}:{})};
  switch(item.type){
    case 'WebSearch': {
      const {query,action,results}=item;
      if(typeof query!=='string'||!isCodexWebSearchAction(action))return;
      return {type:'web_search_end',call_id:id,query,action,...(Array.isArray(results)?{results}:{})};
    }
    case 'ImageView':
      if(typeof item.path==='string'&&item.path)return {type:'view_image_tool_call',call_id:id,path:item.path};
      return;
    case 'ImageGeneration':
      if(typeof status!=='string'||typeof item.result!=='string')return;
      return {type:'image_generation_end',call_id:id,status,result:item.result,
        ...(typeof item.revised_prompt==='string'?{revised_prompt:item.revised_prompt}:{}),
        ...(typeof item.saved_path==='string'?{saved_path:item.saved_path}:{})};
    case 'FileChange':
      if(!object(item.changes)||!Object.values(item.changes).every(fileChange)||
        typeof status!=='string'||!['completed','failed','declined'].includes(status))return;
      return {type:'patch_apply_end',...identity,changes:item.changes,status,success:status==='completed',
        stdout:typeof item.stdout==='string'?item.stdout:'',stderr:typeof item.stderr==='string'?item.stderr:''};
    case 'McpToolCall': {
      if(typeof item.server!=='string'||typeof item.tool!=='string'||!object(duration)||
        !Number.isSafeInteger(duration.secs)||Number(duration.secs)<0||!Number.isSafeInteger(duration.nanos)||
        Number(duration.nanos)<0||Number(duration.nanos)>=1e9)return;
      const invocation={server:item.server,tool:item.tool,arguments:item.arguments??null,
        ...(typeof item.environment_id==='string'?{environment_id:item.environment_id}:{})};
      const event={type:'mcp_tool_call_end',...identity,invocation,duration};
      if(status==='failed'&&object(item.error)&&typeof item.error.message==='string')
        return {...event,result:{Err:item.error.message}};
      // An MCP server can return a result with isError set for a tool failure.
      if(object(item.result)&&Array.isArray(item.result.content)&&
        (status==='completed'&&item.result.isError!==true||status==='failed'&&item.result.isError===true))
        return {...event,result:{Ok:item.result}};
    }
  }
}

// Paginated histories store the interactive item index in the source app's
// database. Codex's file-backed (legacy) Chat view hydrates these event types.
// The provider-facing response_item and the original completed item both stay.
function chatEvent(item:RecordValue,turn:Json):RecordValue|undefined{
  if(item.type!=='UserMessage'&&item.type!=='AgentMessage')return toolEvent(item,turn);
  if(!Array.isArray(item.content))return;
  const parts=item.content.filter(object);
  if(item.type==='AgentMessage'){
    const message=parts.filter(p=>p.type==='Text' && typeof p.text==='string').map(p=>p.text).join('');
    return message?{type:'agent_message',message,...(item.phase?{phase:item.phase}:{})}:undefined;
  }
  let offset=0;
  const elements:Json[]=[];
  const texts:string[]=[];
  for(const part of parts){
    if(part.type!=='text' || typeof part.text!=='string')continue;
    for(const el of Array.isArray(part.text_elements)?part.text_elements:[]){
      if(object(el) && object(el.byte_range) && typeof el.byte_range.start==='number' && typeof el.byte_range.end==='number')
        elements.push({...el,byte_range:{start:offset+el.byte_range.start,end:offset+el.byte_range.end}});
    }
    texts.push(part.text);offset+=Buffer.byteLength(part.text);
  }
  const images=parts.filter(p=>p.type==='image' && typeof p.image_url==='string').map(p=>p.image_url);
  const local_images=parts.filter(p=>p.type==='local_image' && typeof p.path==='string').map(p=>p.path);
  if(!texts.join('') && !images.length && !local_images.length)return;
  return {type:'user_message',message:texts.join(''),text_elements:elements,images,local_images};
}

export function codexReceiverMetadata(row:RecordValue,home:string,changes:string[]):RecordValue {
  if(row.type!=='session_meta'||!object(row.payload))throw new Error('Codex import needs session metadata');
  changes.push('Registered the complete frozen Codex lineage with isolated rollout identities.');
  return {...row,payload:{...row.payload,model_provider:configuredProvider(home),source:'cli'}};
}

export function* codexReceiverRows(rows:Iterable<RecordValue>,home:string,changes:string[]){
  const provider=configuredProvider(home);
  let header:RecordValue|undefined;
  let paginated=false;
  // Some releases interleave both kinds of display event. Pair occurrences
  // within the same turn in either order without retaining the chat text.
  const counts=new Map<string,number>();
  function shouldEmit(event:RecordValue,derived:boolean){
    let value:string;
    // A native event can have extra metadata, even if the call IDs match.
    // Only suppress equivalent display copies.
    if(toolDisplays.has(String(event.type)))value=canonical(event);
    else if(event.type==='user_message'||event.type==='agent_message')
      value=JSON.stringify([event.message,event.phase??'',event.images??[],event.local_images??[]]);
    else return true;
    const key=String(event.type)+createHash('sha256').update(value).digest('hex');
    const difference=counts.get(key)??0;
    const next=difference+(derived?1:-1);
    if(next===0)counts.delete(key);else counts.set(key,next);
    return derived?difference>=0:difference<=0;
  }
  for(const row of rows){
    const payload=row.payload;
    if(!header){
      if(row.type!=='session_meta' || !object(payload))throw new Error('Codex Desktop import needs a rollout header.');
      header=payload;
      paginated=header.history_mode==='paginated';
      if(paginated)changes.push('Materialized the Codex conversation as file-backed chat history for the new session.');
      if(header.model_provider!==provider || header.source!=='cli')
        changes.push('Registered the imported conversation with the receiving Codex provider '+provider+' as an interactive thread.');
      yield {...row,payload:{...header,model_provider:provider,source:'cli',...(paginated?{history_mode:'legacy'}:{})}};
      continue;
    }
    if(row.type==='event_msg' && object(payload)){
      if(paginated && (payload.type==='task_started'||payload.type==='turn_started'))counts.clear();
      if(paginated && !shouldEmit(payload,false))continue;
      const rebind=typeof header.forked_from_id==='string' && payload.thread_id===header.forked_from_id;
      const settings=payload.type==='thread_settings_applied' && object(payload.thread_settings)?payload.thread_settings:undefined;
      yield rebind || settings ? {...row,payload:{...payload,...(rebind?{thread_id:header.id}:{}),
        ...(settings?{thread_settings:{...settings,model_provider_id:provider}}:{})}} : row;
      if(paginated && payload.type==='item_completed' && object(payload.item)){
        const event=chatEvent(payload.item,payload.turn_id);
        if(event && shouldEmit(event,true))yield {...row,payload:event};
      }
    }else yield row;
  }
}
