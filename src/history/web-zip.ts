import {crc32} from 'node:zlib';
import {openPromise,fromBufferPromise,type Entry,type ZipFile} from 'yauzl';
import {readTakeoutHTML} from './takeout.ts';
import {chatFile,deepseekFile,maxSplitFiles,readWebJSON} from './web.ts';
import type {WebFileClient} from './clients.ts';
import type {Session} from './read.ts';

const invalid=()=>new Error('Invalid, encrypted, oversized or incomplete web ZIP. No changes imported.');
const missing=()=>new Error('No matching chats. Choose a DeepSeek ZIP with chat_sessions/ or conversations.json, a ChatGPT conversations.json ZIP, or Google Takeout with My Activity → Gemini Apps.');
type Part={entry:Entry;client:'conversations'|'gemini'|'deepseek';html:boolean};

function part(entry:Entry):Part|undefined{
  const names=entry.fileName.split('/');
  if(names.includes('__MACOSX'))return;
  const file=names.pop()!;
  if(names.includes('chat_sessions')){
    if(deepseekFile(names.at(-1),file))return {entry,client:'deepseek',html:false};
    return;
  }
  if(chatFile.test(file))return {entry,client:'conversations',html:false};
  if(!/^(?:MyActivity|我的活动)\.(?:json|html)$/i.test(file))return;
  // Many Google products have a file with this name. Never open their cards.
  if(names.length && !/^(?:Gemini(?: Apps| 应用| 应用活动)?|Bard|My Activity|我的活动)$/i.test(names.at(-1)!))return;
  return {entry,client:'gemini',html:/\.html$/i.test(file)};
}

async function select(zip:ZipFile,expected:WebFileClient|undefined,limit:number){
  if(zip.entryCount>maxSplitFiles)throw invalid();
  const parts:Part[]=[];
  let total=0,batches=0;
  for await(const entry of zip.eachEntry()){
    const item=part(entry);
    if(!item)continue;
    if(expected && (item.client==='conversations'?expected==='gemini':item.client!==expected))continue;
    const kind=(entry.externalFileAttributes>>>16)&0xf000;
    total+=entry.uncompressedSize;
    if(item.client!=='deepseek' && ++batches>1024)throw invalid();
    if((kind && kind!==0x8000) || entry.isEncrypted() ||
       total>limit || item.html && entry.uncompressedSize>512*1024**2)throw invalid();
    parts.push(item);
  }
  // A Takeout activity can appear in both formats. Prefer the copy with replies.
  const html=new Set(parts.filter(p=>p.html).map(p=>p.entry.fileName.slice(0,-5)));
  return parts.filter(p=>p.html || !html.has(p.entry.fileName.slice(0,-5)));
}

// Feed only selected streams to the existing parsers. Archive names never
// become disk paths. A late CRC failure aborts the entire import transaction.
async function* checked(zip:ZipFile,entry:Entry){
  let bytes=0,crc=0;
  try{
    const stream=await zip.openReadStreamPromise(entry);
    for await(const chunk of stream){
      bytes+=chunk.length;
      if(bytes>entry.uncompressedSize)throw invalid();
      crc=crc32(chunk,crc);
      yield chunk as Buffer;
    }
  }catch{throw invalid();}
  if(bytes!==entry.uncompressedSize || crc!==entry.crc32)throw invalid();
}

export async function readWebZip(path:string|Buffer,add:(source:string,result:Session)=>void,expected?:WebFileClient){
  const disk=typeof path==='string';
  const zip=await (disk?openPromise(path,{autoClose:false}):fromBufferPromise(path,{autoClose:false}))
    .catch(()=>{throw invalid();});
  try{
    const parts=await select(zip,expected,disk?8*1024**3:512*1024**2).catch(()=>{throw invalid();});
    let recognized=0,ignored=0;
    for(const {entry,client,html} of parts){
      const input=checked(zip,entry);
      if(html){
        ignored+=await readTakeoutHTML(input,session=>add('import:gemini',session));
        recognized++;
      }else{
        const result=await readWebJSON(input,add,expected??client);
        recognized+=result.recognized;
        ignored+=result.ignored;
      }
    }
    if(!recognized && parts.some(part=>part.client==='deepseek'))
      throw new Error('Unrecognized DeepSeek chat_sessions format. Expected a conversation with message fragments. No changes imported.');
    if(!recognized)throw missing();
    return ignored;
  }finally{zip.close();}
}
