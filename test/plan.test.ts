import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, openSync, ftruncateSync, closeSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { planWorkspace, saveCapture, Store } from '../src/index.ts';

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
