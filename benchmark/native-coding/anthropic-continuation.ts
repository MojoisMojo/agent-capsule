// This module belongs to the trusted coordinator. Case processes receive only
// their unique loopback URL and a dummy Claude Code credential.
import assert from 'node:assert/strict';
import {validateCall} from './schema.ts';

export const anthropicMessages = 'https://api.anthropic.com/v1/messages';
export const defaultClaudeModel = 'claude-sonnet-4-6';

export function paidClaudeOptions(enabled:boolean, mode:string, withClaude:boolean, caseId:string|undefined,
  env:NodeJS.ProcessEnv=process.env) {
  if (!enabled) return undefined;
  assert(mode==='live' && withClaude && caseId==='slug',
    '--paid-claude-target requires --with-claude --mode live --case slug');
  const apiKey=env.CAPSULE_ANTHROPIC_API_KEY?.trim();
  assert(apiKey,'Paid Claude continuation requires CAPSULE_ANTHROPIC_API_KEY on the trusted coordinator');
  const model=env.CAPSULE_ANTHROPIC_MODEL?.trim() || defaultClaudeModel;
  assert(/^claude-[a-z0-9-]+$/.test(model),'Choose an Anthropic Claude model ID');
  return {apiKey,model};
}

// Only these protocol headers can accompany the coordinator's dedicated key.
// A child cannot choose a provider URL, credentials, redirect or model.
export function paidMessagesRequest(raw:Headers, body:Record<string,any>, auth:{apiKey:string;model:string}) {
  assert(body.stream===true && body.model===auth.model,'Unexpected Messages request model or streaming mode');
  assert(Number.isSafeInteger(body.max_tokens) && body.max_tokens>0 && body.max_tokens<=4096,'Unexpected Claude output budget');
  assert(Array.isArray(body.tools) && body.tools.length===4 &&
    ['Bash','Edit','Read','Write'].every(name=>body.tools.some((tool:any)=>tool.name===name && !tool.type && tool.input_schema?.type==='object')),
    'Unexpected Claude tool catalog');
  const headers=new Headers({'content-type':'application/json','x-api-key':auth.apiKey,
    'anthropic-version':raw.get('anthropic-version') || '2023-06-01'});
  const beta=raw.get('anthropic-beta');
  if(beta) headers.set('anthropic-beta',beta);
  return new Request(anthropicMessages,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',
    signal:AbortSignal.timeout(90_000)});
}

export function auditMessagesStream(text:string,tools:any[]){
  const open=new Map<number,{id:string;name:string;initial:unknown;fragments:string}>();
  const calls=[];
  let messageId='',model='',finished=false;
  for(const event of text.split(/\r?\n\r?\n/)){
    const data=event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
    if(!data) continue;
    const row=JSON.parse(data);
    if(row.type==='error')throw new Error('Anthropic Messages stream error: '+String(row.error?.type));
    if(row.type==='message_start'){
      assert(!messageId && typeof row.message?.id==='string' && typeof row.message?.model==='string','Invalid Messages start');
      messageId=row.message.id;model=row.message.model;
    }
    if(row.type==='content_block_start' && row.content_block?.type==='tool_use'){
      const block=row.content_block;
      assert(!open.has(row.index) && typeof block.id==='string' && typeof block.name==='string','Invalid streamed tool identity');
      open.set(row.index,{id:block.id,name:block.name,initial:block.input,fragments:''});
    }
    if(row.type==='content_block_delta' && row.delta?.type==='input_json_delta'){
      const call=open.get(row.index);
      assert(call && typeof row.delta.partial_json==='string','Orphan streamed tool arguments');
      call.fragments+=row.delta.partial_json;
    }
    if(row.type==='content_block_stop' && open.has(row.index)){
      const call=open.get(row.index)!;
      calls.push(validateCall({tools:tools.map(tool=>({name:tool.name,parameters:tool.input_schema}))},
        {id:call.id,function:{name:call.name,arguments:call.fragments || JSON.stringify(call.initial)}}));
      open.delete(row.index);
    }
    if(row.type==='message_stop')finished=true;
  }
  assert(messageId && model && finished && open.size===0,'Incomplete Anthropic Messages stream');
  return {messageId,model,calls};
}
