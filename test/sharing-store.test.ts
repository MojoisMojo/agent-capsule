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

test('inspect compares Pi effective prompt text and distinguishes DSH system reminders from human turns', () => {
  const {store,image}=setup(), base=store.image(image);
  const withPiPrompt=(text:string,model:string)=>store.putJson({...base,view:{...base.view,
    header:store.putJson({effectiveSystem:text,model})}});
  const first=withPiPrompt('Review spelling','first');
  expect(diffImages(store,first,withPiPrompt('Review units','first')).systemPromptChanged).toBe(true);
  expect(diffImages(store,first,withPiPrompt('Review spelling','second')).systemPromptChanged).toBe(false);

  const nativeHeader={type:'session',version:4,id:'dsh',createdAt:0,cwd:base.cwd,isSeeded:false,delegationDepth:0};
  const user=(text:string)=>({role:'user',content:[{type:'text',text}]});
  const make=(reminder:string)=>{
    const messages=[user('Review the manuscript'),user(reminder)];
    const events=messages.map((message,seq)=>({type:'user/message',seq,time:0,surfaceOp:'append',
      data:{...message,id:String(seq),source:{kind:seq===0?'user':'runtime-context'}}}));
    const native=store.put(Buffer.from([nativeHeader,...events].map(row=>JSON.stringify(row)).join('\n')+'\n'));
    return store.putJson({...base,harness:'dsh',native:[native],view:{...base.view,messages:messages.map(row=>store.putJson(row))}});
  };
  const left=make('Old environment'),right=make('New environment');
  expect(inspectImage(store,left).turns).toBe(1);
  expect(diffImages(store,left,right).turns).toEqual({before:1,after:1,added:0,removed:0});
});

test('Codex inspect counts authored rollout events when the environment also projects as user',()=>{
  const {store,image}=setup(),base=store.image(image);
  const user=(text:string)=>({type:'message',role:'user',content:[{type:'input_text',text}]});
  const meta={id:'00000000-0000-4000-8000-000000000001',timestamp:'2000-01-01T00:00:00Z',cwd:base.cwd,originator:'codex_exec',cli_version:'0.135.0',source:'exec'};
  const snapshot=(environment:string)=>{
    const records=[
      {type:'session_meta',payload:meta},
      {type:'response_item',payload:user(environment)},
      {type:'response_item',payload:user('Review my draft')},
      {type:'event_msg',payload:{type:'user_message',message:'Review my draft',local_images:[]}},
      {type:'event_msg',payload:{type:'task_complete'}},
    ];
    const native=store.put(Buffer.from(records.map(r=>JSON.stringify({...r,timestamp:meta.timestamp})).join('\n')+'\n'));
    return store.putJson({...base,harness:'codex',harnessVersion:'0.135.0',native:[native],view:{...base.view,
      messages:[environment,'Review my draft'].map(content=>store.putJson({role:'user',content}))}});
  };
  const first=snapshot('cwd A'),second=snapshot('cwd B');
  expect(inspectImage(store,first).turns).toBe(1);
  expect(diffImages(store,first,second).turns).toEqual({before:1,after:1,added:0,removed:0});
});

test('DSH reserves surface position zero for its own prompt when restoring teaching-only history',async()=>{
  const {convertSessionRows}=await import('../src/migration/conversion/stream.ts');
  const messages=[{role:'user',content:'Use the agreed terminology.'},{role:'assistant',content:'Acknowledged.'}];
  const rows=[...convertSessionRows({},messages,{},'dsh','/project','session',[],{sourceHarness:'pi'})];
  const surface=rows.filter(row=>row.surfaceOp==='append');
  expect(surface[0]).toMatchObject({type:'system/message',data:{message:{role:'system',source:{kind:'system-prompt'},content:[]}}});
  expect(surface[1].type).toBe('user/message');
  const withSystem=[...convertSessionRows({effectiveSystem:'Supplied system'},messages,{},'dsh','/project','session',[],{sourceHarness:'pi'})];
  expect(withSystem.filter(row=>row.type==='system/message')).toHaveLength(1);
});
