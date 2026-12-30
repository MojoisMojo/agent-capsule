import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';

const browser=(file:string)=>import(new URL('../integrations/browser/'+file,import.meta.url).href);
const {listChats,captureChat,messageClock}=await browser('capture.js');
const {visitGemini,followGeminiLink}=await browser('gemini.js');
const {observeSidebar}=await browser('revisions.js');
const gemini='https://gemini.google.com';
const home=gemini+'/u/3/app';
const inject=(fn:Function,env:Record<string,unknown>)=>runInNewContext('('+fn.toString()+')',env);

test('Gemini can wrap a recycled sidebar once to find a previously discovered link',async()=>{
  const area={scrollTop:410,scrollHeight:500,clientHeight:90,scrollTo({top}:{top:number}){this.scrollTop=top;}};
  class Link {
    parentElement=area;
    href=home+'/'+(1+Math.floor(area.scrollTop/90));
    closest(){return null;}
    checkVisibility(){return true;}
    querySelector(){return null;}
  }
  const document={hidden:false,querySelectorAll:(s:string)=>s.includes('a[href]')?[new Link()]:[]};
  const scan=inject(listChats,{URL,location:new URL(home),HTMLAnchorElement:Link,document,
    innerHeight:720,innerWidth:1100,getComputedStyle:()=>({overflowY:'auto'})});
  const seek=(rewind:boolean)=>scan(null,null,true,home+'/1',null,rewind);
  assert.equal((await seek(true)).rewound,true);
  assert.equal(area.scrollTop,0);
  assert.equal(await seek(false),'found');
  area.scrollTop=410;
  assert.equal((await seek(false)).moved,false);
  assert.equal(area.scrollTop,410);
});

// A virtual sidebar replaces its 12 links in place. Only a higher progress
// value renews pageTask's idle deadline, even if the lookup is still polling.
async function seekGemini(page:number,stuck=false,cancelAt=Infinity){
  let now=0, last=0, high=0;
  const area={scrollTop:0,scrollHeight:100000,clientHeight:100,
    scrollTo({top}:{top:number}){if(!stuck)this.scrollTop=top;}};
  class Link {
    parentElement=area;
    constructor(readonly href:string){}
    closest(){return null;}
    checkVisibility(){return true;}
  }
  const links=()=>Array.from({length:12},(_,i)=>new Link(home+'/'+(area.scrollTop/80*12+i+1).toString(16)));
  const url=home+'/'+(page*12+1).toString(16);
  const document={hidden:false,querySelectorAll:(s:string)=>s.includes('a[href]')?links():[]};
  const scan=inject(listChats,{URL,location:new URL(home),HTMLAnchorElement:Link,document,
    innerHeight:720,innerWidth:1100,getComputedStyle:()=>({overflowY:'auto'})});
  const visit=inject(visitGemini,{crypto,listChats:scan,followGeminiLink,Date:{now:()=>now},
    guarded:(_:number,fn:Function,args:unknown[])=>fn(...args),
    setTimeout:(done:()=>void,ms:number)=>{now+=ms;done();},
    chrome:{scripting:{executeScript:async({world}:{world:string})=>
      [{result:world==='MAIN' && links().some(link=>link.href===url)}]}}});
  const result=await visit(1,url,(followed:boolean)=>followed?'sidebar':'direct',
    ()=>now-last<20000 && now<cancelAt,(value:number)=>{if(value>high){high=value;last=now;}});
  return {result,now};
}

test('Gemini keeps a moving recycled sidebar alive past the worker idle timeout',async()=>{
  const {result,now}=await seekGemini(180);
  assert.equal(result,'sidebar');
  assert.ok(now>20000 && now<60000);
});

test('Gemini falls back on a stalled or exhausted seek and never navigates after cancellation',async()=>{
  const stalled=await seekGemini(180,true);
  assert.equal(stalled.result,'direct');
  assert.ok(stalled.now<20000);
  const exhausted=await seekGemini(600);
  assert.equal(exhausted.result,'direct');
  assert.ok(exhausted.now>=60000 && exhausted.now<60500);
  assert.equal((await seekGemini(180,false,500)).result,undefined);
});

test('Gemini refuses a still-mounted outgoing message even when it has no ID',async()=>{
  const node={parentElement:{id:''},closest:()=>null,checkVisibility:()=>true};
  const read=inject(captureChat,{URL,location:new URL(home+'/abc'),TextEncoder,
    document:{querySelectorAll:()=>[node]},capsulePreviousGemini:new Set(),
    capsulePreviousGeminiNodes:new WeakSet([node])});
  const result=await read(home+'/abc');
  assert.equal(result.error,'changing');
  assert.equal(result.messages,undefined);
});

test('ChatGPT and Gemini message clocks remain active through expansion and detach on stop',()=>{
  for(const [url,budget] of [['https://chatgpt.com/c/a',180000],[home+'/a',90000]] as const){
    const listeners=new Map<string,()=>void>();
    let deadline=0;
    const bind=inject(messageClock,{location:new URL(url),
      document:{addEventListener:(key:string,fn:()=>void)=>listeners.set(key,fn),
        removeEventListener:(key:string)=>listeners.delete(key)},
      setTimeout:(_:unknown,ms:number)=>{deadline=ms;},clearTimeout:()=>{deadline=0;}});
    assert.equal(bind('clock'),true);
    assert.ok(deadline>budget && deadline<=budget+20000);
    listeners.get('clock-stop')!();
    assert.equal(listeners.size,0);
    assert.equal(deadline,0);
  }
});

test('Gemini mixed RPCs bind only sidebar revisions, including exact seconds',async()=>{
  const rows=[0,-1,1e9].map((n,i)=>['c_'+i,null,null,null,null,[1767225599,n]]);
  const text=JSON.stringify([['wrb.fr','hNvQHb','not a sidebar'],['wrb.fr','MaZiqc',JSON.stringify([rows])]]);
  const original=async()=>({ok:true,url:home+'/batchexecute?rpcids=hNvQHb%2CMaZiqc',
    clone:()=>({body:{getReader:()=>{
      let done=false;
      return {read:async()=>{if(done)return {done:true};done=true;return {value:new TextEncoder().encode(text)};},
        cancel:async()=>{}};
    }}})});
  const window=Object.assign(new EventTarget(),{fetch:original});
  const start=inject(observeSidebar,{URL,location:new URL(home),window,TextDecoder,setTimeout:()=>1,clearTimeout(){}});
  assert.equal(start(gemini,'clock'),true);
  await window.fetch();
  await new Promise(resolve=>setImmediate(resolve));
  const stamps=Reflect.get(window,'clock')([home+'/0',home+'/1',home+'/2']);
  assert.deepEqual([...stamps],['1767225599.000000000',null,null]);
  assert.equal(window.fetch,original);
});
