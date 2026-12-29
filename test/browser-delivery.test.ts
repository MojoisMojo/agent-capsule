import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {importBrowserChats} from '../src/history/transfer.ts';
import {historyStatus} from '../src/history/status.ts';
import {browserFailure} from '../src/history/browser-failure.ts';

const {deliveryQueue,bounded}=await import(join(import.meta.dir,'../integrations/browser/delivery.js'));
function batch(start:number,count=10){
  return {bytes:1000,items:Array.from({length:count},(_,i)=>{
    const n=i+start;
    return {hash:n,chat:{format:'capsule.browser.v1',conversation:n.toString(16).padStart(64,'0'),
      client:n<10?'chatgpt':'gemini',messages:[{role:'user',text:'offline sample '+n}]}};
  })};
}
type Batch=ReturnType<typeof batch>;
type Packet={chats:Batch['items'][number]['chat'][]};
const receipt=(imported:number)=>({imported,duplicates:0,keptBoth:0});
function setup(send:(data:Packet,signal:AbortSignal)=>unknown,options={}){
  const controller=new AbortController();
  const confirmed:number[]=[],pending:number[]=[],events:string[]=[];
  const queue=deliveryQueue({send,signal:controller.signal,attemptMs:1000,finishMs:2000,delays:[1,2],
    confirmed:(batch:Batch)=>confirmed.push(...batch.items.map(item=>item.hash)),
    pending:(batch:Batch)=>pending.push(...batch.items.map(item=>item.hash)),
    report:(_:Batch,status:string)=>events.push(status),...options});
  return {controller,queue,confirmed,pending,events};
}

test('a lost receipt and one invalid preview do not stop the other 33 chats or count duplicates twice',async()=>{
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'delivery-'));
  try{
    const write=(data:Packet)=>importBrowserChats(Buffer.from(JSON.stringify(data)),true,home);
    let lost=false;
    const {queue,events,confirmed,pending}=setup(async packet=>{
      const result=await write(packet).catch(browserFailure);
      if(!lost && packet.chats[0].client==='chatgpt'){
        lost=true;
        throw new Error('synthetic disconnect');
      }
      return result;
    });
    const first=batch(0),second=batch(10);
    second.items[4].chat.messages[0].text='';
    for(const b of [first,second,batch(20),batch(30,4)])queue.push(b);
    await queue.finish();
    expect(queue.size).toBe(0);
    expect(pending).toEqual([14]);
    expect(confirmed.sort((a,b)=>a-b)).toEqual(Array.from({length:34},(_,i)=>i).filter(i=>i!==14));
    expect(events).toEqual(['connection','invalid','ok','ok','ok','ok']);
    expect(historyStatus(home).web).toMatchObject({chatgpt:{messages:10},gemini:{messages:23}});
  }finally{rmSync(home,{recursive:true,force:true});}
});

test('busy writes yield to the next batch and retry without overlapping',async()=>{
  let active=0,peak=0;
  const order:string[]=[];
  const {queue,confirmed,pending}=setup(async packet=>{
    peak=Math.max(peak,++active);
    order.push(packet.chats[0].client);
    await Bun.sleep(2);
    active--;
    return order.length===1?{error:'busy'}:receipt(packet.chats.length);
  });
  queue.push(batch(0));
  queue.push(batch(10));
  await queue.finish();
  expect(peak).toBe(1);
  expect(order).toEqual(['chatgpt','gemini','chatgpt']);
  expect(confirmed).toHaveLength(20);
  expect(pending).toHaveLength(0);
});

test('bounded busy retry recovers and malformed counts cannot advance progress',async()=>{
  let called=0;
  const busy=setup(()=>++called<=2?{error:'busy'}:receipt(10));
  busy.queue.push(batch(0));
  await busy.queue.finish();
  expect(busy.events).toEqual(['busy','busy','ok']);
  expect(busy.confirmed).toHaveLength(10);
  const wrong=setup(()=>({imported:-1,duplicates:11,keptBoth:0}));
  wrong.queue.push(batch(0));
  await wrong.queue.finish();
  expect(wrong.events).toEqual(['receipt','receipt','receipt']);
  expect(wrong.confirmed).toHaveLength(0);
  expect(wrong.pending).toHaveLength(10);
});

test('a hung first batch cannot starve later work or acknowledge a late native reply',async()=>{
  let late!:(v:unknown)=>void;
  const stale=new Promise(resolve=>late=resolve);
  const {queue,events,pending,confirmed}=setup(packet=>packet.chats[0].client==='gemini'?receipt(1):stale,
    {attemptMs:20,finishMs:200});
  queue.push(batch(0,1));
  queue.push(batch(10,1));
  await queue.finish();
  late(receipt(1));
  await Bun.sleep(5);
  expect(events).toEqual(['timeout','ok','timeout']);
  expect(pending).toEqual([0]);
  expect(confirmed).toEqual([10]);
});

test('the final deadline covers all outstanding sends, even if a transport ignores abort',async()=>{
  const {queue,pending,confirmed}=setup(()=>new Promise(()=>{}),{attemptMs:60000,finishMs:30});
  for(let i=0;i<20;i++)queue.push(batch(i,1));
  expect(queue.size).toBeLessThanOrEqual(12);
  await queue.finish();
  expect(pending.sort((a,b)=>a-b)).toEqual(Array.from({length:20},(_,i)=>i));
  expect(confirmed).toHaveLength(0);
  expect(queue.size).toBe(0);
},1000);

test('stop cancels the current request, preserves the tail and sends nothing else',async()=>{
  let calls=0;
  const {queue,controller,pending,confirmed}=setup((_,signal)=>{
    calls++;
    queueMicrotask(()=>controller.abort());
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error())));
  });
  queue.push(batch(0));
  queue.push(batch(10));
  await queue.finish();
  expect(calls).toBe(1);
  expect(pending).toHaveLength(20);
  expect(confirmed).toHaveLength(0);
},1000);

test('a changing page may keep working while an unresponsive one times out',async()=>{
  const {signal}=new AbortController();
  expect(await bounded(async (_:AbortSignal,refresh:()=>void)=>{
    for(let i=0;i<5;i++){await Bun.sleep(20);refresh();}
    return true;
  },signal,80)).toBeTrue();
  await expect(bounded(()=>new Promise(()=>{}),signal,20)).rejects.toMatchObject({name:'TimeoutError'});
});

test('late page polls cannot rearm a finished operation',async()=>{
  const {signal}=new AbortController();
  const page=await bounded((operation:AbortSignal,refresh:()=>void)=>({operation,refresh}),signal,20);
  page.refresh();
  await Bun.sleep(40);
  expect(page.operation.aborted).toBeFalse();
});
