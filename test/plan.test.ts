import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, openSync, ftruncateSync, closeSync, statSync, existsSync, readdirSync, chmodSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { planWorkspace, saveCapture, Store } from '../src/index.ts';
import {snapshotTree} from '../src/tree.ts';

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, {recursive:true,force:true}); });
function fixture() {
  const root = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'agent-go-plan-'));
  roots.push(root);
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  return {root, workspace};
}

test('workspace plan uses the same Git selection and built-in exclusions as capture', () => {
  const {root,workspace} = fixture();
  const git = (...args: string[]) => execFileSync('git', ['-C',workspace,...args], {encoding:'utf8'});
  git('init','-q','--template=');
  writeFileSync(join(workspace,'.gitignore'), 'cache/\n');
  writeFileSync(join(workspace,'keep.txt'), 'keep');
  mkdirSync(join(workspace,'cache'));
  writeFileSync(join(workspace,'cache','data.bin'), 'discardable');
  mkdirSync(join(workspace,'node_modules'));
  writeFileSync(join(workspace,'node_modules','dep'), 'dependency');
  writeFileSync(join(workspace,'.env'), 'synthetic private material');
  git('add','.gitignore','keep.txt');
  writeFileSync(join(workspace,'untracked.txt'),'local');
  const plan = planWorkspace({workspace});
  expect(plan.workspace.files.map(file => file.path)).toEqual(['.gitignore','keep.txt','untracked.txt']);
  expect(plan.workspace.excluded.find(item => item.path === 'cache')?.reason).toBe('git-selection');
  expect(plan.workspace.excluded.find(item => item.path === '.env')?.reason).toBe('credential-file');
  const store = new Store(join(root,'store'));
  const saved = saveCapture(store, {harness:'pi',harnessVersion:'fixture',native:JSON.stringify({type:'session',version:3,id:'test',cwd:workspace})+'\n',context:{messages:[]},model:{},notes:[]},{workspace,session:''});
  const entries = store.json<any>(store.image(saved.image).workspace).entries;
  expect(entries.map((entry: any) => entry.name)).toEqual(plan.workspace.files.map(file => file.path));
});

test('metadata preflight handles a 100 GiB sparse selected file and reports required review', () => {
  const {root,workspace} = fixture();
  const path = join(workspace,'essential.bin');
  const descriptor = openSync(path,'wx');
  try { ftruncateSync(descriptor,100 * 1024 ** 3); } finally { closeSync(descriptor); }
  const before = statSync(path);
  const plan = planWorkspace({workspace});
  expect(plan.workspace.selectedBytes).toBe(100 * 1024 ** 3);
  expect(plan.workspace.largeFiles).toEqual([{path:'essential.bin',bytes:100 * 1024 ** 3}]);
  expect(plan.payloadContentReads).toBe(0);
  expect(plan.workspace.selectedPhysicalBytes).toBe(before.blocks*512);
  expect(plan.objectWrites).toBe(0);
  expect(existsSync(join(root,'store'))).toBe(false);
  expect(statSync(path).blocks).toBe(before.blocks);
});

test('resource selection retains its own scope and threshold validation', () => {
  const {root,workspace} = fixture();
  const resources = join(root,'resources');
  mkdirSync(resources);
  mkdirSync(join(resources,'sessions'));
  writeFileSync(join(resources,'sessions','old'),'old');
  writeFileSync(join(resources,'SKILL.md'),'instructions');
  const plan = planWorkspace({workspace,resources,largeFileBytes:1});
  expect(plan.resources?.files.map(file => file.path)).toEqual(['SKILL.md']);
  expect(plan.resources?.excluded[0].reason).toBe('resource-sessions');
  expect(() => planWorkspace({workspace,largeFileBytes:0})).toThrow();
});

test('plan is usable through the CLI without a store, source runtime, or model', () => {
  const {workspace} = fixture();
  writeFileSync(join(workspace,'draft.md'),'draft');
  const cli = resolve(import.meta.dir,'../src/cli.ts');
  const result = JSON.parse(execFileSync(process.execPath,['--no-env-file',cli,'plan','--workspace',workspace],{encoding:'utf8'}));
  expect(result.workspace.selectedBytes).toBe(5);
  expect(result.payloadContentReads).toBe(0);
});

test('resources policy-looking files have identical preflight and capture selection',()=>{
  const {root,workspace}=fixture();
  const resources=join(root,'resources');
  mkdirSync(resources);
  writeFileSync(join(resources,'.agentgoignore'),'essential.txt\n');
  writeFileSync(join(resources,'essential.txt'),'must be captured');
  const plan=planWorkspace({workspace,resources});
  const store=new Store(join(root,'store'));
  const tree=store.json<any>(snapshotTree(store,resources,{count:0,excluded:[]},'resources'));
  expect(tree.entries.map((entry:any)=>entry.name)).toEqual(plan.resources!.files.map(entry=>entry.path));
  expect(plan.resources!.files.some(entry=>entry.path==='essential.txt')).toBe(true);
});

test('deep plan predicts new sanitized CDC objects without writing the store',()=>{
  const {root,workspace}=fixture();
  writeFileSync(join(workspace,'source.txt'),'中文 🌱\nBearer '+'SyntheticOnly'.repeat(20000));
  writeFileSync(join(workspace,'.agentgoignore'),'cache/\n');
  mkdirSync(join(workspace,'cache'));
  writeFileSync(join(workspace,'cache/data'),'excluded');
  const store=new Store(join(root,'store'));
  const plan=planWorkspace({workspace,estimateCAS:true,store:store.root});
  expect(existsSync(store.root)).toBe(false);
  snapshotTree(store,workspace,{count:0,excluded:[]});
  let bytes=0,objects=0;
  for(const prefix of readdirSync(join(store.root,'objects')))for(const tail of readdirSync(join(store.root,'objects',prefix))){
    bytes+=statSync(join(store.root,'objects',prefix,tail)).size;
    objects++;
  }
  expect(plan.estimatedAdditionalCAS.bytes).toBe(bytes);
  expect(plan.estimatedAdditionalCAS.objects).toBe(objects);
  expect(planWorkspace({workspace,estimateCAS:true,store:store.root}).estimatedAdditionalCAS.bytes).toBe(0);
  expect(plan.objectWrites).toBe(0);
  expect(plan.workspace.decisions.find(entry=>entry.path==='cache')?.source.file).toBe('.agentgoignore');
});

test.skipIf(process.getuid?.()===0)('omitting an unreadable directory records incomplete allocation and still captures',()=>{
  const {root,workspace}=fixture();
  const cache=join(workspace,'cache');
  mkdirSync(cache);
  writeFileSync(join(cache,'private'),'unneeded');
  writeFileSync(join(workspace,'.agentgoignore'),'cache/\n');
  chmodSync(cache,0);
  try{
    const plan=planWorkspace({workspace});
    expect(plan.workspace.decisions.find(entry=>entry.path==='cache')).toMatchObject({action:'omit',allocationIncomplete:true});
    const report:any={count:0,excluded:[]};
    snapshotTree(new Store(join(root,'store')),workspace,report);
    expect(report.policyManifest.entries.find((entry:any)=>entry.path==='cache')).toMatchObject({action:'omit',allocationIncomplete:true});
  }finally{chmodSync(cache,0o700);}
});

test('plan honors workspace scope and explicit inclusions before estimating storage',()=>{
  const {root,workspace}=fixture(),store=join(root,'store');
  writeFileSync(join(workspace,'AGENTS.md'),'rules');
  writeFileSync(join(workspace,'keep.txt'),'keep');
  writeFileSync(join(workspace,'other.txt'),'other');
  const none=planWorkspace({workspace,workspaceMode:'none',estimateCAS:true,store});
  expect(none.workspace.files).toEqual([]);
  expect(none.estimatedAdditionalCAS.bytes).toBe(0);
  mkdirSync(join(workspace,'.agents/skills/sample'),{recursive:true});
  writeFileSync(join(workspace,'.agents/skills/sample/SKILL.md'),'skill');
  const skills=planWorkspace({workspace,workspaceMode:'none'});
  expect(skills.workspace.selectedBytes).toBe(0);
  expect(skills.projectSkills?.files.map(f=>f.path)).toEqual(['.agents/skills/sample/SKILL.md']);
  const partial=planWorkspace({workspace,workspaceMode:'skeleton',include:['keep.txt'],estimateCAS:true,store});
  expect(partial.workspace.files.map(f=>f.path)).toEqual(['.agents/skills/sample/SKILL.md','AGENTS.md','keep.txt']);
  expect(partial.estimatedAdditionalCAS.bytes).toBeGreaterThan(0);
  expect(()=>planWorkspace({workspace,workspaceMode:'none',include:['other.txt']})).toThrow('--include requires workspace files');
  expect(existsSync(store)).toBe(false);
});

test('packaged plan flushes large piped JSON and forwards the requested scope',()=>{
  const {workspace}=fixture();
  for(let n=0;n<400;n++)writeFileSync(join(workspace,'source-'+n),'abc');
  const cli=resolve(import.meta.dir,'../lib/cli.js');
  const run=(mode:string)=>execFileSync(process.env.CAPSULE_NODE24??Bun.which('node')??process.execPath,
    [cli,'plan','--workspace',workspace,'--workspace-mode',mode,'--json'],{encoding:'utf8'});
  const text=run('full');
  expect(text.length).toBeGreaterThan(65536);
  expect(JSON.parse(text).workspace.files).toHaveLength(400);
  expect(JSON.parse(run('none')).workspace.files).toHaveLength(0);
});
