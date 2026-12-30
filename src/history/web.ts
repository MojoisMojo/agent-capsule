import {lstatSync,readdirSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
import {fileBuffers,MAX_SESSION_RECORD_BYTES} from '../session-io.ts';
import {Transcript,digest,historyTitle,timestamp} from './messages.ts';
import type {Session} from './read.ts';

import type {WebFileClient} from './clients.ts';
export type {WebClient} from './clients.ts';
export const chatFile=/^conversations(?:[-_]?\d+)?\.json$/i;
// Only direct JSON children are candidates. The format is still checked
// for a DeepSeek message list or mapping before any content is indexed.
export const deepseekFile=(folder:string|undefined,name:string)=>
  folder==='chat_sessions' && /^[^.].*\.json$/i.test(name);
// A split export has one entry per conversation, not one per batch.
export const maxSplitFiles=100000;
const invalid=()=>new Error('Expected ChatGPT or DeepSeek conversation JSON or Gemini Apps activity JSON. No changes imported.');

// Parse one array element at a time. Never open attachment paths, HTML,
// links, or other files referenced by the export.
async function* records(input:Iterable<Buffer>|AsyncIterable<Buffer>,allowObject:boolean){
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let state:'start'|'first'|'next'|'after'|'end'='start';
  let single=false,depth=0,quoted=false,escape=false,bytes=0;
  let parts:string[]=[];
  for await(const chunk of input){
    const text=decoder.decode(chunk,{stream:true});
    let from=depth?0:-1;
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(!depth){
        if(' \t\r\n'.includes(ch))continue;
        if(allowObject && state==='start' && ch==='{'){single=true;depth=1;from=i;continue;}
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
        parts=[];bytes=0;state=single?'end':'after';from=-1;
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
function session(harness:WebFileClient,key:string,out:Transcript):Session|undefined{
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

function isDeepSeek(row:Row,mapping:boolean){
  if(typeof row.id!=='string' || typeof row.inserted_at!=='string')return false;
  if(mapping)return Object.values<Row>(row.mapping).some(node=>Array.isArray(node?.message?.fragments));
  return Array.isArray(row.messages) && Object.hasOwn(row,'current_message_id') &&
    row.messages.some((message:Row)=>Array.isArray(message?.fragments));
}

// chat_sessions stores sibling edits and regenerated answers in one list.
// Neither array order nor the largest message ID selects the visible leaf.
function splitPath(row:Row){
  const byId=new Map<number,Row>();
  for(const message of row.messages){
    if(!Number.isSafeInteger(message?.id) || byId.has(message.id))return;
    byId.set(message.id,message);
  }
  const path:Row[]=[];
  let key=row.current_message_id;
  while(key!==null){
    const message=byId.get(key);
    if(!message)return;
    byId.delete(key); // a second visit is a cycle
    path.push(message);
    key=message.parent_id;
  }
  return path.reverse().map(message=>({node:String(message.id),message}));
}

function mappedPath(row:Row){
  const {mapping}=row;
  // Without an explicit selection, only a single unambiguous path is safe.
  let key=row.current_node;
  if(key==null){
    const leaves=Object.keys(mapping).filter(k=>Array.isArray(mapping[k]?.children) && !mapping[k].children.length);
    if(leaves.length!==1)return;
    key=leaves[0];
  }
  const path=new Set<string>();
  while(key!==null){
    if(typeof key!=='string'||path.has(key)||!Object.hasOwn(mapping,key)||!mapping[key])return;
    path.add(key);
    key=mapping[key].parent;
  }
  if(row.current_node==null && path.size!==Object.keys(mapping).length)return;
  return [...path].reverse().map(node=>({node,message:mapping[node].message as Row|undefined}));
}

function deepseek(row:Row,mapping:boolean){
  const {id}=row;
  if(!id)return;
  const path=mapping?mappedPath(row):splitPath(row);
  if(!path)return;
  const out=new Transcript();
  out.title=historyTitle(row.title);
  for(const {node,message} of path){
    if(!Array.isArray(message?.fragments)){
      if(!mapping)out.gaps.add('unsupported');
      continue;
    }
    if(!mapping && message.status && message.status!=='FINISHED')out.gaps.add('incomplete-log');
    // A response can be split around thinking or tool fragments. Only
    // visible role changes start another turn within this message node.
    const turns:{role:'user'|'assistant';parts:string[]}[]=[];
    for(const part of message.fragments){
      const role=part?.type==='REQUEST'?'user':part?.type==='RESPONSE'?'assistant':undefined;
      if(!role || typeof part.content!=='string' || !part.content)continue;
      if(!mapping && message.role!==role.toUpperCase())continue;
      const last=turns.at(-1);
      if(last?.role===role)last.parts.push(part.content);
      else turns.push({role,parts:[part.content]});
    }
    if(!mapping && !turns.length && message.role==='USER')out.gaps.add('unsupported');
    for(const [i,turn] of turns.entries())
      out.add(JSON.stringify([id,node,i]),turn.role,turn.parts.join(''),message.inserted_at);
  }
  return session('deepseek',id,out);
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
export async function readWebJSON(input:Iterable<Buffer>|AsyncIterable<Buffer>,add:Add,expected?:WebFileClient|'conversations'){
  let recognized=0,ignored=0;
  for await(const row of records(input,expected==='deepseek')){
    const mapping=!!row.mapping && typeof row.mapping==='object' && !Array.isArray(row.mapping);
    const client=isDeepSeek(row,mapping)?'deepseek':mapping?'chatgpt':isGemini(row)?'gemini':undefined;
    const matches=expected==='conversations'?client!=='gemini':!expected||client===expected;
    if(!client || !matches){ignored++;continue;}
    recognized++;
    if(row.is_archived || row.archived || row.is_deleted){ignored++;continue;}
    const result=client==='deepseek'?deepseek(row,mapping):client==='chatgpt'?chatgpt(row):gemini(row);
    if(!result){ignored++;continue;}
    add('import:'+result.harness,result);
  }
  return {recognized,ignored};
}

export async function readWebFiles(path:string,add:Add,expected?:WebFileClient){
  const directory=lstatSync(path).isDirectory();
  const split=directory?basename(path)==='chat_sessions':deepseekFile(basename(dirname(path)),basename(path));
  if(split && expected && expected!=='deepseek')throw invalid();
  const files=directory?readdirSync(path)
    .filter(name=>split?deepseekFile(basename(path),name):chatFile.test(name)).sort().map(name=>join(path,name)):[path];
  if(!files.length || files.length>(split?maxSplitFiles:1024))throw invalid();
  let recognized=0,ignored=0,total=0;
  for(const file of files){
    const state=lstatSync(file);
    total+=state.size;
    if(!state.isFile() || (split?total:state.size)>8*1024**3)throw invalid();
    const result=await readWebJSON(fileBuffers(file),add,split?'deepseek':expected);
    recognized+=result.recognized;
    ignored+=result.ignored;
  }
  if(!recognized)throw invalid();
  return ignored;
}
