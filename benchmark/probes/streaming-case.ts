import assert from 'node:assert/strict';
import {randomFillSync, createHash} from 'node:crypto';
import {closeSync, existsSync, ftruncateSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, writeFileSync, writeSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {rowsFromFile, writeAll} from '../../src/session-io.ts';
import {Store} from '../../src/store.ts';
import {hashFile} from '../../src/workspace/file-stream.ts';

const [mode, directory] = process.argv.slice(2);
const root=resolve(directory);
const workspace=join(root,'source');
const digest=(path:string)=>hashFile(path);
function allocation(path:string):number {
  const state=lstatSync(path);
  if(!state.isDirectory())return state.blocks*512;
  return state.blocks*512+readdirSync(path).reduce((sum,name)=>sum+allocation(join(path,name)),0);
}

if(mode==='seed') {
  mkdirSync(workspace,{recursive:true});
  const path=join(workspace,'archive.bin');
  const fd=openSync(path,'wx',0o600);
  const block=Buffer.allocUnsafe(256*1024);
  const hash=createHash('sha256');
  try {for(let index=0;index<4096;index++){randomFillSync(block);hash.update(block);writeAll(fd,block);}}finally{closeSync(fd);}
  const sparse=join(workspace,'scratch.sparse');
  const sparseFd=openSync(sparse,'wx');
  try{ftruncateSync(sparseFd,100*1024**3);}finally{closeSync(sparseFd);}
  writeFileSync(join(workspace,'.agentgo-policy.json'),JSON.stringify({version:1,rules:[{pattern:'scratch.sparse',action:'omit',reason:'Synthetic disposable sparse cache'}]}));
  const text='中文 🌱'.repeat(12000)+'\nBearer '+'SYNTHETIC_'.repeat(25000)+'\n'+ '边界 UTF-8 🌱\n'.repeat(20000)+'sk-'+ 'FixtureOnly'.repeat(25000)+'\nEND\n';
  writeFileSync(join(workspace,'notes.txt'),text);
  writeFileSync(join(workspace,'records.jsonl'),JSON.stringify({text:'中文 🌱'.repeat(12000),api_key:'FixtureOnly'.repeat(25000),tail:'preserved'})+'\n');
  writeFileSync(join(workspace,'project.txt'),'Continue the same project.\n');
  const session=join(root,'native.jsonl');
  const sessionFd=openSync(session,'wx',0o600);
  const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
  const payload='上下文 migration 🌱 '.repeat(4096);
  try {
    writeAll(sessionFd,JSON.stringify({type:'session',version:3,id:'pressure-fixture',cwd:workspace})+'\n');
    let parentId:string|null=null;
    for(let turn=0;turn<2000;turn++) {
      const userId=`user-${turn}`,assistantId=`assistant-${turn}`;
      writeAll(sessionFd,JSON.stringify({type:'message',id:userId,parentId,message:{role:'user',content:`${turn} ${payload}`,timestamp:0}})+'\n');
      writeAll(sessionFd,JSON.stringify({type:'message',id:assistantId,parentId:userId,message:{role:'assistant',content:[{type:'text',text:`${turn} ${payload}`}],api:'openai-completions',provider:'fixture',model:'fixture',usage,stopReason:'stop',timestamp:0}})+'\n');
      parentId=assistantId;
    }
  }finally{closeSync(sessionFd);}
  const result={entropyBytes:statSync(path).size,entropySha256:hash.digest('hex'),entropyPhysicalBytes:statSync(path).blocks*512,
    sparseLogicalBytes:statSync(sparse).size,sparsePhysicalBytes:statSync(sparse).blocks*512,rounds:2000,nativeBytes:statSync(session).size,sourcePhysicalBytes:allocation(workspace)};
  writeFileSync(join(root,'fixture.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
} else if(mode==='verify') {
  const fixture=JSON.parse(readFileSync(join(root,'fixture.json'),'utf8'));
  const store=new Store(join(root,'remote'));
  const image=store.image(store.resolve('pressure'));
  const restored=join(root,'restored');
  const recovery=JSON.parse(readFileSync(join(restored,'recovery.json'),'utf8'));
  assert.equal(digest(join(restored,'workspace/archive.bin')),fixture.entropySha256);
  assert.equal(existsSync(join(restored,'workspace/scratch.sparse')),false);
  const text=readFileSync(join(restored,'workspace/notes.txt'),'utf8');
  assert(text.includes('中文 🌱')&&text.endsWith('END\n')&&text.includes('[REDACTED]'));
  assert(!text.includes('SYNTHETIC_')&&!text.includes('FixtureOnly'));
  const record=JSON.parse(readFileSync(join(restored,'workspace/records.jsonl'),'utf8'));
  assert.equal(record.tail,'preserved');
  assert(!JSON.stringify(record).includes('FixtureOnly'));
  let rows=0;for(const _ of rowsFromFile(recovery.session))rows++;
  assert.equal(rows,4001);
  assert.equal(image.view.messages.length,4000);
  const manifest=JSON.parse(readFileSync(join(restored,'policy-manifest.json'),'utf8'));
  assert.equal(manifest.entries.find((entry:any)=>entry.path==='scratch.sparse').logicalBytes,100*1024**3);
  assert.equal(manifest.entries.find((entry:any)=>entry.path==='scratch.sparse').action,'omit');
  const local=new Store(join(root,'store')).fsck();
  const remote=store.fsck();
  assert(local.valid&&remote.valid);
  assert.equal(local.unreferenced,0);assert.equal(remote.unreferenced,0);
  assert.equal(local.locks.length+remote.locks.length,0);
  const result={verified:true,archiveHashExact:true,utf8AndSecretsVerified:true,nativeRows:rows,viewMessages:image.view.messages.length,
    sparseOmitted:true,localFsck:local,remoteFsck:remote,storePhysicalBytes:allocation(join(root,'store')),remotePhysicalBytes:allocation(join(root,'remote')),restoredPhysicalBytes:allocation(restored)};
  writeFileSync(join(root,'verification.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
} else throw new Error('seed or verify required');
