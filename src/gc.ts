import {readFileSync,lstatSync,mkdirSync,readdirSync,rmSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {assertHash} from './object-format.ts';
import type {Store} from './store.ts';
import {discardGraphSeal,graphSealBytes} from './graph-seal.ts';
import {withExclusiveMaintenance} from './store-activity.ts';

const uploadTTL = 60*60*1000;
const pinTTL = 10*60*1000;

function children(directory:string):string[] {
  try {if (!lstatSync(directory).isDirectory()) throw new Error('Invalid store directory');}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT') return [];throw error;}
  return readdirSync(directory);
}

export function markTransfer(store:Store,image:string,kind:'upload'|'download') {
  assertHash(image);
  const directory=join(store.root,'leases',kind);
  mkdirSync(directory,{recursive:true,mode:0o700});
  writeFileSync(join(directory,image),'',{mode:0o600});
}

export function finishUpload(store:Store,image:string) {
  assertHash(image);
  rmSync(join(store.root,'leases','upload',image),{force:true});
}

export function collectStore(store:Store,options:{pruneIncoming?:boolean;dryRun?:boolean}={}) {
  return withExclusiveMaintenance(store.root,()=>{
    const now=Date.now(), reachable=new Set<string>(), activeUploads=new Set<string>();
    const expired:string[]=[], garbage:string[]=[], incoming:string[]=[];
    // Resolve the entire image or collection before sweeping anything.
    const markRoot=(root:string)=>{
      for(const id of store.reachable(root))reachable.add(id);
    };
    for (const ref of children(join(store.root,'refs'))) {
      const path=join(store.root,'refs',ref);
      if (!lstatSync(path).isFile()) throw new Error('Invalid store reference');
      const root=readFileSync(path,'utf8').trim();
      if(!/^[a-f0-9]{64}$/.test(root))throw new Error('Resolve pending or invalid refs before collection');
      markRoot(root);
    }
    for (const kind of ['upload','download'] as const) {
      const directory=join(store.root,'leases',kind);
      for (const id of children(directory)) {
        assertHash(id);
        const path=join(directory,id),stat=lstatSync(path);
        if (!stat.isFile()) throw new Error('Invalid registry lease');
        if (stat.mtimeMs < now-(kind==='upload'?uploadTTL:pinTTL)) {expired.push(path);continue;}
        if (kind==='upload') activeUploads.add(id);
        else markRoot(id);
      }
    }
    // A negotiated upload may depend on existing objects with no current ref.
    // Preserve those objects until commit, expiration or a subsequent retry.
    let bytes=0;
    const directory=join(store.root,'objects');
    if (!activeUploads.size) for (const prefix of children(directory)) {
      if (!/^[0-9a-f]{2}$/.test(prefix)) throw new Error('Invalid object directory');
      for(const name of children(join(directory,prefix))) {
        if(name.endsWith('.tmp')) continue;
        const id=prefix+name;assertHash(id);
        const path=store.objectPath(id),stat=lstatSync(path);
        if (!stat.isFile()) throw new Error('Invalid object file');
        if (!reachable.has(id)) {garbage.push(path);bytes+=stat.size;}
      }
    }
    if(options.pruneIncoming) for(const id of children(join(store.root,'incoming'))) {
      assertHash(id);
      const path=join(store.root,'incoming',id), stat=lstatSync(path);
      if (!stat.isDirectory()) throw new Error('Invalid incoming root');
      if (!activeUploads.has(id) && stat.mtimeMs < now-uploadTTL) incoming.push(path);
    }
    const sealBytes = activeUploads.size ? 0 : graphSealBytes(store.root);
    if (!options.dryRun) {
      // Unreferenced blobs can survive only in the authority after manual loose-file deletion.
      if (!activeUploads.size) discardGraphSeal(store.root);
      for (const path of garbage) unlinkSync(path);
      for (const path of incoming) rmSync(path,{recursive:true});
      for (const path of expired) unlinkSync(path);
    }
    return {dryRun:!!options.dryRun,reachableObjects:reachable.size,orphanObjects:garbage.length,
      orphanBytes:bytes,sealBytes,expiredIncoming:incoming.length,activeUploads:activeUploads.size,objectSweepDeferred:activeUploads.size>0};
  });
}
