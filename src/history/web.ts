import {lstatSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileBuffers,MAX_SESSION_RECORD_BYTES} from '../session-io.ts';
import {Transcript,digest,historyTitle,timestamp} from './messages.ts';
import type {Session} from './read.ts';

import type {WebClient} from './clients.ts';
export type {WebClient};
export const chatFile=/^conversations(?:[-_]?\d+)?\.json$/i;
const invalid=()=>new Error('Expected ChatGPT conversation JSON or Gemini Apps activity JSON. No changes imported.');

// Parse one array element at a time. Never open attachment paths, HTML,
// links, or other files referenced by the export.
async function* records(input:Iterable<Buffer>|AsyncIterable<Buffer>){
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let state:'start'|'first'|'next'|'after'|'end'='start';
  let depth=0,quoted=false,escape=false,bytes=0;
  let parts:string[]=[];
  for await(const chunk of input){
    const text=decoder.decode(chunk,{stream:true});
    let from=depth?0:-1;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(!depth){
        if(' \t\r\n'.includes(ch))continue;
        if(state==='start' && ch==='['){state='first';continue;}
        if((state==='first'||state==='after') && ch===']'){state='end';continue;}
        if(state==='after' && ch===','){state='next';continue;}
        if((state==='first'||state==='next') && ch==='{'){depth=1;from=i;continue;}
        throw invalid();
      }
      if(escape){escape=false;continue;}
      if(quoted && ch==='\\'){escape=true;continue;}
      if(ch==='"'){quoted=!quoted;continue;}
      if(quoted)continue;
      if(ch==='{')depth++;
      if(ch==='}' && --depth===0){
        parts.push(text.slice(from,i+1));
        const raw=parts.join('');
        if(Buffer.byteLength(raw)>MAX_SESSION_RECORD_BYTES)throw invalid();
        let record;
        try{record=JSON.parse(raw);}catch{throw invalid();}
        yield record;
        parts=[];bytes=0;state='after';from=-1;
      }
    }
    if(from>=0){
      const tail=text.slice(from);
      bytes+=Buffer.byteLength(tail);
      if(bytes>MAX_SESSION_RECORD_BYTES)throw invalid();
      parts.push(tail);
    }
  }
  if(decoder.decode() || state!=='end')throw invalid();
}

type Row=Record<string,any>;
function session(harness:'chatgpt'|'gemini',key:string,out:Transcript):Session|undefined{
  if(!out.messages.size)return;
  const profile=digest('web-export',harness);
  return {harness,profile,id:digest(profile,key),title:out.title,messages:[...out.messages.values()],gaps:[...out.gaps]};
}

function chatgpt(row:Row){
  const id=row.conversation_id??row.id;
  if(typeof id!=='string' || !id || typeof row.current_node!=='string')return;
  const out=new Transcript(),seen=new Set<string>();
  out.title=historyTitle(row.title);
  let key=row.current_node;
  while(key){
    if(typeof key!=='string'||seen.has(key))return;
    if(!Object.hasOwn(row.mapping,key)){out.gaps.add('missing-parent');break;}
    seen.add(key);
    key=row.mapping[key]?.parent;
  }
  // Only the active branch is visible. Siblings can contain deleted drafts
  // and earlier model responses, even when their timestamps are newer.
  for(const key of [...seen].reverse()){
    const m=row.mapping[key]?.message,role=m?.author?.role;
    if((role!=='user' && role!=='assistant') || m.metadata?.is_visually_hidden_from_conversation ||
       m.metadata?.is_user_system_message || m.metadata?.is_hidden || m.recipient && m.recipient!=='all' ||
       m.channel && m.channel!=='final')continue;
    const content=m.content;
    if(!['text','multimodal_text'].includes(content?.content_type)||!Array.isArray(content.parts))continue;
    const text=content.parts.filter((s:unknown)=>typeof s==='string').join('\n');
    out.add(key,role,text,m.create_time);
  }
  return session('chatgpt',id,out);
}

function isGemini(row:Row){
  return [row.header,...(Array.isArray(row.products)?row.products:[])].some(name=>
    typeof name==='string' && /^(?:Gemini(?: Apps| 应用| 应用活动)?|Bard)$/i.test(name));
}

function gemini(row:Row){
  const time=timestamp(row.time);
  if(typeof row.title!=='string' || !time)return;
  const match=/^(?:Prompted\s+|提示词[：:]|向 Gemini 提问了[：:]?\s*)([\s\S]+)$/i.exec(row.title);
  if(!match)return;
  // Activity records have no reliable thread boundaries. Do not infer
  // authorship from arbitrary HTML or join adjacent activities by date.
  const out=new Transcript();
  out.gaps.add('prompt-only');
  out.add('prompt','user',match[1],time);
  return session('gemini',digest(String(time),match[1]),out);
}

type Add=(source:string,result:Session)=>void;
export async function readWebJSON(input:Iterable<Buffer>|AsyncIterable<Buffer>,add:Add,expected?:WebClient){
  let recognized=0,ignored=0;
  for await(const row of records(input)){
    const chat=!!row.mapping && typeof row.mapping==='object' && !Array.isArray(row.mapping);
    const client=chat?'chatgpt':isGemini(row)?'gemini':undefined;
    if(!client || expected && client!==expected){ignored++;continue;}
    recognized++;
    if(row.is_archived || row.archived || row.is_deleted){ignored++;continue;}
    const result=chat?chatgpt(row):gemini(row);
    if(!result){ignored++;continue;}
    add('import:'+result.harness,result);
  }
  return {recognized,ignored};
}

export async function readWebFiles(path:string,add:Add,expected?:WebClient){
  const files=lstatSync(path).isDirectory()?readdirSync(path)
    .filter(name=>chatFile.test(name)).sort().map(name=>join(path,name)):[path];
  if(!files.length || files.length>1024)throw invalid();
  let recognized=0,ignored=0;
  for(const file of files){
    const state=lstatSync(file);
    if(!state.isFile() || state.size>8*1024**3)throw invalid();
    const result=await readWebJSON(fileBuffers(file),add,expected);
    recognized+=result.recognized;
    ignored+=result.ignored;
  }
  if(!recognized)throw invalid();
  return ignored;
}
