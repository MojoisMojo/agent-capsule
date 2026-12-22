import type {RecordValue} from '../../types.ts';

// Durable records are independent of Chord's SQL representation. Never forward
// data, byTaskId, provider envelopes or tool payloads to the archive writer.
export function check(condition:unknown,reason='invalid Durable record'):asserts condition {
  if(!condition)throw new Error('Pi Roam: '+reason);
}
export function object(value:unknown):RecordValue {
  check(value && typeof value==='object' && !Array.isArray(value));
  return value as RecordValue;
}
export function id(value:unknown):number {
  check(typeof value==='number' && Number.isSafeInteger(value) && value>0);
  return value;
}
export function decode(value:unknown):RecordValue {
  check(typeof value==='string');
  try{return object(JSON.parse(value));}
  catch{throw new Error('Pi Roam: invalid JSON record');}
}

export function ancestry(main:number,read:(conversation:number)=>RecordValue) {
  const segments:{conversation:number;through:number}[]=[];
  const seen=new Set<number>();
  let conversation=id(main),through=Number.MAX_SAFE_INTEGER;
  for(;;){
    check(!seen.has(conversation) && seen.size<256,'cyclic or excessive fork ancestry');
    seen.add(conversation);
    const record=read(conversation);
    check(record.id===conversation,'conversation identity mismatch');
    segments.push({conversation,through});
    if(record.parent===undefined)break;
    const parent=object(record.parent);
    through=Math.min(through,id(parent.at));
    conversation=id(parent.conversationId);
  }
  return segments.reverse();
}

const kinds=new Map([
  ['pi.user','user'],['pi.harness.input','user'],['pi.reset','user'],['pi.compaction','user'],
  ['pi.system','system'],['pi.assistant','assistant'],['pi.tool-result','toolResult'],
]);

function parts(message:RecordValue){
  if(typeof message.content==='string')return [{type:'text',text:message.content}];
  check(Array.isArray(message.content),'invalid message content');
  return message.content.map(object);
}

// Roam inputDraft puts the sender and optional shared chat digest before
// the author's words, followed by one expansion per mention. Only take said.
function said(entry:RecordValue,content:RecordValue[]){
  const data=object(entry.data);
  check(object(data.author).kind==='person','unsupported non-person input');
  const mentions=data.mentions??[];
  check(Array.isArray(mentions));
  let extra=0;
  for(const mention of mentions){
    const count=object(mention).blocks;
    check(typeof count==='number' && Number.isSafeInteger(count) && count>=0);
    extra+=count;
  }
  const start=data.chat===undefined?1:2;
  check(content.length===start+1+extra && content[start].type==='text','invalid authored input');
  return [content[start]];
}

export interface Transcript {
  messages:RecordValue[];
  // Temporary file selection evidence only. Never serialized as chat.
  paths:{turn:number;path:string}[];
  media:boolean;
}

export function activeTranscript(entries:RecordValue[]):Transcript {
  const index=new Map<number,number>();
  let start=0,marker:RecordValue|undefined;
  for(const [i,entry] of entries.entries()){
    const key=id(entry.id);
    check(typeof entry.kind==='string' && entry.kind && (!i || key>id(entries[i-1].id)),'invalid entry order');
    index.set(key,i);
    if(entry.kind==='pi.reset')check(entry.head===key,'invalid reset');
    if(entry.kind==='pi.compaction')check(entry.head!==undefined,'missing compaction boundary');
    if(entry.head!==undefined){
      const offset=index.get(id(entry.head));
      check(offset!==undefined && offset>=start,'missing or stale context head');
      marker=entry;
      start=offset;
    }
  }

  // Durable deriveRange applies the newest edit per target, including edits
  // on a superseded marker still inside the range. Only the latest marker
  // contributes model messages, before the retained non-marker entries.
  const range=entries.slice(start),edits=new Map<number,RecordValue[]>();
  for(const entry of range){
    if(entry.edits===undefined)continue;
    check(Array.isArray(entry.edits));
    for(const value of entry.edits){
      const edit=object(value),target=id(edit.target);
      check(index.has(target) && target<id(entry.id),'invalid edit target');
      if(edit.action==='omit')edits.set(target,[]);
      else{
        check(edit.action==='replace' && Array.isArray(edit.messages),'unknown context edit');
        edits.set(target,edit.messages.map(object));
      }
    }
  }
  const active=marker?[marker,...range.filter(entry=>entry.head===undefined)]:range;
  const result:Transcript={messages:[],paths:[],media:false};
  const pending=new Set<string>();
  let turn=0,answered=false;
  for(const entry of active){
    const replacement=edits.get(id(entry.id));
    const expected=kinds.get(String(entry.kind));
    if(!replacement && entry.model===undefined && !expected)continue; // display-only activity
    const model=replacement??(entry.model===undefined && entry.kind==='pi.reset'?[]:entry.model);
    check(Array.isArray(model) && (replacement || model.length===1 || entry.kind==='pi.reset'),'missing entry model');
    for(const item of model){
      const message=object(item),role=message.role;
      check(expected && role===expected,'unsupported model entry');
      if(role==='system')continue;
      if(role==='toolResult'){
        check(typeof message.toolCallId==='string' && pending.delete(message.toolCallId),'unmatched tool result');
        continue;
      }
      if(role==='assistant'){
        if(['aborted','error','deferred'].includes(String(message.stopReason)))continue;
        check(!pending.size,'incomplete tool round');
        check(['stop','length','toolUse'].includes(String(message.stopReason)),'unsupported assistant state');
      }
      const blocks=parts(message);
      const visible=entry.kind==='pi.harness.input' && !replacement?said(entry,blocks):blocks;
      const content:RecordValue[]=[];
      const summary=entry.kind==='pi.compaction' || entry.kind==='pi.reset';
      if(role==='user' && !summary){turn++;answered=false;}
      for(const part of visible){
        if(part.type==='text'){
          check(typeof part.text==='string');
          if(part.text.trim())content.push({type:'text',text:part.text});
        }else if(part.type==='image')result.media=true;
        else if(role==='assistant' && part.type==='toolCall'){
          check(typeof part.id==='string' && part.id && !pending.has(part.id),'invalid tool call');
          pending.add(part.id);
          const path=object(part.arguments).path;
          if(['read','write','edit'].includes(String(part.name)) && typeof path==='string')
            result.paths.push({turn,path});
        }else check(role==='assistant' && (part.type==='thinking' || part.type==='redactedThinking'),'unsupported message block');
      }
      if(role==='assistant'){
        check((message.stopReason==='toolUse')===!!pending.size,'incomplete assistant response');
        answered=!pending.size && content.length>0;
      }else check(content.length,'input has no portable text');
      if(content.length)result.messages.push({role,content,...(summary?{capsuleCompactionContext:true}:{})});
    }
  }
  check(answered && !pending.size && result.messages[0]?.role==='user','incomplete main conversation');
  return result;
}
