import {expect,test} from 'bun:test';
import {anthropicMessages,auditMessagesStream,paidClaudeOptions,paidMessagesRequest} from '../benchmark/native-coding/anthropic-continuation.ts';
import {messagesEvents} from '../benchmark/native-coding/messages-provider.ts';

test('paid Claude targets require the narrow profile and dedicated coordinator key',async()=>{
  const env={CAPSULE_ANTHROPIC_API_KEY:'test-only'};
  expect(paidClaudeOptions(false,'live',true,'slug',env)).toBeUndefined();
  expect(()=>paidClaudeOptions(true,'replay',true,'slug',env)).toThrow('--mode live');
  expect(()=>paidClaudeOptions(true,'live',true,undefined,env)).toThrow('--case slug');
  expect(()=>paidClaudeOptions(true,'live',false,'slug',env)).toThrow('--with-claude');
  expect(()=>paidClaudeOptions(true,'live',true,'slug',{CAPSULE_API_KEY:'different-provider'})).toThrow('CAPSULE_ANTHROPIC_API_KEY');
  const opts=paidClaudeOptions(true,'live',true,'slug',env)!;
  const headers=new Headers({'authorization':'Bearer dummy','x-api-key':'loopback-test-only','cookie':'dummy','anthropic-beta':'test-beta'});
  const body={stream:true,model:opts.model,max_tokens:1024,messages:[],tools:['Bash','Edit','Read','Write'].map(name=>({name,input_schema:{type:'object'}}))};
  const req=paidMessagesRequest(headers,body,opts);
  expect(req.url).toBe(anthropicMessages);
  expect(req.redirect).toBe('error');
  expect(req.headers.get('x-api-key')).toBe('test-only');
  expect(req.headers.get('anthropic-beta')).toBe('test-beta');
  expect(req.headers.has('authorization')).toBe(false);
  expect(req.headers.has('cookie')).toBe(false);
  expect(await req.json()).toEqual(body);
  expect(()=>paidMessagesRequest(headers,{...body,model:'other'},opts)).toThrow('model');
  expect(()=>paidMessagesRequest(headers,{...body,max_tokens:4097},opts)).toThrow('budget');
  expect(()=>paidMessagesRequest(headers,{...body,tools:[{type:'web_search',name:'web_search'}]},opts)).toThrow('tool catalog');
});

test('Anthropic streamed tool calls are checked against the receiver-advertised schema',()=>{
  const text=messagesEvents({name:'Read',args:{file_path:'example.ts'}},'fixture','claude-example');
  const tools=[{name:'Read',input_schema:{type:'object',properties:{file_path:{type:'string'}},required:['file_path']}}];
  const observed=auditMessagesStream(text.replaceAll('\n','\r\n'),tools);
  expect(observed.model).toBe('claude-example');
  expect(observed.messageId).toBe('msg_fixture');
  expect(observed.calls).toMatchObject([{name:'Read',args:{file_path:'example.ts'},schemaValid:true}]);
  expect(auditMessagesStream(text,[]).calls[0].schemaValid).toBe(false);
  expect(()=>auditMessagesStream(text.slice(0,text.indexOf('event: message_stop')),tools)).toThrow('Incomplete');
  expect(()=>auditMessagesStream('data: {"type":"error","error":{"type":"overloaded_error"}}\n\n',tools)).toThrow('overloaded_error');
});
