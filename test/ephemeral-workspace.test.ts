import {afterEach,expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {closeSync,existsSync,ftruncateSync,mkdirSync,mkdtempSync,openSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Store} from '../src/store.ts';
import {planWorkspace} from '../src/plan.ts';
import {restoreTree} from '../src/tree.ts';
import {load} from '../src/image.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(),'capsule-ephemeral-'));
  roots.push(root);
  execFileSync(process.execPath,[resolve(import.meta.dir,'../examples/quickstart/setup.ts'),root]);
  const workspace=join(root,'project'),store=new Store(join(root,'store'));
  const pack=(...flags:string[])=>spawnSync(process.execPath,[resolve(import.meta.dir,'../src/cli.ts'),'save','-w','all','--json',
    '--harness','codex','--session',join(root,'rollout.jsonl'),'--dir',workspace,'--store',store.root,'--ref','work',...flags],
    {cwd:workspace,encoding:'utf8'});
  const success=(...flags:string[])=>{
    const r=pack(...flags);expect(r.status,r.stderr).toBe(0);return JSON.parse(r.stdout);
  };
  return {root,workspace,store,pack,success};
}

test('RC-001 save prunes nested virtualenv without Git and records residual external symlinks without following them',()=>{
  const {root,workspace,store,pack,success}=fixture();
  const env=join(workspace,'fc-deltabox-probe','.venv'),bin=join(env,'bin');
  mkdirSync(bin,{recursive:true});
  symlinkSync('/usr/bin/true',join(bin,'python'));
  const cache=openSync(join(env,'model-cache'),'w');
  try{ftruncateSync(cache,256*1024**2);}finally{closeSync(cache);}
  for(let n=0;n<2000;n++)writeFileSync(join(env,'module-'+n),'');
  symlinkSync('/usr/bin/true',join(workspace,'external'));
  symlinkSync('external',join(workspace,'chain'));
  symlinkSync('AGENTS.md',join(workspace,'instructions'));
  const result=success('-o',join(root,'project.capsule')),image=store.image(result.image);
  expect(result.report.skippedExternalSymlinks).toEqual(['chain','external']);
  expect(success().report.skippedExternalSymlinks).toEqual(['chain','external']);
  const manifest=store.json<any>(image.policy!);
  expect(manifest.skippedExternalSymlinks).toEqual(['chain','external']);
  expect(manifest.entries.find((e:any)=>e.path==='fc-deltabox-probe/.venv')).toMatchObject({action:'omit',reason:'ephemeral-directory',allocationIncomplete:true,files:0});
  const next=load(store,result.image,join(root,'restored')).workspace;
  expect(existsSync(join(next,'external'))).toBe(false);
  expect(existsSync(join(next,'fc-deltabox-probe','.venv'))).toBe(false);
  expect(readFileSync(join(next,'instructions'),'utf8')).toContain('evidence');
  const refusal=pack('--strict-symlinks');
  expect(refusal.status).toBe(1);expect(refusal.stderr).toContain('External symbolic link');
  const plan=planWorkspace({workspace,includeEphemeral:true});
  expect(plan.workspace.skippedExternalSymlinks).toContain('fc-deltabox-probe/.venv/bin/python');
  expect(plan.workspace.largeFiles.map(f=>f.path)).toContain('fc-deltabox-probe/.venv/model-cache');
},20000);

test('external links used as project configuration filenames never load outside policy or service data',()=>{
  const {root,workspace,success}=fixture();
  const outside=join(root,'outside');
  writeFileSync(outside,'invalid configuration from outside');
  const declarations=['.capsule-policy.json','.capsule-services.json','.capsuleignore'];
  for(const name of declarations)symlinkSync(outside,join(workspace,name));
  expect(success().report.skippedExternalSymlinks).toEqual(declarations);
});

test('tracked cache descendants survive repeated saves; includes and explicit policy are scoped',()=>{
  const {root,workspace,store,success}=fixture();
  const git=(...args:string[])=>execFileSync('git',['-C',workspace,...args]);
  git('init','-q','--template=');
  for(const name of ['build','.venv']){
    mkdirSync(join(workspace,'src',name),{recursive:true});
    writeFileSync(join(workspace,'src',name,'tracked'),'first');
    writeFileSync(join(workspace,'src',name,'untracked'),'cache');
    git('add','src/'+name+'/tracked');
  }
  const first=success().image;
  expect(success().image).toBe(first);
  writeFileSync(join(workspace,'src','build','tracked'),'other');
  writeFileSync(join(workspace,'src','.venv','tracked'),'later');
  const second=success().image;expect(second).not.toBe(first);
  const restore=(image:string,dest:string)=>{const dir=join(root,dest);restoreTree(store,store.image(image).workspace,dir);return dir;};
  const dest=restore(second,'default');
  for(const [name,text] of [['build','other'],['.venv','later']]){
    expect(readFileSync(join(dest,'src',name,'tracked'),'utf8')).toBe(text);
    expect(existsSync(join(dest,'src',name,'untracked'))).toBe(false);
  }
  const all=restore(success('--include-ephemeral').image,'all');
  expect(existsSync(join(all,'src','.venv','untracked'))).toBe(true);
  writeFileSync(join(workspace,'.capsule-policy.json'),JSON.stringify({version:1,rules:[{pattern:'src/build/untracked',action:'keep'}]}));
  const chosen=restore(success().image,'selective');
  expect(existsSync(join(chosen,'src','build','untracked'))).toBe(true);
  expect(existsSync(join(chosen,'src','.venv','untracked'))).toBe(false);
},15000);
