// Executed inside srt. Prepare the source and push two snapshots to a real registry.
import assert from 'node:assert/strict';
import {createCipheriv,randomBytes} from 'node:crypto';
import {closeSync,existsSync,mkdirSync,openSync,readFileSync,writeSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {recorder,put} from './record.ts';
const [dir,project,pi]=process.argv.slice(2).map(resolvePath=>resolve(resolvePath));
process.chdir(dir);
const {Store}=await import(pathToFileURL(join(project,'src/store.ts')).href);
const {serveRegistry}=await import(pathToFileURL(join(project,'src/registry.ts')).href);
const cli=recorder(dir,join(project,'src/cli.ts'));
const repo=join(dir,'repo');mkdirSync(repo);
const fd=openSync(join(repo,'dataset.bin'),'wx');
const cipher=createCipheriv('aes-256-ctr',Buffer.alloc(32,21),Buffer.alloc(16,33));
const blank=Buffer.alloc(1024**2);
for(let i=0;i<1024;i++) {const block=cipher.update(blank);assert.equal(writeSync(fd,block),block.length);}
closeSync(fd);
writeFileSync(join(repo,'retry.ts'),'export const retryLimit = 2;\n');
function session(turns:number){
  const stamp='2026-01-01T00:00:00.000Z';
  const rows:any[]=[{type:'session',id:'device-review',version:3,cwd:repo,timestamp:stamp}];
  let parentId:string|null=null;
  for(let i=1;i<=turns;i++)for(const role of ['user','assistant']){
    const content=role==='user'?`Check retry boundary ${i}.`:`Boundary ${i} recorded.`;
    const id=role+i;
    rows.push({type:'message',id,parentId,timestamp:stamp,message:role==='user'?{role,content,timestamp:i}:
      {role,content:[{type:'text',text:content}],timestamp:i,api:'openai-completions',provider:'fixture',model:'offline',stopReason:'stop',
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}});
    parentId=id;
  }
  writeFileSync('thread.jsonl',rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
}
const token=randomBytes(24).toString('hex'),reader=randomBytes(24).toString('hex');
const server=serveRegistry(new Store(join(dir,'registry')),{port:0,writeToken:token,readToken:reader});
const settings={AGENT_GO_REGISTRY_TOKEN:token,REGISTRY:server.url,PI:pi,NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost'};
// Push processes and the registry must run independently of this event loop.
const child=process.argv[5];
if(!child)throw new Error('Expected the asynchronous CLI batch entry point');
const subprocess=(args:string[])=>Bun.spawn([process.execPath,child,...args],{cwd:dir,env:{...process.env,...settings},stdout:'pipe',stderr:'pipe'});
const invoke=async(label:string,command:string)=>{
  const p=subprocess([dir,join(project,'src/cli.ts'),label,command]);const error=await new Response(p.stderr).text();
  assert.equal(await p.exited,0,error);return JSON.parse(await new Response(p.stdout).text());
};
try{
  const snapshots:any[]=[];
  for(const [name,turns] of [['base',256],['head',258]] as const){
    session(turns);if(name==='head')writeFileSync(join(repo,'retry.ts'),'export const retryLimit = 3;\n');
    const saved=cli('save-'+name,'agent-go save --harness pi --runtime "$PI" --session thread.jsonl --workspace repo --store cas --ref '+name+(name==='head'?' --parent base':''),{PI:pi});
    const store=new Store(join(dir,'cas'));const img=store.image(saved.output.image),tree=store.json(img.workspace);
    const item=tree.entries.find((x:any)=>x.name==='dataset.bin');const file=store.json(item.id);
    const before={...server.counters};const pushed=await invoke('push-'+name,'agent-go push '+name+' --store cas --to "$REGISTRY"');
    const counters=Object.fromEntries(Object.entries(server.counters).map(([k,n])=>[k,Number(n)-Number(before[k])]));
    snapshots.push({name,turns,largeChunks:file.chunks,saved,pushed,counters});
  }
  const repeat=await invoke('push-repeat','agent-go push head --store cas --to "$REGISTRY"');
  const baseIds=new Set(snapshots[0].largeChunks),reuse=snapshots[1].largeChunks.filter((id:string)=>baseIds.has(id)).length;
  assert.equal(repeat.output.transferredBytes,0);assert.equal(reuse,snapshots[1].largeChunks.length);
  put(join(dir,'source-recording.json'),{snapshots,repeat,assetBytes:1024**3,largeChunks:baseIds.size,reusedChunks:reuse});
  writeFileSync(join(dir,'connection-private.json'),JSON.stringify({url:server.url,token:reader}),{mode:0o600});
  while(!existsSync(join(dir,'finished')))await Bun.sleep(500);
}finally{server.stop();}
