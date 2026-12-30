import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import type {RecordValue} from '../../types.ts';

export interface ArtifactMedia {
  archive:string;
  reason?:string;
  image?:{type:'image';mimeType:string;data:string};
  sha256?:string;
}

// Only restored, conversation-owned files can become provider inputs. A source
// pathname is never a reason to read the receiver's filesystem or network.
export function codexArtifactMedia(block:RecordValue,role:unknown,root:string):ArtifactMedia|undefined{
  if(typeof block.artifact!=='string')return;
  const parts=block.artifact.split('/');
  if(!parts.length||parts.some(part=>!part||part==='.'||part==='..'||/[\\:\p{Cc}]/u.test(part)))
    return {archive:'source-native.jsonl',reason:'Invalid artifact reference'};
  const archive='artifacts/'+parts.join('/');
  if(block.type!=='image'||!['image/png','image/jpeg','image/webp'].includes(String(block.mimeType)))
    return {archive,reason:'This media format requires target-native reloading'};
  if(role!=='user'&&role!=='toolResult')return {archive,reason:'Images in this message role require target-native reloading'};
  let fd:number|undefined;
  try{
    const base=realpathSync(root),path=join(base,...parts);
    if(realpathSync(path)!==path||!lstatSync(path).isFile())throw new Error();
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const before=fstatSync(fd,{bigint:true});
    if(!before.isFile()||before.size<1n||before.size>8n*1024n*1024n)
      return {archive,reason:'Image exceeds the supported inline size or is empty'};
    const bytes=readFileSync(fd),after=fstatSync(fd,{bigint:true});
    if(before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs)throw new Error();
    // Mirrors can label a JPEG tool image as PNG. Preserve that metadata in
    // the source archive, but describe the actual encoding to the receiver.
    const mime=bytes.length>=33&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&
      bytes.toString('ascii',12,16)==='IHDR'&&bytes.readUInt32BE(16)>0&&bytes.readUInt32BE(20)>0?'image/png':
      bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255&&bytes.at(-2)===255&&bytes.at(-1)===217?'image/jpeg':
      bytes.length>=20&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'&&bytes.readUInt32LE(4)+8===bytes.length?'image/webp':undefined;
    if(!mime)return {archive,reason:'Image bytes do not identify a supported encoding'};
    return {archive,image:{type:'image',mimeType:mime,data:bytes.toString('base64')},sha256:createHash('sha256').update(bytes).digest('hex')};
  }catch{return {archive,reason:'Image artifact is missing or is not a verified regular file'};}
  finally{if(fd!==undefined)closeSync(fd);}
}
