import {isHarness} from './harnesses/catalog.ts';
import {progressTick} from './progress.ts';
import {hasVerifiedGraph, verifiedGraph} from './distribution.ts';
import {confirmJournalRef,readSeal,inspectGraphSeal} from './graph-seal.ts';
import {withStoreActivity} from './store-activity.ts';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync, linkSync, unlinkSync, renameSync, openSync, closeSync, readSync, writeSync, fstatSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from './sqlite.ts';
import {MAX_SESSION_RECORD_BYTES} from './session-io.ts';
import type { Collection,Image, FileNode, TreeNode } from './types.ts';
import {validateGitState,validateHiddenUserRows} from './types.ts';

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${Array.from(value, canonical).join(',')}]`;
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Object contains a non-finite number');
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`;
  }
  const result = JSON.stringify(value);
  if (result === undefined) throw new Error('Object contains a non-JSON value');
  return result;
}

export function assertHash(id: string): void {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid object id');
}

export function assertName(name: string): void {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[/\\\x00-\x1f]/.test(name)) {
    throw new Error('Invalid path component');
  }
}

function processStart(pid: number): string | undefined {
  try { return execFileSync('ps', ['-p', String(pid), '-o', 'lstart='], {encoding:'utf8', stdio:['ignore','pipe','ignore'], env:{...process.env,LC_ALL:'C'}}).trim() || undefined; }
  catch { return undefined; }
}

let ownProcessStart: string | undefined;
function lockOwner(path: string) {
  let owner: any;
  try { owner = JSON.parse(readFileSync(path,'utf8')); } catch { return {state:'unknown' as const}; }
  if (owner?.kind !== 'agent-go-ref-lock' || !Number.isSafeInteger(owner.pid) || owner.pid < 1) return {state:'unknown' as const};
  try { process.kill(owner.pid,0); }
  catch (error: any) { return {state: error.code === 'ESRCH' ? 'stale' as const : 'active' as const, owner}; }
  const start = processStart(owner.pid);
  return {state: start && owner.processStart && start !== owner.processStart ? 'stale' as const : 'active' as const, owner};
}

export class Store {
  readonly root: string;
  constructor(root: string) { this.root = resolve(root); }

  objectPath(id: string): string {
    assertHash(id);
    return join(this.root, 'objects', id.slice(0, 2), id.slice(2));
  }

  verifiedFilesForCapture(ids?: Iterable<string>): (id: string) => boolean {
    const proof = readSeal(this.root);
    if (!proof) return () => false;
    if (ids) {
      const verified = proof.filesVerified(ids);
      return id => verified.has(id);
    }
    return id => proof.fileVerified(id);
  }
  verifiedFile(id: string): boolean { return this.verifiedFilesForCapture()(id); }

  /** A graph transport always has a hash-verified, restorable replica behind each ID. */
  verifiedPath(id: string): string {
    const loose = this.objectPath(id);
    const verified = readSeal(this.root)?.path(id,loose);
    if (verified) return verified;
    this.verify(id);
    return loose;
  }

  /** Local checkout accepts historical image shapes beyond distribution admission. */
  validateReachable(id: string): void {
    if (hasVerifiedGraph(this,id)) return;
    try { verifiedGraph(this,id); }
    catch (error) {
      // A local image can include a link or legacy native representation that is
      // intentionally ineligible for transport. Preserve the local v1 contract.
      if ((error as NodeJS.ErrnoException).code || this.collection(id)) throw error;
      this.reachable(id);
    }
  }

  put(bytes: Uint8Array): string {
    progressTick();
    return withStoreActivity(this.root,()=>this.putActive(bytes));
  }

  private putActive(bytes: Uint8Array): string {
    const id = createHash('sha256').update(bytes).digest('hex');
    const path = this.objectPath(id);
    if (existsSync(path)) { this.get(id); return id; }
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.${randomUUID()}.tmp`;
    writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    try {
      try { linkSync(temp, path); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        this.get(id);
      }
    } finally { unlinkSync(temp); }
    return id;
  }

  putJson(value: unknown): string { return this.put(Buffer.from(canonical(value))); }

  /** Copy and hash a file using fixed payload buffers before publishing its object. */
  putFile(source: string, expectedHash?: string): string {
    return withStoreActivity(this.root,()=>this.putFileActive(source,expectedHash));
  }

  private putFileActive(source: string, expectedHash?: string): string {
    const directory = join(this.root,'tmp');
    mkdirSync(directory,{recursive:true});
    const temp = join(directory,`${randomUUID()}.tmp`);
    const input = openSync(source,'r');
    let output: number | undefined;
    try {
      const before = fstatSync(input,{bigint:true});
      output = openSync(temp,'wx',0o600);
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(128*1024);
      let length: number;
      while ((length=readSync(input,buffer,0,buffer.length,null)) > 0) {
        hash.update(buffer.subarray(0,length));
        let written=0;
        while (written<length) written+=writeSync(output,buffer,written,length-written);
      }
      const after = fstatSync(input,{bigint:true});
      const current = statSync(source,{bigint:true});
      for (const key of ['size','mtimeNs','ctimeNs','ino','dev'] as const) if (before[key] !== after[key] || after[key] !== current[key]) throw new Error('Object source changed during import');
      const id = hash.digest('hex');
      if (expectedHash && id !== expectedHash) throw new Error(`Corrupt object ${expectedHash}`);
      closeSync(output); output=undefined;
      const target=this.objectPath(id);
      mkdirSync(dirname(target),{recursive:true});
      try { linkSync(temp,target); } catch(error: any) { if(error.code!=='EEXIST') throw error; this.verify(id); }
      return id;
    } finally { closeSync(input); if(output!==undefined)closeSync(output); if(existsSync(temp))unlinkSync(temp); }
  }

  verify(id: string): number {
    progressTick();
    const descriptor=openSync(this.objectPath(id),'r');
    try {
      const hash=createHash('sha256');
      const buffer=Buffer.allocUnsafe(128*1024);
      let size=0,length: number;
      while ((length=readSync(descriptor,buffer,0,buffer.length,null))>0) {hash.update(buffer.subarray(0,length));size+=length;}
      if(hash.digest('hex')!==id)throw new Error(`Corrupt object ${id}`);
      return size;
    } finally {closeSync(descriptor);}
  }

  private refTransaction<T>(operation: () => T): T {
    const directory=join(this.root,'refs');
    mkdirSync(directory,{recursive:true});
    const db=new DatabaseSync(join(this.root,'.ref-guard.sqlite'));
    try {
      db.exec('PRAGMA busy_timeout=30000; CREATE TABLE IF NOT EXISTS guard (id INTEGER PRIMARY KEY); BEGIN IMMEDIATE');
      try { const result=operation();db.exec('COMMIT');return result; }
      catch(error){db.exec('ROLLBACK');throw error;}
    } finally {db.close();}
  }

  get(id: string): Buffer {
    const bytes = readFileSync(this.objectPath(id));
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (id !== actual) throw new Error(`Corrupt object ${id}`);
    return bytes;
  }

  json<T>(id: string): T { return JSON.parse(this.get(id).toString('utf8')) as T; }

  resolve(imageOrRef: string): string {
    if (/^[a-f0-9]{64}$/.test(imageOrRef)) return imageOrRef;
    assertName(imageOrRef);
    const id = readFileSync(join(this.root, 'refs', imageOrRef), 'utf8').trim();
    assertHash(id);
    return id;
  }

  readRef(name: string): string | null {
    assertName(name);
    if (!existsSync(join(this.root, 'refs', name))) return null;
    return this.resolve(name);
  }

  publish(name: string, id: string, expected?: string | null): void {
    return withStoreActivity(this.root,()=>this.publishActive(name,id,expected));
  }

  private publishActive(name: string, id: string, expected?: string | null): void {
    assertName(name);
    this.validateReachable(id);
    // A repeated local save has no insertion callback and no ref mutation.
    // The atomic ref read is its linearization point; pending or legacy locks
    // still take the serialized path. Registry insertion always uses commitGraph.
    if (id===expected && !existsSync(join(this.root,'refs',name+'.lock')) && this.readRef(name)===id) return;
    this.commitGraph(id, name, expected, () => {});
  }

  /** Serialize insertion of an already validated graph with every CAS ref writer. */
  commitGraph(id: string, name: string | undefined, expected: string | null | undefined, insert: () => void): void {
    return withStoreActivity(this.root,()=>this.commitGraphActive(id,name,expected,insert));
  }

  private commitGraphActive(id: string, name: string | undefined, expected: string | null | undefined, insert: () => void): void {
    assertHash(id);
    if (name !== undefined) assertName(name);
    this.refTransaction(() => {
      if (name === undefined) { insert(); return; }
      const directory = join(this.root, 'refs');
      const lock = join(directory, `${name}.lock`);
      if (expected === id && !existsSync(lock) && this.readRef(name) === id) {
        insert();
        return;
      }
      writeFileSync(lock, JSON.stringify({
        kind:'agent-go-ref-lock', version:1, pid:process.pid, processStart:(ownProcessStart ??= processStart(process.pid)),
        createdAt:new Date().toISOString(), owner:randomUUID(),
      }), { flag:'wx', mode:0o600 });
      const temp = join(directory, `${name}.${randomUUID()}.tmp`);
      try {
        if (expected !== undefined && this.readRef(name) !== expected) throw new Error('Ref changed concurrently');
        writeFileSync(temp, `${id}\n`, {flag:'wx', mode:0o600});
        insert();
        confirmJournalRef(this.root,id);
        renameSync(temp, join(directory, name));
      } finally {
        if (existsSync(temp)) unlinkSync(temp);
        unlinkSync(lock);
      }
    });
  }

  removeRef(name:string) {
    assertName(name);
    return withStoreActivity(this.root,()=>this.refTransaction(()=>{
      const path=join(this.root,'refs',name);
      if(existsSync(path+'.lock'))throw new Error('Ref is locked');
      const image=this.readRef(name);
      if(!image)throw new Error('Unknown local image name: '+name);
      unlinkSync(path);
      return {removed:name,image};
    }));
  }

  renameRef(from:string,to:string,force=false) {
    assertName(from);
    assertName(to);
    if(from===to)throw new Error('Choose a different destination image name');
    return withStoreActivity(this.root,()=>this.refTransaction(()=>{
      const fromPath=join(this.root,'refs',from);
      const toPath=join(this.root,'refs',to);
      if(existsSync(fromPath+'.lock')||existsSync(toPath+'.lock'))throw new Error('Ref is locked');
      const image=this.readRef(from);
      if(!image)throw new Error('Unknown local image name: '+from);
      const existing=this.readRef(to);
      let overwritten=!!existing;
      if(existing){
        // A case-insensitive lookup can return the source itself. Compare
        // directory entries, since two distinct refs may hold the same ID.
        const source=lstatSync(fromPath,{bigint:true}),target=lstatSync(toPath,{bigint:true});
        if(source.ino!==0n && source.dev===target.dev && source.ino===target.ino){
          // POSIX rename between hard links silently leaves both names in place.
          if(source.nlink!==1n)throw new Error('Cannot rename between linked image references');
          overwritten=false;
        }
        if(overwritten&&!force)throw new Error('Local image already exists: '+to+'. Use -f to overwrite.');
      }
      // Both names live in the same directory under the ref transaction.
      // A separate unlink would remove the new ref on case-insensitive volumes.
      renameSync(fromPath,toPath);
      return {from,to,image,overwritten};
    }));
  }

  unlock(name: string, forceUnknown = false) {
    assertName(name);
    return this.refTransaction(() => {
      const path=join(this.root,'refs',`${name}.lock`);
      if(!existsSync(path))return {name,removed:false,state:'absent'};
      if(/^[a-f0-9]{64}$/.test(readFileSync(path,'utf8').trim()))return {name,removed:false,state:'named-ref'};
      const status=lockOwner(path);
      if(status.state==='active')throw new Error('Ref lock owner is still active');
      if(status.state==='unknown'&&!forceUnknown)throw new Error('Unknown legacy lock owner; inspect and use --force-unknown explicitly');
      unlinkSync(path);
      return {name,removed:true,state:status.state};
    });
  }

  diagnose():ReturnType<Store['fsck']> & {initialized:boolean} {
    // A first run has always reported a valid empty store. Preserve that
    // contract without taking the GC guard, which creates a directory and DB.
    // Only absence qualifies. Permission errors must still surface.
    if(!lstatSync(this.root,{throwIfNoEntry:false}))return {
      initialized:false,valid:true,refs:{},objects:0,unreferenced:0,locks:[],temporaryRefs:[],
      seal:{status:'absent',bytes:0,objects:0,errors:[]},errors:[],
    };
    return {initialized:true,...this.fsck()};
  }

  fsck() { return withStoreActivity(this.root,()=>this.fsckActive()); }

  private fsckActive() {
    const errors: string[]=[];
    const locks: {name:string;state:string;owner?:unknown}[]=[];
    const refs: Record<string,string>={};
    const temporaryRefs: string[]=[];
    const reachable=new Set<string>();
    const refDirectory=join(this.root,'refs');
    if(existsSync(refDirectory))for(const name of readdirSync(refDirectory)) {
      if(name.startsWith('.maintenance.sqlite'))continue;
      if(/\.[a-f0-9-]{36}\.tmp$/.test(name)){temporaryRefs.push(name);continue;}
      const path=join(refDirectory,name);
      if(!statSync(path).isFile())continue;
      const value=readFileSync(path,'utf8').trim();
      if(name.endsWith('.lock')&&!/^[a-f0-9]{64}$/.test(value)){locks.push({name:name.slice(0,-5),...lockOwner(path)});continue;}
      try {const id=this.resolve(name);refs[name]=id;for(const object of this.reachable(id))reachable.add(object);}
      catch(error){errors.push(`${name}: ${String(error)}`);}
    }
    let objects=0,unreferenced=0;
    const directory=join(this.root,'objects');
    if(existsSync(directory))for(const prefix of readdirSync(directory)) {
      if(!/^[a-f0-9]{2}$/.test(prefix)){errors.push(`Invalid object prefix ${prefix}`);continue;}
      for(const tail of readdirSync(join(directory,prefix))) {
        const id=prefix+tail;
        if(tail.endsWith('.tmp'))continue;
        try {assertHash(id);this.verify(id);objects++;if(!reachable.has(id))unreferenced++;}
        catch(error){errors.push(String(error));}
      }
    }
    const seal=inspectGraphSeal(this.root);
    errors.push(...seal.errors);
    return {valid:errors.length===0,refs,objects,unreferenced,locks,temporaryRefs,seal,errors};
  }

  // Only a root may be a collection. Validate redundant metadata against
  // the member manifests before using it for display, checkout or admission.
  collection(id:string):Collection|undefined {
    const read=(hash:string)=>{
      if(statSync(this.objectPath(hash)).size>MAX_SESSION_RECORD_BYTES)throw new Error('Distribution JSON object exceeds 64 MiB');
      return this.json<Image|Collection>(hash);
    };
    const root=read(id);
    if(root?.kind!=='collection')return;
    if(root.version!==1 || !Array.isArray(root.members) || root.members.length<2 ||
        typeof root.cwd!=='string'||!root.cwd)throw new Error('Invalid collection manifest');
    assertHash(root.workspace);
    const seen=new Set<string>();
    let shared:string|undefined;
    for(const member of root.members){
      if(!member || !isHarness(member.harness) || typeof member.title!=='string' ||
          !Number.isFinite(member.updatedAtMs) || seen.has(member.image))throw new Error('Invalid or duplicate collection member');
      assertHash(member.image);
      seen.add(member.image);
      const image=read(member.image);
      if(image.kind!=='image'||image.version!==1||image.workspace!==root.workspace||
          image.cwd!==root.cwd||image.harness!==member.harness||(image.workspaceMode??'full')!==root.workspaceMode)
        throw new Error('Collection member does not match its workspace or harness');
      const planes=canonical([image.git??null,image.gitState??null,image.policy??null,image.resources??null,image.resourceRoot??null]);
      if(shared!==undefined && planes!==shared)throw new Error('Collection members have incompatible workspace state');
      shared=planes;
    }
    return root;
  }

  image(id: string): Image {
    const image = this.json<Image>(id);
    if (image.kind !== 'image' || image.version !== 1 || !isHarness(image.harness)
      || typeof image.cwd !== 'string' || !Array.isArray(image.native) || !image.view
      || !Array.isArray(image.view.messages)) throw new Error('Unsupported image format');
    validateGitState(image);
    validateHiddenUserRows(image.view);
    return image;
  }

  reachable(root: string): Set<string> {
    const seen = new Set<string>();
    const visit = (id: string, type: 'image' | 'tree' | 'file' | 'blob', ancestry: Set<string>) => {
      assertHash(id);
      if (ancestry.has(id)) throw new Error('Cyclic image graph');
      if (seen.has(`${type}:${id}`)) return;
      const next = new Set(ancestry).add(id);
      this.verify(id);
      seen.add(`${type}:${id}`);
      if (type === 'image') {
        const image = this.image(id);
        visit(image.workspace, 'tree', next);
        if (image.artifacts) visit(image.artifacts, 'tree', next);
        if (image.resources) visit(image.resources, 'tree', next);
        if (image.git) visit(image.git, 'tree', next);
        if (image.policy) visit(image.policy, 'blob', next);
        for (const chunk of image.native) visit(chunk, 'blob', next);
        visit(image.view.header, 'blob', next);
        visit(image.view.model, 'blob', next);
        for (const message of image.view.messages) visit(message, 'blob', next);
        if (image.parent) visit(image.parent, 'image', next);
      } else if (type === 'tree') {
        const tree = this.json<TreeNode>(id);
        if (tree.kind !== 'tree' || !Array.isArray(tree.entries)) throw new Error('Invalid tree');
        const names = new Set<string>();
        for (const entry of tree.entries) {
          assertName(entry.name);
          if (names.has(entry.name)) throw new Error('Duplicate tree entry');
          names.add(entry.name);
          if (entry.kind === 'link') {
            if (typeof entry.target !== 'string') throw new Error('Invalid symbolic link');
          } else if (entry.kind === 'file' || entry.kind === 'tree') {
            if (!entry.id) throw new Error('Missing tree object');
            visit(entry.id, entry.kind, next);
          } else throw new Error('Unknown tree entry kind');
        }
      } else if (type === 'file') {
        const file = this.json<FileNode>(id);
        if (file.kind !== 'file' || !Array.isArray(file.chunks) || !Number.isInteger(file.mode)
          || file.mode < 0 || file.mode > 0o777) throw new Error('Invalid file');
        for (const chunk of file.chunks) visit(chunk, 'blob', next);
      }
    };
    const collection=this.collection(root);
    if(collection){
      seen.add('collection:'+root);
      for(const member of collection.members)visit(member.image,'image',new Set([root]));
    }else visit(root, 'image', new Set());
    return new Set([...seen].map(value => value.slice(value.indexOf(':') + 1)));
  }
}

export function sync(source: Store, target: Store, imageOrRef: string, ref?: string) {
  return withStoreActivity(source.root,()=> withStoreActivity(target.root,()=> syncActive(source,target,imageOrRef,ref)));
}

function syncActive(source: Store, target: Store, imageOrRef: string, ref?: string) {
  const expected = ref ? target.readRef(ref) : undefined;
  const id = source.resolve(imageOrRef);
  let graph;
  try { graph = verifiedGraph(source,id); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code) throw error;
    // A legacy local image can predate strict network admission metadata.
    // Use the original checked full copy for that store-to-store operation.
    const all = source.reachable(id);
    let transferredObjects=0, transferredBytes=0;
    for (const object of all) {
      if (existsSync(target.objectPath(object))) { target.verify(object); continue; }
      const path = source.objectPath(object);
      target.putFile(path,object);
      transferredObjects++;
      transferredBytes+=statSync(path).size;
    }
    target.reachable(id);
    if (ref) target.publish(ref,id,expected);
    return {image:id,transferredObjects,transferredBytes,reachableObjects:all.size};
  }
  const base = expected && hasVerifiedGraph(target,expected) && hasVerifiedGraph(source,expected) ? expected : undefined;
  let transferredObjects = 0, transferredBytes = 0;
  for (const object of graph.ids(base)) {
    if (existsSync(target.objectPath(object))) { target.verify(object); continue; }
    const path = source.verifiedPath(object);
    target.putFile(path,object);
    transferredObjects++;
    transferredBytes += statSync(path).size;
  }
  const admitted = verifiedGraph(target,id);
  if (ref) target.commitGraph(id,ref,expected,()=>{
    if (!hasVerifiedGraph(target,id)) throw new Error('Verified graph changed before publication');
  });
  return { image:id, transferredObjects, transferredBytes, reachableObjects:admitted.size };
}
