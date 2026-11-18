import {expect,test,afterEach} from 'bun:test';
import {chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../src/store.ts';
import {saveCaptureRecords,load} from '../src/image.ts';
import {incomingStore,publishIncoming,validateDistributionGraph,assertDistributionRef} from '../src/distribution.ts';
import type {TreeNode} from '../src/types.ts';

const dirs:string[]=[];
afterEach(()=>{for(const dir of dirs.splice(0)) rmSync(dir,{recursive:true,force:true});});
function fixture() {
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'distribution-'));dirs.push(dir);
  const cwd=join(dir,'work'), sub=join(cwd,'bin');
  mkdirSync(sub,{recursive:true});
  writeFileSync(join(sub,'check'),'example\r\n第二行\r\n');
  chmodSync(join(sub,'check'),0o751);
  symlinkSync('bin/check',join(cwd,'current'));
  chmodSync(sub,0o750);
  const store=new Store(join(dir,'source'));
  const {image}=saveCaptureRecords(store,{harness:'pi',harnessVersion:'1.5.2',native:[{type:'session',version:3,id:'fixture',cwd}],
    header:{},messages:[],model:{},notes:[]},{workspace:cwd,session:'',ref:'base'});
  return {dir,cwd,image,store};
}

test('distributed tree preserves directory and file permissions, relative links and CRLF bytes',()=>{
  const {store,image,dir}=fixture();
  const target=new Store(join(dir,'receiver'));
  const receiver=incomingStore(target,image);
  for(const id of validateDistributionGraph(store,image)) receiver.putFile(store.objectPath(id),id);
  expect(publishIncoming(target,image,'main',null).image).toBe(image);
  const recovery=load(target,'main',join(dir,'clone'));
  expect(lstatSync(join(recovery.workspace,'bin')).mode & 0o777).toBe(0o750);
  expect(lstatSync(join(recovery.workspace,'bin/check')).mode & 0o777).toBe(0o751);
  expect(readlinkSync(join(recovery.workspace,'current'))).toBe('bin/check');
  expect(readFileSync(join(recovery.workspace,'current'))).toEqual(readFileSync(join(dir,'work/bin/check')));
  expect(recovery.platform.changed).toBe(false);
});

test('legacy v1 metadata without directory modes or platform stays restorable',()=>{
  const {store,image,dir}=fixture();
  const head=store.image(image);
  const tree=store.json<TreeNode>(head.workspace);
  delete tree.mode;
  head.workspace=store.putJson(tree);
  delete head.platform;
  const legacy=store.putJson(head);
  expect(validateDistributionGraph(store,legacy).has(legacy)).toBe(true);
  expect(load(store,legacy,join(dir,'legacy')).platform.source).toBeNull();
});

test('receiver validates paths, link chains and every typed object before publication',()=>{
  const {dir,store,image}=fixture();
  const target=new Store(join(dir,'receiver'));
  for (const id of store.reachable(image)) incomingStore(target,image).putFile(store.objectPath(id),id);
  publishIncoming(target,image,'main',null);
  const objects=target.fsck().objects;
  const invalidTrees=[
    {kind:'tree',entries:[{name:'link',kind:'link',target:'/outside'}]},
    {kind:'tree',entries:[{name:'one',kind:'link',target:'other/../..'},{name:'other',kind:'link',target:'.'}]},
    {kind:'tree',mode:0o4777,entries:[]},
    {kind:'tree',entries:[{name:'bad',kind:'file',id:store.putJson({kind:'file',mode:0o755,chunks:[null]})}]},
  ];
  const manifest=store.image(image);
  for (const tree of invalidTrees) {
    const workspace=store.putJson(tree);
    const bad=store.putJson({...manifest,workspace});
    const stage=incomingStore(target,bad);
    for(const id of [workspace,bad,...tree.entries.flatMap(e=>'id' in e && typeof e.id==='string'?[e.id]:[])]) stage.putFile(store.objectPath(id),id);
    expect(()=>publishIncoming(target,bad,'main',image)).toThrow();
    expect(target.readRef('main')).toBe(image);
    expect(existsSync(target.objectPath(bad))).toBe(false);
  }
  const invalidMetadata=[{platform:{os:'',arch:'x64'}},{view:{...manifest.view,model:store.putJson([])}}];
  for(const fields of invalidMetadata) expect(()=>validateDistributionGraph(store,store.putJson({...manifest,...fields}))).toThrow();
  expect(target.fsck()).toMatchObject({valid:true,objects,unreferenced:0});
});

test('distribution ref namespace rejects ambiguous digests and store bookkeeping names',()=>{
  for(const ref of ['.','..','home/main','main.lock','head.tmp','f'.repeat(64),'x'.repeat(129)]) expect(()=>assertDistributionRef(ref)).toThrow();
  expect(()=>assertDistributionRef('team-main.2026_11')).not.toThrow();
});
