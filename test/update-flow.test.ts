import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {remotePrefix} from '../src/ssh-login.ts';
import {version} from '../package.json';

const repo=resolve(import.meta.dir,'..');
const scratch:string[]=[];
afterEach(()=>{for(const root of scratch.splice(0))rmSync(root,{recursive:true,force:true});});

// Run the shipped entry in a synthetic installation. The preload is inherited
// by its native chat worker. The mock npm replaces the CLI with a setup stub.
function fixture(scope='global'){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap-update-flow-'));
  scratch.push(root);
  const owner=join(root,scope),modules=join(owner,'node_modules'),pkg=join(modules,'agent-capsule');
  const lib=join(pkg,'lib'),cli=join(lib,'cli.js'),home=join(root,'user'),state=join(home,'.capsule');
  const requests=join(root,'registry.log'),installs=join(root,'npm.log'),setupLog=join(root,'setup.log');
  const preload=join(root,'registry.mjs');
  mkdirSync(lib,{recursive:true});mkdirSync(home,{recursive:true});
  copyFileSync(join(repo,'lib','cli.js'),cli);
  copyFileSync(join(repo,'package.json'),join(pkg,'package.json'));
  symlinkSync(join(repo,'node_modules'),join(pkg,'node_modules'),'dir');
  symlinkSync(join(repo,'skills'),join(pkg,'skills'),'dir');
  writeFileSync(preload,`
import os from 'node:os';
import cp from 'node:child_process';
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
const env=process.env;
os.networkInterfaces=()=>({fixture:[{internal:false}]});
const exec=cp.execFileSync;
cp.execFileSync=(file,args,options)=>{
  if(file!=='npm')return exec(file,args,options);
  if(env.NO_GLOBAL_NPM)throw Error('Unexpected system npm');
  if(args.join(' ')==='root -g')return env.MODULES;
  appendFileSync(env.INSTALLS,JSON.stringify(args)+'\\n');
  if(env.FAIL_INSTALL)throw Error('fixture npm failure');
  if(env.DRY_INSTALL)return;
  const manifest=new URL('../package.json',env.CLI_URL);
  const installed=JSON.parse(readFileSync(manifest,'utf8'));
  installed.version=env.RELEASE;
  writeFileSync(manifest,JSON.stringify(installed));
  if(env.KEEP_CLI)return;
  writeFileSync(env.CLI,${JSON.stringify("import {writeFileSync} from 'node:fs'; writeFileSync(process.env.SETUP_LOG,JSON.stringify(process.argv.slice(2)));")});
};
syncBuiltinESMExports();
if(env.FAKE_TTY)for(const stream of [process.stdin,process.stdout,process.stderr])
  Object.defineProperty(stream,'isTTY',{value:true});
globalThis.fetch=async url=>{
  appendFileSync(env.REQUESTS,String(url)+'\\n');
  return Response.json({name:'agent-capsule',version:env.RELEASE});
};
`);
  const node=process.env.CAPSULE_NODE24??Bun.which('node')!;
  function run(args:string[],extra:Record<string,string>={},answer='',entry=cli){
    return spawnSync(node,['--import',pathToFileURL(preload).href,entry,...args],{
      cwd:root,input:answer,encoding:'utf8',timeout:5000,
      env:{HOME:home,PATH:join(root,'empty-bin'),CAPSULE_HOME:state,RELEASE:'999.0.0',
        REQUESTS:requests,INSTALLS:installs,SETUP_LOG:setupLog,CLI:cli,CLI_URL:pathToFileURL(cli).href,MODULES:modules,...extra},
    });
  }
  return {owner,pkg,lib,home,state,requests,installs,setupLog,run};
}

test('cap update reads the selected registry channel without installing, prompting or caching',()=>{
  const f=fixture();
  for(const args of [['--latest','--json','-y'],['--next','--check','--json','--yes']]){
    const result=f.run(['update',...args],{FAKE_TTY:'1',CI:'1'});
    expect(result.status,result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({currentVersion:version,targetVersion:'999.0.0',
      channel:args[0].slice(2),source:'cli',updateAvailable:true});
  }
  const check=f.run(['update','--check','-y'],{FAKE_TTY:'1'});
  expect(check.status,check.stderr).toBe(0);
  expect(check.stdout).toContain('agent-capsule@999.0.0');
  const channel=version.includes('-')?'next':'latest';
  expect(readFileSync(f.requests,'utf8').trim().split('\n').map(url=>url.split('/').pop())).toEqual(['latest','next',channel]);
  expect(f.run(['update','--latest','--next']).status).not.toBe(0);
  expect(f.run(['update','extra']).status).not.toBe(0);
  expect(existsSync(f.installs)).toBe(false);
  expect(readdirSync(f.home)).toEqual(['.capsule']);
  expect(readdirSync(f.state)).toEqual(['logs']);
});

test('up to date, unreachable and offline have distinct results and never install',()=>{
  const f=fixture();
  const current=f.run(['update','-y','--json'],{RELEASE:version});
  expect(JSON.parse(current.stdout).updateAvailable).toBe(false);
  const invalid=f.run(['update','--json'],{RELEASE:'invalid'});
  expect(invalid.status).toBe(1);
  expect(JSON.parse(invalid.stdout).updateAvailable).toBeNull();
  const before=readFileSync(f.requests,'utf8');
  const offline=f.run(['update','-y'],{CAPSULE_OFFLINE:'1'});
  expect(offline.stdout).toContain('offline');
  expect(readFileSync(f.requests,'utf8')).toBe(before);
  expect(existsSync(f.installs)).toBe(false);
});

test('global CLI prints a pinned command when piped or declined, and runs the newly installed setup on consent',()=>{
  for(const yes of [false,true]){
    const f=fixture();
    const piped=f.run(['update']);
    expect(piped.status,piped.stderr).toBe(0);
    expect(piped.stdout).toContain('cap update --'+(version.includes('-')?'next':'latest')+' --yes');
    expect(piped.stdout).not.toContain('cap setup');
    const declined=f.run(['update'],{FAKE_TTY:'1'},'n\n');
    expect(declined.stderr).toContain('[y/N]');
    expect(existsSync(f.installs)).toBe(false);
    const accepted=yes?f.run(['update','--yes']):f.run(['update'],{FAKE_TTY:'1'},'yes\n');
    expect(accepted.status,accepted.stderr).toBe(0);
    expect(JSON.parse(readFileSync(f.installs,'utf8'))).toEqual(['install','-g','agent-capsule@999.0.0','--no-fund','--no-audit']);
    expect(JSON.parse(readFileSync(f.setupLog,'utf8'))).toEqual(yes?['setup','--json']:['setup']);
  }
});

test('a custom npm prefix is reused only when its launcher belongs to this installation',()=>{
  const f=fixture(join('custom prefix','lib'));
  const prefix=dirname(f.owner),bin=join(prefix,'bin');
  mkdirSync(bin);
  symlinkSync(join(f.pkg,'package.json'),join(bin,'cap'));
  const otherNpm={MODULES:join(f.home,'other-modules')};
  expect(f.run(['update','-y'],otherNpm).status).toBe(1);
  expect(existsSync(f.installs)).toBe(false);
  rmSync(join(bin,'cap'));
  symlinkSync(join(f.lib,'cli.js'),join(bin,'cap'));
  const run=f.run(['update','-y'],otherNpm);
  expect(run.status,run.stderr).toBe(0);
  const args=JSON.parse(readFileSync(f.installs,'utf8'));
  expect(args.slice(args.indexOf('--prefix'),args.indexOf('--prefix')+2)).toEqual(['--prefix',prefix]);
  expect(JSON.parse(readFileSync(f.setupLog,'utf8'))).toEqual(['setup','--json']);
});

test('SSH updates use the owned private npm and prefix even with no system Node or npm on PATH',()=>{
  const f=fixture(join('user',remotePrefix,'lib'));
  const prefix=dirname(f.owner),tools=join(prefix,'runtime','bin');
  mkdirSync(tools,{recursive:true});
  mkdirSync(join(prefix,'bin'));
  symlinkSync(join(f.lib,'cli.js'),join(prefix,'bin','cap'));
  symlinkSync(process.env.CAPSULE_NODE24??Bun.which('node')!,join(tools,'node'));
  writeFileSync(join(tools,'npm'),'#!'+Bun.which('sh')+`
exec node -e '
  const fs=require("node:fs"),env=process.env;
  fs.writeFileSync(env.INSTALLS,JSON.stringify(process.argv.slice(1)));
  const manifest=new URL("../package.json",env.CLI_URL);
  const installed=JSON.parse(fs.readFileSync(manifest,"utf8"));
  installed.version=env.RELEASE;
  fs.writeFileSync(manifest,JSON.stringify(installed));
' -- "$@"
`,{mode:0o700});
  const updated=f.run(['update','--yes'],{NO_GLOBAL_NPM:'1'});
  expect(updated.status,updated.stderr).toBe(0);
  expect(JSON.parse(readFileSync(f.installs,'utf8'))).toEqual([
    'install','-g','agent-capsule@999.0.0','--no-fund','--no-audit','--prefix',prefix,
  ]);
  expect(JSON.parse(updated.stdout.trim().split('\n').at(-1)!)).toHaveProperty('installed');
});

test('SSH updates keep the system npm when the private Node failed selection',()=>{
  const f=fixture(join('user',remotePrefix,'lib'));
  const prefix=dirname(f.owner),tools=join(prefix,'runtime','bin');
  mkdirSync(join(prefix,'bin'));
  symlinkSync(join(f.lib,'cli.js'),join(prefix,'bin','cap'));
  mkdirSync(tools,{recursive:true});
  for(const bin of ['node','npm'])writeFileSync(join(tools,bin),'#!'+Bun.which('sh')+'\nexit 8\n',{mode:0o700});
  const updated=f.run(['update','-y'],{MODULES:join(f.home,'other-modules')});
  expect(updated.status,updated.stderr).toBe(0);
  expect(JSON.parse(readFileSync(f.installs,'utf8')).slice(-2)).toEqual(['--prefix',prefix]);
});

test('a separate global npm install ignores the SSH runtime in the same home',()=>{
  const f=fixture(),tools=join(f.home,remotePrefix,'runtime','bin');
  mkdirSync(tools,{recursive:true});
  for(const bin of ['node','npm'])writeFileSync(join(tools,bin),'#!'+Bun.which('sh')+'\nexit 8\n',{mode:0o700});
  const updated=f.run(['update','-y']);
  expect(updated.status,updated.stderr).toBe(0);
  expect(JSON.parse(readFileSync(f.installs,'utf8'))).not.toContain('--prefix');
});

test('confirmation covers the exact release and setup runs only after npm installs it',()=>{
  const f=fixture();
  const checked=JSON.parse(f.run(['update','--json']).stdout);
  const args=['update','--yes','--expected',checked.targetVersion];
  const changed=f.run(args,{RELEASE:'999.0.1'});
  expect(changed.status).toBe(1);
  expect(changed.stderr).toContain('999.0.1');
  expect(existsSync(f.installs)).toBe(false);
  const dry=f.run(args,{DRY_INSTALL:'1'});
  expect(dry.status).toBe(1);
  expect(dry.stderr).toContain('did not install');
  expect(existsSync(f.setupLog)).toBe(false);
  const installed=f.run(args);
  expect(installed.status,installed.stderr).toBe(0);
  expect(JSON.parse(readFileSync(f.setupLog,'utf8'))).toEqual(['setup','--json']);
});

test('updating in place reminds an already linked Pi to reload',()=>{
  const f=fixture(),pi=join(f.home,'.pi','agent');
  copyFileSync(join(repo,'lib','pi.js'),join(f.lib,'pi.js'));
  mkdirSync(join(pi,'sessions'),{recursive:true});
  expect(f.run(['setup','--pi','--json']).status).toBe(0);
  const updated=f.run(['update','--yes'],{KEEP_CLI:'1'});
  expect(updated.status,updated.stderr).toBe(0);
  const receipt=JSON.parse(updated.stdout.trim().split('\n').at(-1)!);
  expect(receipt.pi).toMatchObject({status:'already-installed',restartRequired:true});
  expect(receipt.pi.reason).toContain('/reload');
  const again=f.run(['setup','--pi','--json']);
  expect(JSON.parse(again.stdout).pi).toEqual({status:'already-installed',restartRequired:false});
});

test('Pi setup records an in-place version change once and leaves disabled extensions alone',()=>{
  const f=fixture(),pi=join(f.home,'.pi','agent'),receipt=join(pi,'.capsule-extension.json');
  copyFileSync(join(repo,'lib','pi.js'),join(f.lib,'pi.js'));
  const setup=()=>f.run(['setup','--pi']);
  expect(setup().status).toBe(0);
  const record=JSON.parse(readFileSync(receipt,'utf8'));
  expect(record.version).toBe(version);
  for(const previous of [undefined,'0.0.1']){
    writeFileSync(receipt,JSON.stringify({...record,version:previous}));
    expect(setup().stdout).toContain('/reload');
    expect(setup().stdout).not.toContain('/reload');
  }
  writeFileSync(join(pi,'settings.json'),JSON.stringify({packages:[{source:f.pkg,extensions:[]}]}));
  writeFileSync(receipt,JSON.stringify({...record,version:'0.0.1'}));
  const disabled=setup();
  expect(disabled.stdout).toContain('disabled');
  expect(disabled.stdout).not.toContain('/reload');
  expect(JSON.parse(readFileSync(receipt,'utf8')).version).toBe('0.0.1');
});

test('automatic setup respects a disabled Web plugin and a locked Desktop profile',()=>{
  const f=fixture();
  const dsh=join(f.home,'.dsh'),desktop=join(dsh,'profiles','desktop'),web=join(dsh,'profiles','web');
  for(const dir of [desktop,web])mkdirSync(dir,{recursive:true});
  const disabled=JSON.stringify({dependencies:{'agent-capsule':version},dsh:{profile:{bundles:[]}}});
  writeFileSync(join(web,'package.json'),disabled);
  writeFileSync(join(desktop,'package.json'),'{}');
  writeFileSync(join(desktop,'lock'),'fixture-lock');
  const updated=f.run(['update','--yes'],{KEEP_CLI:'1',DSH_HOME:dsh});
  expect(updated.status,updated.stderr).toBe(0);
  const receipt=JSON.parse(updated.stdout.trim().split('\n').at(-1)!);
  expect(receipt.dshDesktop.status).toBe('locked');
  expect(receipt.dshWeb.reason).toContain('disabled');
  expect(readFileSync(join(desktop,'lock'),'utf8')).toBe('fixture-lock');
  expect(readFileSync(join(web,'package.json'),'utf8')).toBe(disabled);
});

test('setup offers a CLI update for current skills alongside a disabled DSH profile',()=>{
  const f=fixture();
  const web=join(f.home,'.dsh','profiles','web'),manifest=join(web,'package.json');
  const disabled=JSON.stringify({dependencies:{'agent-capsule':version},dsh:{profile:{bundles:[]}}});
  mkdirSync(web,{recursive:true});
  writeFileSync(manifest,disabled);
  const setup=()=>f.run(['setup'],{FAKE_TTY:'1'},'n\n');
  expect(setup().stdout).toContain('disabled');
  expect(existsSync(f.requests)).toBe(false);

  mkdirSync(join(f.home,'.codex','sessions'),{recursive:true});
  mkdirSync(join(f.home,'.claude','projects'),{recursive:true});
  expect(f.run(['setup','--json']).status).toBe(0);
  const current=setup();
  expect(current.status,current.stderr).toBe(0);
  expect(current.stdout).toContain('already-installed');
  expect(current.stdout).toContain('disabled');
  expect(current.stdout).not.toContain('after resolving');
  expect(current.stdout).toContain('999.0.0');
  expect(current.stderr).toContain('[y/N]');
  expect(readFileSync(manifest,'utf8')).toBe(disabled);

  // A profile that needs setup but cannot find its manager still needs attention.
  writeFileSync(manifest,'{}');
  const incomplete=setup();
  expect(incomplete.stdout).toContain('Install the npm dsh CLI');
  expect(incomplete.stdout).not.toContain('999.0.0');
  expect(incomplete.stderr).not.toContain('[y/N]');
});

test('a disabled Pi extension coexists with current skills but an unreadable filter still needs attention',()=>{
  const f=fixture(),pi=join(f.home,'.pi','agent'),settings=join(pi,'settings.json');
  mkdirSync(pi,{recursive:true});
  mkdirSync(join(f.home,'.codex','sessions'),{recursive:true});
  const item={source:'npm:agent-capsule',extensions:[]};
  const disabled=JSON.stringify({packages:[item]});
  writeFileSync(settings,disabled);
  expect(f.run(['setup','--json']).status).toBe(0);
  const current=f.run(['setup'],{FAKE_TTY:'1'},'n\n');
  expect(current.status,current.stderr).toBe(0);
  expect(current.stdout).toContain('disabled in Pi settings');
  expect(current.stdout).toContain('999.0.0');
  expect(current.stdout).not.toContain('after resolving');
  expect(readFileSync(settings,'utf8')).toBe(disabled);
  writeFileSync(settings,JSON.stringify({packages:[{...item,extensions:[false]}]}));
  const invalid=f.run(['setup'],{FAKE_TTY:'1'},'n\n');
  expect(invalid.stdout).toContain('Cannot verify');
  expect(invalid.stdout).not.toContain('999.0.0');
});

test('npm failure or a different global prefix stops before setup',()=>{
  const f=fixture();
  expect(f.run(['update','-y'],{MODULES:f.home}).status).not.toBe(0);
  expect(existsSync(f.installs)).toBe(false);
  expect(f.run(['update','-y'],{FAIL_INSTALL:'1'}).status).not.toBe(0);
  expect(existsSync(f.setupLog)).toBe(false);
});

test('setup offers an update only after selected integrations are current and reuses the confirmed version',()=>{
  const f=fixture();
  const setup=['setup','--skills'];
  expect(f.run(setup).stdout).toContain('installed');
  expect(f.run([...setup,'--json']).status).toBe(0);
  expect(f.run(setup,{CI:'1'}).stdout).not.toContain('upgrade the CLI');
  expect(f.run(setup,{CAPSULE_OFFLINE:'1'}).stdout).not.toContain('upgrade the CLI');
  expect(existsSync(f.requests)).toBe(false);
  const piped=f.run(setup);
  expect(piped.status,piped.stderr).toBe(0);
  expect(existsSync(f.requests)).toBe(false);
  expect(piped.stdout).not.toContain('agent-capsule@999.0.0');
  const prompted=f.run(setup,{FAKE_TTY:'1'},'\n');
  expect(prompted.stdout).toContain('It does not upgrade the CLI');
  expect(prompted.stdout).toContain('999.0.0 available');
  expect(prompted.stderr).toContain('[y/N]');
  expect(existsSync(f.installs)).toBe(false);
  const accepted=f.run(setup,{FAKE_TTY:'1'},'y\n');
  expect(accepted.status,accepted.stderr).toBe(0);
  expect(readFileSync(f.requests,'utf8').trim().split('\n')).toHaveLength(1);
  expect(JSON.parse(readFileSync(f.setupLog,'utf8'))).toEqual(['setup']);
});

for(const source of ['checkout','project','dsh','dsh-tui','pi','pi-project']){
  test(source+' installations give exact instructions even with --yes',()=>{
    const scope=source==='dsh-tui'?'tui':source==='pi-project'?join('.pi','npm'):source==='pi'?join('agent','npm'):source;
    const f=fixture(scope);
    if(source==='checkout')mkdirSync(join(f.pkg,'.git'));
    else if(source.startsWith('pi'))
      writeFileSync(join(dirname(f.owner),'settings.json'),JSON.stringify({packages:['npm:agent-capsule']}));
    else writeFileSync(join(f.owner,'package.json'),JSON.stringify({dependencies:{'agent-capsule':version},
      ...(source==='project'?{}:{dsh:{profile:{bundles:['agent-capsule']}}})}));
    const result=f.run(['update','-y']);
    expect(result.status,result.stderr).toBe(0);
    expect(result.stdout).toContain('999.0.0');
    const hint=result.stdout.split('\n')[1];
    expect(hint).toContain(source==='checkout'?'checkout':source==='project'?'dependency':
      source==='dsh'?'Add Plugin: agent-capsule@999.0.0':source==='dsh-tui'?'--profile tui add agent-capsule@999.0.0':
      source==='pi'?'pi install npm:agent-capsule@999.0.0':'pi install -l npm:agent-capsule@999.0.0');
    if(source.startsWith('dsh')){
      expect(hint).toContain('replacement');expect(hint).toContain('approval');expect(hint).toContain('24 hours');
    }
    expect(existsSync(f.installs)).toBe(false);
  });
}

test('a standalone DSH profile can check history and review selected months without a global CLI',()=>{
  const f=fixture(join('custom dsh','profiles','web'));
  const env={DSH_PROFILE_DIR:f.owner,DSH_HOME:dirname(dirname(f.owner))};
  const entry=join(env.DSH_PROFILE_DIR,'node_modules','agent-capsule','lib','bin.cjs');
  copyFileSync(join(repo,'lib','bin.cjs'),entry);
  writeFileSync(join(f.owner,'package.json'),JSON.stringify({dsh:{profile:{bundles:['agent-capsule']}}}));
  const folder=join(env.DSH_HOME,'sessions','_no-cwd','example');
  mkdirSync(folder,{recursive:true});
  const rows=[{type:'session',version:4,id:'example'},...[1,12].map((month,i)=>({
    type:'user/message',seq:i+1,time:Date.UTC(2026,month-1,10),surfaceOp:'append',
    data:{role:'user',source:{kind:'user'},content:'Month '+month},
  }))];
  writeFileSync(join(folder,'session.v4.jsonl'),rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const run=(...args:string[])=>{
    const result=f.run([...args,'--json'],env,'',entry);
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  expect(run('history','--status')).toMatchObject({status:'missing',needsRecall:true});
  expect(existsSync(join(f.state,'history'))).toBe(false);
  expect(run('recall','--local')).toMatchObject({status:'complete',complete:1});
  expect(run('history','--status')).toMatchObject({status:'current',needsRecall:false});
  expect(run('history','--source','local','--role','user','--since','2026-01-01','--until','2026-02-01').items)
    .toMatchObject([{harness:'dsh',text:'Month 1'}]);
  expect(existsSync(f.installs)).toBe(false);
  expect(existsSync(f.requests)).toBe(false);
});

test('/cap update and /cap setup report the plugin release through the native worker without model calls',async()=>{
  const f=fixture('web'),entry=join(f.lib,'chat-command.js');
  copyFileSync(join(repo,'lib','native-io.js'),join(f.lib,'native-io.js'));
  writeFileSync(join(f.owner,'package.json'),JSON.stringify({dsh:{profile:{bundles:['agent-capsule']}}}));
  const bundle=await Bun.build({entrypoints:[join(repo,'integrations/chat-command.ts')],packages:'external',target:'node'});
  expect(bundle.success).toBe(true);
  writeFileSync(entry,await bundle.outputs[0].text());
  const runner=join(f.lib,'chat.mjs');
  writeFileSync(runner,`
import {chatCommand} from './chat-command.js';
console.log(await chatCommand(process.argv[2],{cwd:process.cwd(),harness:'dsh',selections:{}}));
`);
  const chat=(command:string)=>f.run([command],{},'',runner);
  const result=chat('update');
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout).toContain(version);
  expect(result.stdout).toContain('update this plugin to agent-capsule@999.0.0 with the plugin manager');
  expect(result.stdout).toContain('Add Plugin: agent-capsule@999.0.0');
  expect(existsSync(f.installs)).toBe(false);
  expect(readdirSync(f.home)).toEqual([]);
  mkdirSync(join(f.home,'.codex','sessions'),{recursive:true});
  const desktop=join(f.home,'.dsh','profiles','desktop');
  mkdirSync(desktop,{recursive:true});
  writeFileSync(join(desktop,'package.json'),'{}');
  writeFileSync(join(desktop,'cordis.patch.yml'),'- id: agent-capsule\n  disabled: true\n');
  expect(chat('setup').stdout).toContain('installed');
  const setup=chat('setup');
  expect(setup.status,setup.stderr).toBe(0);
  expect(setup.stdout).toContain('It does not upgrade the CLI');
  expect(setup.stdout).toContain('disabled');
  expect(setup.stdout).toContain('/cap update');
  expect(setup.stdout).toContain('agent-capsule@999.0.0');
  expect(existsSync(f.installs)).toBe(false);
});
