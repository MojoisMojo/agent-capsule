import {sqliteBlob} from '../src/sqlite.ts';
import {afterEach,expect,test} from 'bun:test';
import {appendFileSync,closeSync,existsSync,openSync,readdirSync,writeSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {Store,sync} from '../src/store.ts';
import {hasVerifiedGraph,verifiedGraph} from '../src/distribution.ts';
import {validateDistributionGraph} from '../src/graph-admission.ts';
import {pushRegistry,pullRegistry,serveRegistry} from '../src/registry.ts';
import {collectStore} from '../src/gc.ts';
import {withStoreActivity} from '../src/store-activity.ts';

const clean: string[] = [];
afterEach(()=>{ for (const dir of clean.splice(0)) rmSync(dir,{recursive:true,force:true}); });
function fixture(large = false) {
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'seal-'));
  clean.push(root);
  const source=new Store(join(root,'source')), remote=new Store(join(root,'server')), replica=new Store(join(root,'replica'));
  const bytes=Buffer.from('verified durable contents'), blob=source.put(bytes);
  const chunks=[blob];
  if (large) for(let i=0;i<8;i++) chunks.push(source.put(Buffer.alloc(4*1024*1024,i)));
  const file=source.putJson({kind:'file',mode:0o644,chunks});
  const tree=source.putJson({kind:'tree',entries:[{kind:'file',name:'code',id:file}]});
  const header=source.putJson({}),native=source.put(Buffer.from('{"type":"session","id":"s","version":3}\n'));
  function checkpoint(parent?: string,note='seed') {
    return source.putJson({kind:'image',version:1,harness:'pi',harnessVersion:'1.5.2',cwd:'/fixture',
      workspace:tree,native:[native],view:{header,model:header,messages:[source.putJson({role:'user',content:note})]},
      notes:[],redactions:{count:0,excluded:[]},...(parent?{parent}:{})});
  }
  const first=checkpoint();
  return {root,source,remote,replica,blob,bytes,file,first,checkpoint};
}
test('confirmed ancestry offers exact set differences; same loose corruption is repaired before served or copied',async()=>{
  const f=fixture(), origin=f.source;
  const server=serveRegistry(f.remote,{readToken:'reader',writeToken:'writer',port:0});
  try {
    await server.ready;
    await pushRegistry(origin,f.first,server.url,'main',{token:'writer'});
    const firstStats={...server.counters};
    await pushRegistry(origin,f.first,server.url,'main',{token:'writer'});
    expect(server.counters.requestControlBytes-firstStats.requestControlBytes+
      server.counters.responseControlBytes-firstStats.responseControlBytes).toBeLessThan(1024);
    expect(server.counters.uploadedObjectBytes).toBe(firstStats.uploadedObjectBytes);
    const second=f.checkpoint(f.first,'changed');
    const delta=[...verifiedGraph(origin,second).ids(f.first)];
    expect(delta.length).toBe(2);
    const snapshot={...server.counters};
    expect((await pushRegistry(origin,second,server.url,'main',{token:'writer'})).transferredObjects).toBe(2);
    expect(server.counters.requestControlBytes-snapshot.requestControlBytes+
      server.counters.responseControlBytes-snapshot.responseControlBytes).toBeLessThan(2048);
    expect(hasVerifiedGraph(f.remote,second)).toBe(true);

    writeFileSync(f.remote.objectPath(f.blob),Buffer.alloc(f.bytes.length,0x4a));
    expect(f.remote.fsck().valid).toBe(false);
    await pullRegistry(f.replica,'main',server.url,'clone',{token:'reader'});
    expect(f.replica.get(f.blob)).toEqual(f.bytes);
    expect(f.remote.fsck().valid).toBe(true);
    rmSync(f.remote.objectPath(f.blob));
    const fresh=new Store(join(f.root,'local-copy'));
    expect(sync(f.remote,fresh,second,'copy').transferredBytes).toBeGreaterThan(0);
    expect(fresh.get(f.blob)).toEqual(f.bytes);
    expect(f.remote.get(f.blob)).toEqual(f.bytes);
    expect(sync(f.remote,fresh,second,'copy').transferredBytes).toBe(0);
  } finally {server.stop();}
});
test('changed authority cannot validate a root; failure preserves refs and GC clears inaccessible copies',()=>{
  const f=fixture(), s=f.source;
  s.publish('seed',f.first,null);
  const seal=join(s.root,'.graph-v1.sqlite');
  const authoritySize=statSync(seal).size;
  expect(authoritySize).toBeGreaterThan(f.bytes.length);
  expect(s.verifiedFilesForCapture([f.file])(f.file)).toBe(true);
  appendFileSync(seal,'external-change');
  expect(hasVerifiedGraph(s,f.first)).toBe(false);
  expect(s.verifiedFile(f.file)).toBe(false);
  expect(s.fsck().seal.status).toBe('changed');
  writeFileSync(s.objectPath(f.blob),'damaged');
  expect(()=>verifiedGraph(s,f.first)).toThrow('Corrupt object');
  expect(s.readRef('seed')).toBe(f.first);
  writeFileSync(s.objectPath(f.blob),f.bytes);
  expect(verifiedGraph(s,f.first).has(f.blob)).toBe(true);
  expect(s.fsck().valid).toBe(true);
  withStoreActivity(s.root,()=>expect(()=>collectStore(s)).toThrow('active'));
  expect(collectStore(s,{dryRun:true}).orphanObjects).toBe(0);
  expect(existsSync(seal)).toBe(true);
  collectStore(s);
  expect(existsSync(seal)).toBe(false);
  expect(s.verifiedFile(f.file)).toBe(false);
  expect(s.readRef('seed')).toBe(f.first);
});

test('an independent graph audit only needs reads and never publishes a seal',()=>{
  const {source,first}=fixture();
  const reader={
    objectPath:source.objectPath.bind(source),
    json:source.json.bind(source),
    image:source.image.bind(source),
    collection:source.collection.bind(source),
    verify:source.verify.bind(source),
  };
  expect(hasVerifiedGraph(source,first)).toBe(false);
  expect(validateDistributionGraph(reader,first)).toEqual(source.reachable(first));
  expect(hasVerifiedGraph(source,first)).toBe(false);
});

test('a paged inventory survives idle store cleanup and a newer publication',async()=>{
  const {source:s,first,blob}=fixture();
  const image=s.image(first);
  const messages=Array.from({length:270},(_,i)=>s.putJson({role:'user',content:'page '+i}));
  const root=s.putJson({...image,view:{...image.view,messages}});
  s.publish('main',root,null);
  const expected=[...s.reachable(root)].sort();
  const graph=withStoreActivity(s.root,()=>verifiedGraph(s,root));
  const ids=graph.ids()[Symbol.iterator]();
  const firstId=ids.next().value;
  await withStoreActivity(s.root,async()=>{
    expect(graph.has(blob)).toBe(true);
    await Promise.resolve();
    expect(withStoreActivity(s.root,()=>s.fsck().valid)).toBe(true);
  });
  // Publishing a different root extends the SQL database while the previous
  // request is paused. Its inventory must resume beyond the first 256 IDs.
  const next=s.putJson({...image,branch:'other'});
  s.publish('main',next,root);
  const seen=[firstId];
  for(let row=ids.next();!row.done;row=ids.next())seen.push(row.value);
  expect(seen.sort()).toEqual(expected);
  expect(graph.has(next)).toBe(false);
  expect(graph.has(blob)).toBe(true);
});

test.if(process.platform==='win32')('Windows releases idle graph handles after rejection and rejects a replaced database',async()=>{
  const {source:s,first,blob}=fixture();
  const graph=verifiedGraph(s,first);
  const seal=join(s.root,'.graph-v1.sqlite');
  await expect(withStoreActivity(s.root,async()=>{
    expect(graph.has(blob)).toBe(true);
    throw new Error('cancelled');
  })).rejects.toThrow('cancelled');
  renameSync(seal,seal+'.old');
  writeFileSync(seal,readFileSync(seal+'.old'));
  expect(()=>graph.has(blob)).toThrow('Graph seal changed');
  expect(hasVerifiedGraph(s,first)).toBe(false);
});

test.if(process.platform==='win32')('Node can rebuild and release a changed seal without exiting',()=>{
  const {source:s,first}=fixture();
  s.publish('main',first,null);
  const result=spawnSync('node',['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {appendFileSync,renameSync,writeFileSync,statSync} from 'node:fs';
    import {join} from 'node:path';
    import {Store} from './lib/index.js';
    const store=new Store(process.argv[1]), seal=join(store.root,'.graph-v1.sqlite');
    assert.equal(store.fsck().seal.status,'verified');
    // Node 22.13 on Server 2025 can report a different volume ID by path.
    // Recreate the legacy stamp and require every other field to match too.
    const marker=join(store.root,'.graph-v1.stamp');
    const st=statSync(seal,{bigint:true});
    const legacy=[st.dev,st.ino,st.size,st.ctimeNs,st.mtimeNs,st.mode];
    writeFileSync(marker,legacy.join('/'));
    assert.equal(store.fsck().seal.status,'verified');
    writeFileSync(marker,legacy.with(1,st.ino+1n).join('/'));
    assert.equal(store.fsck().seal.status,'changed');
    writeFileSync(marker,legacy.join('/'));
    appendFileSync(seal,'changed');
    assert.equal(store.fsck().seal.status,'changed');
    store.validateReachable(store.readRef('main'));
    assert.equal(store.fsck().seal.status,'verified');
    renameSync(seal,seal+'.retired');
  `,s.root],{cwd:resolve(import.meta.dir,'..'),encoding:'utf8',timeout:10000});
  expect(result.status,result.error?.message??result.stderr).toBe(0);
},15000);

test('legacy local v1 images keep their checked full-copy path',()=>{
  const f=fixture();
  const original = f.source.image(f.first);
  // A historical local caller persisted no redaction report.
  const old = f.source.putJson({...original,redactions:undefined});
  expect(()=>verifiedGraph(f.source,old)).toThrow('Invalid distribution image');
  expect(sync(f.source,f.remote,old,'legacy').transferredObjects).toBeGreaterThan(0);
  expect(f.remote.readRef('legacy')).toBe(old);
  expect(f.remote.get(f.blob)).toEqual(f.bytes);
});

test('moving a verified subtree rechecks links at the new position and sibling differences stay exact',()=>{
  const f=fixture(),s=f.source,base=s.image(f.first);
  const subtree=s.putJson({kind:'tree',entries:[{kind:'link',name:'peer',target:'../source'}]});
  const outer=s.putJson({kind:'tree',entries:[{kind:'tree',name:'nested',id:subtree},{kind:'file',name:'source',id:f.file}]});
  const a=s.putJson({...base,workspace:outer,parent:f.first});
  verifiedGraph(s,a);
  const relocated=s.putJson({...base,workspace:subtree,parent:a});
  expect(()=>verifiedGraph(s,relocated)).toThrow('escapes tree');
  const other=f.checkpoint(f.first,'another branch');
  const graph=verifiedGraph(s,other),sibling=verifiedGraph(s,a);
  const expected=[...s.reachable(other)].filter(id=>!s.reachable(a).has(id)).sort();
  expect([...graph.ids(a)].sort()).toEqual(expected);
  expect([...sibling.ids(a)]).toEqual([]);
});

test('paged view admission uses only roles in the proposed parent ancestry', () => {
  const f = fixture(), store = f.source;
  const seed = store.image(f.first);
  const messages = Array.from({length: 520}, (_, i) => store.putJson({role: 'user', content: 'turn ' + i}));
  function child(parent: string, ids: string[]) {
    return store.putJson({...seed, parent, view: {...seed.view, messages: ids}});
  }
  const parent = child(f.first, messages);
  verifiedGraph(store, parent);
  const siblingMessage = store.putJson({role: 'user', content: 'only on sibling'});
  verifiedGraph(store, child(f.first, [siblingMessage]));
  const next = child(parent, [...messages, siblingMessage, messages[0]]);
  const graph = verifiedGraph(store, next);
  expect([...graph.ids(parent)].sort()).toEqual([next, siblingMessage].sort());
  // The base has this valid file chunk, but its bytes have never passed the
  // JSON view validator. Place it beyond the first page.
  const malformed = child(parent, [...messages, f.blob]);
  expect(() => verifiedGraph(store, malformed)).toThrow();
  expect(hasVerifiedGraph(store, malformed)).toBe(false);
  expect(verifiedGraph(store, parent).has(siblingMessage)).toBe(false);
});

test('small sealed checkpoints retain sibling ancestry, repair bytes and consolidate all branches', () => {
  const f=fixture(), s=f.source;
  const first=verifiedGraph(s,f.first);
  // Adjacent writes can share a timestamp. Check the SQLite contents directly.
  const sql=join(s.root,'.graph-v1.sqlite'), base=readFileSync(sql);
  const a=f.checkpoint(f.first,'small unique change');
  const message=s.image(a).view.messages[0], content=s.get(message);
  const left=verifiedGraph(s,a);
  const b=f.checkpoint(f.first,'independent right');
  const right=verifiedGraph(s,b);
  expect(readFileSync(sql).equals(base)).toBe(true);
  expect([...verifiedGraph(s,f.first).ids(a)]).toEqual([]);
  expect([...right.ids(a)].sort()).toEqual([...s.reachable(b)].filter(id=>!s.reachable(a).has(id)).sort());
  expect(first.has(message)).toBe(false);
  rmSync(s.objectPath(message));
  expect(s.verifiedPath(message)).toBe(s.objectPath(message));
  expect(s.get(message)).toEqual(content);
  // Crossing the size cap folds the two unrelated branches into the original
  // authority, including the only remaining verified copy of this message.
  rmSync(s.objectPath(message));
  const large=f.checkpoint(b,'z'.repeat(1024*1024));
  verifiedGraph(s,large);
  expect(readFileSync(sql).equals(base)).toBe(false);
  expect(hasVerifiedGraph(s,a)).toBe(true);
  expect(hasVerifiedGraph(s,b)).toBe(true);
  expect(s.verifiedPath(message)).toBe(s.objectPath(message));
  expect(s.get(message)).toEqual(content);
  expect(left.has(message)).toBe(true);
  expect(s.fsck().valid).toBe(true);
});

test('a changed delta authority cannot vouch for a removed or corrupt loose object', () => {
  const f=fixture(), s=f.source;
  const a=f.checkpoint(f.first,'new branch');
  s.publish('main',a,null);
  // Initial publication includes both images in one full proof; add a child
  // of an independently confirmed head to exercise the tail.
  const next=f.checkpoint(a,'durable update');
  s.publish('main',next,a);
  const marker=readFileSync(join(s.root,'.graph-v1.stamp'),'utf8').split('\n');
  const digest=marker[0];
  expect(digest).toMatch(/^[a-f0-9]{64}$/);
  const tailPath=join(s.root,'.graph-v1.tail.'+digest);
  const markerPath=join(s.root,'.graph-v1.stamp');
  expect(statSync(markerPath).ino).toBe(statSync(tailPath).ino);
  // Reopen the previous release's external stamp format, retaining the
  // same independent tail content. Never modify the live hard link in place.
  const oldMarker=JSON.parse(marker[1]).baseStamp+'\n'+digest;
  writeFileSync(markerPath+'.legacy',oldMarker);
  renameSync(markerPath+'.legacy',markerPath);
  expect(hasVerifiedGraph(s,next)).toBe(true);
  appendFileSync(tailPath,'changed');
  expect(hasVerifiedGraph(s,next)).toBe(false);
  expect(s.fsck().valid).toBe(false);
  const id=s.image(next).view.messages[0];
  writeFileSync(s.objectPath(id),'changed');
  expect(()=>verifiedGraph(s,next)).toThrow();
  expect(s.readRef('main')).toBe(next);
});

// Windows reports an exit code instead of SIGKILL. Record the exact cut point
// synchronously so a startup failure cannot count as a successful interruption.
const interrupt=`function interrupt(){fs.writeSync(1,point);process.kill(process.pid,'SIGKILL');}`;
function expectInterrupted(child:ReturnType<typeof spawnSync>,point:string) {
  expect(child.error).toBeUndefined();
  expect(child.stdout.toString(),child.stderr.toString()).toBe(point);
  if(process.platform==='win32')expect(child.status).toBe(1);
  else expect(child.signal).toBe('SIGKILL');
}

// Budget for each child timeout plus fixture setup and verification on slower hosts.
test('process death on either side of the tail marker switch preserves the prior ref', () => {
  for (const point of ['before','after']) {
    const f=fixture(), s=f.source;
    s.publish('main',f.first,null);
    const next=f.checkpoint(f.first,'interrupt this publication');
    const script=join(f.root,'interrupt.cjs');
    writeFileSync(script,`
      const fs=require('node:fs'), rename=fs.renameSync;
      const marker=process.argv[3], point=process.argv[4];
      ${interrupt}
      fs.renameSync=function(from,to) {
        if (to===marker && point==='before') interrupt();
        const result=rename(from,to);
        if (to===marker && point==='after') interrupt();
        return result;
      };
      require('node:module').syncBuiltinESMExports();
      (async()=>{
        const {Store}=await import(process.argv[2]);
        new Store(process.argv[5]).publish('main',process.argv[6],process.argv[7]);
      })();
    `);
    // Node loads the same TypeScript implementation with the real filesystem
    // and SQLite bindings. The hook cuts only the named atomic rename.
    const child=spawnSync(process.env.AGENT_GO_NODE24 ?? process.execPath,
      [...(process.env.AGENT_GO_NODE24?['--experimental-transform-types']:[]),script,
        resolve(import.meta.dir,'../src/store.ts'),join(s.root,'.graph-v1.stamp'),point,s.root,next,f.first],
      {encoding:'utf8',timeout:10000});
    expectInterrupted(child,point);
    expect(s.readRef('main')).toBe(f.first);
    expect(hasVerifiedGraph(s,f.first)).toBe(true);
    expect(hasVerifiedGraph(s,next)).toBe(point==='after');
    s.publish('main',next,f.first);
    expect(s.fsck().valid).toBe(true);
    expect(collectStore(s).orphanObjects).toBe(0);
    expect(s.readRef('main')).toBe(next);
  }
},25_000);

test('large graph journals recover interrupted appends, detect bit changes and rotate into SQLite', () => {
  const f=fixture(true), s=f.source;
  s.publish('main',f.first,null);
  const journalFile=()=>join(s.root,readdirSync(s.root).find(name=>name.startsWith('.graph-v1.journal.'))!);
  const original=journalFile();
  const prior=f.checkpoint(f.first,'previously committed child');
  s.publish('main',prior,f.first);
  const next=f.checkpoint(prior,'second delta carrying new bytes');
  const script=join(f.root,'interrupt-journal.cjs');
  writeFileSync(script,`
    const fs=require('node:fs'), write=fs.writeSync, flush=fs.fdatasyncSync;
    const point=process.argv[3];
    ${interrupt}
    fs.writeSync=function(fd,b,offset,len,pos){
      if (point==='body' && ArrayBuffer.isView(b) && len===68 && b.readUInt32LE()>0) interrupt();
      return write.apply(this,arguments);
    };
    fs.fdatasyncSync=function(fd) {
      if(point==='beforeflush')interrupt();
      const result=flush(fd);
      if(point==='flushed')interrupt();
      return result;
    };
    require('node:module').syncBuiltinESMExports();
    (async()=>{const {Store}=await import(process.argv[2]);new Store(process.argv[4]).publish('main',process.argv[5],process.argv[6]);})();
  `);
  for (const point of ['body','beforeflush','flushed']) {
    const child=spawnSync(process.env.AGENT_GO_NODE24 ?? process.execPath,
      [...(process.env.AGENT_GO_NODE24?['--experimental-transform-types']:[]),script,
        resolve(import.meta.dir,'../src/store.ts'),point,s.root,next,prior],
      {encoding:'utf8',timeout:10000});
    expectInterrupted(child,point);
    expect(s.readRef('main')).toBe(prior);
    expect(hasVerifiedGraph(s,prior)).toBe(true);
    expect(hasVerifiedGraph(s,next)).toBe(point!=='body');
    // The retry that flushes an already visible frame holds the named ref lock.
    if (point==='flushed') expect(s.unlock('main').removed).toBe(true);
  }
  s.publish('main',next,prior);
  const path=s.objectPath(s.image(next).view.messages[0]), bytes=readFileSync(path);
  rmSync(path);
  expect(readFileSync(s.verifiedPath(s.image(next).view.messages[0]))).toEqual(bytes);

  // A torn or changed newest frame cannot attest to the child. Previous frames
  // still attest to the parent and its repair bytes. The next writer consolidates.
  const content=readFileSync(original);
  const secondFrame=68+content.readUInt32LE();
  const fd=openSync(original,'r+');
  try {writeSync(fd,Buffer.from([content[secondFrame+68]^1]),0,1,secondFrame+68);}
  finally {closeSync(fd);}
  expect(hasVerifiedGraph(s,next)).toBe(false);
  expect(hasVerifiedGraph(s,prior)).toBe(true);
  expect(s.fsck().valid).toBe(false);
  verifiedGraph(s,next);
  expect(journalFile()).not.toBe(original);
  expect(existsSync(original)).toBe(false);
  expect(hasVerifiedGraph(s,prior)).toBe(true);
  expect(hasVerifiedGraph(s,next)).toBe(true);
  expect(s.fsck().valid).toBe(true);
  collectStore(s);
  expect(readdirSync(s.root).some(name=>name.startsWith('.graph-v1.journal.'))).toBe(false);
},35_000);

test('a cached reader observes another journal publisher even with identical file timestamps', () => {
  const f=fixture(true), s=f.source;
  s.publish('main',f.first,null);
  const next=f.checkpoint(f.first,'published from a separate process');
  const script=join(f.root,'coarse-clock.cjs');
  writeFileSync(script,`
    const fs=require('node:fs'), stat=fs.statSync, cp=require('node:child_process');
    fs.statSync=function(path,options) {
      const s=stat.apply(this,arguments);
      if (options?.bigint && String(path).includes('.graph-v1.journal.')) s.mtimeNs=s.ctimeNs=1n;
      return s;
    };
    require('node:module').syncBuiltinESMExports();
    (async()=>{
      const [mode,api,path,first,next]=process.argv.slice(2);
      const {Store}=await import(api+'/store.ts');
      const {hasVerifiedGraph}=await import(api+'/distribution.ts');
      const store=new Store(path);
      if(mode==='writer'){store.publish('main',next,first);return;}
      if(!hasVerifiedGraph(store,first)||hasVerifiedGraph(store,next))throw Error('Expected only base');
      cp.execFileSync(process.execPath,[...process.execArgv,__filename,'writer',api,path,first,next]);
      if(!hasVerifiedGraph(store,next))throw Error('Peer commit hidden by coarse journal clock');
    })();
  `);
  const result=spawnSync(process.env.AGENT_GO_NODE24 ?? process.execPath,
    [...(process.env.AGENT_GO_NODE24?['--experimental-transform-types']:[]),script,'reader',
      resolve(import.meta.dir,'../src'),s.root,f.first,next],{encoding:'utf8',timeout:15000});
  expect({code:result.status,error:result.status===0?'':result.stderr}).toEqual({code:0,error:''});
  expect(s.readRef('main')).toBe(next);
},20_000);

test('sealed SQLite blobs accept both driver shapes and preserve slice boundaries',()=>{
  const bytes=new Uint8Array([9,21,34,8]);
  expect([...sqliteBlob(bytes.buffer)]).toEqual([9,21,34,8]);
  expect([...sqliteBlob(bytes.subarray(1,3))]).toEqual([21,34]);
  expect(()=>sqliteBlob('2134')).toThrow('SQLite BLOB');
});
