import {IncompleteMirror} from './steps.ts';
// Data owned by one conversation. Never discover arbitrary paths from a prompt
// or URI. Materialize only regular files beneath the documented directories.
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readdirSync,readSync,realpathSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {writeAll} from '../../session-io.ts';

interface Witness {dev:bigint;ino:bigint;size:bigint;mtimeNs:bigint;ctimeNs:bigint}
const same=(a:Witness,b:Witness)=>a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const timestampHeader=/^Created At: [0-9T:.+Z-]{20,40}\nCompleted At: [0-9T:.+Z-]{20,40}\n/;

// Only the host's leading truncation envelope promises an external result.
// Paths quoted in the output itself are ordinary text, even if they exist.
export function externalOutputReference(output:string):string|undefined{
  const header=timestampHeader.exec(output)?.[0];
  if(header){
    const body=output.slice(header.length);
    const prefix="The tool's output was truncated due to being too long. You can find the full output in a file at ";
    if(body.startsWith(prefix)){
      const line=body.slice(prefix.length).split('\n',1)[0];
      // The host terminates the URI with sentence punctuation.
      return /^(file:\/\/\S+\/output\.txt)\.$/.exec(line)?.[1]??'';
    }
  }
  return /^Read (\.system_generated\/steps\/\d+\/output\.txt) for the complete output\.$/.exec(output)?.[1];
}

// The mirror prepends one header to the exact step output. Some older shell
// sidecars themselves start with another copy of the header. Keep that copy.
export function matchesInlineOutput(path:string,output:string):boolean{
  const header=timestampHeader.exec(output)?.[0];
  if(!header)return false;
  const expected=output.slice(header.length);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const before=fstatSync(fd,{bigint:true});
    if(!before.isFile() || before.size!==BigInt(Buffer.byteLength(expected)))return false;
    const block=Buffer.allocUnsafe(65536),hash=createHash('sha256');
    for(let n;(n=readSync(fd,block,0,block.length,null))>0;)hash.update(block.subarray(0,n));
    return same(before,fstatSync(fd,{bigint:true})) && hash.digest('hex')===createHash('sha256').update(expected).digest('hex');
  }finally{closeSync(fd);}
}

export function conversationArtifacts(conversation:string,staging?:string,closedStepCount?:number) {
  const root=realpathSync(conversation), outputs=new Map<number,string>(), regular=new Set<string>();
  let files=0;
  const visited=new Map<string,Witness>();
  function copy(rel:string) {
    const step=/^\.system_generated\/steps\/(\d+)(?:\/|$)/.exec(rel);
    if(step && closedStepCount!==undefined && Number(step[1])>=closedStepCount)return;
    const source=join(root,rel);
    const stat=lstatSync(source,{bigint:true});
    if(realpathSync(source)!==source || (!stat.isDirectory()&&!stat.isFile()))
      throw new Error('Antigravity artifact tree contains a symlink or special file');
    visited.set(source,stat);
    if(stat.isDirectory()){
      for(const name of readdirSync(source)){
        if(name==='.'||name==='..'||name.includes('\\'))throw new Error('Invalid Antigravity artifact filename');
        copy(join(rel,name));
      }
      return;
    }
    if(closedStepCount!==undefined && !step)
      throw new Error('Finish this turn before capture: a conversation artifact has no verified step owner');
    files++;
    regular.add(rel.replace(/\\/g,'/'));
    const output=/^\.system_generated\/steps\/(\d+)\/output\.txt$/.exec(rel);
    if(output)outputs.set(Number(output[1]),rel);
    if(!staging)return;
    const target=join(staging,rel);
    mkdirSync(dirname(target),{recursive:true,mode:0o700});
    const input=openSync(source,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      if(!same(stat,fstatSync(input,{bigint:true})))throw new Error('Antigravity artifact changed during capture');
      const fd=openSync(target,'wx',0o600);
      try{
        const block=Buffer.allocUnsafe(65536);let n;
        while((n=readSync(input,block,0,block.length,null))>0)writeAll(fd,block.subarray(0,n));
      }finally{closeSync(fd);}
      if(!same(stat,fstatSync(input,{bigint:true})))throw new Error('Antigravity artifact changed during capture');
    }finally{closeSync(input);}
  }
  visited.set(root,lstatSync(root,{bigint:true}));
  for(const name of readdirSync(root))if(name!=='.system_generated')copy(name);
  for(const rel of ['.system_generated/steps','.system_generated/logs/media']){
    const path=join(root,rel);
    if(lstatSync(path,{throwIfNoEntry:false}))copy(rel);
  }
  const verify=()=>{
    for(const [path,stat] of visited)if(!same(stat,lstatSync(path,{bigint:true}))||realpathSync(path)!==path)
      throw new Error('Antigravity artifact changed during capture');
    for(const rel of ['.system_generated/steps','.system_generated/logs/media']){
      const path=join(root,rel);
      if(!visited.has(path)&&lstatSync(path,{throwIfNoEntry:false}))throw new Error('Antigravity artifact collection changed during capture');
    }
  };
  const resolveMedia=(uri:string):string=>{
    let filePath:string;
    if(uri.startsWith('file://')){
      let url:URL;
      try{url=new URL(uri);}catch{throw new Error('Antigravity media URI is invalid');}
      if((url.host && url.host!=='localhost') || url.search || url.hash)
        throw new Error('Antigravity media URI must be a local file URI');
      filePath=fileURLToPath(url);
    }else if(isAbsolute(uri)){
      filePath=resolve(uri);
    }else throw new Error('Antigravity media reference must be a local file inside the conversation');
    let real:string;
    try{
      if(!lstatSync(filePath).isFile())throw new Error('not a regular file');
      real=realpathSync(filePath);
    }catch{throw new Error('Antigravity media file is missing or not a regular file');}
    const rel=relative(root,real).replace(/\\/g,'/');
    if(!rel || rel==='..' || rel.startsWith('../') || isAbsolute(rel) || !regular.has(rel))
      throw new Error('Antigravity media file is outside verified conversation artifacts');
    return rel;
  };
  const resolveOutput=(uri:string,index:number)=>{
    const expected=outputs.get(index);
    if(!expected)throw new IncompleteMirror('Antigravity result points to a missing or mismatched external output');
    let actual:string;
    try{actual=uri===expected?expected:resolveMedia(uri);}
    catch{throw new IncompleteMirror('Antigravity result points to a missing or mismatched external output');}
    if(actual!==expected)throw new IncompleteMirror('Antigravity result points to a missing or mismatched external output');
    return expected;
  };
  return {files,outputs,resolveMedia,resolveOutput,verify};
}
