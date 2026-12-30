import assert from 'node:assert/strict';
import {randomFillSync} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {closeSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile} from '../../src/workspace/file-stream.ts';
import {writeAll} from '../../src/session-io.ts';
import {Store} from '../../src/store.ts';
import type {FileNode,TreeNode} from '../../src/types.ts';

const [action,rootArgument]=process.argv.slice(2);
const root=resolve(rootArgument);
const workspace=join(root,'source');
const git=(cwd:string,...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
const pack=(cwd:string)=>readdirSync(join(cwd,'.git/objects/pack')).find(name=>name.endsWith('.pack'))!;

if(action==='seed'){
  mkdirSync(join(workspace,'src'),{recursive:true});
  git(workspace,'init','-q','--template=');
  git(workspace,'config','user.name','Fixture');
  git(workspace,'config','user.email','fixture@example.invalid');
  writeFileSync(join(workspace,'src/math.js'),'export const a=1;\nexport const b=2;\n');
  const path=join(workspace,'archive.bin');
  const descriptor=openSync(path,'wx',0o600);
  const buffer=Buffer.allocUnsafe(64*1024);
  try{for(let block=0;block<4096;block++){randomFillSync(buffer);writeAll(descriptor,buffer);}}finally{closeSync(descriptor);}
  git(workspace,'add','.');
  git(workspace,'commit','-qm','High entropy packed fixture');
  git(workspace,'repack','-ad','--window=0','--depth=0');
  git(workspace,'prune-packed');
  git(workspace,'rm','-q','archive.bin');
  writeFileSync(join(workspace,'src/math.js'),'export const a=2;\nexport const b=2;\n');
  git(workspace,'add','src/math.js');
  writeFileSync(join(workspace,'src/math.js'),'export const a=2;\nexport const b=3;\n');
  const name=pack(workspace);
  const packPath=join(workspace,'.git/objects/pack',name);
  assert(statSync(packPath).size>=256*1024**2);
  const usage={input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
  writeFileSync(join(root,'native.jsonl'),[
    {type:'session',version:3,id:'git-pack-fixture',cwd:workspace},
    {type:'message',id:'user',parentId:null,message:{role:'user',content:'Continue checking the staged and working changes.',timestamp:0}},
    {type:'message',id:'assistant',parentId:'user',message:{role:'assistant',content:[{type:'text',text:'Checkpoint ready.'}],api:'openai-completions',provider:'fixture',model:'fixture',usage,stopReason:'stop',timestamp:0}},
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  const result={logicalPackBytes:statSync(packPath).size,physicalPackBytes:statSync(packPath).blocks*512,packName:name,packSha256:hashFile(packPath),
    head:git(workspace,'rev-parse','HEAD').trim(),status:git(workspace,'status','--porcelain'),index:git(workspace,'show',':src/math.js'),worktree:readFileSync(join(workspace,'src/math.js'),'utf8')};
  writeFileSync(join(root,'fixture.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
}else if(action==='verify'){
  const expected=JSON.parse(readFileSync(join(root,'fixture.json'),'utf8'));
  const restored=join(root,'restored/workspace');
  assert.equal(git(restored,'rev-parse','HEAD').trim(),expected.head);
  assert.equal(git(restored,'status','--porcelain'),expected.status);
  assert.equal(git(restored,'show',':src/math.js'),expected.index);
  assert.equal(readFileSync(join(restored,'src/math.js'),'utf8'),expected.worktree);
  assert.equal(hashFile(join(restored,'.git/objects/pack',expected.packName)),expected.packSha256);
  git(restored,'fsck','--full');
  const store=new Store(join(root,'remote'));
  let tree=store.image(store.resolve('packed')).git!;
  for(const part of ['objects','pack'])tree=store.json<TreeNode>(tree).entries.find(entry=>entry.name===part)!.id!;
  const node=store.json<FileNode>(store.json<TreeNode>(tree).entries.find(entry=>entry.name===expected.packName)!.id!);
  const chunkBytes=node.chunks.map(id=>statSync(store.objectPath(id)).size);
  assert(chunkBytes.length>64&&chunkBytes.every(bytes=>bytes<=4*1024**2));
  const result={verified:true,packBytes:expected.logicalPackBytes,packHashExact:true,gitFsckPassed:true,indexAndWorktreeExact:true,headExact:true,
    chunks:chunkBytes.length,maximumChunkBytes:Math.max(...chunkBytes),fsck:store.fsck()};
  console.log(JSON.stringify(result));
}else throw new Error('Expected seed or verify');
