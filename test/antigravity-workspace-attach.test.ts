import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBundle} from '../src/bundle.ts';
import {attachAntigravityWorkspace} from '../src/harnesses/antigravity/attach.ts';
import {registeredHarnesses} from '../src/harnesses/catalog.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {t3Input} from './t3code-fixture.ts';
import {finalAnswer,followup,writeNativeFixture} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';

const cleanup:string[]=[];
afterEach(()=>{for(const path of cleanup.splice(0))rmSync(path,{recursive:true,force:true});});
function fixture(host:typeof registeredHarnesses[number]){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP||tmpdir(),'workspace-attach-')));
  cleanup.push(root);
  const project=join(root,'source'),target=join(root,'receiver'),receipt=join(root,'receipt');
  const skill=join(project,'.pi/skills/review');
  mkdirSync(skill,{recursive:true});mkdirSync(target);
  writeFileSync(join(skill,'SKILL.md'),'---\nname: review\ndescription: Review the paper.\n---\nUse template.md\n');
  writeFileSync(join(skill,'template.md'),'Draft');
  writeFileSync(join(project,'AGENTS.md'),'Cite primary sources.');
  mkdirSync(join(project,'.agents/rules'),{recursive:true});
  writeFileSync(join(project,'.agents/rules/style.md'),'---\ntrigger: manual\n---\nUse active voice.');
  writeFileSync(join(project,'private-draft.tex'),'Leave in source.');
  const input=host==='t3code'?t3Input(root,project,[followup,finalAnswer]):{session:writeNativeFixture(host,root,project)};
  const store=new Store(join(root,'store'));
  const {image}=save(store,{harness:host,workspace:project,...input,workspaceMode:host==='t3code'||host==='pi-roam'?'all':undefined,statCache:false});
  return {root,target,receipt,store,image};
}

for(const source of registeredHarnesses)test(source+' workspace handoff installs project resources and a bounded authored excerpt',()=>{
  const f=fixture(source);
  const result=attachAntigravityWorkspace(f.store,f.image,f.target,f.receipt);
  expect(result.mode).toBe('workspace-attach');
  expect(result).not.toHaveProperty('sessionId');
  expect(readFileSync(join(f.target,'.agents/skills/review/template.md'),'utf8')).toBe('Draft');
  const rules=join(f.target,'.agents/rules');
  expect(readFileSync(join(rules,'style.md'),'utf8')).toStartWith('---\ntrigger: manual');
  expect(readFileSync(join(rules,'capsule-'+f.image.slice(0,12)+'-agents.md'),'utf8')).toContain('Cite primary sources.');
  const excerpt=readFileSync(join(rules,result.contextRule+'.md'),'utf8');
  expect(excerpt).toStartWith('---\ntrigger: always_on');
  expect(excerpt).toContain(followup);expect(excerpt).toContain(finalAnswer);
  for(const hidden of ['<environment_context>','<system-reminder>','console ready','chunk_id'])
    expect(excerpt).not.toContain(hidden);
  expect(existsSync(join(f.target,'private-draft.tex'))).toBe(false);
  expect(JSON.parse(readFileSync(join(f.receipt,'recovery.json'),'utf8'))).toEqual(result);
});

test('Antigravity file conflicts and symlink directories leave both sides intact; explicit backup preserves replaced content',()=>{
  const f=fixture('pi'),outside=join(f.root,'external'),rules=join(f.target,'.agents/rules');
  mkdirSync(outside);symlinkSync(outside,join(f.target,'.agents'));
  const attach=()=>attachAntigravityWorkspace(f.store,f.image,f.target,f.receipt);
  expect(attach).toThrow('conflict');expect(readdirSync(outside)).toEqual([]);
  expect(existsSync(f.receipt)).toBe(false);
  rmSync(join(f.target,'.agents'));mkdirSync(rules,{recursive:true});
  writeFileSync(join(rules,'style.md'),'Existing project rules.');
  expect(attach).toThrow('conflict');
  expect(readdirSync(rules)).toEqual(['style.md']);
  const result=attachAntigravityWorkspace(f.store,f.image,f.target,f.receipt,'backup');
  expect(result.attachReceipt.backedUp).toEqual(['.agents/rules/style.md']);
  expect(readFileSync(join(f.receipt,'backups/.agents/rules/style.md'),'utf8')).toBe('Existing project rules.');
});

test('cap load file --to antigravity --attach creates no synthetic Desktop session or account files',async()=>{
  const f=fixture('pi'),bundle=join(f.root,'review.capsule'),userHome=join(f.root,'home');
  mkdirSync(userHome);await createBundle(f.store,f.image,bundle);
  const output=Bun.spawnSync([process.execPath,join(import.meta.dir,'../src/cli.ts'),'load',bundle,'--attach',f.target,'--to','antigravity','--into',f.receipt,'--store',join(f.root,'incoming'),'--json'],{
    env:{...process.env,HOME:userHome,CAPSULE_ANTIGRAVITY_HOME:join(userHome,'profile')}
  });
  expect(output.stderr.toString()).toBe('');
  expect(output.exitCode).toBe(0);expect(JSON.parse(output.stdout.toString()).mode).toBe('workspace-attach');
  expect(existsSync(join(userHome,'profile'))).toBe(false);
});
