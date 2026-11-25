import {afterEach, expect, test} from 'bun:test';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Store,saveCapture} from '../src/index.ts';
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'store-maintenance-'));roots.push(root);const workspace=join(root,'workspace');mkdirSync(workspace);writeFileSync(join(workspace,'x'),'data');const store=new Store(join(root,'store'));const image=saveCapture(store,{harness:'pi',harnessVersion:'fixture',native:JSON.stringify({type:'session',version:3,id:'fixture',cwd:workspace})+'\n',context:{messages:[]},model:{},notes:[]},{workspace,session:'',ref:'main'}).image;return{root,workspace,store,image};}

test('fsck detects corrupt reachable objects and protects active/unknown ref owners',()=>{
 const f=fixture();expect(f.store.fsck().valid).toBe(true);
 const temporary='main.aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.tmp';
 writeFileSync(join(f.store.root,'refs',temporary),f.image+'\n');
 expect(f.store.fsck().temporaryRefs).toEqual([temporary]);
 expect(Object.keys(f.store.fsck().refs)).toEqual(['main']);
 writeFileSync(join(f.store.root,'refs/main.lock'),JSON.stringify({kind:'agent-go-ref-lock',pid:process.pid}));
 expect(()=>f.store.unlock('main')).toThrow('still active');
 writeFileSync(join(f.store.root,'refs/main.lock'),'');
 expect(()=>f.store.unlock('main')).toThrow('Unknown legacy');
 expect(f.store.unlock('main',true).removed).toBe(true);
 writeFileSync(f.store.objectPath(f.store.image(f.image).native[0]),'corrupt');
 expect(f.store.fsck().valid).toBe(false);
});

test('SIGKILL leaves an inspectable stale ref lock and the transactional guard recovers',async()=>{
 const f=fixture();const marker=join(f.root,'locked');
 const script=join(f.root,'crash.ts');
 writeFileSync(script,`import {Store} from ${JSON.stringify(resolve(import.meta.dir,'../src/store.ts'))};import{writeFileSync}from'node:fs';const s=new Store(${JSON.stringify(f.store.root)});const child=s.putJson({...s.image(${JSON.stringify(f.image)}),branch:'test-interrupted-publication'});s.readRef=()=>{writeFileSync(${JSON.stringify(marker)},'locked');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,60000);return null;};s.publish('main',child,${JSON.stringify(f.image)});`);
 const child=Bun.spawn([process.execPath,'--no-env-file',script],{stdout:'ignore',stderr:'pipe'});
 try {const deadline=Date.now()+10000;while(!existsSync(marker)&&Date.now()<deadline)await Bun.sleep(10);expect(existsSync(marker)).toBe(true);child.kill('SIGKILL');await child.exited;expect(f.store.fsck().locks[0].state).toBe('stale');expect(f.store.unlock('main').removed).toBe(true);f.store.publish('main',f.image,f.image);expect(f.store.resolve('main')).toBe(f.image);expect(f.store.fsck().valid).toBe(true);} finally {child.kill();await child.exited;}
},15000);

test('unchanged local publication reads the current ref and still honors exclusions and CAS',()=>{
 const {store,image}=fixture();
 const read=store.readRef.bind(store), commit=store.commitGraph.bind(store);
 let transactions=0;
 store.commitGraph=(...args)=>{transactions++;return commit(...args);};
 store.publish('main',image,image);
 expect(transactions).toBe(0);
 writeFileSync(join(store.root,'refs/main.lock'),'owner unavailable');
 expect(()=>store.publish('main',image,image)).toThrow();
 expect(transactions).toBe(1);
 store.unlock('main',true);
 const child=store.putJson({...store.image(image),parent:image,branch:'updated'});
 store.publish('main',child,image);
 expect(()=>store.publish('main',image,image)).toThrow('Ref changed concurrently');
 expect(read('main')).toBe(child);
});
