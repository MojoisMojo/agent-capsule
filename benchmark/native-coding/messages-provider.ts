import type {PlannedCall} from './cases.ts';

// The deterministic coding provider emits no signed reasoning. A received
// signature therefore cannot have originated from this provider.
export function validateReplayHistory(messages:any[]):void {
  let pending=new Set<string>();
  for (const message of messages) {
    const blocks=Array.isArray(message.content)?message.content:[];
    const previous=pending;
    pending=new Set();
    for(const block of blocks) {
      if(block.type==='thinking'||block.type==='redacted_thinking'||block.signature!==undefined)
        throw new Error('Unrecognized signed thinking in the replay provider context');
      if(block.type==='tool_result' && (message.role!=='user'||!previous.delete(block.tool_use_id)))
        throw new Error('Orphan tool_result');
      if(block.type==='tool_use'){
        if(message.role!=='assistant'||typeof block.id!=='string'||pending.has(block.id)) throw new Error('Invalid tool_use identity');
        pending.add(block.id);
      }
    }
    if(previous.size)throw new Error('Missing adjacent tool_result');
  }
  if(pending.size)throw new Error('Unresolved tool_use');
}

export function messagesEvents(step:PlannedCall|string,id:string,model:string) {
  const event=(type:string,data:object)=>'event: '+type+'\ndata: '+JSON.stringify({type,...data})+'\n\n';
  const tool=typeof step!=='string', usage={input_tokens:10,output_tokens:3};
  const start=tool?{type:'tool_use',id:'toolu_'+id,name:step.name,input:{}}:{type:'text',text:''};
  const delta=tool?{type:'input_json_delta',partial_json:JSON.stringify(step.args)}:{type:'text_delta',text:step};
  return [
    event('message_start',{message:{id:'msg_'+id,type:'message',role:'assistant',model,content:[],stop_reason:null,stop_sequence:null,usage}}),
    event('content_block_start',{index:0,content_block:start}),event('content_block_delta',{index:0,delta}),
    event('content_block_stop',{index:0}),event('message_delta',{delta:{stop_reason:tool?'tool_use':'end_turn',stop_sequence:null},usage}),
    event('message_stop',{}),
  ].join('');
}
