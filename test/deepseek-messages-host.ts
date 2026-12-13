// The provider is the pinned DSH implementation. Only HTTP responses are scripted.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
export {writeComplexRollout} from './regression-corpus/RC-004-dsh-deepseek-system-update-resume/fixture.ts';

type Source=(file:string)=>Promise<any>;
export const provider='deepseek-official', model='deepseek-flash';
export async function installMessages(ctx:any,source:Source,baseURL:string) {
  const {DeepSeekAdapter}=await source('packages/llm/llm-deepseek/src/adapter.ts');
  const {resolveAdapterOptions}=await source('packages/llm/llm-deepseek/src/config.ts');
  const connection=resolveAdapterOptions({baseURL});
  const {serialize}=await source('packages/llm/llm-deepseek/src/serialize.ts');
  const text=(role:string,value:string)=>({role,source:role==='assistant'?{kind:'model',provider,model}:{kind:'user'},content:[{type:'text',text:value}]});
  // Exercise the original exception before testing the corrected producer.
  assert.throws(()=>serialize({provider,model},connection,[
    text('user','input'),text('assistant','done'),text('system','update'),text('assistant','more'),
  ],new Map(),()=>undefined),(error:any)=>error.code==='UNSUPPORTED_CONTENT' && error.message.includes('system update without a preceding user or tool-result turn'));
  ctx.llm.registerAdapter([provider],new DeepSeekAdapter({
    options:()=>connection,resolveAuth:async()=>({headers:{'x-api-key':'local-fixture'}}),
    resolveUserId:()=>'capsule-fixture',prepareExtensions:async()=>({fields:{},accept:async()=>{}}),
  }));
}

export function messagesReply(request:any) {
  // Drive the response from the actual wire input. A matched tool_result
  // acknowledges a previous write and leads to a normal completion.
  const user=request.messages.findLast((message:any)=>message.role==='user');
  const inputs=user?.content??[];
  const texts=inputs.filter((block:any)=>block.type==='text').map((block:any)=>block.text);
  const writeFile=inputs.some((block:any)=>block.type==='tool_result') ? undefined :
    texts.includes('Continue editing.') ? 'continued.txt' :
    texts.includes('启动控制台') ? 'verified.txt' : undefined;
  const modelId=request.model;
  const events:any[]=[{type:'message_start',message:{id:'fixture',model:modelId,usage:{input_tokens:5,output_tokens:1}}}];
  if(writeFile){
    events.push({type:'content_block_start',index:0,content_block:{type:'tool_use',id:'write-fixture',name:'write',input:{}}},
      {type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:JSON.stringify({file_path:writeFile,content:'continued'})}});
  }else{
    events.push({type:'content_block_start',index:0,content_block:{type:'text',text:''}},
      {type:'content_block_delta',index:0,delta:{type:'text_delta',text:'Done.'}});
  }
  events.push({type:'content_block_stop',index:0},{type:'message_delta',delta:{stop_reason:writeFile?'tool_use':'end_turn'},usage:{output_tokens:4}},{type:'message_stop'});
  return new Response(events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
}

export async function verifyComplexResume(ctx:any,id:string,source:Source,cwd:string,requests:any[],answer:string){
  const handle=await ctx.agents.resume({resumeSessionId:id});
  try{
    const agent=handle.agent;
    const original=agent.session.snapshotEvents();
    // Use Chat's source-owned node match/start and Assistant block projector.
    const dir='packages/client/ui-chat/src/client/conversation-nodes/';
    const {messageDefinition}=await source(dir+'message.ts');
    const {toAssistantBlocks}=await source(dir+'event-projection.ts');
    const users:string[]=[], replies:string[]=[];
    for(const event of original){
      if(event.type==='user/message' && messageDefinition.match(event)){
        const data=messageDefinition.start({}, {event,location:{kind:'session'}}, {previous:()=>undefined});
        if(data.kind==='user') users.push(data.content.map((b:any)=>b.text).join(''));
      }
      if(event.type==='assistant/message'){
        const text=toAssistantBlocks(event.data.message.content).filter((b:any)=>b.kind==='text').map((b:any)=>b.text).join('');
        if(text)replies.push(text);
      }
    }
    assert.deepEqual(users,['启动控制台。','测试运行了吗？']);
    assert.deepEqual(replies,['我先查看控制台状态。',answer,'没有运行测试。']);
    assert.deepEqual(original.filter((e:any)=>e.type==='turn/start').map((e:any)=>e.data.turn),[1,2]);
    const calls=original.filter((e:any)=>e.type==='tool/call');
    assert.equal(calls.filter((e:any)=>e.data.name==='bash' && JSON.parse(e.data.arguments).command==='pwd').length,2);
    const delegated=calls.filter((e:any)=>e.data.name==='spawn_agent');
    assert.equal(delegated.length,1);
    assert.deepEqual(JSON.parse(delegated[0].data.arguments),{message:'source-private investigation'});
    const callId=delegated[0].data.callId;
    const result=original.find((e:any)=>e.type==='tool/result' && e.data.message.toolCallId===callId);
    const worker={state:'source-private worker metadata',agent_id:'source-worker'};
    assert.deepEqual(JSON.parse(result.data.message.content[0].text),worker);
    const output=original.filter((e:any)=>e.type==='tool/result').map((e:any)=>e.data.message.content.map((b:any)=>b.text).join('')).join('');
    assert(output.includes('local-status-ok') && output.includes('console-online') && output.includes('verified-path') && !output.includes('chunk_id'),output);
    const llm=await source('packages/llm/llm/src/index.ts');
    async function prompt(text:string){
      agent.followup(llm.createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}));await agent.whenIdle();
      const last=agent.session.snapshotEvents().findLast((e:any)=>e.type==='turn/end');
      assert.equal(last.data.reason.kind,'completed',JSON.stringify(last));
    }
    const before=requests.length;
    ctx.systemPrompt.section({name:'desktop-resume',order:90,text:'Resume in the local desktop.'});
    await prompt('启动控制台');
    assert.equal(requests.length,before+2);
    // Source-only tools remain paired history without becoming a callable receiver tool.
    const resumed=requests[before];
    const blocks=resumed.messages.flatMap((m:any)=>m.content);
    const call=blocks.find((b:any)=>b.type==='tool_use' && b.name==='spawn_agent');
    assert.deepEqual(call.input,{message:'source-private investigation'});
    const reply=blocks.find((b:any)=>b.type==='tool_result' && b.tool_use_id===call.id);
    assert.deepEqual(JSON.parse(reply.content[0].text),worker);
    assert(!resumed.tools.some((tool:any)=>tool.name==='spawn_agent'));
    assert.equal(readFileSync(join(cwd,'verified.txt'),'utf8'),'continued');
    ctx.systemPrompt.section({name:'desktop-followup',order:91,text:'Verify continued edits.'});
    await prompt('继续');
    const update=requests.at(-1).messages.find((m:any)=>m.role==='system' && JSON.stringify(m.content).includes('Verify continued edits.'));
    assert(update,'A real system prompt change must reach the Messages endpoint in history');
    agent.model.select({provider,model:'deepseek-v4-pro'});
    await prompt('再确认一次');
    assert.equal(requests.at(-1).model,'deepseek-v4-pro');
    assert.equal(requests.length,before+4);
  }finally{await handle.dispose();}
}
