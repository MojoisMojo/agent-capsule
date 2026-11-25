// A disposable path-ordered stat sidecar for same-layout edits. The CAS owns
// the original tree and every reconstructed node. Paths always come from a
// fresh walk, never from the sidecar.
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,realpathSync,type BigIntStats} from 'node:fs';
import {join} from 'node:path';
import {snapshotFile} from './file-stream.ts';
import type {SourceStatCache} from './stat-cache.ts';
import {canonical,type Store} from './store.ts';
import type {TreeNode} from './types.ts';

const fields=7, limit=32768;
const maxStampBytes=limit*fields*8;
const hash=(bytes:Uint8Array|string)=>createHash('sha256').update(bytes).digest('hex');
function pack(a:BigUint64Array,i:number,s:BigIntStats) {
  a[i++]=s.dev; a[i++]=s.ino; a[i++]=s.mode; a[i++]=s.size;
  a[i++]=s.mtimeNs; a[i++]=s.ctimeNs; a[i]=s.nlink;
}

// The shape binds all names (including traversal order), the complete
// directory and .git stats, and each ordinary file's mode and logical size.
// Delayed extent allocation intentionally has the same v1 policy semantics
// as a full scan. Callers bind the Git selection and default policy too.
export class WorkspaceFileStamps {
  readonly paths:string[]=[];
  private blocks:BigUint64Array[]=[];
  private readonly shape=createHash('sha256');
  private readonly prefix=new BigUint64Array(fields);
  private shapeId?:string;
  observe(path:string,state:BigIntStats) {
    if (state.isDirectory() || path==='.git' || path.startsWith('.git/')) {
      pack(this.prefix,0,state);
      this.shape.update(Buffer.from(this.prefix.buffer));
      return true;
    }
    const i=this.paths.length;
    if(i>=limit) return false;
    if(i%256===0)this.blocks.push(new BigUint64Array(fields*256));
    pack(this.blocks[i>>>8],(i%256)*fields,state);
    this.paths.push(path);
    // The remaining five values can change on a same-layout rewrite.
    this.prefix[0]=state.mode; this.prefix[1]=state.size;
    this.shape.update(Buffer.from(this.prefix.buffer,0,16));
    return true;
  }
  finish(names:Buffer) {this.shapeId=this.shape.update(names).digest('hex');}
  get layout() {return this.shapeId;}
  bytes() {
    return Buffer.concat(this.blocks.map(x=>Buffer.from(x.buffer)),this.paths.length*fields*8);
  }
  changes(previous:Buffer, cutoff:bigint) {
    if(previous.length!==this.paths.length*fields*8)return;
    const changed:number[]=[];
    for(let i=0;i<this.paths.length;i++) {
      const block=this.blocks[i>>>8], offset=(i%256)*fields, start=i*fields*8;
      const row=Buffer.from(block.buffer,offset*8,fields*8);
      // Re-read every payload ambiguous at the original capture tick, even
      // when the timestamp tuple compares equal long after the first save.
      if(block[offset+4]<cutoff && block[offset+5]<cutoff && previous.subarray(start,start+row.length).equals(row)) continue;
      changed.push(i);
      if(changed.length>32)return;
    }
    return changed;
  }
  matches(i:number,s:BigIntStats) {
    const a=new BigUint64Array(fields);
    pack(a,0,s);
    return this.blocks[i>>>8].subarray((i%256)*fields,(i%256+1)*fields).every((v,j)=>v===a[j]);
  }
}

/** Open the same regular inode that supplies the size. A damaged or racing
 * hint cannot turn an otherwise bounded metadata read into a pipe or a long read. */
export function readFileStamps(path:string, fileCount:number):Buffer|undefined {
  const size=fileCount*fields*8;
  if (!Number.isSafeInteger(size) || size<0 || size>maxStampBytes) return;
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const state=fstatSync(fd);
    if (!state.isFile() || state.size!==size) return;
    const bytes=Buffer.allocUnsafe(size);
    for(let at=0;at<size;){
      const read=readSync(fd,bytes,at,size-at,at);
      if (!read) return;
      at+=read;
    }
    return bytes;
  } finally {closeSync(fd);}
}

export interface ChangedTree {id:string; files:number; bytes:number; redactions:number}
export function patchWorkspace(store:Store,cwd:string,tree:string,stats:WorkspaceFileStamps,
    changed:number[],cache:SourceStatCache):ChangedTree|undefined {
  type Node={tree:TreeNode; children:Map<string,Node>};
  const read=(id:string):Node=>({tree:store.json<TreeNode>(id),children:new Map()});
  const root=read(tree);
  const targets=[];
  // Confirm every path was included in the admitted source tree before
  // capturing any payload. Ignored files, links and structural edits fall back.
  for (const i of changed) {
    const path=stats.paths[i], names=path.split('/');
    let node=root;
    for(const name of names.slice(0,-1)) {
      let child=node.children.get(name);
      if(!child){
        const entry=node.tree.entries.find(e=>e.name===name);
        if(entry?.kind!=='tree' || !entry.id)return;
        child=read(entry.id);node.children.set(name,child);
      }
      node=child;
    }
    const entry=node.tree.entries.find(e=>e.name===names.at(-1));
    if(entry?.kind!=='file' || !entry.id)return;
    const absolute=join(cwd,path);
    if(realpathSync(absolute)!==absolute)return;
    const state=lstatSync(absolute,{bigint:true});
    if(!state.isFile() || !stats.matches(i,state))throw new Error('Workspace changed during incremental capture');
    targets.push({entry,absolute,state});
  }
  const report={count:0};
  let bytes=0;
  for(const {entry,absolute,state} of targets){
    const witness=cache.witness?.source(absolute,state);
    const sourceWitness=witness?{} as {sha256?:string}:undefined;
    const file=snapshotFile(store,absolute,report,{expected:state,json:/\.(json|jsonl|ndjson)$/i.test(absolute),io:cache.stats,sourceWitness});
    entry.id=store.putJson(file);
    if(sourceWitness?.sha256 && entry.id===hash(canonical(file)))witness!(sourceWitness.sha256);
    bytes+=Number(state.size);
  }
  function publish(node:Node):string {
    for(const entry of node.tree.entries){
      const child=node.children.get(entry.name);
      if(child)entry.id=publish(child);
    }
    return store.putJson(node.tree);
  }
  return {id:publish(root),files:targets.length,bytes,redactions:report.count};
}
