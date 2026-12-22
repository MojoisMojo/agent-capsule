import type {NativeReceiverHarness} from '../../src/harnesses/catalog.ts';
import type {Json,RecordValue} from '../../src/types.ts';

// Read the target transcript itself. In particular, Claude tool results have
// role user, DSH repeats tool IDs in lifecycle events, and Codex has an echo
// event stream alongside response_item. Only the chat lane counts as a bubble.
export function nativeSurface(host:NativeReceiverHarness, rows:Iterable<RecordValue>) {
  const conversation: {role:string,text:string}[] = [];
  const calls: {id:string,name:string}[] = [];
  const results: {id:string,text:string}[] = [];
  const textOf = (value:Json) => typeof value==='string' ? value :
    (value as RecordValue[]).filter(b=>['text','input_text','output_text'].includes(String(b.type))).map(b=>b.text).join('');
  const call = (id:Json,name:Json) => calls.push({id:String(id),name:String(name)});
  const result = (id:Json,value:Json) => results.push({id:String(id),text:textOf(value)});
  for (const row of rows) {
    let msg:RecordValue;
    if (host==='pi-roam'){
      conversation.push({role:String(row.role),text:String(row.text)});
      continue;
    } else if (host==='dsh') {
      const data=row.data as RecordValue;
      if(row.type==='tool/call'){call(data.callId,data.name);continue;}
      if(row.type==='tool/result'){const item=data.message as RecordValue; result(item.toolCallId,item.content);continue;}
      if(row.type==='user/message')msg=data;
      else if(row.type==='assistant/message')msg=data.message as RecordValue;
      else continue;
    } else if(host==='codex'){
      if(row.type!=='response_item')continue;
      msg=row.payload as RecordValue;
      if(msg.type==='function_call'){call(msg.call_id,msg.name);continue;}
      if(msg.type==='function_call_output'){result(msg.call_id,msg.output);continue;}
      if(msg.type!=='message')continue;
    } else {
      if(row.isMeta || !row.message)continue;
      msg=row.message as RecordValue;
      if(msg.role==='toolResult'){result(msg.toolCallId,msg.content);continue;}
      if(Array.isArray(msg.content)) for(const block of msg.content as RecordValue[]){
        if(block.type==='tool_use'||block.type==='toolCall')call(block.id,block.name);
        if(block.type==='tool_result')result(block.tool_use_id,block.content);
      }
    }
    if(msg.role!=='user' && msg.role!=='assistant')continue;
    const blocks=msg.content;
    if(Array.isArray(blocks) && blocks.length && !(blocks as RecordValue[]).some(b=>['text','input_text','output_text'].includes(String(b.type))))continue;
    conversation.push({role:msg.role,text:textOf(blocks)});
  }
  return {conversation,calls,results};
}
