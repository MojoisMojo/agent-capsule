import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';

test('local dev install replaces published Capsule, preserves other entries and honors a live profile lock',()=>{
  const scratch=process.env.AGENT_GO_TEST_TMP;
  if(!scratch)throw new Error('Run the developer install test under srt');
  const root=realpathSync(resolve(import.meta.dir,'..'));
  const home=mkdtempSync(join(scratch,'dev-install-')),prefix=join(home,'npm');
  const dsh=join(home,'.dsh'),pi=join(home,'.pi','agent'),profile=join(dsh,'profiles/desktop');
  const manifest=join(profile,'package.json'),settings=join(pi,'settings.json');
  const global=join(prefix,'lib/node_modules/agent-capsule'),slot=join(profile,'node_modules/agent-capsule');
  const write=(path:string,body:string)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,body);};
  const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
  const env={...process.env,HOME:home,npm_config_prefix:prefix,npm_config_cache:join(home,'cache'),
    DSH_HOME:dsh,PI_CODING_AGENT_DIR:pi,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.capsule')};
  const invoke=()=>spawnSync(process.execPath,[join(root,'scripts/install-local-dev.ts')],{env,cwd:root,encoding:'utf8'});
  for(const dir of [global,slot]){
    write(join(dir,'package.json'),JSON.stringify({name:'agent-capsule',version:'1.0.0',bin:{cap:'lib/cli.js',capsule:'lib/cli.js'},dsh:{bundle:{patch:'cordis.yml'}}}));
    for(const file of ['cordis.yml','lib/cli.js','lib/dsh.js'])write(join(dir,file),'old package');
  }
  mkdirSync(join(prefix,'bin'),{recursive:true});
  for(const name of ['cap','capsule'])symlinkSync(join(global,'lib/cli.js'),join(prefix,'bin',name));
  write(manifest,JSON.stringify({dependencies:{'agent-capsule':'1.0.0',other:'1.0.0'},dsh:{profile:{bundles:['other','agent-capsule']}}}));
  write(settings,JSON.stringify({packages:['./other',{source:'npm:agent-capsule@1.0.0',skills:[]}]}));
  mkdirSync(join(home,'.gemini','antigravity'),{recursive:true});
  const lock=join(profile,'lock');
  const started=performance.now(),installed=invoke();
  expect(installed.status,installed.stderr).toBe(0);
  console.info('Idle local dev deploy from existing npm DSH profile (ms)',Math.round(performance.now()-started));
  expect(installed.stdout).toContain('checkout ');
  expect(installed.stdout).toContain('SHA-256');
  expect(realpathSync(join(slot,'lib/dsh.js'))).toBe(join(root,'lib/dsh.js'));
  expect(realpathSync(join(prefix,'bin/cap'))).toBe(join(root,'lib/cli.js'));
  expect(read(manifest)).toMatchObject({dependencies:{other:'1.0.0','agent-capsule':'link:'+root},dsh:{profile:{bundles:['other','agent-capsule']}}});
  expect(read(settings).packages).toEqual(['./other',{source:root,skills:[]}]);
  for(const rel of ['.capsule/bin/cap','.codex/skills/cap/SKILL.md','.claude/commands/cap.md','.gemini/config/skills/cap/SKILL.md'])expect(existsSync(join(home,rel))).toBe(true);
  write(lock,String(process.pid));
  const again=invoke();expect(again.status,again.stderr).toBe(0);expect(again.stdout).toContain('Cmd+Q');
  const current=read(manifest);
  current.dependencies['agent-capsule']='1.0.0';
  write(manifest,JSON.stringify(current));
  const blocked=invoke();
  expect(blocked.status,blocked.stderr).toBe(2);
  expect(read(manifest).dependencies['agent-capsule']).toBe('1.0.0');
  expect(readFileSync(lock,'utf8')).toBe(String(process.pid));
},20000);
