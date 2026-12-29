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
const id='9234567890123456789';
const origin='https://www.doubao.com';
const target=origin+'/chat/'+id;
const message=(i:number)=>({message_id:'turn-'+i,index_in_conv:i,conversation_id:id,user_type:i%2?1:2,
  content:JSON.stringify({text:'message '+i}),create_time:1767225600+i});
type Page={messages:unknown[];has_more?:boolean;regen_messages?:Record<string,unknown>};

// Execute the serialized reader without any variables from the importing
// module. No account, persistent storage, or live requests are available.
function fixture(url=target,pages:(Page|number)[]=[]){
  const location=new URL(url);
  const calls:any[]=[];
  const read=runInNewContext('('+doubaoChat.toString()+')',{
    location,crypto,TextEncoder,TextDecoder,AbortSignal,document:{readyState:'complete'},
    setTimeout:(fn:()=>void)=>fn(),
    fetch:async (endpoint:string,options:RequestInit)=>{
      calls.push({endpoint,options,query:JSON.parse(String(options.body)).uplink_body.pull_singe_chain_uplink_body});
      const page=pages.shift();
      if(typeof page==='number')return new Response('',{status:page});
      return Response.json({downlink_body:{pull_singe_chain_downlink_body:page}});
    },
  });
  return {read,calls,location};
}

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
    [{messages:[{...message(3),message_id:9e18}]}],
    [{messages:[{...message(2),regen_msg_list:[{is_visible:false,msg_id_list:['other']}]}]}],
    [{messages:[message(2)],has_more:true},{messages:[message(2)],has_more:true}],
    [{messages:[message(2)],has_more:true},{messages:[],has_more:false}],
    [{messages:[message(2)],has_more:true},{messages:[{...message(2),content:'changed'}]}],
  ])expect((await fixture(target,pages).read(target)).error).toBe('gap');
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
