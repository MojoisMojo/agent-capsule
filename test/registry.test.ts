import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {registryEfficiency,registryFaults} from '../benchmark/probes/registry-case.ts';
import {pushRegistry,serveRegistry} from '../src/registry.ts';
import {receiveObject} from '../src/registry-wire.ts';
import {Store} from '../src/store.ts';
import {saveCaptureRecords} from '../src/image.ts';

const roots:string[]=[];
function fixture() {
  const path=mkdtempSync(join(tmpdir(),'agent-go-registry-'));
  roots.push(path);
  return path;
}
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});

test('real HTTP registry transfers only missing objects in each direction',async()=>{
  const result=await registryEfficiency(fixture(),2*1024**2,12);
  expect(result.stages.deltaPush.transfer.transferredObjects).toBeGreaterThan(0);
  expect(result.deltaRequestBodyBytes).toBeLessThan(64*1024);
  expect(result.stages.repeatPush.server.uploadedObjectBytes).toBe(0);
  expect(result.stages.repeatPush.server.requests).toBe(1);
  expect(result.stages.repeatPull.server.downloadedObjectBytes).toBe(0);
  expect(result.registryFsck.unreferenced).toBe(0);
},30000);

test('HTTP interruptions, CAS races and invalid graphs preserve the published store',async()=>{
  const result=await registryFaults(fixture());
  expect(result.concurrent).toMatchObject({successes:1,conflicts:1});
  expect(result.storeUnchangedAfterFailures).toBe(true);
  expect(result.interruptedPut.completedRetainedAcrossRestart).toBe(1);
  expect(result.interruptedPull.completedRetained).toBe(2);
},30000);

test('negotiation spans multiple batches for a history with over 512 objects', async()=>{
  const result = await registryEfficiency(fixture(), 64*1024, 300);
  expect(result.stages.firstPush.transfer.reachableObjects).toBeGreaterThan(512);
  expect(result.stages.firstPush.server.requests).toBe(result.stages.firstPush.transfer.transferredObjects + 4);
  expect(result.stages.deltaPush.server.requests).toBe(result.stages.deltaPush.transfer.transferredObjects + 3);
},30000);

test('parallel upload drains a failed window before returning and retries only missing objects',async()=>{
  const root=fixture(), workspace=join(root,'source');
  mkdirSync(workspace);
  for(let i=0;i<8;i++) writeFileSync(join(workspace,'module-'+i),'export default '+i);
  const source=new Store(join(root,'local')), remote=new Store(join(root,'remote'));
  const {image}=saveCaptureRecords(source,{
    harness:'pi',harnessVersion:'1.5.2',native:[{type:'session',version:3,id:'concurrent',cwd:workspace}],
    header:{},messages:[],model:{},notes:[],
  },{workspace,session:join(root,'session'),ref:'main'});
  const token=randomUUID(), server=serveRegistry(remote,{port:0,writeToken:token});
  await server.ready;
  let inflight=0, peak=0, calls=0;
  const proxy=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(req){
    const url=new URL(req.url), incoming=url.pathname.startsWith('/v1/incoming/');
    if(incoming) { inflight++; peak=Math.max(peak,inflight); }
    try {
      if(incoming && ++calls===1) {
        await req.arrayBuffer();
        return new Response(null,{status:503});
      }
      if(incoming) await Bun.sleep(30);
      return await fetch(server.url+url.pathname+url.search,{
        method:req.method,headers:{authorization:'Bearer '+token,...(req.headers.has('content-length')?
          {'content-length':req.headers.get('content-length')!}:{})},body:req.body,
      });
    } finally { if(incoming) inflight--; }
  }});
  try {
    await expect(pushRegistry(source,image,proxy.url.href,'work',{token})).rejects.toThrow('503');
    expect(inflight).toBe(0);
    expect(calls).toBe(4);
    expect(peak).toBeGreaterThan(1);
    expect(remote.readRef('work')).toBeNull();
    const retry=await pushRegistry(source,image,server.url,'work',{token});
    expect(retry.transferredObjects).toBe(retry.reachableObjects-3);
    expect(remote.resolve('work')).toBe(image);
  } finally { await proxy.stop(true); await server.stop(); }
},30000);

test('anonymous registry binds locally and grants read access only',async()=>{
  const store=new Store(fixture());
  expect(()=>serveRegistry(store,{hostname:'0.0.0.0'})).toThrow('token');
  expect(()=>serveRegistry(store,{readToken:'shared',writeToken:'shared'})).toThrow('differ');
  const server=serveRegistry(store,{port:0});
  try {
    expect((await fetch(server.url+'/v1/refs/work')).status).toBe(200);
    expect((await fetch(server.url+'/v1/refs/work?confirm='+'0'.repeat(64))).status).toBe(403);
    expect((await fetch(server.url+'/v1/missing',{method:'POST',body:'{}'})).status).toBe(403);
  } finally {await server.stop();}
});

const cliRuntimes = [[process.execPath, '--no-env-file', resolve(import.meta.dir,'../src/cli.ts')]];
if (process.env.AGENT_GO_NODE24) cliRuntimes.push([process.env.AGENT_GO_NODE24, resolve(import.meta.dir,'../lib/cli.js')]);
for (const cli of cliRuntimes) test('CLI serve, push, pull and clone via '+(cli.length===2?'installed Node entry':'Bun source entry'),async()=>{
  const root=fixture();
  const workspace=join(root,'source');
  mkdirSync(workspace);
  writeFileSync(join(workspace,'notes.txt'),'review line\r\n');
  const local=join(root,'local');
  const {image}=saveCaptureRecords(new Store(local),{
    harness:'pi',harnessVersion:'1.5.2',native:[{type:'session',version:3,id:'cli-fixture',cwd:workspace}],
    header:{},messages:[],model:{},notes:[],
  },{workspace,session:join(root,'native.jsonl'),ref:'main'});
  const token=randomUUID();
  const server=Bun.spawn([...cli,'serve','--port','0','--store',join(root,'remote')],{
    env:{...process.env,AGENT_GO_REGISTRY_WRITE_TOKEN:token}, stdout:'pipe', stderr:'pipe',
  });
  try {
    const stdout=server.stdout.getReader();
    const first=await stdout.read();
    stdout.releaseLock();
    const {url,protocol}=JSON.parse(new TextDecoder().decode(first.value));
    expect(protocol).toBe('capsule/registry/1');
    async function run(args:string[]) {
      const child=Bun.spawn([...cli,...args],{env:{...process.env,AGENT_GO_REGISTRY_TOKEN:token},stdout:'pipe',stderr:'pipe'});
      const [text,error,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
      if(code!==0)throw new Error('CLI failed: '+error);
      return JSON.parse(text);
    }
    expect((await run(['push','main','--store',local,'--to',url])).image).toBe(image);
    expect((await run(['push','main','--store',local,'--to',url])).transferredBytes).toBe(0);
    const replica=join(root,'replica');
    expect((await run(['pull',image,'--store',replica,'--from',url,'--ref','work'])).transferredObjects).toBeGreaterThan(0);
    const into=join(root,'resume');
    const clone=await run(['clone','main','--store',replica,'--from',url,'--into',into,'--ref','work']);
    expect(clone.transferredBytes).toBe(0);
    expect(clone.restored.image).toBe(image);
    expect(readFileSync(join(into,'workspace/notes.txt'),'utf8')).toBe('review line\r\n');
  } finally {server.kill('SIGTERM'); await server.exited;}
},30000);

test('quarantine installs only complete, verified bodies on both sides of the buffer limit', async()=>{
  const stage=new Store(fixture());
  for (const size of [0,64*1024,64*1024+1,320*1024]) {
    const data=Buffer.alloc(size,91);
    const id=createHash('sha256').update(data).digest('hex');
    const body=(bytes:Buffer,length:number)=>new Response(Uint8Array.from(bytes),{headers:{'content-length':String(length)}});
    expect(await receiveObject(stage,id,body(data,size),size)).toBe(size);
    expect(stage.get(id)).toEqual(data);
    // Duplicate uploads must also validate the bytes that arrived.
    expect(await receiveObject(stage,id,body(data,size),size)).toBe(size);
    const wrong=Buffer.concat([data,Buffer.from('x')]);
    const unknown=createHash('sha256').update(wrong).digest('hex');
    await expect(receiveObject(stage,unknown,body(data,size),size)).rejects.toThrow('Corrupt object');
    await expect(receiveObject(stage,unknown,body(wrong,size),size)).rejects.toThrow('length mismatch');
    await expect(receiveObject(stage,unknown,body(data,size+1),size+1)).rejects.toThrow('Incomplete object');
    expect(existsSync(stage.objectPath(unknown))).toBe(false);
    expect(stage.get(id)).toEqual(data);
  }
});
