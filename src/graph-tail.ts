// A bounded set of newly admitted checkpoints can share one immutable proof
// file. The large SQLite snapshot remains the base for ancestry and repairs.
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GraphDelta, RoleDetails, SealReader, VerifiedGraph } from './graph-seal.ts';

export const tailName = '.graph-v1.tail';
const limit = 1024 * 1024;
const maxGraphs = 16;
type ObjectCopy = {id:string; stamp:string; data:string};
type RoleRows = [string, [string,string][]][];
export type TailGraph = {root:string; base:string; size:number; added:string[]; roles:RoleRows};
export interface Tail { baseStamp:string; graphs:TailGraph[]; objects:ObjectCopy[] }
const hash = (bytes:Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The fixed allocation also bounds a read if another writer grows the file. */
function readSizedFile(path:string, size:number):Buffer {
  const fd=openSync(path,'r');
  try {
    const bytes=Buffer.allocUnsafe(size);
    let at=0;
    while (at<size) {
      const n=readSync(fd,bytes,at,size-at,null);
      if (!n) throw new Error('File changed during sealed read');
      at+=n;
    }
    if (fstatSync(fd).size!==size) throw new Error('File changed during sealed read');
    return bytes;
  } finally {closeSync(fd);}
}

export function loadTail(path:string, baseStamp:string, expectedDigest:string):Tail {
  const size=statSync(path).size;
  if (size > limit) throw new Error('Invalid graph tail length');
  const encoded = readSizedFile(path,size);
  if (encoded[64] !== 10 || encoded.toString('ascii',0,64) !== expectedDigest || expectedDigest !== hash(encoded.subarray(65)))
    throw new Error('Graph tail checksum mismatch');
  return parseTail(encoded.subarray(65),baseStamp);
}

export function parseTail(body:Buffer, baseStamp:string):Tail {
  const data:Tail = JSON.parse(body.toString('utf8'));
  if (data.baseStamp !== baseStamp) throw new Error('Graph tail base stamp mismatch');
  if (!Array.isArray(data.graphs) || !data.graphs.length || data.graphs.length>maxGraphs || !Array.isArray(data.objects))
    throw new Error('Invalid graph tail');
  return data;
}

/** Larger updates use the complete SQLite transaction. */
export function encodeTail(baseStamp:string, prior:Tail|undefined, delta:GraphDelta,
  source:(id:string)=>string, stamp:(path:string)=>string, hasCopy:(id:string)=>boolean):Buffer|undefined {
  if (!delta.base || delta.added.size>128 || (prior?.graphs.length ?? 0)>=maxGraphs) return;
  const roles:RoleRows = [];
  let metadataBytes = 0;
  for (const [kind, group] of delta.roles) {
    for (const [id, value] of group) {
      metadataBytes += Buffer.byteLength(value) + id.length + kind.length + 12;
      if (metadataBytes>limit) return;
    }
    roles.push([kind,[...group]]);
  }
  const graph:TailGraph = {root:delta.root,base:delta.base,size:delta.size,added:[...delta.added],roles};
  const data:Tail = {baseStamp,graphs:[...(prior?.graphs ?? []),graph],objects:[...(prior?.objects ?? [])]};
  let length = Buffer.byteLength(JSON.stringify(data)) + 65;
  if (length>limit) return;
  for (const id of delta.added) {
    if (hasCopy(id)) continue;
    const path = source(id), before = stamp(path);
    const size = statSync(path).size;
    length += Math.ceil(size/3)*4 + id.length + before.length + 64;
    if (length>limit) return;
    const bytes=readSizedFile(path,size);
    if (stamp(path)!==before || hash(bytes)!==id) throw new Error('Corrupt object '+id);
    data.objects.push({id,stamp:before,data:bytes.toString('base64')});
  }
  const body=Buffer.from(JSON.stringify(data));
  if (body.length+65>limit) return;
  return body;
}

export function writeTail(root:string, body:Buffer):string {
  const digest=hash(body);
  const final=join(root,tailName+'.'+digest), temp=final+'.'+randomUUID()+'.tmp';
  const fd=openSync(temp,'wx',0o600);
  try {
    writeFileSync(fd,digest+'\n');
    writeFileSync(fd,body);
    fsyncSync(fd);
  } catch (error) { rmSync(temp,{force:true}); throw error; }
  finally {closeSync(fd);}
  try {
    renameSync(temp,final);
  } finally {rmSync(temp,{force:true});}
  return digest;
}

export class TailReader implements SealReader {
  private graphs = new Map<string,{parent:string; size:number; added:Set<string>; roles:RoleDetails}>();
  private copies = new Map<string,ObjectCopy>();
  constructor(readonly base:SealReader, readonly tail:Tail, readonly digest:string, private stamp:(path:string)=>string) {
    for (const entry of tail.objects) this.copies.set(entry.id, entry);
    for (const g of tail.graphs) {
      const roles:RoleDetails = new Map(g.roles.map(([kind,rows])=>[kind,new Map(rows)]));
      this.graphs.set(g.root,{parent:g.base,size:g.size,added:new Set(g.added),roles});
    }
  }
  hasCopy(id:string) { return this.copies.has(id)||this.base.hasCopy(id); }
  fileVerified(id:string) {
    for (const g of this.graphs.values()) if (g.roles.get('file')?.has(id)) return true;
    return this.base.fileVerified(id);
  }
  filesVerified(ids:Iterable<string>) {
    const remaining=new Set(ids), found=new Set<string>();
    for (const graph of this.graphs.values())
      for (const id of graph.roles.get('file')?.keys() ?? []) if (remaining.delete(id)) found.add(id);
    for (const id of this.base.filesVerified(remaining)) found.add(id);
    return found;
  }
  role(root:string|undefined,kind:string,id:string):string|undefined {
    let local;
    while (root && (local=this.graphs.get(root))) {
      const value=local.roles.get(kind)?.get(id);
      if (value!==undefined) return value;
      root=local.parent;
    }
    return this.base.role(root,kind,id);
  }
  inheritedRoleIds(root:string, kind:string, ids:readonly string[]) {
    const remaining=new Set(ids), found=new Set<string>();
    let local;
    while ((local=this.graphs.get(root))) {
      for (const id of local.roles.get(kind)?.keys() ?? []) if (remaining.delete(id)) found.add(id);
      root=local.parent;
    }
    for (const id of this.base.inheritedRoleIds(root,kind,[...remaining])) found.add(id);
    return found;
  }
  graph(root:string):VerifiedGraph|undefined {
    const overlay=this, entry=this.graphs.get(root);
    if (!entry) {
      const graph=this.base.graph(root);
      if (!graph) return;
      return {...graph, *ids(base) {
        if (!base || !overlay.graphs.has(base)) {yield* graph.ids(base);return;}
        const excluded=overlay.graph(base)!;
        for (const id of graph.ids()) if (!excluded.has(id)) yield id;
      }};
    }
    const parent=this.graph(entry.parent);
    if (!parent) throw new Error('Graph tail base is unavailable');
    return {root,size:entry.size,has(id){return entry.added.has(id)||parent.has(id);},
      *ids(base) {
        if (base===root) return;
        const excluded=base ? overlay.graph(base) : undefined;
        for (const id of entry.added) if (!excluded?.has(id)) yield id;
        // An excluded sibling can itself be in the tail, outside the SQL
        // reader's namespace. Carry its difference through to the base.
        yield* parent.ids(base);
      }};
  }
  path(id:string,loose:string) {
    const obj=this.copies.get(id);
    if (!obj) return this.base.path(id,loose);
    return restoreSmallCopy(obj,loose,this.stamp);
  }
  audit() {
    const result=this.base.audit();
    for (const [id,obj] of this.copies) {
      if (hash(Buffer.from(obj.data,'base64'))!==id) result.errors.push('Corrupt sealed object '+id);
      result.objects++;
    }
    return result;
  }
}
function restoreSmallCopy(copy:ObjectCopy,loose:string,fileStamp:(path:string)=>string) {
  try { if (fileStamp(loose)===copy.stamp) return loose; }
  catch (e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e; }
  const bytes=Buffer.from(copy.data,'base64');
  if (hash(bytes)!==copy.id) throw new Error('Corrupt sealed object '+copy.id);
  // A repaired inode has a new stamp. Avoid repeated replacements, and never
  // read an attacker-grown loose file into memory.
  try { if (statSync(loose).size===bytes.length && readSizedFile(loose,bytes.length).equals(bytes)) return loose; }
  catch (e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e; }
  mkdirSync(dirname(loose),{recursive:true});
  const temp=loose+'.'+randomUUID()+'.tmp';
  try {
    writeFileSync(temp,bytes,{flag:'wx',mode:0o600}); renameSync(temp,loose);
  } finally {rmSync(temp,{force:true});}
  return loose;
}
