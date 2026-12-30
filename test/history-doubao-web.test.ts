import {expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {browserChats} from '../src/history/browser.ts';
import {installationGuide} from '../src/history/browser-guide.ts';
import {collectionSelection} from '../src/history/harness-scope.ts';
import {acceptsWebFile,isSafariClient,isSSHReader} from '../src/history/clients.ts';
import {webDateHelp} from '../src/history/web-coverage.ts';

const {doubaoChat}=await import(join(import.meta.dir,'../integrations/browser/doubao.js'));
const {doubaoCounts}=await import(join(import.meta.dir,'../integrations/browser/sidebar-log.js'));
const id='9234567890123456789';
const origin='https://www.doubao.com';
const target=origin+'/chat/'+id;
const message=(i:number)=>({message_id:'turn-'+i,index_in_conv:i,conversation_id:id,user_type:i%2?1:2,
  content:JSON.stringify({text:'message '+i}),create_time:1767225600+i});
type Page={messages:unknown[];has_more?:boolean;regen_messages?:Record<string,unknown>;next_index?:number};

// Execute the serialized reader without any variables from the importing
// module. No account, persistent storage, or live requests are available.
function fixture(url=target,pages:(Page|number|string|Error|Response)[]=[],globals:Record<string,unknown>={}){
  const location=new URL(url);
  const calls:any[]=[];
  const read=runInNewContext('('+doubaoChat.toString()+')',{
    location,crypto,TextEncoder,TextDecoder,AbortSignal,performance:{timeOrigin:100},document:{readyState:'complete'},
    setTimeout:(fn:()=>void)=>fn(),
    ...globals,
    fetch:async (endpoint:string,options:RequestInit)=>{
      calls.push({endpoint,options,query:JSON.parse(String(options.body)).uplink_body.pull_singe_chain_uplink_body});
      const page=pages.shift();
      if(page instanceof Error)throw page;
      if(page instanceof Response)return page;
      if(typeof page==='number')return new Response('',{status:page});
      if(typeof page==='string')return new Response(page);
      return Response.json({downlink_body:{pull_singe_chain_downlink_body:page}});
    },
  });
  return {read,calls,location};
}

test('Doubao recovers a transient network failure without skipping the chat',async()=>{
  const {read,calls}=fixture(target,[new TypeError('secret'),{messages:[message(1)]}]);
  const result=await read(target,false,null,true);
  expect(result.error).toBeUndefined();
  expect(calls).toHaveLength(2);
  expect(calls[1].query).toEqual({...calls[0].query,limit:20});
  expect(result.messages).toHaveLength(1);
  expect(doubaoCounts(result)).toEqual({readType3:1,retryFirstPage:1,retryFetch:1,recovered:1});
});

test('Doubao rereads only the interrupted page of the selected chain',async()=>{
  const interrupted=new Response(new ReadableStream({
    start(controller){controller.enqueue(new TextEncoder().encode('{"secret":'));},
    pull(controller){controller.error(new TypeError('secret'));},
  }));
  const {read,calls}=fixture(target,[{messages:[]},{messages:[message(3),message(2)],has_more:true},
    interrupted,{messages:[message(2),message(1)],has_more:false}]);
  const result=await read(target,false,null,true);
  expect(result.messages.map((m:any)=>m.text)).toEqual(['message 1','message 2','message 3']);
  expect(calls.map(c=>c.query.conversation_type)).toEqual([3,1,1,1]);
  expect(calls[3].query).toEqual({...calls[2].query,limit:20});
  expect(calls[3].query.anchor_index).toBe(2);
  expect(doubaoCounts(result)).toEqual({readType1:1,retryLaterPage:1,retryStream:1,recovered:1});
  expect(JSON.stringify(result)).not.toContain('secret');
});

test('Doubao limits retries and never imports a partial chain or an exception',async()=>{
  const timeout=Object.assign(new Error('secret'),{name:'TimeoutError'});
  const failure=fixture(target,[{messages:[message(2)],has_more:true},timeout,new TypeError('secret'),{messages:[message(1)]}]);
  const result=await failure.read(target,false,null,true);
  expect(result.error).toBe('network');
  expect(doubaoCounts(result)).toEqual({failedType3:1,retryLaterPage:1,retryTimeout:1,fetch:1});
  expect(failure.calls).toHaveLength(3);
  expect(JSON.stringify(result)).not.toMatch(/secret|message |turn-|9234567890123456789/);
  const invalid=fixture(target,[new Response(new Uint8Array([255])),{messages:[message(1)]}]);
  expect((await invalid.read(target)).issue).toBe('encoding');
  expect(invalid.calls).toHaveLength(1);
  const manual=fixture(target,[timeout,{messages:[message(1)]}]);
  expect((await manual.read(target)).coverage).toEqual({initial:1,reason:'settled'});
});

test('Doubao abandons a pending retry on navigation, cancellation or a site pause',async()=>{
  for(const reason of ['page','stop','rateLimited']){
    let paused=false;
    const {read,calls,location}=fixture(target,[new TypeError('secret'),{messages:[message(1)]}],{
      setTimeout:(fn:()=>void)=>{
        if(reason==='page')location.pathname='/chat/2';
        paused=reason==='rateLimited';
        fn();
      },
      chrome:{runtime:{sendMessage:async()=>reason!=='stop'}},
      capsuleSiteLimit:()=>paused?{error:'rateLimited'}:undefined,
    });
    expect((await read(target,false,'job',true)).error).toBe(reason==='stop'?'page':reason);
    expect(calls).toHaveLength(1);
  }
});

test('Doubao shares one retry across first-page probes and still honors access checks',async()=>{
  const interrupted=new TypeError('secret');
  const first=fixture(target,[interrupted,{messages:[]},interrupted,{messages:[message(1)]}]);
  expect(doubaoCounts(await first.read(target,false,null,true))).toEqual({failedType1:1,retryFirstPage:1,retryFetch:1,fetch:1});
  expect(first.calls.map(c=>c.query.conversation_type)).toEqual([3,3,1]);
  for(const [status,error] of [[401,'access'],[403,'access'],[429,'rateLimited']] as const){
    const {read,calls}=fixture(target,[interrupted,status,{messages:[message(1)]}]);
    expect((await read(target)).error).toBe(error);
    expect(calls.map(c=>c.query.conversation_type)).toEqual([3,3]);
  }
});

test('a smaller retry page with no end flag must still reach the oldest messages',async()=>{
  const rows=Array.from({length:20},(_,i)=>message(21-i));
  const {read,calls}=fixture(target,[503,{messages:rows},{messages:[message(2),message(1)]}]);
  const result=await read(target,false,null,true);
  expect(calls.map(c=>c.query.limit)).toEqual([50,20,20]);
  expect(calls.at(-1).query.anchor_index).toBe(2);
  expect(result.messages).toHaveLength(21);
  expect(result.messages[0].text).toBe('message 1');
  expect(doubaoCounts(result)).toEqual({readType3:1,retryFirstPage:1,retryTemporary:1,recovered:1});
  const twice=fixture(target,[503,{messages:rows},new TypeError('private'),{messages:[message(1)]}]);
  const failed=await twice.read(target,false,null,true);
  expect(failed.error).toBe('network');
  expect(failed.messages).toBeUndefined();
  expect(twice.calls).toHaveLength(3);
});

test('Doubao never retries explicit aborts, Retry-After or malformed input',async()=>{
  for(const [response,issue] of [
    [new Response('',{status:503,headers:{'Retry-After':'60'}}),'http'],
    [Object.assign(new Error('private'),{name:'AbortError'}),'aborted'],
    [new Error('private'),'reader'],
    [new Response(new Uint8Array([0xe2,0x82])),'encoding'],
    [new Response('{"private":'),'json'],
  ] as const){
    const {read,calls}=fixture(target,[response,{messages:[message(1)]}]);
    const result=await read(target,false,null,true);
    expect(result.issue).toBe(issue);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('private');
  }
});

test('Doubao reads only the selected tab and returns only ordered, visible text and message times',async()=>{
  const alternate={...message(4),message_id:'chosen',content_block:[
    {content:{text_block:{text:'visible'}}},{content:{thinking_block:{text:'secret'}}},
    {is_hidden:true,content:{text_block:{text:'secret'}}},{content:{text_block:{text:'answer'}}},
  ]};
  const selected={...message(4),content:'secret',regen_msg_list:[
    {is_visible:false,msg_id_list:['hidden']},{is_visible:true,msg_id_list:['chosen']}]};
  const pages=[{messages:[{...message(7),is_visible:'0'}, {...message(6),content_type:20,content:'secret'}, {...message(5),is_deleted:true},selected,message(3)],
    has_more:true,regen_messages:{chosen:alternate,hidden:{...message(4),content:'secret'}}},
    {messages:[message(3),{...message(2),create_time:'unknown'},message(1)],has_more:false}];
  const {calls,read}=fixture(target+'?from=sidebar',pages);
  expect(await read(target,true)).toEqual({ready:true});
  expect(calls).toHaveLength(0);
  const data=await read(target);
  expect(calls.map(row=>row.query.anchor_index)).toEqual([Number.MAX_SAFE_INTEGER,3]);
  for(const {endpoint,query,options} of calls){
    expect(new URL(endpoint).origin).toBe(origin);
    expect(query.conversation_id).toBe(id);
    expect(options).toMatchObject({credentials:'same-origin',mode:'same-origin',redirect:'error'});
  }
  expect(data.client).toBe('doubao-web');
  expect(data.conversation).toBe(createHash('sha256').update('doubao-web:'+id).digest('hex'));
  expect(data.messages.map((m:any)=>[m.role,m.text])).toEqual([
    ['user','message 1'],['assistant','message 2'],['user','message 3'],['assistant','visible\nanswer']]);
  expect(data.messages[1].postedAt).toBeUndefined();
  expect(data.messages[3].postedAt).toBe('2026-01-01T00:00:04.000Z');
  expect(JSON.stringify(data)).not.toMatch(/secret|9234567890123456789|turn-|doubao\.com/);
  expect([...browserChats(Buffer.from(JSON.stringify(data)))][0].messages).toHaveLength(4);
});

test('Doubao rejects mismatched identities, stalled pages and ambiguous versions without importing a partial chat',async()=>{
  for(const url of [target+'0',origin+'/work/123',origin+'/chat/new','https://other.invalid/chat/'+id]){
    const {read,calls}=fixture(url);
    expect((await read(target)).error).toBe('page');
    expect(calls).toHaveLength(0);
  }
  const moved=fixture(target,[{messages:[message(1)]}]);
  const pending=moved.read(target);
  moved.location.pathname='/chat/2';
  expect((await pending).error).toBe('page');
  expect((await fixture(target,[429]).read(target)).error).toBe('rateLimited');
  expect((await fixture(target,[403]).read(target)).error).toBe('access');
  for(const pages of [
    [{messages:[{...message(3),conversation_id:'another'}]}],
    [{messages:[{...message(3),message_id:9e35}]}],
    [{messages:[{...message(2),regen_msg_list:[{is_visible:false,msg_id_list:['other']}]}]}],
    [{messages:[message(2)],has_more:true},{messages:[message(2)],has_more:true}],
    [{messages:[message(2)],has_more:true},{messages:[message(2)],has_more:false}],
    [{messages:[message(2)],has_more:true},{messages:[{...message(2),is_deleted:true},message(1)]}],
    [{messages:[message(2)],has_more:true},{messages:[],has_more:false}],
    [{messages:[message(2)],has_more:true},{messages:[{...message(2),content:'changed'}]}],
  ])expect((await fixture(target,pages).read(target)).error).toBe('gap');
});

test('Doubao accepts old text, explicit objects and encoded blocks while preserving message clocks',async()=>{
  const messages=[
    {...message(1),sender_type:0,content_type:1,content:{text:'first'},is_deleted:'false'},
    {...message(2),sender_type:'0',content_type:'200',content:'second',is_hidden:'0'},
    {...message(3),content:JSON.stringify({entities:[{entity_content:{text:'third'}},
      {is_hidden:true,entity_content:{text:'secret'}},{entity_content:{file:{name:'secret'}}}]})},
    {...message(4),content_type:9998,content:'secret',content_block:[
      {block_type:10040,block_id:'thinking',content:{thinking_block:{text:'secret'}}},
      {block_type:10000,parent_block_id:'thinking',content:{text_block:{text:'secret'}}},
      {block_type:10000,parent_id:'thinking',content:{text_block:{text:'secret'}}},
      {block_type:10000,parent_id:'thinking',parent_block_id:'0',content:{text_block:{text:'secret'}}},
      {block_type:10000,control_info:{is_visible:false},content:{text_block:{text:'secret'}}},
      {block_type:10000,parent_block_id:'0',content_v2:JSON.stringify({text_block:{text:'fourth'}})},
      {block_type:2001,content:JSON.stringify({text:'continued'})}]},
    {...message(5),content_blocks_v2:[{content:{text_block:{text:'fifth'}}}],create_time:'1767225605000'},
  ];
  const result=await fixture(target,[{messages}]).read(target);
  expect(result.messages.map((m:any)=>m.text)).toEqual(['first','second','third','fourth\ncontinued','fifth']);
  expect(result.messages.at(-1).postedAt).toBe('2026-01-01T00:00:05.000Z');
  expect(result.coverage).toEqual({initial:5,reason:'settled'});
  expect(JSON.stringify(result)).not.toMatch(/secret|content_type|counts|trialType/);
});

test('a regenerated message cannot inherit an author that contradicts its own role',async()=>{
  const selected={...message(2),regen_msg_list:[{is_visible:'true',msg_id_list:['alt']}]};
  const alternate={conversation_id:id,message_id:'alt',role:'system',content:'secret'};
  const result=await fixture(target,[{messages:[selected,message(1)],regen_messages:{alt:alternate}}]).read(target);
  expect(result.messages).toHaveLength(1);
  expect(JSON.stringify(result)).not.toContain('secret');
});

test('nonempty filtered chats have a distinct failure and a private, bounded diagnostic',async()=>{
  const messages=[
    {...message(1),is_visible:'false'},{...message(2),is_revoked:'1'},
    {...message(3),user_type:3},{...message(4),sender_type:1},
    {...message(5),content_type:20,content:'secret'},
    {...message(6),content:'secret',content_block:[{is_hidden:true,content:{text_block:{text:'secret'}}}]},
    {...message(7),content:'{"unparsed":"secret"'},{...message(8),content:{tts_content:'secret'}},
  ];
  const {calls,read}=fixture(target,[{messages}]);
  const data=await read(target);
  expect(calls).toHaveLength(1);
  expect(data).toMatchObject({error:'filtered',issue:'filtered',trialType:3});
  expect(JSON.stringify(data)).not.toMatch(/secret|turn-|9234567890123456789|message /);
  expect(doubaoCounts(data)).toEqual({filtered:1,failedType3:1,hidden:2,unknownRole:2,noText:4,otherContent:1,noTextBlock:1});
  expect(doubaoCounts({issue:'secret',code:id,counts:{secret:1,noText:-2,hidden:1e12}})).toEqual({});
  const mixed=await fixture(target,[{messages:[...messages,message(9)]}]).read(target,false,null,true);
  expect(mixed.messages).toHaveLength(1);
  expect(doubaoCounts(mixed)).toMatchObject({readType3:1,hidden:2,unknownRole:2,noText:4});
});

test('Doubao tries compatible first pages only, pins the chosen type, and checks the chain identity',async()=>{
  const failure=JSON.stringify({status_code:5000,status_desc:'系统内部异常'});
  const nested=JSON.stringify({data:{downlink_body:{pull_single_chain_downlink_body:{
    single_chain:{conversation_id:id,messages:[message(4)],next_index:3,has_more:true}}}}});
  const {calls,read}=fixture(target,[failure,{messages:[]},nested,{messages:[message(2)]}]);
  expect((await read(target)).messages).toHaveLength(2);
  expect(calls.map(c=>c.query.conversation_type)).toEqual([3,1,2,2]);
  expect(calls.at(-1).query.anchor_index).toBe(3);
  const empty=fixture(target,[{messages:[]},{messages:[]},{messages:[]}]);
  expect(await empty.read(target)).toMatchObject({error:'empty',issue:'empty',trialType:2});
  const truncated=fixture(target,[{messages:[message(2)],has_more:true},failure,{messages:[message(1)]}]);
  expect((await truncated.read(target)).error).toBe('layout');
  expect(truncated.calls).toHaveLength(2);
  const other=fixture(target,[nested.replace(id,'12345')]);
  expect((await other.read(target)).issue).toBe('identity');
  expect(other.calls).toHaveLength(1);
});

test('Doubao never switches conversation type on login, access, rate limits or unrelated errors',async()=>{
  for(const [response,error,issue] of [
    [401,'access','login'],[403,'access','denied'],[429,'rateLimited'],
    [JSON.stringify({code:401,message:'登录状态验证失败'}),'access','login'],
    [JSON.stringify({status_code:'401',status_desc:'登录太频繁'}),'access','login'],
    [JSON.stringify({code:403,message:'登录太频繁'}),'access','denied'],
    [JSON.stringify({err_no:429,err_msg:'登录状态验证失败'}),'rateLimited'],
    [JSON.stringify({code:403,message:'登录验证'}),'access','denied'],
    [JSON.stringify({status_code:5000,status_desc:'登录失效，系统内部异常'}),'access'],
    [JSON.stringify({code:403,message:'conversation type'}),'access'],
    [JSON.stringify({code:5000,message:'请求频繁'}),'rateLimited'],
    [JSON.stringify({code:321,message:'secret'}),'layout'],['not json','access'],
  ] as const){
    const {read,calls}=fixture(target,[response,{messages:[message(1)]}]);
    const data=await read(target);
    expect(data.error).toBe(error);
    if(issue)expect(data.issue).toBe(issue);
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain('secret');
  }
});

test('Doubao reads a successful chain even when the notice mentions login or limits',async()=>{
  const downlink_body={pull_singe_chain_downlink_body:{messages:[message(1)],has_more:false}};
  const {read,calls}=fixture(target,[JSON.stringify({code:0,message:'登录太频繁',downlink_body})]);
  expect((await read(target)).messages).toHaveLength(1);
  expect(calls).toHaveLength(1);
});

test('unsafe numeric IDs must match the exact source token or fail closed',async()=>{
  const page=JSON.stringify({downlink_body:{pull_singe_chain_downlink_body:{messages:[message(1)]}}});
  const raw=(digits:string)=>page.replace('"'+id+'"',digits);
  const wrong=await fixture(target,[raw('9234567890123456788')]).read(target);
  expect(wrong.error).toBe('gap');
  const exact=await fixture(target,[raw(id)]).read(target);
  let source=false;
  JSON.parse(id,((_:string,value:unknown,ctx?:{source:string})=>{source=ctx?.source===id;return value;}));
  if(source)expect(exact.messages).toHaveLength(1);
  else expect(exact.error).toBe('gap');
});

test('the Doubao browser client never inherits Takeout, Safari, office files or SSH',()=>{
  const client='doubao-web';
  expect(collectionSelection({harness:client})).toMatchObject({native:[],web:[client],office:{clients:[]}});
  expect(acceptsWebFile(client)||isSafariClient(client)||isSSHReader(client)).toBeFalse();
  const html=installationGuide('folder','chrome-extension://example','example',[client],Date.now()+60000,'darwin');
  expect(html).not.toMatch(/cap recall --safari|export\.zip/);
  expect(webDateHelp('cap',{[client]:{sessions:1,messages:1,dated:0,undated:1,
    promptOnly:0,singleTurn:0,partial:1,first:null,last:null}})).toEqual([]);
});
