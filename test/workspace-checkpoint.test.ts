import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {saveCapture} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {SessionCheckpoint} from '../src/session-cache.ts';
import {stamp} from '../src/session-io.ts';
import type {Capture} from '../src/types.ts';
const clean:string[]=[];
afterEach(()=>{for(const root of clean.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture() {
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'workspace-checkpoint-'));
  clean.push(root);
  const cwd=join(root,'project'),resources=join(root,'skills'),store=new Store(join(root,'store'));
  mkdirSync(cwd);mkdirSync(resources);
  const native=JSON.stringify({type:'session',version:3,id:'checkpoint',cwd})+'\n';
  const capture:Capture={harness:'pi',harnessVersion:'1.5.2',native,context:{messages:[]},model:{},notes:[]};
  const session=join(root,'s.jsonl');writeFileSync(session,native);
  function save(options:{statCache?:boolean;resources?:string}={}) {
    return saveCapture(store,capture,{workspace:cwd,ref:'current',session,...options});
  }
  const text=join(cwd,'main.txt');
  writeFileSync(text,'abcdef');
  return {root,cwd,resources,store,save,text};
}
const age=()=>Bun.sleep(1100);
test('workspace reuse preserves exact redactions and resources can change or disappear independently',async()=>{
  const f=fixture(),stub='Bearer '+'sample-value-'.repeat(5);
  writeFileSync(f.text,stub);
  writeFileSync(join(f.resources,'skill.txt'),stub);
  writeFileSync(join(f.resources,'auth.json'),'not captured');
  await age();
  const cold=f.save({resources:f.resources}),warm=f.save({resources:f.resources});
  expect(warm.workspaceCache).toBe('hit');
  expect(warm.image).toBe(cold.image);expect(warm.report).toEqual(cold.report);
  expect(warm.report.count).toBeGreaterThan(1);
  writeFileSync(join(f.resources,'skill.txt'),'new resource');
  const added=f.save({resources:f.resources});
  expect(added.workspaceCache).toBe('hit');
  expect(f.store.image(added.image).resources).not.toBe(f.store.image(cold.image).resources);
  expect(added.report.count).toBe(cold.report.count-1);
  const removed=f.save();
  expect(removed.workspaceCache).toBe('hit');expect(f.store.image(removed.image).resources).toBeUndefined();
  expect(removed.report.excluded).not.toContain('auth.json');
  expect(f.save({statCache:false}).workspaceCache).toBe('off');
});
test('same-size rewrite, inode replacement, directory membership and mode invalidate the workspace observation',async()=>{
  const f=fixture(); await age();
  const cold=f.save();expect(f.save().workspaceCache).toBe('hit');
  const fixed=Math.floor(Date.now()/1000);
  writeFileSync(f.text,'UVWXYZ');utimesSync(f.text,fixed,fixed);
  const changed=f.save();expect(changed.workspaceCache).toBe('miss');expect(changed.image).not.toBe(cold.image);
  writeFileSync(f.text,'123456');utimesSync(f.text,fixed,fixed);
  expect(f.save().image).not.toBe(changed.image);
  const temp=join(f.root,'replacement');writeFileSync(temp,'mnopqr');renameSync(temp,f.text);
  expect(f.save().workspaceCache).toBe('miss');
  const nested=join(f.cwd,'dir');mkdirSync(nested);writeFileSync(join(nested,'extra'),'hello');
  const added=f.save();expect(added.workspaceCache).toBe('miss');
  rmSync(nested,{recursive:true});chmodSync(f.text,0o700);
  const removed=f.save();expect(removed.workspaceCache).toBe('miss');expect(removed.image).not.toBe(added.image);
});
test('external Git exclusions are reevaluated before reuse; changed capture revisions and policies cannot reuse a stale receipt',async()=>{
  const f=fixture(),rules=join(f.root,'global-ignore');
  writeFileSync(rules,'');writeFileSync(join(f.cwd,'private-note'),'example');
  const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',f.cwd,...args],{stdio:'pipe'});
  git('init','-q');git('config','core.excludesFile',rules);
  await age(); const cold=f.save();
  expect(f.save().workspaceCache).toBe('hit');
  const observations=join(f.store.root,'observations','workspaces');
  const file=join(observations,readdirSync(observations)[0]);
  const rec=JSON.parse(readFileSync(file,'utf8'));
  rec.entry.key='source-capture-revision-from-a-prior-build';
  rec.digest=createHash('sha256').update(JSON.stringify(rec.entry)).digest('hex');
  writeFileSync(file,JSON.stringify(rec));
  expect(f.save().workspaceCache).toBe('miss');
  writeFileSync(rules,'private-note\n');
  const changed=f.save();
  expect(changed.workspaceCache).toBe('miss');
  expect(f.store.image(changed.image).workspace).not.toBe(f.store.image(cold.image).workspace);
  writeFileSync(join(f.cwd,'.agentgoignore'),'main.txt\n');
  expect(f.save().workspaceCache).toBe('off');
});
test('fresh and changed external-service declarations go through validation even after a cache has been established',async()=>{
  const f=fixture();await age();f.save();expect(f.save().workspaceCache).toBe('hit');
  writeFileSync(join(f.cwd,'.agentgo-services.json'),JSON.stringify({version:3,services:[]}));
  expect(()=>f.save()).toThrow('Unsupported external service manifest');
});

test('a previous v1 allocation sample survives a verified full scan until the recovery contract changes', () => {
  const f = fixture();
  const original = f.save();
  const image = f.store.image(original.image);
  const policy = f.store.json<import('../src/workspace/policy.ts').PolicyManifest>(image.policy!);
  const file = policy.entries.find(entry => entry.path === 'main.txt')!;
  file.physicalBytes += 4096;
  const historical = f.store.putJson({...image, policy: f.store.putJson(policy)});
  f.store.publish('current', historical, original.image);
  expect(f.save({statCache:false}).image).toBe(historical);
  writeFileSync(f.text, 'UVWXYZ');
  const edit = f.save({statCache:false}).image;
  expect(f.store.image(edit).workspace).not.toBe(image.workspace);
  expect(f.store.image(edit).policy).toBe(f.store.image(historical).policy);

  // Same tree and size, different decision metadata must start a new generation.
  file.reason += ' (previous rule)';
  const different = f.store.putJson({...image, policy: f.store.putJson(policy)});
  f.store.publish('current', different, edit);
  const result = f.save({statCache:false});
  expect(result.image).not.toBe(different);
  expect(f.store.image(result.image).policy).toBe(image.policy);
});

test('a short log in the same timestamp tick must match its original bytes before projection reuse', () => {
  const f = fixture(), session = join(f.root,'s.jsonl');
  const {image} = f.save();
  const source = stamp(session);
  // Model a capture in the file's timestamp tick even on a slow storage device.
  const observed = Number(BigInt(source.mtimeNs) / 1_000_000n);
  const options = {harness:'pi' as const, session, workspace:f.cwd, ref:'current'};
  const receipt = new SessionCheckpoint(f.store,options,source);
  const digest = receipt.racyDigest(observed);
  expect(digest).toHaveLength(64);
  receipt.remember(image,0,observed,digest);
  expect(receipt.read(image)?.harness).toBe('pi');
  const native = readFileSync(session,'utf8');
  writeFileSync(session,native.replace('checkpoint','checkpoinX'));
  // Supply the same complete tuple to model a coarse timestamp filesystem.
  expect(new SessionCheckpoint(f.store,options,source).read(image)).toBeUndefined();
});

test('a fresh workspace can reuse a sealed snapshot only after checking its recent payloads and directory listing', async()=>{
  const f=fixture();
  const cold=f.save();
  const warm=f.save();
  expect(warm.workspaceCache).toBe('hit');
  expect(warm.image).toBe(cold.image);
  expect(warm.statCache.sourceBytesRead).toBeGreaterThanOrEqual(6);
  // The check still uses the original capture tick after the source ages.
  await age();
  const later=f.save();
  expect(later.workspaceCache).toBe('hit');
  expect(later.statCache.sourceBytesRead).toBeGreaterThanOrEqual(6);
});

test('an incomplete or mismatched time-window proof falls back to a complete capture',()=>{
  const f=fixture();
  f.save();
  const dir=join(f.store.root,'observations','workspaces'),path=join(dir,readdirSync(dir)[0]);
  const update=(field:'paths'|'contents')=>{
    const row=JSON.parse(readFileSync(path,'utf8'));
    expect(row.entry.window[field]).toHaveLength(64);
    row.entry.window[field]='0'.repeat(64);
    row.digest=createHash('sha256').update(JSON.stringify(row.entry)).digest('hex');
    writeFileSync(path,JSON.stringify(row));
  };
  update('paths'); expect(f.save().workspaceCache).toBe('miss');
  update('contents'); expect(f.save().workspaceCache).toBe('miss');
  expect(f.save().workspaceCache).toBe('hit');
  writeFileSync(join(f.cwd,'auth.json'),'private example');
  f.save(); expect(f.save().workspaceCache).toBe('miss');
});

test('a recent payload above the bounded proof budget still goes through ordinary capture',()=>{
  const f=fixture();
  writeFileSync(f.text,Buffer.alloc(1024*1024+1));
  const cold=f.save(),next=f.save();
  expect(next.workspaceCache).toBe('miss');
  expect(next.image).toBe(cold.image);
  expect(next.statCache.sourceBytesRead).toBeGreaterThanOrEqual(1024*1024+1);
});

test('identical metadata cannot validate different captured payloads',()=>{
  const f=fixture(),original=f.store.putJson.bind(f.store);
  const other=f.store.put(Buffer.from('UVWXYZ'));
  let substituted=false;
  f.store.putJson=(node:unknown)=>{
    if (!substituted && (node as {kind?:string})?.kind==='file') {
      substituted=true;
      return original({...node as object,chunks:[other]});
    }
    return original(node);
  };
  const first=f.save();
  f.store.putJson=original;
  // Two different six-byte payloads with the exact same observed path tuple
  // model a coarse filesystem tick. The CAS identity must decide the match.
  expect(substituted).toBe(true);
  const corrected=f.save();
  expect(corrected.workspaceCache).toBe('miss');
  expect(corrected.image).not.toBe(first.image);
  expect(f.save().workspaceCache).toBe('hit');
});

test('recent input is hashed once and the checkpoint retains only the sanitized CAS payload',()=>{
  const f=fixture(), text='Bearer '+'synthetic-token-'.repeat(16);
  writeFileSync(f.text,text);
  const first=f.save(), second=f.save();
  expect(first.statCache.sourceBytesRead).toBe(Buffer.byteLength(text));
  expect(second.statCache.sourceBytesRead).toBe(Buffer.byteLength(text));
  expect(second.workspaceCache).toBe('hit');
  expect(second.image).toBe(first.image);
  expect(second.report.count).toBeGreaterThan(0);
  for (const id of f.store.reachable(first.image)) expect(f.store.get(id).includes(text)).toBe(false);
  const dir=join(f.store.root,'observations','workspaces');
  expect(readFileSync(join(dir,readdirSync(dir)[0]),'utf8')).not.toContain(text);
});

test('an intact workspace checkpoint bypasses a discarded path index and a changed workspace rebuilds it',async()=>{
  const f=fixture();
  await age();
  const initial=f.save(), index=join(f.store.root,'.source-stat-cache-v1.sqlite');
  expect(existsSync(index)).toBe(true);
  rmSync(index);
  const warm=f.save();
  expect(warm.workspaceCache).toBe('hit');
  expect(warm.image).toBe(initial.image);
  expect(existsSync(index)).toBe(false);
  writeFileSync(f.text,'changed workspace bytes');
  const changed=f.save();
  expect(changed.workspaceCache).toBe('miss');
  expect(changed.image).not.toBe(initial.image);
  expect(existsSync(index)).toBe(true);
  expect(f.save({statCache:false}).image).toBe(changed.image);
});

test('an isolated same-layout edit retains the recovery contract and only replaces its captured ancestors',async()=>{
  const f=fixture(),dir=join(f.cwd,'src');
  mkdirSync(dir);
  for(let i=0;i<140;i++)writeFileSync(join(dir,i+'.txt'),'original');
  await age();
  const old=f.save(),oldImage=f.store.image(old.image);
  writeFileSync(join(dir,'13.txt'),'modified');
  const update=f.save(),next=f.store.image(update.image);
  expect(next.workspace).not.toBe(oldImage.workspace);
  expect(next.policy).toBe(oldImage.policy);
  if(process.platform==='linux') expect(update.statCache.patchedFiles).toBe(1);
  expect(f.save({statCache:false}).image).toBe(update.image);
  // Layout changes must recalculate the contract, even when file count is fixed.
  writeFileSync(join(dir,'14.txt'),'larger replacement');
  const resized=f.save();
  expect(resized.statCache.patchedFiles).toBeUndefined();
  expect(f.store.image(resized.image).policy).not.toBe(next.policy);
  expect(f.save({statCache:false}).image).toBe(resized.image);
});

test('edited secrets get a fresh redaction count and ignored credentials never enter a patched tree',async()=>{
  const f=fixture(), redacted='Bearer '+'unstored-value-'.repeat(4);
  for(let i=0;i<128;i++)writeFileSync(join(f.cwd,'row-'+i),'stable');
  const token=join(f.cwd,'settings.txt'), ignored=join(f.cwd,'auth.json');
  writeFileSync(token,'x'.repeat(redacted.length));writeFileSync(ignored,'old');
  await age(); f.save();
  writeFileSync(token,redacted);
  const updated=f.save();
  expect(updated.report.count).toBeGreaterThan(0);
  if(process.platform==='linux') expect(updated.statCache.patchedFiles).toBe(1);
  expect(f.save({statCache:false}).image).toBe(updated.image);
  for(const id of f.store.reachable(updated.image)) expect(f.store.get(id).includes(redacted)).toBe(false);
  writeFileSync(token,'x'.repeat(redacted.length));writeFileSync(ignored,'new');
  const clean=f.save();
  expect(clean.statCache.patchedFiles).toBeUndefined();
  expect(clean.report.count).toBe(0);
  expect(clean.report.excluded).toContain('auth.json');
  expect(f.save({statCache:false}).image).toBe(clean.image);
});

test('a changed ignored file, invalid stamp sidecar and changed Git selection fall back to full capture',async()=>{
  const f=fixture(),ignored=join(f.cwd,'auth.json');
  for(let i=0;i<135;i++)writeFileSync(join(f.cwd,'unit-'+i),'abcd');
  writeFileSync(ignored,'private-old');
  await age(); f.save();
  writeFileSync(ignored,'private-new');
  expect(f.save().statCache.patchedFiles).toBeUndefined();
  const source=join(f.cwd,'unit-2');
  const stamps=join(f.store.root,'observations','file-stamps');
  if(existsSync(stamps))writeFileSync(join(stamps,readdirSync(stamps)[0]),'partial sidecar');
  writeFileSync(source,'WXYZ');
  const rebuilt=f.save();
  expect(rebuilt.statCache.patchedFiles).toBeUndefined();
  expect(f.save({statCache:false}).image).toBe(rebuilt.image);
  const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',f.cwd,...args],{stdio:'pipe'});
  git('init','-q'); git('add','unit-1');
  await age(); const g=f.save();
  git('add','unit-2'); writeFileSync(source,'1234');
  const staged=f.save();
  expect(staged.statCache.patchedFiles).toBeUndefined();
  expect(f.store.image(g.image).git).not.toBe(f.store.image(staged.image).git);
  expect(f.save({statCache:false}).image).toBe(staged.image);
});

test('a stat sidecar reader bounds regular files and declines pipes without waiting for a writer',async()=>{
  const {readFileStamps}=await import('../src/workspace/delta.ts');
  const f=fixture(),file=join(f.root,'stamps'),pipe=join(f.root,'pipe');
  writeFileSync(file,Buffer.alloc(7*8,123));
  expect(readFileStamps(file,1)).toEqual(Buffer.alloc(7*8,123));
  expect(readFileStamps(file,2)).toBeUndefined();
  expect(readFileStamps(file,32769)).toBeUndefined();
  execFileSync('mkfifo',[pipe]);
  expect(readFileStamps(pipe,1)).toBeUndefined();
});

test('equal stat tuples at the original capture tick still require a payload read during tree repair',async()=>{
  const {WorkspaceFileStamps}=await import('../src/workspace/delta.ts');
  const {lstatSync}=await import('node:fs');
  const f=fixture(),state=lstatSync(f.text,{bigint:true});
  const stamps=new WorkspaceFileStamps();
  expect(stamps.observe('main.txt',state)).toBe(true);
  const original=stamps.bytes(),latest=state.mtimeNs>state.ctimeNs?state.mtimeNs:state.ctimeNs;
  expect(stamps.changes(original,latest)).toEqual([0]);
  expect(stamps.changes(original,latest+1n)).toEqual([]);
  // The budget applies across all ambiguous regular files in the walk.
  for(let i=0;i<32;i++)stamps.observe('more-'+i,state);
  expect(stamps.changes(stamps.bytes(),latest)).toBeUndefined();
});

test('a recent Git file can be proved independently of the working tree file being repaired',async()=>{
  const f=fixture();
  const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',f.cwd,...args],{stdio:'pipe'});
  git('init','-q');
  for(let i=0;i<130;i++)writeFileSync(join(f.cwd,'file-'+i),'example');
  await age();
  writeFileSync(join(f.cwd,'.git','info','exclude'),'# local-only\n');
  const checkpoint=f.save();
  expect(f.save().workspaceCache).toBe('hit');
  writeFileSync(f.text,'update');
  const next=f.save();
  if(process.platform==='linux')expect(next.statCache.patchedFiles).toBe(1);
  expect(f.store.image(next.image).git).toBe(f.store.image(checkpoint.image).git);
  expect(next.statCache.sourceBytesRead).toBeGreaterThanOrEqual(13);
  expect(f.save({statCache:false}).image).toBe(next.image);
});

test('disposable receipts reuse their inode and reject torn, stale, oversized or linked records', async()=>{
  const {linkSync,statSync,symlinkSync,unlinkSync}=await import('node:fs');
  const f=fixture(),session=join(f.root,'s.jsonl'),{image}=f.save();
  const now=Date.now(),checkpoint=new SessionCheckpoint(f.store,{harness:'pi',session,workspace:f.cwd,ref:'test'},stamp(session));
  const content=checkpoint.racyDigest(now),file=checkpoint.file;
  const remember=(count:number)=>checkpoint.remember(image,count,now,content);
  remember(0);
  const inode=statSync(file).ino,first=readFileSync(file);
  remember(2);
  expect(statSync(file).ino).toBe(inode);
  expect(checkpoint.read(image)?.redactions).toBe(2);
  expect(checkpoint.read('a'.repeat(64))).toBeUndefined();
  const torn=JSON.parse(first.toString());
  torn.redactions=2;
  writeFileSync(file,JSON.stringify(torn));
  expect(checkpoint.read(image)).toBeUndefined();
  writeFileSync(file,Buffer.alloc(8192));
  expect(checkpoint.read(image)).toBeUndefined();
  remember(3);
  expect(checkpoint.read(image)?.redactions).toBe(3);
  // Older, unpadded JSON has the same signed fields.
  writeFileSync(file,JSON.stringify(JSON.parse(first.toString())));
  expect(checkpoint.read(image)?.redactions).toBe(0);
  const target=join(f.root,'unrelated');writeFileSync(target,'original');
  unlinkSync(file);linkSync(target,file);remember(4);
  expect(readFileSync(target,'utf8')).toBe('original');
  expect(checkpoint.read(image)).toBeUndefined();
  unlinkSync(file);symlinkSync(target,file);
  expect(()=>remember(4)).toThrow();
  expect(readFileSync(target,'utf8')).toBe('original');
  expect(checkpoint.read(image)).toBeUndefined();
  unlinkSync(file);execFileSync('mkfifo',[file]);
  expect(checkpoint.read(image)).toBeUndefined();
  expect(()=>remember(4)).toThrow();
});
