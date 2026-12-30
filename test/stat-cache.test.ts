import { afterEach, expect, test } from 'bun:test';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileCaptureRevision } from '../src/workspace/stat-cache.ts';
import { join } from 'node:path';
import { collectStore } from '../src/gc.ts';
import { load, saveCapture } from '../src/image.ts';
import { planWorkspace } from '../src/plan.ts';
import { createPolicyManifest, type PolicyManifest } from '../src/workspace/policy.ts';
import { snapshotTree } from '../src/tree.ts';
import { observeWorkspace } from '../src/workspace/observation.ts';
import { DatabaseSync } from '../src/sqlite.ts';
import { Store } from '../src/store.ts';
import type { Capture } from '../src/types.ts';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root,{recursive:true,force:true}); });
function fixture() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'source-stat-'));
  roots.push(root);
  const workspace = join(root,'workspace');
  mkdirSync(workspace);
  const session = join(root,'session.jsonl');
  const native = JSON.stringify({type:'session',version:3,id:'index-test',cwd:workspace,timestamp:'2026-01-01T00:00:00Z'})+'\n';
  const capture: Capture = {harness:'pi',harnessVersion:'1.5.2',native,
    context:{messages:[{role:'assistant',content:[{type:'text',text:'Ready'}],timestamp:1}]},model:{},notes:[]};
  writeFileSync(session,native);
  const store = new Store(join(root,'store'));
  return {root,workspace,session,store,save:(settings:{ref?:string;statCache?:boolean;strictSymlinks?:boolean}={ref:'latest'}) =>
    saveCapture(store,capture,{workspace, session, ...settings})};
}
const age = () => new Promise(r => setTimeout(r,1150));

test('verified unchanged files skip payload reads while preserving the root, sanitization count and deep estimate', async () => {
  const f = fixture();
  const plain = 'Bearer '+'fixture-only-'.repeat(6)+'\n';
  writeFileSync(join(f.workspace,'config.txt'),plain);
  writeFileSync(join(f.workspace,'data.bin'),Buffer.alloc(1024*1024,0xa4));
  await age();
  const first = f.save();
  const next = f.save();
  expect(first.statCache.sourceBytesRead).toBeGreaterThan(1024*1024);
  expect(next.statCache).toMatchObject({hits:2,misses:0,sourceBytesRead:0,sourceBytesReused:Buffer.byteLength(plain)+1024*1024});
  expect(next.image).toBe(first.image);
  expect(next.report.count).toBe(first.report.count);
  expect(next.report.count).toBeGreaterThan(0);
  const plan = planWorkspace({workspace:f.workspace,store:f.store.root,estimateCAS:true});
  expect(plan.statCache).toMatchObject({hits:2,sourceBytesRead:0});
  expect(plan.estimatedAdditionalCAS.bytes).toBe(0);
  const all = f.save({ref:'latest',statCache:false});
  expect(all.statCache.hits).toBe(0);
  expect(all.statCache.sourceBytesRead).toBe(first.statCache.sourceBytesRead);
  expect(all.image).toBe(first.image);
  const forcePlan = planWorkspace({workspace:f.workspace,store:f.store.root,estimateCAS:true,statCache:false});
  expect(forcePlan.statCache?.sourceBytesRead).toBe(first.statCache.sourceBytesRead);
});

test('same-tick observations are rehashed, and an equal-length edit retaining its mtime is captured', () => {
  const f = fixture(), path=join(f.workspace,'value');
  const time=Math.floor(Date.now()/1000);
  writeFileSync(path,'old!');utimesSync(path,time,time);
  const first=f.save(), second=f.save();
  expect(second.statCache.racy).toBe(1);
  expect(second.statCache.sourceBytesRead).toBeGreaterThan(0);
  expect(second.image).toBe(first.image);
  const before=lstatSync(path,{bigint:true});
  writeFileSync(path,'new!');utimesSync(path,time,time);
  const after=lstatSync(path,{bigint:true});
  expect(after.size).toBe(before.size);expect(after.mtimeNs).toBe(before.mtimeNs);
  const changed=f.save();
  expect(changed.statCache.sourceBytesRead).toBeGreaterThan(0);
  expect(changed.image).not.toBe(first.image);
  const restored=load(f.store,changed.image,join(f.root,'receiver'));
  expect(readFileSync(join(restored.workspace,'value'),'utf8')).toBe('new!');
});

test('a recent edit does not journal a permanently unusable source row',async()=>{
  const f=fixture();
  const path=join(f.workspace,'value');
  writeFileSync(join(f.workspace,'.agentgoignore'),'unused\n'); // use the per-file cache
  writeFileSync(path,'old!');
  await Bun.sleep(1100); f.save();
  const db=new DatabaseSync(join(f.store.root,'.source-stat-cache-v1.sqlite'));
  try {
    const row=()=>db.prepare("SELECT file_node_sha256 FROM stat_cache WHERE relative_path='value'").get()?.file_node_sha256;
    const old=row(); expect(old).toBeString();
    writeFileSync(path,'new!');
    const changed=f.save();
    expect(row()).toBe(old);
    expect(changed.statCache.sourceBytesRead).toBeGreaterThan(0);
    expect(f.save().image).toBe(changed.image);
    await Bun.sleep(1100);
    expect(f.save().image).toBe(changed.image);
    expect(row()).not.toBe(old);
    expect(f.save().statCache.sourceBytesRead).toBe(0);
  } finally {db.close();}
});

test('policy content and mode changes invalidate the source observation',async()=>{
  const f=fixture(),path=join(f.workspace,'script');
  writeFileSync(path,'echo ok\n',{mode:0o644});
  writeFileSync(join(f.workspace,'.agentgoignore'),'temporary\n');
  await age();
  const first=f.save();expect(f.save().statCache.hits).toBe(2);
  // Windows exposes the read-only attribute, not a POSIX execute bit.
  chmodSync(path,process.platform==='win32'?0o444:0o755);
  const modeChanged=f.save();
  expect(modeChanged.statCache.hits).toBe(1);
  expect(modeChanged.image).not.toBe(first.image);
  writeFileSync(join(f.workspace,'.agentgoignore'),'# updated rule set\ntemporary\n');
  const changed=f.save();expect(changed.statCache.hits).toBe(0);
  expect(changed.statCache.misses).toBe(2);
});

test('a swept CAS closure cannot be reused from a surviving source index',async()=>{
  const f=fixture();
  writeFileSync(join(f.workspace,'orphan'),'unreferenced');
  await age();
  const first=f.save({});
  expect(f.save({}).statCache.hits).toBe(1);
  expect(collectStore(f.store).orphanObjects).toBeGreaterThan(0);
  const refreshed=f.save({ref:'kept'});
  expect(refreshed.statCache).toMatchObject({hits:0,misses:1});
  expect(refreshed.statCache.sourceBytesRead).toBeGreaterThan(0);
  expect(refreshed.image).toBe(first.image);
  expect(f.store.fsck().valid).toBe(true);
});

test('rejected captures leave no committed path observation or named ref',()=>{
  const f=fixture();
  writeFileSync(join(f.workspace,'a.txt'),'captured before the failing link');
  symlinkSync(f.root,join(f.workspace,'z-link'));
  expect(()=>f.save({ref:'latest',strictSymlinks:true})).toThrow('External symbolic link');
  expect(f.store.readRef('latest')).toBeNull();
  const db=new DatabaseSync(join(f.store.root,'.source-stat-cache-v1.sqlite'));
  try {expect(db.prepare('SELECT COUNT(*) AS n FROM stat_cache').get()?.n).toBe(0);}
  finally {db.close();}
  const fresh=join(f.root,'nonexistent');
  rmSync(join(f.workspace,'z-link'));
  planWorkspace({workspace:f.workspace,store:fresh,estimateCAS:true});
  expect(existsSync(fresh)).toBe(false);
});

test('an unreadable SQLite index falls back to source hashing and leaves the captured image usable',()=>{
  const f=fixture();
  writeFileSync(join(f.workspace,'data'),'fixture');
  mkdirSync(f.store.root);
  writeFileSync(join(f.store.root,'.source-stat-cache-v1.sqlite'),'intentionally invalid disposable index');
  const result=f.save();
  expect(result.statCache).toMatchObject({hits:0,misses:1,unavailable:'index-read'});
  expect(result.statCache.sourceBytesRead).toBeGreaterThan(0);
  expect(f.store.resolve('latest')).toBe(result.image);
});

test('source observations are versioned with the shipped sanitizer, chunker and workspace policy implementation',()=>{
  const digest=createHash('sha256');
  for (const name of ['storage/objects/chunks.ts','workspace/file-stream.ts','platform/fs.ts','migration/paths.ts',
    'paths.ts','pem-markers.ts','workspace/policy.ts','stream-sanitizer.ts']) {
    const content=readFileSync(join(import.meta.dir,'..','src',name),'utf8').replaceAll('\r\n','\n');
    digest.update(name+'\0'+createHash('sha256').update(content).digest('hex')+'\n');
  }
  expect(fileCaptureRevision).toBe(digest.digest('hex'));
});

test('the capture walk accounts for nested kept, omitted and symbolic paths exactly as an independent policy walk',()=>{
  const f=fixture();
  const nested=join(f.workspace,'src','nested'), cache=join(nested,'cache');
  mkdirSync(cache,{recursive:true});
  writeFileSync(join(nested,'value'),'data');writeFileSync(join(cache,'part'),'temporary data');
  symlinkSync('value',join(nested,'link'));
  writeFileSync(join(f.workspace,'.agentgoignore'),'src/nested/cache/\n');
  const expected=createPolicyManifest(f.workspace,planWorkspace({workspace:f.workspace}).workspace.decisions);
  const report:{count:number;excluded:string[];policyManifest?:PolicyManifest}={count:0,excluded:[]};
  snapshotTree(f.store,f.workspace,report);
  expect(report.policyManifest).toEqual(expected);
});

test('a file added during directory capture invalidates the observation before a tree is published',()=>{
  const f=fixture(), original=f.store.put.bind(f.store);
  writeFileSync(join(f.workspace,'first'),'original');
  let mutated=false;
  f.store.put=bytes=>{
    if(!mutated){
      mutated=true;
      writeFileSync(join(f.workspace,'second'),'new during capture');
      utimesSync(f.workspace,100,100);
    }
    return original(bytes);
  };
  expect(()=>snapshotTree(f.store,f.workspace,{count:0,excluded:[]})).toThrow('Directory changed during capture');
  expect(mutated).toBe(true);
});

test('the metadata witness covers ignored descendants, names, modes and the full in-tree Git directory',()=>{
  const f=fixture(),cache=join(f.workspace,'node_modules','component'),git=join(f.workspace,'.git');
  mkdirSync(cache,{recursive:true});mkdirSync(git);
  const layout={root:f.workspace,directory:git,common:git};
  const path=join(cache,'payload');
  writeFileSync(path,'aa');writeFileSync(join(git,'index'),'index');
  const initial=observeWorkspace(f.workspace,layout)!;
  expect(initial).toMatchObject({observedFiles:2,observedDirectories:4,logicalBytes:7});
  if (process.platform === 'darwin') expect(initial.digest).toStartWith('darwin-fts-v1/');
  expect(observeWorkspace(f.workspace,layout)).toEqual(initial);
  writeFileSync(path,'bb');utimesSync(path,30,30);
  const content=observeWorkspace(f.workspace,layout)!;expect(content.digest).not.toBe(initial.digest);
  chmodSync(path,process.platform==='win32'?0o444:0o755);
  const mode=observeWorkspace(f.workspace,layout)!;expect(mode.digest).not.toBe(content.digest);
  writeFileSync(join(git,'index'),'state');utimesSync(join(git,'index'),40,40);
  const index=observeWorkspace(f.workspace,layout)!;expect(index.digest).not.toBe(mode.digest);
  writeFileSync(join(cache,'added'),'');expect(observeWorkspace(f.workspace,layout)!.digest).not.toBe(index.digest);
  expect(observeWorkspace(f.workspace,{...layout,common:f.root})).toBeUndefined();
  expect(observeWorkspace(f.workspace,null)).toBeUndefined();
  symlinkSync('payload',join(cache,'link'));expect(observeWorkspace(f.workspace,layout)).toBeUndefined();
});
