import {processReceipt,claudeProcessContent} from '../../process-status.ts';
import {sessionTitle} from '../../desktop-text.ts';
import {createHash} from 'node:crypto';
import type {Json,RecordValue} from '../../types.ts';
import {verifiedVersions} from '../../harness-compatibility.ts';

function object(value:Json):value is RecordValue {return !!value && typeof value==='object' && !Array.isArray(value);}

// Incoming history has no Claude provider signature or request archive. The
// first real Claude continuation creates its own native request and billing metadata.
export function* claudeFromView(messages:Iterable<RecordValue>,cwd:string,sessionId:string,changes:string[]):Generator<RecordValue> {
  let parentUuid:string|null=null;
  let index=0,title='',hasSummary=false;
  const pending=new Set<string>();
  for (const input of messages) {
    const id=createHash('sha256').update(sessionId+'/import/'+index++).digest('hex');
    const uuid=[id.slice(0,8),id.slice(8,12),'8'+id.slice(13,16),'a'+id.slice(17,20),id.slice(20,32)].join('-');
    const role=input.role==='toolResult'||input.role==='system'?'user':input.role;
    if (role!=='user' && role!=='assistant') throw new Error('Unsupported Claude import role');
    const parts=typeof input.content==='string'?[{type:'text',text:input.content}]:input.content;
    if (!Array.isArray(parts)) throw new Error('Claude import requires message blocks');
    let content:RecordValue[]=[];
    for (const part of parts as Json[]) {
      if (!object(part)) throw new Error('Invalid Claude import block');
      if (part.type==='text' && typeof part.text==='string') content.push({type:'text',text:part.text});
      else if (part.type==='toolCall' && role==='assistant' && typeof part.id==='string' && typeof part.name==='string' && object(part.arguments)){
        if (pending.has(part.id)) throw new Error('Duplicate incoming Claude tool ID');
        pending.add(part.id);
        content.push({type:'tool_use',id:part.id,name:part.name,input:part.arguments});
      } else throw new Error('Unsupported incoming Claude block '+String(part.type));
    }
    if (input.role==='toolResult') {
      if (typeof input.toolCallId!=='string' || !pending.delete(input.toolCallId)) throw new Error('Unpaired incoming Claude tool result');
      content=claudeProcessContent(input,content);
      content=[{type:'tool_result',tool_use_id:input.toolCallId,content,is_error:input.isError===true}];
    } else if (pending.size && role==='user') throw new Error('Incoming Claude history interrupted an open tool call');
    if (input.role==='system') content.unshift({type:'text',text:'[Project instructions captured from the source harness]'});
    if (!content.length) continue;
    // A locally synthesized assistant message has one transcript row. Reuse its
    // deterministic UUID as the local message identity.
    const message:RecordValue=role==='assistant' ? {id:uuid,type:'message',role,content,model:'capsule-import',
      stop_reason:content.some(b=>b.type==='tool_use')?'tool_use':'end_turn',stop_sequence:null,usage:{input_tokens:0,output_tokens:0}} : {role,content};
    const summary=input.role==='user' && input.capsuleCompactionContext===true;
    if(summary)hasSummary=true;
    if(!summary && !title && input.role==='user' && (title=sessionTitle(input.content)))
      yield {type:'custom-title',customTitle:title,sessionId};
    yield {type:role,...(summary ? {isMeta:true,capsuleCompactionContext:true} : input.role==='system' ? {isMeta:true} : {}),uuid,parentUuid,sessionId,cwd,version:verifiedVersions.claude,isSidechain:false,userType:'external',
      timestamp:'2000-01-01T00:00:00.000Z',agentGoImport:1,message,
      ...(input.role==='toolResult' && input.toolName==='Bash'?processReceipt(input):{})};
    parentUuid=uuid;
  }
  if (pending.size) throw new Error('Claude import ended with unresolved tool calls');
  // Claude's picker requires a title when no human utterance survived compaction.
  if(hasSummary && !title)yield {type:'custom-title',customTitle:'Imported context',sessionId};
  changes.push('Rendered source history as Claude transcript rows with paired native tool blocks and fresh message identities.');
}

// A provider signature attests to a particular context. An edited prefix cannot
// reuse it. Readable reasoning stays in a supported block or labeled history
// text; opaque bytes stay in the archive. No signed target state is synthesized.
export function* unsignedHandoff(messages:Iterable<RecordValue>,changes:string[],targetSupportsReasoning=false):Generator<RecordValue> {
  for (const row of messages) {
    if (row.role!=='assistant' || !Array.isArray(row.content)) {yield row;continue;}
    const copy={...row};
    delete copy.replayState;
    const content:Json[]=row.content.flatMap((part:Json):Json[]=>{
      if(!object(part)) return [part];
      if(part.type==='thinking'){
        const text=typeof part.thinking==='string'?part.thinking:'';
        if(part.redacted || !text.trim()){
          const notice='Unreadable source reasoning remains in the source archive.';
          if(!changes.includes(notice))changes.push(notice);
          return [];
        }
        const notice=targetSupportsReasoning
          ?'Kept readable source reasoning without provider-bound signatures. The original block remains in the source archive.'
          :'Kept readable source reasoning as labeled text. Provider-bound signatures remain in the source archive.';
        if(!changes.includes(notice))changes.push(notice);
        return targetSupportsReasoning ? [{type:'thinking',thinking:text}] : [{type:'text',text:'[Source reasoning]\n'+text}];
      }
      const value={...part};
      for(const key of ['thinkingSignature','thoughtSignature','textSignature','signature']) delete value[key];
      return [value];
    });
    if(content.length)yield {...copy,content};
  }
}
