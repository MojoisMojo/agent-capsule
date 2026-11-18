import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.ts';
import {collectStore,markTransfer} from '../src/gc.ts';
import {auditShare} from '../src/share-audit.ts';
import {withStoreActivity} from '../src/store-activity.ts';
import {createBundle} from '../src/bundle.ts';
import {withBundle} from '../src/bundle-view.ts';
import {pushRegistry} from '../src/registry.ts';
import {diffImages,inspectImage} from '../src/inspect.ts';
const scratch:string[]=[];
function setup(){
  const dir=mkdtempSync(join(tmpdir(),'sharing-'));scratch.push(dir);
  const store=new Store(join(dir,'cas'));
  const empty=store.putJson({});
  const tree=store.putJson({kind:'tree',entries:[]});
  const native=store.put(Buffer.from('{"type":"session","version":3,"id":"fixture","cwd":"/agent-go/workspace"}\n'));
  const image=store.putJson({kind:'image',version:1,harness:'pi',harnessVersion:'fixture',cwd:'/agent-go/workspace',
    native:[native],view:{header:empty,model:empty,messages:[]},workspace:tree,notes:[],redactions:{count:0,excluded:[]}});
  store.publish('clean',image,null);
  return {dir,store,image};
}
afterEach(()=>{for(const path of scratch.splice(0))rmSync(path,{force:true,recursive:true});});

test('public gates scan concatenated file chunks, metadata and ancestors before opening any output',async()=>{
  const {store,image,dir}=setup(),before=store.image(image),term='signature of the unshared manuscript';
  const file=store.putJson({kind:'file',mode:0o644,chunks:[store.put(Buffer.from('prefix '+term.slice(0,9))),store.put(Buffer.from(term.slice(9)))]});
  const tree=store.putJson({kind:'tree',entries:[{name:'notes.md',id:file,kind:'file'}]});
  const contaminated=store.putJson({...before,workspace:tree});
  const head=store.putJson({...before,parent:contaminated});
  const report=auditShare(store,head,{denyTerms:[term]});
  expect(report.passed).toBe(false);expect(report.findings).toContainEqual({rule:'deny-term',termIndex:1,path:'notes.md',object:file,plane:'workspace'});
  expect(JSON.stringify(report)).not.toContain(term);
  const bundle=join(dir,'out.agb');
  await expect(createBundle(store,head,bundle,undefined,{public:true,denyTerms:[term]})).rejects.toThrow('Public sharing blocked');
  expect(existsSync(bundle)).toBe(false);
  await expect(pushRegistry(store,head,'invalid-endpoint','published',{public:true,denyTerms:[term]})).rejects.toThrow('Public sharing blocked');
  expect(auditShare(store,image).passed).toBe(true);
  const wrong=store.putJson({...before,workspace:store.putJson({kind:'tree',entries:[],extension:{note:term}})});
  expect(auditShare(store,wrong,{denyTerms:[term]}).passed).toBe(false);
});

test('bundle inspection is read-only, and diff counts new turns and changed resources',async()=>{
  const {store,image,dir}=setup(),before=store.image(image);
  const msg=store.putJson({role:'user',content:'Review the manuscript'}),header=store.putJson({systemPrompt:'Review style'});
  const next=store.putJson({...before,parent:image,view:{...before.view,messages:[msg],header}});
  const bundle=join(dir,'delta.agb');
  await createBundle(store,next,bundle,image,{public:true});
  const refs=readdirSync(join(store.root,'refs'));
  expect((await withBundle(bundle,store,(view,id)=>inspectImage(view,id))).turns).toBe(1);
  expect(readdirSync(join(store.root,'refs'))).toEqual(refs);
  expect(diffImages(store,image,next)).toMatchObject({systemPromptChanged:true,turns:{added:1,removed:0},lineage:{commonAncestor:image}});
  const full=join(dir,'full.agb');await createBundle(store,next,full);
  expect((await withBundle(full,undefined,(view,id)=>auditShare(view,id))).passed).toBe(true);
});

test('GC preserves entire named histories, leased uploads, and recent incoming; dry runs are read-only',()=>{
  const {store,image}=setup(),child=store.putJson({...store.image(image),parent:image});
  store.publish('clean',child,image);
  const orphan=store.put(Buffer.from('unreferenced'));
  const incoming=join(store.root,'incoming',orphan);mkdirSync(incoming,{recursive:true});
  const old=new Date(Date.now()-7200_000);utimesSync(incoming,old,old);
  markTransfer(store,orphan,'upload');
  expect(collectStore(store,{pruneIncoming:true})).toMatchObject({activeUploads:1,orphanObjects:0,expiredIncoming:0});
  expect(existsSync(store.objectPath(orphan))).toBe(true);
  utimesSync(join(store.root,'leases','upload',orphan),old,old);
  expect(collectStore(store,{dryRun:true,pruneIncoming:true})).toMatchObject({orphanObjects:1,expiredIncoming:1});
  expect(existsSync(incoming)).toBe(true);
  expect(collectStore(store,{pruneIncoming:true})).toMatchObject({orphanObjects:1,expiredIncoming:1});
  expect(existsSync(incoming)).toBe(false);
  expect(existsSync(store.objectPath(orphan))).toBe(false);
  expect(store.fsck().valid).toBe(true);
  expect(store.resolve('clean')).toBe(child);
  expect(()=>withStoreActivity(store.root,()=>collectStore(store))).toThrow('active');
});

test('an independent writer excludes collection until process exit, including SIGKILL',async()=>{
  const {dir,store}=setup();
  const path=join(dir,'busy.ts');
  writeFileSync(path,"import {withStoreActivity} from "+JSON.stringify(join(import.meta.dir,'../src/store-activity.ts'))+
    ";await withStoreActivity("+JSON.stringify(store.root)+",async()=>{console.log('ready');await new Promise(done=>setTimeout(done,60000))})");
  const child=Bun.spawn([process.execPath,path],{stdout:'pipe',stderr:'pipe'});
  try {
    const first=await child.stdout.getReader().read();expect(new TextDecoder().decode(first.value)).toContain('ready');
    expect(()=>collectStore(store)).toThrow('exclusive store maintenance lock');
  } finally {child.kill('SIGKILL');await child.exited;}
  expect(collectStore(store).orphanObjects).toBe(0);
});

test('audit locations redact credentials in filenames, while legacy ref suffixes protect their graphs',()=>{
  const {store,image}=setup(),before=store.image(image),credential='sk-'+'fictionalCredential123456789';
  const file=store.putJson({kind:'file',mode:0o600,chunks:[store.put(Buffer.from('example'))]});
  const tree=store.putJson({kind:'tree',entries:[{name:credential+'.txt',kind:'file',id:file}]});
  const head=store.putJson({...before,workspace:tree});
  const report=auditShare(store,head);
  expect(report.passed).toBe(false);expect(report.counts.credential).toBeGreaterThan(0);
  expect(JSON.stringify(report)).not.toContain(credential);
  store.publish('legacy.tmp',head,null);store.publish('archived.lock',image,null);
  expect(collectStore(store).orphanObjects).toBe(0);
  expect(store.unlock('archived',true)).toMatchObject({removed:false,state:'named-ref'});
  expect(store.resolve('archived.lock')).toBe(image);
});
