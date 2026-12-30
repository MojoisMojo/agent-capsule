import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';

const {listChats,inspectLayout}=await import(new URL('../integrations/browser/capture.js',import.meta.url).href);
const origin='https://www.doubao.com';

// Each function is injected independently. Simulate a sidebar which only
// loads another page after a visible bottom crossing, with no spinner.
function fixture(hiddenUntil:number, target=30, site=origin) {
  const gemini=site==='https://gemini.google.com';
  const location=new URL(site+(site===origin?'/chat/':gemini?'/app':'/'));
  let now=0, loaded=30, due=Infinity, titleReads=0;
  const events:{count:number;sample:{background:boolean;recheck:boolean;quiet:number}}[]=[];
  const area={
    scrollTop:0,clientHeight:320,
    dispatchEvent(event:Event){assert.equal(event.type,'scroll');},
    get scrollHeight(){return loaded*40;},
    scrollTo({top}:{top:number}){
      this.scrollTop=top;
      if(now>=hiddenUntil && top>=this.scrollHeight-this.clientHeight && loaded<target && !isFinite(due))
        due=now+4000;
    },
  };
  class Row {
    parentElement=area;
    constructor(readonly id?:string,readonly hidden=false){}
    closest(selector:string){
      if(selector==='[data-conversation-id]' && this.id)return {dataset:{conversationId:this.id}};
      return selector.includes('nav,aside')?area:null;
    }
    querySelector(){return null;}
    checkVisibility(){return !this.hidden;}
    get innerText(){titleReads++;return 'synthetic title';}
  }
  class Anchor extends Row {
    constructor(readonly href:string,id?:string,hidden?:boolean){super(id,hidden);}
  }
  const rows:Row[]=[];
  const document={
    get hidden(){return now<hiddenUntil;},
    querySelectorAll(selector:string){
      if(selector==='[data-testid="union_message"]')return [{closest:()=>null,checkVisibility:()=>true}];
      if(!selector.includes('a[href]'))return [];
      if(rows.length)return rows;
      const base=site+(site===origin?'/chat/':gemini?'/app/':'/c/');
      return Array.from({length:loaded},(_,i)=>new Anchor(base+(i+1)));
    },
  };
  const script=(fn:Function)=>runInNewContext('('+fn.toString()+')',{
    document,location,HTMLAnchorElement:Anchor,URL,Event,innerWidth:1200,innerHeight:720,
    getComputedStyle:()=>({overflowY:'auto'}),Date:{now:()=>now},
    chrome:{runtime:{sendMessage:async(event:typeof events[number])=>{events.push(event);return true;}}},
    setTimeout:(resolve:()=>void,ms:number)=>{
      now+=document.hidden?Math.max(ms,1000):ms;
      if(now>=due){loaded+=30;due=Infinity;}
      resolve();
    },
  });
  return {rows,Row,Anchor,events,location,elapsed:()=>now,titleReads:()=>titleReads,
    scan:(mode='collect')=>script(listChats)('job',null,false,null,mode),layout:()=>script(inspectLayout)()};
}

test('background Doubao never settles after the first 30 links and preserves them on stall',async()=>{
  const f=fixture(Infinity);
  const result=await f.scan();
  assert.equal(result.reason,'stalled');
  assert.equal(result.background,true);
  assert.equal(result.items.length,30);
  assert.ok(f.elapsed()>=30000 && f.elapsed()<35000);
  assert.ok(f.events.every(e=>e.sample.quiet===0));
  assert.ok(f.events.some(e=>e.sample.recheck));
});

test('Doubao retries the bottom after foregrounding and after each delayed page',async()=>{
  const f=fixture(21000,90);
  const result=await f.scan('diagnose');
  assert.equal(result.reason,'settled');
  assert.equal(result.count,90);
  assert.equal(result.items,undefined);
  assert.equal(f.titleReads(),0);
  assert.deepEqual(f.events.filter(e=>e.sample.recheck && !e.sample.background).map(e=>e.count),[30,60,90]);
  assert.doesNotMatch(JSON.stringify(f.events),/synthetic|https?:/);
});

test('Doubao layout markers use the same visible, distinct, same-origin chats as discovery',async()=>{
  const {rows,Anchor,Row,layout,scan,titleReads}=fixture(0);
  rows.push(new Anchor(origin+'/chat/123'),new Row('123'),new Row('456'),
    new Anchor(origin+'/chat/bot/chat/789/'),new Anchor(origin+'/chat/1','2'),
    new Anchor('https://other.invalid/chat/3'),new Anchor(origin+'/chat/4?authuser=1'),
    new Anchor(origin+'/chat/5',undefined,true),new Anchor('http://['));
  assert.equal(layout().sidebar,3);
  assert.equal(layout().turns,1);
  assert.equal((await scan('diagnose')).count,3);
  assert.equal(titleReads(),0);
});

test('ChatGPT and Gemini preserve partial background results and resume delayed pagination',async()=>{
  for(const site of ['https://chatgpt.com','https://gemini.google.com']){
    const partial=fixture(Infinity,90,site);
    const result=await partial.scan();
    assert.equal(result.reason,'stalled');
    assert.equal(result.background,true);
    assert.equal(result.items.length,30);
    const resumed=await fixture(21000,90,site).scan();
    assert.equal(resumed.reason,'settled');
    assert.equal(resumed.count,90);
  }
});

test('Gemini stops if the account selector changes during enumeration',async()=>{
  const f=fixture(0,30,'https://gemini.google.com');
  const pending=f.scan();
  f.location.search='?authuser=4';
  assert.equal((await pending).error,'page');
  assert.equal((await f.scan()).error,'page');
});

const {installDoubaoSidebar}=await import(new URL('../integrations/browser/doubao.js',import.meta.url).href);
const home=origin+'/chat';
const cursor='9234567890123456789';
const chatId=(n:number)=>'8100000000000000'+String(n).padStart(3,'0');
const cell=(n:number,fields:Record<string,unknown>={})=>({conversation:{
  conversation_id:chatId(n),name:'synthetic title '+n,conversation_status:1,bot_type:3,...fields,
}});
const page=(cells:ReturnType<typeof cell>[],next?:string)=>({
  cells,has_more:next!==undefined,next_conv_version:next,
});

// The helper is installed in an isolated world. Only synthetic sidebar
// metadata is available. No real page, network, or extension storage.
function recent(pages:(number|string|ReturnType<typeof page>)[],known=[1,2]){
  const location=new URL(home+'/');
  const items=new Map(known.map(n=>[chatId(n),{url:home+'/'+chatId(n),current:false}]));
  const before=JSON.stringify([...items]);
  const calls:{url:URL;options:RequestInit;body:any}[]=[];
  const events:{type:string;job:string;pages:number}[]=[];
  const state={cancel:false,navigate:false};
  const read=runInNewContext('('+installDoubaoSidebar.toString()+')(); globalThis.capsuleDoubaoRecent',{
    location,URL,Map,AbortSignal,crypto,TextDecoder,TextEncoder,performance:{timeOrigin:100},document:{hidden:true},
    setTimeout:(fn:()=>void)=>fn(),
    chrome:{runtime:{sendMessage:async(event:typeof events[number])=>{events.push(event);return !state.cancel;}}},
    fetch:async(endpoint:string,options:RequestInit)=>{
      calls.push({url:new URL(endpoint),options,body:JSON.parse(String(options.body))});
      if(state.navigate)location.pathname='/chat/999';
      const payload=pages.shift();
      if(typeof payload==='number')return new Response('',{status:payload});
      if(typeof payload==='string')return new Response(payload);
      return Response.json({status_code:0,downlink_body:{pull_recent_conv_chain_downlink_body:payload}});
    },
  });
  return {calls,events,state,location,scan:async(diagnostic=false,limit=2000)=>{
    const result=await read(items,home,'job',diagnostic,limit);
    assert.equal(JSON.stringify([...items]),before);
    for(const [index,event] of events.entries()){
      assert.deepEqual(Object.keys(event).sort(),['job','pages','type']);
      assert.equal(event.type,'capsule-sidebar-page');
      assert.equal(event.job,'job');
      assert.equal(event.pages,index+1);
    }
    return result;
  }};
}

test('Doubao recent pages preserve cursor precision, deduplicate overlaps and exclude non-personal chats',async()=>{
  const f=recent([
    page([cell(1),cell(2),cell(3)],cursor),
    page([cell(3),cell(4,{bot_type:1}),cell(5,{conversation_status:2}),cell(6,{bot_type:2}),
      cell(7,{project_reference:{project_id:'p'}}),cell(8,{workbench_reference:{workbench_id:'w'}}),
      cell(9,{device_reference:{device_id:'d'}}),cell(10,{is_archived:true}),cell(11,{is_hidden:true})]),
  ]);
  const result=await f.scan();
  assert.equal(result.reason,'settled');
  assert.equal(result.pages,2);
  assert.equal(result.count,4);
  assert.deepEqual([...result.items].map(item=>item.url).sort(),[1,2,3,4].map(n=>home+'/'+chatId(n)));
  assert.equal(f.calls.length,2);
  assert.ok(f.events.length>0);
  for(const [i,{url,options,body}] of f.calls.entries()){
    assert.equal(url.origin,origin);
    assert.equal(url.pathname,'/im/chain/recent_conv');
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'same-origin');
    assert.equal(options.mode,'same-origin');
    assert.equal(options.redirect,'error');
    assert.equal(body.cmd,3200);
    const query=body.uplink_body.pull_recent_conv_chain_uplink_body;
    assert.equal(query.message_count_per_conv,0);
    assert.equal(query.filter.project_filter,1);
    assert.equal(query.option.not_need_message,true);
    assert.equal(query.option.exclude_archive,true);
    assert.equal(query.direction,i?1:3);
    assert.equal(query.conv_version,i?cursor:0);
  }
});

test('Doubao recent diagnostics match IDs across pages and return only counts and status',async()=>{
  const f=recent([page([cell(1),cell(3)],cursor),page([cell(2)])]);
  const result=await f.scan(true);
  assert.equal(result.reason,'settled');
  assert.equal(result.pages,2);
  assert.equal(result.count,3);
  assert.equal(result.items,undefined);
  assert.ok(f.events.length>0);
  assert.doesNotMatch(JSON.stringify([result,f.events]),/synthetic|https?:|\d{16}/);
});

test('Doubao recent pages require two or more sidebar IDs and a match for every known chat',async()=>{
  for(const known of [[1],[1,4],[1,2,4],[4,5]]){
    const result=await recent([page([cell(1),cell(2),cell(3)])],known).scan();
    assert.ok(result.reason==='stalled'||result.error);
    assert.equal(result.items,undefined);
  }
});

test('Doubao recent pages discard provisional chats on stalled and cyclic cursors',async()=>{
  for(const next of [[cursor,cursor],[cursor,'8234567890123456789',cursor]]){
    const f=recent(next.map((value,i)=>page(i?[cell(3+i)]:[cell(1),cell(2),cell(3)],value)));
    const result=await f.scan();
    assert.ok(result.reason==='stalled'||result.error);
    assert.equal(result.items,undefined);
    assert.ok(f.calls.length<=next.length);
  }
});

test('Doubao recent pages discard all new chats at the limit or on conflicting visibility',async()=>{
  const first=page([cell(1),cell(2),cell(3)],cursor);
  for(const next of [page([cell(4)]),page([cell(3,{is_hidden:true})]),page([cell(1,{is_archived:true})])]){
    const result=await recent([first,next]).scan(false,3);
    assert.equal(result.reason,'stalled');
    assert.equal(result.items,undefined);
  }
});

test('Doubao rejects a provisional chat reclassified into a different group on a later page',async()=>{
  for(const group of [{project_reference:{project_id:'p'}},{workbench_reference:{workbench_id:'w'}},
    {device_reference:{device_id:'d'}}]){
    const f=recent([page([cell(1),cell(2),cell(3)],cursor),page([cell(3,group),cell(4)])]);
    const result=await f.scan();
    assert.equal(result.reason,'stalled');
    assert.equal(result.items,undefined);
  }
});

test('a visible device chat is retained but cannot authorize device imports or count as an ordinary match',async()=>{
  const device={device_reference:{device_id:'d'}};
  const listed=page([cell(1),cell(2),cell(3,device),cell(4,device),cell(5)]);
  const result=await recent([listed],[1,2,3]).scan();
  assert.equal(result.reason,'settled');
  assert.equal(result.count,4);
  assert.deepEqual([...result.items].map(item=>item.url).sort(),[1,2,3,5].map(n=>home+'/'+chatId(n)));
  for(const known of [[1,3],[1,2,3,6]]){
    const unmatched=await recent([listed],known).scan();
    assert.equal(unmatched.reason,'stalled');
    assert.equal(unmatched.items,undefined);
  }
  const overlap=recent([page([cell(1),cell(3,device)],cursor),listed],[1,3]);
  assert.equal((await overlap.scan()).reason,'stalled');
});

test('Doubao recent pages prioritize explicit JSON status over conflicting notices',async()=>{
  const downlink_body={pull_recent_conv_chain_downlink_body:page([cell(1),cell(2),cell(3)])};
  for(const [status,error,reason] of [
    [{code:401,message:'登录状态验证失败'},'access','login'],
    [{status_code:'401',status_desc:'登录太频繁'},'access','login'],
    [{code:403,message:'登录太频繁'},'access',undefined],
    [{err_no:429,err_msg:'登录状态验证失败'},'rateLimited',undefined],
    [{code:'0',message:'登录状态验证失败'},undefined,'settled'],
    [{message:'请登录'},'access','login'],
  ] as const){
    const f=recent([JSON.stringify({...status,downlink_body})]);
    const result=await f.scan();
    assert.equal(result.error,error);
    assert.equal(result.reason,reason);
    assert.equal(result.items?.length,error?undefined:3);
    assert.equal(f.calls.length,1);
  }
});

test('Doubao recent pages stop on cancellation, navigation, denied access and rate limits',async()=>{
  const first=page([cell(1),cell(2),cell(3)],cursor);
  for(const status of [429,403,401]){
    const f=recent([first,status,page([cell(4)])]);
    const result=await f.scan();
    assert.equal(result.error,status===429?'rateLimited':'access');
    assert.equal(result.reason,status===401?'login':undefined);
    assert.equal(result.items,undefined);
    assert.equal(f.calls.length,2);
  }
  for(const action of ['cancel','navigate'] as const){
    const f=recent([first,page([cell(4)])]);
    f.state[action]=true;
    const result=await f.scan();
    assert.equal(result.error,'page');
    assert.equal(result.items,undefined);
    assert.ok(f.calls.length<=1);
  }
  for(const url of [home+'/999',home+'?authuser=1','https://other.invalid/chat']){
    const moved=recent([first]);
    moved.location.href=url;
    assert.equal((await moved.scan()).error,'page');
    assert.equal(moved.calls.length,0);
  }
});
