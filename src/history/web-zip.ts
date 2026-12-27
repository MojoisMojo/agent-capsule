import {crc32} from 'node:zlib';
import {openPromise,fromBufferPromise,type Entry,type ZipFile} from 'yauzl';
import {readTakeoutHTML} from './takeout.ts';
import {chatFile,readWebJSON,type WebClient} from './web.ts';
import type {Session} from './read.ts';

const invalid=()=>new Error('Invalid, encrypted, oversized or incomplete web ZIP. No changes imported.');
const missing=()=>new Error('No matching chats. Choose a ChatGPT export ZIP or Google Takeout with My Activity → Gemini Apps.');
type Part={entry:Entry;client:WebClient;html:boolean};

function part(entry:Entry):Part|undefined{
  const names=entry.fileName.split('/');
  if(names.includes('__MACOSX'))return;
  const file=names.pop()!;
  if(chatFile.test(file))return {entry,client:'chatgpt',html:false};
  if(!/^(?:MyActivity|我的活动)\.(?:json|html)$/i.test(file))return;
  // Many Google products have a file with this name. Never open their cards.
  if(names.length && !/^(?:Gemini(?: Apps| 应用| 应用活动)?|Bard|My Activity|我的活动)$/i.test(names.at(-1)!))return;
  return {entry,client:'gemini',html:/\.html$/i.test(file)};
}

async function select(zip:ZipFile,expected:WebClient|undefined,limit:number){
  if(zip.entryCount>100000)throw invalid();
  const parts:Part[]=[];
  let total=0;
  for await(const entry of zip.eachEntry()){
    const item=part(entry);
    if(!item || expected && item.client!==expected)continue;
    const kind=(entry.externalFileAttributes>>>16)&0xf000;
    total+=entry.uncompressedSize;
    if((kind && kind!==0x8000) || entry.isEncrypted() || parts.length>=1024 ||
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

export async function readWebZip(path:string|Buffer,add:(source:string,result:Session)=>void,expected?:WebClient){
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
        const result=await readWebJSON(input,add,client);
        recognized+=result.recognized;
        ignored+=result.ignored;
      }
    }
    if(!recognized)throw missing();
    return ignored;
  }finally{zip.close();}
}
