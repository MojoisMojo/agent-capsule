import {DatabaseSync} from '../src/sqlite.ts';
import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {appendFileSync,cpSync,existsSync,mkdtempSync,readFileSync,realpathSync,renameSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const project=resolve(import.meta.dir,'..');
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const read=(path:string)=>readFileSync(path,'utf8');

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap-refresh-')));
  roots.push(root);
  const pkg=join(root,"Capsule's checkout"),home=join(root,'home'),state=join(root,'capsule');
  const codex=join(root,'custom codex'),claude=join(root,'custom claude');
  const env={HOME:home,CODEX_HOME:codex,CLAUDE_CONFIG_DIR:claude,CAPSULE_HOME:state,PATH:process.env.PATH,TMPDIR:root};
  const copy=(name:string)=>cpSync(join(project,name),join(pkg,name),{recursive:true});
  for(const name of ['lib','skills','package.json','scripts/refresh-skills.cjs'])copy(name);
  symlinkSync(join(project,'node_modules'),join(pkg,'node_modules'),'dir');
  const manifest=JSON.parse(read(join(pkg,'package.json')));
  const run=(bin:string,args:string[],extra={},cwd=pkg)=>{
    const child=spawnSync(bin,args,{cwd,env:{...env,...extra},encoding:'utf8'});
    expect(child.status,child.stderr).toBe(0);
    return child;
  };
  const setup=(...flags:string[])=>JSON.parse(run(process.execPath,['lib/cli.js','setup',...flags,'--json']).stdout);
  const upgrade=(extra={},cwd=pkg)=>run('sh',['-c',manifest.scripts.postinstall],{npm_config_global:'true',...extra},cwd);
  const update=(marker:string)=>{
    for(const id of ['codex','claude','antigravity'])for(const name of ['SKILL.md','recall/README.md'])appendFileSync(join(pkg,'skills',id,name),'\n'+marker+'\n');
  };
  return {pkg,state,home,codex,claude,copy,run,setup,upgrade,update};
}

test('global upgrades refresh owned skills and aliases only for the linked installation',()=>{
  const f=fixture();
  f.upgrade();
  for(const dir of [f.state,f.home,f.codex,f.claude])expect(existsSync(dir)).toBe(false);
  const {installed,command}=f.setup('--skills','--antigravity');
  const files=installed.filter((path:string)=>path!==command);
  expect(files).toHaveLength(9);
  const launcher=read(command);
  f.update('First revision');
  f.upgrade({npm_config_global:'false'});
  f.upgrade({CAPSULE_AUTO_REFRESH_SKILLS:'0'});
  for(const path of files)expect(read(path)).not.toContain('First revision');
  f.upgrade();
  for(const path of files)expect(read(path)).toContain('First revision');
  // A different checkout has the original templates and shares the same HOME.
  f.upgrade({},project);
  for(const path of files)expect(read(path)).toContain('First revision');
  f.update('Second revision');
  f.upgrade();
  for(const path of files)expect(read(path)).toContain('Second revision');
  const stats=files.map((path:string)=>statSync(path).ino);
  f.upgrade();
  expect(files.map((path:string)=>statSync(path).ino)).toEqual(stats);
  expect(read(command)).toBe(launcher);
  expect(f.setup('--skills','--antigravity').installed).toEqual([]);
  for(const dir of ['.pi','.dsh'])expect(existsSync(join(f.home,dir))).toBe(false);
});

test('global upgrades refresh both T3 providers and Roam skills without reinstalling the plugin',()=>{
  const f=fixture();
  f.copy('integrations/pi-roam');
  f.setup('--t3code','--pi-roam');
  const paths=[join(f.codex,'skills/cap-t3code/SKILL.md'),join(f.claude,'skills/cap-t3code/SKILL.md'),
    join(f.home,'.config/pi/skills/cap/SKILL.md')];
  const plugin=join(f.home,'.config/pi/server/default/plugins/agentcapsule.capsule/plugin.ts');
  const original=read(plugin);
  for(const id of ['t3code','pi-roam'])appendFileSync(join(f.pkg,'skills',id,'SKILL.md'),'\nNew revision\n');
  f.upgrade();
  for(const path of paths)expect(read(path)).toContain('New revision');
  expect(read(plugin)).toBe(original);
});

test('a refresh skips edited, missing and redirected files while updating intact siblings',()=>{
  const f=fixture();
  f.setup('--skills','--antigravity');
  const edited=join(f.claude,'commands','cap.md'),missing=join(f.claude,'skills','capsule');
  writeFileSync(edited,'Local command');
  rmSync(missing,{recursive:true});
  const directory=join(f.codex,'skills','cap'),file=join(f.codex,'skills','capsule','SKILL.md');
  for(const path of [directory,file]){
    renameSync(path,path+'.original');
    symlinkSync(path+'.original',path);
  }
  f.update('Revised instructions');
  f.upgrade();
  expect(read(edited)).toBe('Local command');
  expect(existsSync(missing)).toBe(false);
  for(const path of [join(directory,'SKILL.md'),file])expect(read(path)).not.toContain('Revised instructions');
  expect(read(join(f.home,'.gemini','config','skills','cap','SKILL.md'))).toContain('Revised instructions');
  expect(f.upgrade().stderr).toBe('');
});

test('rebuilding a linked checkout refreshes skills even without a version bump',()=>{
  const f=fixture();
  f.setup('--skills');
  for(const name of ['src','integrations','runtime-pins.json','scripts/build-cli.ts','scripts/bin.cjs'])f.copy(name);
  f.update('Local revision');
  f.run(process.execPath,['scripts/build-cli.ts']);
  expect(read(join(f.codex,'skills','cap','SKILL.md'))).toContain('Local revision');
  expect(read(join(f.claude,'commands','cap.md'))).toContain('Local revision');
  expect(existsSync(join(f.home,'.gemini'))).toBe(false);
});

test('a modified launcher or unusable receipt never breaks installation or rewrites skills',()=>{
  const f=fixture();
  const {command}=f.setup('--skills');
  const original=read(command),skill=join(f.codex,'skills','cap','SKILL.md');
  f.update('Pending revision');
  writeFileSync(command,'# Local edit\n'+original);
  f.upgrade();
  expect(read(skill)).not.toContain('Pending revision');
  writeFileSync(command,original);
  writeFileSync(join(f.state,'skill-install.sqlite'),'unavailable');
  expect(f.upgrade().stderr).toContain('cap doctor');
  expect(read(skill)).not.toContain('Pending revision');
});

test('an upgrade adds a new recall guide to an owned skill without recreating a deleted guide',()=>{
  const f=fixture();
  f.setup('--skills');
  const guide=join(f.codex,'skills','cap','recall','README.md');
  const removed=join(f.claude,'skills','capsule','recall','README.md');
  const db=new DatabaseSync(join(f.state,'skill-install.sqlite'));
  try{db.prepare('DELETE FROM files WHERE path=?').run(guide);}finally{db.close();}
  rmSync(join(f.codex,'skills','cap','recall'),{recursive:true});
  rmSync(removed);
  f.upgrade();
  expect(read(guide)).toContain(' recall --list-hosts --json');
  expect(read(guide)).toContain(' history --status --json');
  expect(read(guide)).toContain(' recall --pick-hosts ');
  expect(existsSync(removed)).toBeFalse();
});
