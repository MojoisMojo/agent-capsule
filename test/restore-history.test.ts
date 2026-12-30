import {afterEach,expect,test} from 'bun:test';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync,appendFileSync,symlinkSync,realpathSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {hasRestoredHistory,inheritRestoredHistory,registerRestoredHistory,type RestoredHistoryLocation} from '../src/restore-history.ts';
import type {CaptureSpool} from '../src/sessions/spool.ts';
import {stamp,writeJsonRows} from '../src/session-io.ts';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {load,save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {auditShare} from '../src/share-audit.ts';

const roots:string[]=[];
const previousHome=process.env.CAPSULE_HOME;
afterEach(()=>{
  for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});
  if(previousHome===undefined)delete process.env.CAPSULE_HOME;else process.env.CAPSULE_HOME=previousHome;
});
const sha=(text:string)=>createHash('sha256').update(text).digest('hex');
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-history-')));roots.push(root);
  process.env.CAPSULE_HOME=join(root,'capsule-home');
  const directory=join(root,'restore'),capture=join(root,'capture'),workspace=join(root,'workspace');
  for(const path of [directory,capture,workspace])mkdirSync(path);
  const session=join(root,'native.jsonl'),sessionId='11111111-1111-4111-8111-111111111111';
  writeFileSync(session,JSON.stringify({type:'session',version:3,id:sessionId,cwd:workspace})+'\n');
  const archive=JSON.stringify({type:'fixture-extension',value:'original-private-extension',signature:'original-signature'})+'\n';
  writeFileSync(join(directory,'source-native.jsonl'),archive,{mode:0o600});
  mkdirSync(join(directory,'artifacts'));writeFileSync(join(directory,'artifacts','asset.bin'),Buffer.from([0,255,3,7]),{mode:0o600});
  mkdirSync(join(directory,'workspace'));writeFileSync(join(directory,'workspace','business.txt'),'never inherit business files');
  const location:RestoredHistoryLocation={session,sessionId,harness:'pi',image:sha('original image'),workspace,directory,
    artifacts:join(directory,'artifacts'),source:{harness:'codex',archive:join(directory,'source-native.jsonl')}};
  const spool:CaptureSpool={version:1,harness:'pi',harnessVersion:'fixture',directory:capture,nativePath:session,messagesPath:join(capture,'messages'),
    headerPath:join(capture,'header'),modelPath:join(capture,'model'),notes:[],sourceStamp:stamp(session),
    memory:{payload:'bounded-records',recordLimitBytes:1024,index:'bounded-linear',metadata:'bounded Pi ancestry identifiers'}};
  return {root,directory,capture,workspace,session,sessionId,archive,location,spool};
}

test('a receiver save retains the original source bytes and supplemental assets without business files',()=>{
  const f=fixture();registerRestoredHistory(f.location);
  appendFileSync(f.session,JSON.stringify({type:'label',id:'later',parentId:null,label:'continued'})+'\n');
  expect(hasRestoredHistory(f.session)).toBe(true);
  inheritRestoredHistory(f.spool,f.session);
  const entry=join(f.spool.artifactsPath!,'capsule-history',f.location.image);
  expect(readFileSync(join(entry,'native.jsonl'),'utf8')).toBe(f.archive);
  expect(readFileSync(join(entry,'artifacts','asset.bin'))).toEqual(Buffer.from([0,255,3,7]));
  const manifest=JSON.parse(readFileSync(join(entry,'manifest.json'),'utf8'));
  expect(manifest).toMatchObject({sourceHarness:'codex',sourceArchive:{sha256:sha(f.archive)}});
  expect(readdirSync(f.spool.artifactsPath!)).not.toContain('workspace');
  expect(JSON.stringify(manifest)).not.toContain(f.workspace);
});

test('native registration may move a session while the matching identity keeps its source archive',()=>{
  const f=fixture();registerRestoredHistory(f.location);
  const moved=join(f.root,'registered-native.jsonl');writeFileSync(moved,readFileSync(f.session));f.spool.nativePath=moved;
  inheritRestoredHistory(f.spool,moved);
  expect(readFileSync(join(f.spool.artifactsPath!,'capsule-history',f.location.image,'native.jsonl'),'utf8')).toBe(f.archive);
  expect(hasRestoredHistory(moved,'pi')).toBe(true);
});

test('a later hop flattens earlier archive entries and merges them with current native artifacts',()=>{
  const f=fixture();registerRestoredHistory(f.location);inheritRestoredHistory(f.spool,f.session);
  const next=join(f.root,'next-restore');mkdirSync(next);
  const nextArchive='later source archive\n';writeFileSync(join(next,'source-native.jsonl'),nextArchive);
  // The prior artifact tree was restored intact; only its location changed.
  const second={...f.location,directory:next,image:sha('second image'),artifacts:f.spool.artifactsPath,
    source:{harness:'codex' as const,archive:join(next,'source-native.jsonl')}};
  // Match the normal restore layout rather than allowing an external artifact pointer.
  cpSync(second.artifacts!,join(next,'artifacts'),{recursive:true});second.artifacts=join(next,'artifacts');
  registerRestoredHistory(second);
  const nextCapture=join(f.root,'next-capture');mkdirSync(nextCapture);f.spool.directory=nextCapture;f.spool.artifactsPath=join(nextCapture,'artifacts');
  mkdirSync(f.spool.artifactsPath);writeFileSync(join(f.spool.artifactsPath,'current-native.bin'),'current host payload');
  inheritRestoredHistory(f.spool,f.session);
  const history=join(f.spool.artifactsPath,'capsule-history');
  expect(readdirSync(history).sort()).toEqual([f.location.image,second.image].sort());
  expect(readFileSync(join(history,f.location.image,'native.jsonl'),'utf8')).toBe(f.archive);
  expect(readFileSync(join(history,second.image,'native.jsonl'),'utf8')).toBe(nextArchive);
  expect(readFileSync(join(f.spool.artifactsPath,'current-native.bin'),'utf8')).toBe('current host payload');
});

test('missing or changed earlier archives fail explicitly instead of silently reducing the next capsule',()=>{
  for(const change of ['changed','removed','asset'] as const){
    const f=fixture();registerRestoredHistory(f.location);
    if(change==='changed')writeFileSync(join(f.directory,'source-native.jsonl'),'changed');
    if(change==='removed')rmSync(join(f.directory,'source-native.jsonl'));
    if(change==='asset')writeFileSync(join(f.directory,'artifacts','asset.bin'),'changed');
    expect(()=>inheritRestoredHistory(f.spool,f.session)).toThrow();
  }
});

test('a receipt cannot attach another native identity or follow a source archive symlink',()=>{
  const f=fixture();registerRestoredHistory(f.location);
  writeFileSync(f.session,JSON.stringify({type:'session',version:3,id:'another-id',cwd:f.workspace})+'\n');
  expect(()=>inheritRestoredHistory(f.spool,f.session)).toThrow('different native session');
  rmSync(join(f.directory,'source-native.jsonl'));symlinkSync(f.session,join(f.directory,'source-native.jsonl'));
  expect(()=>registerRestoredHistory(f.location)).toThrow('regular file');
});

test('legacy adjacent recovery files preserve source archives without writing an origin registry',()=>{
  const f=fixture();f.location.session=join(f.directory,'native.jsonl');writeFileSync(f.location.session,readFileSync(f.session));
  f.spool.nativePath=f.location.session;
  writeFileSync(join(f.directory,'recovery.json'),JSON.stringify(f.location));
  inheritRestoredHistory(f.spool,f.location.session);
  expect(readFileSync(join(f.spool.artifactsPath!,'capsule-history',f.location.image,'native.jsonl'),'utf8')).toBe(f.archive);
  expect(readdirSync(f.root)).not.toContain('capsule-home');
});

test('standalone restores pin source archives inside their own directory without writing global state',()=>{
  const f=fixture();f.location.session=join(f.directory,'native.jsonl');writeFileSync(f.location.session,readFileSync(f.session));
  f.spool.nativePath=f.location.session;
  writeFileSync(join(f.directory,'recovery.json'),JSON.stringify(f.location));
  registerRestoredHistory(f.location,{localOnly:true});
  expect(readdirSync(f.root)).not.toContain('capsule-home');
  expect(readdirSync(f.directory)).toContain('source-history.json');
  inheritRestoredHistory(f.spool,f.location.session);
  writeFileSync(join(f.directory,'source-native.jsonl'),'changed after the restore');
  expect(()=>inheritRestoredHistory(f.spool,f.location.session)).toThrow('earlier archive changed');
});

test('an inherited archive cannot follow a conflicting staging symlink or overwrite outside files',()=>{
  const f=fixture();registerRestoredHistory(f.location);
  f.spool.artifactsPath=join(f.capture,'artifacts');mkdirSync(f.spool.artifactsPath);
  const outside=join(f.root,'outside');mkdirSync(outside);writeFileSync(join(outside,'untouched.txt'),'untouched');
  symlinkSync(outside,join(f.spool.artifactsPath,'capsule-history'));
  expect(()=>inheritRestoredHistory(f.spool,f.session)).toThrow('symlink');
  expect(readdirSync(outside)).toEqual(['untouched.txt']);
  expect(readFileSync(join(outside,'untouched.txt'),'utf8')).toBe('untouched');
});

test('an unrelated recovery file does not block saving a native conversation',()=>{
  const f=fixture();writeFileSync(join(f.root,'recovery.json'),'unrelated project data');
  expect(hasRestoredHistory(f.session)).toBe(false);
  expect(()=>inheritRestoredHistory(f.spool,f.session)).not.toThrow();
  expect(f.spool.artifactsPath).toBeUndefined();
});

test('source-only adapters keep their non-JSONL archive contract',()=>{
  const f=fixture();f.spool.harness='antigravity';
  writeFileSync(f.spool.nativePath,'{\n  "source": "fixture"\n}\n');
  expect(()=>inheritRestoredHistory(f.spool,f.session)).not.toThrow();
  expect(f.spool.artifactsPath).toBeUndefined();
});

test('a Pi → Claude → Pi handoff carries the original archive through a second save',()=>{
  const f=fixture(),store=new Store(join(f.root,'store'));
  const session=join(f.root,'start.jsonl');
  writeJsonRows(session,convertSessionRows({},[{role:'user',content:'Check the archive.'},
    {role:'assistant',content:'Checked.'}],{},'pi',f.workspace,f.sessionId,[]));
  const first=save(store,{harness:'pi',session,workspace:f.workspace,workspaceMode:'none'});
  const claude=load(store,first.image,join(f.root,'claude'),'claude');
  const second=save(store,{harness:'claude',session:claude.session,workspace:claude.workspace,workspaceMode:'none'});
  const pi=load(store,second.image,join(f.root,'pi'),'pi');
  expect(readFileSync(join(pi.artifacts!,'capsule-history',first.image,'native.jsonl'))).toEqual(readFileSync(claude.source!.archive));
  expect(auditShare(store,second.image).passed).toBe(false);
  const third=save(store,{harness:'pi',session:pi.session,workspace:pi.workspace,workspaceMode:'none'});
  const restored=load(store,third.image,join(f.root,'last'),'pi');
  expect(readdirSync(join(restored.artifacts!,'capsule-history')).sort()).toEqual([first.image,second.image].sort());
});
