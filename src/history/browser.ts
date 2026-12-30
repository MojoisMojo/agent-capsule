import {digest,historyTitle,Transcript} from './messages.ts';
import type {Session} from './read.ts';
import {isWebClient} from './clients.ts';
import {InvalidPreview} from './browser-failure.ts';

export const previewLimit=64*1024**2;
const invalid=()=>new InvalidPreview();

export function* browserChats(bytes:Buffer|undefined){
  if(!bytes || bytes.length>previewLimit)throw invalid();
  let data;
  try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
  catch{throw invalid();}
  const chats=data?.format==='capsule.browser.batch.v1'?data.chats:[data];
  if(!Array.isArray(chats)||!chats.length||chats.length>100)throw invalid();
  for(const [index,chat] of chats.entries()){
    let session:Session;
    try{session=browserChat(chat);}
    catch(error){
      if(error instanceof InvalidPreview)throw new InvalidPreview(index);
      throw error;
    }
    yield session;
  }
}

// A preview is a partial snapshot. The download time and message order say
// nothing about when someone posted a message.
function browserChat(data:Record<string,unknown>):Session{
  const {client,conversation,messages,positions}=data??{};
  if(data?.format!=='capsule.browser.v1'||!isWebClient(client)||
    typeof conversation!=='string'||!/^[a-f0-9]{64}$/.test(conversation)||
    !Array.isArray(messages)||!messages.length||messages.length>10000)throw invalid();
  const out=new Transcript();
  out.gaps.add('visible-only');
  if(positions!==undefined){
    if(!Array.isArray(positions)||positions.length!==messages.length||positions.some((n,i)=>
      !Number.isInteger(n)||n<0||n>=10000||i>0&&n<=positions[i-1]))throw invalid();
    out.gaps.add('date-filtered');
  }
  let size=0;
  for(const [i,item] of messages.entries()){
    if(!item||!['user','assistant'].includes(item.role)||typeof item.text!=='string'||!item.text.trim())throw invalid();
    size+=Buffer.byteLength(item.text);
    if(size>8*1024**2)throw invalid();
    const time=item.postedAt,day=item.postedOn;
    if(positions && !time && !day)throw invalid();
    if(day!==undefined && (time!==undefined || typeof day!=='string' || !/^20\d\d-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day))throw invalid();
    if(time!==undefined && (typeof time!=='string' || time.length!==24 ||
        !Number.isFinite(Date.parse(time)) || new Date(time).toISOString()!==time))throw invalid();
    const key=digest(conversation,String(positions?.[i]??i));
    out.add(key,item.role,item.text,time??day??null);
    if(item.timeBasis!==undefined){
      if(client!=='gemini'||item.timeBasis!=='activity'||!time)throw invalid();
      const message=out.messages.get(key);
      if(message)message.timeBasis='activity';
    }
  }
  if(!out.messages.size)throw invalid();
  const profile=digest('browser',client);
  return {harness:client,profile,id:digest(profile,conversation),title:historyTitle(data.title),messages:[...out.messages.values()],gaps:[...out.gaps]};
}
