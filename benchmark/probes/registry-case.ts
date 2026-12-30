import assert from 'node:assert/strict';
import {randomBytes, randomFillSync} from 'node:crypto';
import {closeSync, mkdirSync, openSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {request as httpRequest} from 'node:http';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {load, saveCaptureRecords} from '../../src/image.ts';
import {writeAll} from '../../src/session-io.ts';
import {Store} from '../../src/store.ts';
import {hasVerified, incomingStore} from '../../src/distribution.ts';
import {serveRegistry, pushRegistry, pullRegistry} from '../../src/registry.ts';
import {hashFile} from '../../src/workspace/file-stream.ts';

function fixture(directory: string, size: number) {
  const workspace = join(directory,'workspace');
  mkdirSync(workspace,{recursive:true});
  const dataPath = join(workspace,'payload.bin');
  const descriptor = openSync(dataPath, 'wx');
  const block = Buffer.allocUnsafe(65536);
  try {
    for (let offset=0; offset<size; offset+=block.length) {
      randomFillSync(block);
      writeAll(descriptor,block.subarray(0, Math.min(block.length,size-offset)));
    }
  } finally {closeSync(descriptor);}
  const source = new Store(join(directory,'source'));
  function checkpoint(rounds: number, ref = 'work', parent?: string, suffix='') {
    const messages = Array.from({length:rounds*2},(_,i) => ({
      role:i%2===0?'user':'assistant', content:`Step ${i}: review the example fixture. ${suffix}`,timestamp:i,
    }));
    const native = [
      {type:'session',id:'network-fixture',version:3,cwd:workspace},
      ...messages.map((message,i) => ({type:'message',id:'m'+i,parentId:i===0?null:'m'+(i-1),message})),
    ];
    return saveCaptureRecords(source,{harness:'pi',harnessVersion:'1.5.2',native,header:{systemPrompt:'Review the fixture.'},
      messages,model:{provider:'fixture',modelId:'fixture'},notes:[]},{workspace,session:join(directory,'session.jsonl'),ref,parent}).image;
  }
  return {source,checkpoint,dataPath};
}

function tokens() { return {writeToken:randomBytes(20).toString('hex'),readToken:randomBytes(20).toString('hex')}; }

export async function registryEfficiency(directory: string, size=64*1024**2, initialRounds=128) {
  const {source,checkpoint,dataPath}=fixture(directory,size);
  const remote=new Store(join(directory,'registry')), replica=new Store(join(directory,'replica'));
  const auth=tokens();
  const server=serveRegistry(remote,{...auth,port:0});
  const stages: Record<string, {
    transfer: Awaited<ReturnType<typeof pushRegistry>>;
    server: typeof server.counters;
    elapsedMs: number;
  }> = {};
  async function measure(name:string, operation:()=>ReturnType<typeof pushRegistry>) {
    const before={...server.counters}, started=performance.now();
    const transfer=await operation();
    const counts={...server.counters};
    for(const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key]-=before[key];
    stages[name]={transfer,server:counts,elapsedMs:Math.round(performance.now()-started)};
  }
  const push=()=>pushRegistry(source,'work',server.url,'shared',{token:auth.writeToken});
  const pull=()=>pullRegistry(replica,'shared',server.url,'shared',{token:auth.readToken});
  try {
    const first = checkpoint(initialRounds);
    await measure('firstPush',push);
    assert(stages.firstPush.server.uploadedObjectBytes >= size);
    await measure('firstPull',pull);
    const second = checkpoint(initialRounds+2);
    assert.equal(source.image(second).parent,first);
    await measure('deltaPush',push);
    await measure('deltaPull',pull);
    await measure('repeatPush',push);
    await measure('repeatPull',pull);
    for(const [name,record] of Object.entries(stages)) {
      const isPush=name.endsWith('Push');
      assert.equal(record.transfer.transferredBytes,isPush?record.server.uploadedObjectBytes:record.server.downloadedObjectBytes);
      assert.equal(record.transfer.transferredObjects,isPush?record.server.uploadedObjects:record.server.downloadedObjects);
    }
    assert(stages.deltaPush.transfer.transferredBytes>0);
    const deltaRequestBodyBytes = stages.deltaPush.server.uploadedObjectBytes + stages.deltaPush.server.requestControlBytes;
    assert(deltaRequestBodyBytes<64*1024, 'Two turns must fit in 64 KiB of total HTTP request bodies');
    assert.equal(stages.repeatPush.transfer.transferredBytes,0);
    assert.equal(stages.repeatPull.transfer.transferredBytes,0);
    assert.equal(stages.repeatPush.transfer.transferredObjects,0);
    assert.equal(stages.repeatPull.transfer.transferredObjects,0);
    assert.equal(stages.repeatPull.server.inventoryBytes,0);
    assert.equal(stages.deltaPull.server.inventoryBytes,stages.deltaPull.transfer.transferredObjects * 65);
    assert.equal(remote.resolve('shared'),second);
    assert.equal(replica.resolve('shared'),second);
    const restored = load(replica, 'shared', join(directory,'restored'));
    assert.equal(hashFile(join(restored.workspace,'payload.bin')),hashFile(dataPath));
    const fsck=remote.fsck();
    assert(fsck.valid && fsck.unreferenced===0);
    return {fileBytes:size, initialRounds, appendedRounds:2, deltaRequestBodyBytes, stages, initialImage:first, finalImage:second,
      restoredBytes:statSync(join(restored.workspace,'payload.bin')).size, restoredHashExact:true, registryFsck:fsck};
  } finally {await server.stop();}
}

async function awaitCondition(predicate: () => boolean) {
  for(let step=0; step<300; step++) {
    if(predicate()) return;
    await delay(10);
  }
  throw new Error('Timed out waiting for the registry connection');
}

export async function registryFaults(directory: string) {
  const {source, checkpoint}=fixture(directory,768*1024);
  const remote=new Store(join(directory,'registry')), replica=new Store(join(directory,'replica'));
  const auth=tokens(), options={token:auth.writeToken};
  let server=serveRegistry(remote,{...auth,port:0});
  const path=(suffix:string)=>server.url+'/v1'+suffix;
  const headers={authorization:'Bearer '+auth.writeToken};
  const put=(image:string,id:string,bytes:BodyInit,length:number)=>fetch(path('/incoming/'+image+'/'+id),
    {method:'PUT',headers:{...headers,'content-length':String(length)},body:bytes});
  const publish=(image:string, expected:string|null)=>fetch(path('/refs/shared'),{method:'PUT',
    headers:{...headers,'content-type':'application/json'},body:JSON.stringify({image,expected})});
  const first=checkpoint(4);
  try {
    await pushRegistry(source,first,server.url,'shared',options);
    const initialFsck=remote.fsck();
    const authDenied=await fetch(path('/refs/shared'));
    assert.equal(authDenied.status,401);
    const forbidden=await fetch(path('/missing'),{method:'POST',headers:{authorization:'Bearer '+auth.readToken},body:'{}'});
    assert.equal(forbidden.status,403);
    const next=checkpoint(6);
    const missing=[...source.reachable(next)].filter(id=>!hasVerified(remote,id));
    assert(missing.length>=3);
    const [completed, partial]=missing;
    const stage=incomingStore(remote,next);
    const completedFile=Bun.file(source.objectPath(completed));
    assert.equal((await put(next,completed,await completedFile.bytes(),completedFile.size)).status,200);
    assert(hasVerified(stage,completed));
    const objectBytes=readFileSync(source.objectPath(partial));
    const cut=Math.max(1,Math.floor(objectBytes.length/2));
    const received=server.counters.uploadedObjectBytes;
    // A raw HTTP client closes its connection after a strict prefix, without
    // completing the declared byte count.
    const socket=httpRequest(path('/incoming/'+next+'/'+partial),{method:'PUT',headers:{...headers,'content-length':objectBytes.length}});
    socket.on('error',()=>{});
    socket.write(objectBytes.subarray(0,cut));
    try {await awaitCondition(()=>server.counters.uploadedObjectBytes>received);} finally {socket.destroy();}
    await awaitCondition(()=>!readdirSync(join(stage.root,'tmp')).length);
    assert(!hasVerified(stage,partial));
    assert.equal((await publish(next,first)).status,400);
    assert.equal(remote.resolve('shared'),first);
    assert.deepEqual(remote.fsck(),initialFsck);
    const invalidBytes=Buffer.from('corrupt fixture');
    assert.equal((await put(next,partial,invalidBytes,invalidBytes.length)).status,400);
    assert(!hasVerified(stage,partial));
    assert.deepEqual(remote.fsck(),initialFsck);
    // Stage a correctly hashed tree with an invalid POSIX entry, then request
    // publication. Guard both invalid CAS acceptance and publication timing.
    const tree=source.putJson({kind:'tree',entries:[{kind:'link',name:'invalid/component',target:'fixture'}]});
    const invalid=source.putJson({...source.image(first),workspace:tree});
    for (const id of [tree,invalid]) {
      const file=Bun.file(source.objectPath(id));
      assert.equal((await put(invalid,id,await file.bytes(),file.size)).status,200);
    }
    assert.equal((await publish(invalid,first)).status,400);
    assert.deepEqual(remote.fsck(),initialFsck);
    assert.equal((await fetch(path('/graphs/'+invalid),{headers})).status,404);
    assert.equal((await fetch(path('/graphs/'+first+'/objects/'+invalid),{headers})).status,404);
    await server.stop();
    server=serveRegistry(remote,{...auth,port:0});
    const resume=await pushRegistry(source,next,server.url,'shared',{...options,expected:first});
    assert.equal(resume.transferredObjects,missing.length-1);
    assert.equal(resume.transferredBytes,missing.slice(1).reduce((n,id)=>n+statSync(source.objectPath(id)).size,0));
    // Simulate a short response after two complete downloads. The retry uses a
    // fresh direct connection and reads only objects absent from the quarantine.
    let sent=0;
    const proxy=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(req) {
      const suffix=new URL(req.url).pathname;
      const upstream=await fetch(server.url+suffix,{headers:{authorization:'Bearer '+auth.readToken}});
      if (upstream.ok && suffix.includes('/objects/') && ++sent===3) {
        const bytes=await upstream.arrayBuffer();
        return new Response(bytes.slice(0, Math.floor(bytes.byteLength/2)),{headers:{'content-type':'application/octet-stream','content-length':String(bytes.byteLength)}});
      }
      return upstream;
    }});
    try {await assert.rejects(()=>pullRegistry(replica,'shared',proxy.url.href,'shared'));}
    finally {await proxy.stop(true);}
    const partialReplica=incomingStore(replica,next);
    const stagedDownloads=[...source.reachable(next)].filter(id=>hasVerified(partialReplica,id));
    assert.equal(stagedDownloads.length,2);
    assert.equal(replica.readRef('shared'),null);
    assert.equal(replica.fsck().objects,0);
    const completedPull=await pullRegistry(replica,'shared',server.url,'shared',{token:auth.readToken});
    assert.equal(completedPull.transferredObjects,source.reachable(next).size-2);
    const contenders=[checkpoint(7,'left',next,'A'),checkpoint(8,'right',next,'B')];
    const outcomes=await Promise.allSettled(contenders.map(id=>pushRegistry(source,id,server.url,'shared',{...options,expected:next})));
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
    const failure=outcomes.find(r=>r.status==='rejected');
    assert(failure?.status==='rejected' && failure.reason.status===409);
    const winner=remote.resolve('shared');
    assert(contenders.includes(winner));
    assert.equal(remote.image(winner).parent,next);
    const restored=load(remote,next,join(directory,'previous'));
    assert.equal(restored.image,next);
    const fsck=remote.fsck();
    assert(fsck.valid && fsck.unreferenced===0 && fsck.locks.length===0);
    return {interruptedPut:{sentPrefixBytes:cut,declaredBytes:objectBytes.length,partialRetained:false,completedRetainedAcrossRestart:1, ...resume},
      interruptedPull:{completedRetained:stagedDownloads.length,...completedPull}, oldRefReadable:true,
      digestMismatchRejected:true,invalidTreeRejected:true,undistributedGraphDenied:true,storeUnchangedAfterFailures:true,
      rejectedUnauthenticated:authDenied.status, rejectedReadOnly:forbidden.status, concurrent:{successes:1,conflicts:1,previousRoot:next,winner},
      storeFsck:fsck};
  } finally {await server.stop();}
}

if(import.meta.main) {
  const root = process.argv[2];
  if(!root) throw new Error('Expected an isolated fixture directory');
  const efficiency=await registryEfficiency(join(root,'efficiency'));
  const faults=await registryFaults(join(root,'faults'));
  console.log(JSON.stringify({efficiency,faults}));
}
