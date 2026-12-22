import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {dshImportWriterPath,dshLiveProfiles,dshReceiptPath,importReceipt,selectDshProfile,submitDshImport,watchDshImports,type DshProfile} from '../src/dsh-inbox.ts';
import {doctorText} from '../src/cli-render.ts';
import {version} from '../package.json' with {type:'json'};
import {dshIntegration} from '../src/harnesses/dsh/integration.ts';

const cleanup:(()=>void)[]=[];
afterEach(()=>{for(const close of cleanup.splice(0).reverse())close();});
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-dsh-profile-')));
  cleanup.push(()=>rmSync(root,{recursive:true,force:true}));
  const home=join(root,'dsh'),project=join(root,'project'),native=join(root,'native.jsonl');
  mkdirSync(home);mkdirSync(project);writeFileSync(native,'{}\n');
  return {root,home,project,native};
}
const id=(digit:number)=>'session-11111111-2222-4333-8444-'+String(digit).repeat(12);
async function until(predicate:()=>boolean){
  const end=performance.now()+2000;
  while(!predicate()){if(performance.now()>end)throw new Error('Timed out waiting for the synthetic import');await Bun.sleep(5);}
}
function listener(home:string,profile:DshProfile){
  const stop=watchDshImports(home,async()=>{throw new Error('No import expected');},()=>{},profile);
  cleanup.push(stop);return stop;
}

test('live listeners override stale receiver files and explicit targets override listeners',()=>{
  const f=fixture(),root=join(f.home,'capsule-imports');
  mkdirSync(root);writeFileSync(join(root,'receiver.json'),JSON.stringify({version:1,profile:'desktop'}));
  expect(selectDshProfile(f.home)).toBe('any');
  const stop=listener(f.home,'web');
  expect(dshLiveProfiles(f.home)).toEqual(['web']);expect(selectDshProfile(f.home)).toBe('web');
  expect(selectDshProfile(f.home,'desktop')).toBe('desktop');
  writeFileSync(join(root,'receiver.json'),'{');
  listener(f.home,'desktop');expect(selectDshProfile(f.home)).toBe('desktop');
  expect(selectDshProfile(f.home,'web')).toBe('web');
  stop();expect(selectDshProfile(f.home)).toBe('desktop');
  expect(()=>selectDshProfile(f.home,'../other' as DshProfile)).toThrow('desktop or web');
});

for(const first of ['web','desktop'] as const)test('offline imports can be picked up by '+first+' on startup',async()=>{
  const f=fixture(),job=submitDshImport(f.home,id(1),f.project,f.native,true,selectDshProfile(f.home));
  expect(await importReceipt(job,id(1),f.project)).toMatchObject({status:'queued',profile:'any'});
  cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>({status:'registered',sessionId,workspace:f.project}),
    message=>{throw new Error(message);},first));
  await until(()=>existsSync(dshReceiptPath(job)));
  expect(await importReceipt(job,id(1),f.project)).toMatchObject({status:'registered',profile:first});
  expect(existsSync(job)).toBe(false);
});

for(const profiles of [['web'],['desktop'],['web','desktop']] as const)test('live import with '+profiles.join(' and '),async()=>{
  const f=fixture(),seen:DshProfile[]=[];
  for(const profile of profiles)cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>{
    seen.push(profile);return {status:'registered',sessionId,workspace:f.project};
  },message=>{throw new Error(message);},profile));
  const job=submitDshImport(f.home,id(1),f.project,f.native,true,selectDshProfile(f.home));
  const expected=profiles.length===2?'desktop':profiles[0];
  expect(await importReceipt(job,id(1),f.project)).toMatchObject({status:'registered',profile:expected});
  expect(seen).toEqual([expected]);
});

test('web jobs have their own inbox and only their own listener affects receipt waiting',async()=>{
  const f=fixture();listener(f.home,'desktop');
  const job=submitDshImport(f.home,id(1),f.project,f.native,true,'web');
  expect(job).toContain(join('capsule-imports','profiles','web','pending'));
  const start=performance.now();expect((await importReceipt(job,id(1),f.project)).status).toBe('queued');
  expect(performance.now()-start).toBeLessThan(200);
  const stop=watchDshImports(f.home,async(_job,sessionId)=>{
    await Bun.sleep(60);return {status:'registered',sessionId,workspace:f.project};
  },()=>{},'web');cleanup.push(stop);
  expect(await importReceipt(job,id(1),f.project)).toMatchObject({status:'registered',profile:'web'});
  expect(existsSync(job)).toBe(false);
});

test('a legacy unscoped request belongs to Desktop and foreign profile jobs remain untouched',async()=>{
  const f=fixture(),legacy=submitDshImport(f.home,id(2),f.project,f.native,true);
  const request=JSON.parse(readFileSync(join(legacy,'request.json'),'utf8'));delete request.profile;delete request.home;
  writeFileSync(join(legacy,'request.json'),JSON.stringify(request));
  const foreign=submitDshImport(f.home,id(3),f.project,f.native,true,'web');
  const wrong=JSON.parse(readFileSync(join(foreign,'request.json'),'utf8'));wrong.profile='desktop';
  writeFileSync(join(foreign,'request.json'),JSON.stringify(wrong));
  const seen:string[]=[];
  for(const profile of ['web','desktop'] as const)cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>{
    seen.push(profile+':'+sessionId);return {status:'registered',sessionId,workspace:f.project};
  },()=>{},profile));
  await until(()=>existsSync(dshReceiptPath(legacy)));await Bun.sleep(50);
  expect(seen).toEqual(['desktop:'+id(2)]);expect(existsSync(foreign)).toBe(true);expect(existsSync(dshReceiptPath(foreign))).toBe(false);
});

test('a Web listener leaves explicit Desktop imports pending until Desktop starts',async()=>{
  const f=fixture(),seen:DshProfile[]=[];
  const start=(profile:DshProfile)=>cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>{
    seen.push(profile);return {status:'registered',sessionId,workspace:f.project};
  },message=>{throw new Error(message);},profile));
  start('web');
  const job=submitDshImport(f.home,id(3),f.project,f.native,true,'desktop');
  const shared=submitDshImport(f.home,id(4),f.project,f.native,true,'any');
  await until(()=>existsSync(dshReceiptPath(shared)));
  expect(await importReceipt(job,id(3),f.project)).toMatchObject({status:'queued',profile:'desktop'});
  start('desktop');
  await until(()=>existsSync(dshReceiptPath(job)));
  expect(seen).toEqual(['web','desktop']);
});

test('one shared writer guard covers scan, registration and acknowledgement across profiles',async()=>{
  const f=fixture(),jobs=[submitDshImport(f.home,id(4),f.project,f.native,true,'web'),submitDshImport(f.home,id(5),f.project,f.native,true,'any')];
  let active=0,peak=0;
  const lock=dshImportWriterPath(f.home);
  const seen:string[]=[],errors:string[]=[];
  for(const profile of ['web','web','desktop'] as const)cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>{
    if(!existsSync(lock))errors.push('Missing import writer lock');
    active++;peak=Math.max(peak,active);seen.push(sessionId);await Bun.sleep(35);active--;
    return {status:'registered',sessionId,workspace:f.project};
  },message=>errors.push(message),profile));
  await until(()=>jobs.every(job=>existsSync(dshReceiptPath(job))));
  expect(peak).toBe(1);expect(seen.sort()).toEqual([id(4),id(5)]);expect(errors).toEqual([]);
  expect(jobs.every(job=>!existsSync(job))).toBe(true);
});

test('a receipt cannot acknowledge another profile or workspace',async()=>{
  const f=fixture(),job=submitDshImport(f.home,id(6),f.project,f.native,true,'web'),receipt=dshReceiptPath(job);
  mkdirSync(join(f.home,'capsule-imports','profiles','web','receipts'),{recursive:true});
  writeFileSync(receipt,JSON.stringify({status:'registered',sessionId:id(6),workspace:f.project,profile:'desktop'}));
  await expect(importReceipt(job,id(6),f.project)).rejects.toThrow('does not match');
});

test('web setup invokes the official profile manager without saving a receiver',()=>{
  const f=fixture(),bin=join(f.root,'bin'),previous=process.env.PATH;
  mkdirSync(bin);
  writeFileSync(join(bin,'pnpm'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  const script=`#!/usr/bin/env bun
import {mkdirSync,writeFileSync,symlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
const args=process.argv.slice(2);
if(args.slice(0,4).join(' ')!=='plugin --profile web add'||!args[4].startsWith('link:'))process.exit(2);
const profile=join(process.env.DSH_HOME,'profiles','web');
mkdirSync(join(profile,'node_modules'),{recursive:true});
symlinkSync(args[4].slice(5),join(profile,'node_modules','agent-capsule'),'dir');
writeFileSync(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','agent-capsule']}},dependencies:{'agent-capsule':args[4]}}));
writeFileSync(join(profile,'cordis.patch.yml'),'[]\\n');
`;
  // Use the current interpreter directly, so the fixture never needs a global Bun shim.
  writeFileSync(join(bin,'dsh'),script.replace('#!/usr/bin/env bun','#!'+process.execPath),{mode:0o755});
  try{
    process.env.PATH=bin;
    listener(f.home,'web');
    const result=dshIntegration.install(f.home,false,'web');
    expect(result).toMatchObject({status:'installed',restartRequired:false});
    expect(result.reason).toContain('few seconds');
    expect(dshIntegration.healthy(f.home,'web')).toBe(true);expect(existsSync(join(f.home,'capsule-imports','receiver.json'))).toBe(false);
    expect(existsSync(join(f.home,'profiles','desktop'))).toBe(false);
    expect(dshIntegration.install(f.home,false,'web').status).toBe('already-installed');
    rmSync(join(bin,'pnpm'));
    const needsPnpm=join(f.root,'needs-pnpm');
    const unavailable=dshIntegration.install(needsPnpm,false,'web');
    expect(unavailable.status).toBe('skipped');
    expect(unavailable.reason).toContain('npm install -g pnpm');
    expect(unavailable.reason).toContain('cap setup --dsh-profile web');
    expect(existsSync(needsPnpm)).toBe(false);
    const missing=join(f.root,'missing');mkdirSync(missing);process.env.PATH=missing;
    const other=join(f.root,'unconfigured');
    expect(dshIntegration.install(other,false,'web').status).toBe('skipped');
  }finally{process.env.PATH=previous;}
});


test('one malformed request fails without blocking another job in the same profile',async()=>{
  const f=fixture(),bad=submitDshImport(f.home,id(7),f.project,f.native,true,'web'),good=submitDshImport(f.home,id(8),f.project,f.native,true,'web');
  writeFileSync(join(bad,'request.json'),'{');
  const seen:string[]=[];
  cleanup.push(watchDshImports(f.home,async(_job,sessionId)=>{
    seen.push(sessionId);return {status:'registered',sessionId,workspace:f.project};
  },()=>{},'web'));
  await until(()=>[bad,good].every(job=>existsSync(dshReceiptPath(job))));
  expect(seen).toEqual([id(8)]);
  expect((await importReceipt(bad,id(7),f.project)).status).toBe('failed');
  expect((await importReceipt(good,id(8),f.project)).status).toBe('registered');
});


function cliFixture(){
  const f=fixture(),home=join(f.root,'user-home'),bin=join(f.root,'bin');
  mkdirSync(home);mkdirSync(bin);
  const node=process.env.CAPSULE_NODE24??process.env.AGENT_GO_NODE24??Bun.which('node');
  const python=Bun.which('python3');
  if(!node||!python)throw new Error('Installed-entry regressions require Node and Python');
  const env={HOME:home,TMPDIR:f.root,PATH:bin,LANG:'en_US.UTF-8',
    CAPSULE_HOME:join(home,'capsule'),DSH_HOME:f.home,CODEX_HOME:join(home,'codex'),
    CLAUDE_CONFIG_DIR:join(home,'claude'),PI_CODING_AGENT_DIR:join(home,'pi'),
    CAPSULE_ANTIGRAVITY_HOME:join(home,'antigravity')};
  // This stub records only the installation seam. All CLI dispatch and profile
  // selection below execute the shipped Node entry, never the source CLI.
  const manager=`#!${node}
import {mkdirSync,rmSync,writeFileSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
const args=process.argv.slice(2);
if(args.includes('desktop'))writeFileSync(join(process.env.DSH_HOME,'wrong-cli'),'desktop');
if(args.slice(0,4).join(' ')!=='plugin --profile web add'||!args[4]?.startsWith('link:'))process.exit(2);
const profile=join(process.env.DSH_HOME,'profiles','web');
mkdirSync(join(profile,'node_modules'),{recursive:true});
rmSync(join(profile,'node_modules','agent-capsule'),{recursive:true,force:true});
symlinkSync(args[4].slice(5),join(profile,'node_modules','agent-capsule'),'dir');
writeFileSync(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','agent-capsule']}},dependencies:{'agent-capsule':args[4]}}));
writeFileSync(join(profile,'cordis.patch.yml'),'[]\\n');
writeFileSync(join(process.env.DSH_HOME,'manager-invocation.json'),JSON.stringify(args));
`;
  writeFileSync(join(bin,'dsh'),manager,{mode:0o755});
  writeFileSync(join(bin,'pnpm'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  const run=(...args:string[])=>{
    const child=spawnSync(python,['-c',
      'import json,subprocess,sys; d=json.load(sys.stdin); p=subprocess.run(sys.argv[1:],cwd=d["cwd"],env=d["env"],capture_output=True,text=True,timeout=25); print(json.dumps(dict(status=p.returncode,stdout=p.stdout,stderr=p.stderr)))',
      node,resolve(import.meta.dir,'../lib/cli.js'),...args],
      {input:JSON.stringify({cwd:f.project,env}),env:{HOME:home,PATH:process.env.PATH,LANG:'en_US.UTF-8'},encoding:'utf8',timeout:30000});
    expect(child.status,child.stderr).toBe(0);
    return JSON.parse(child.stdout) as {status:number;stdout:string;stderr:string};
  };
  const json=(...args:string[])=>{
    const child=run(...args,'--json');expect(child.status,child.stderr).toBe(0);return JSON.parse(child.stdout);
  };
  const liveJson=async(...args:string[])=>{
    const child=Bun.spawn([node,resolve(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:f.project,env,stdout:'pipe',stderr:'pipe'});
    const [status,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    expect(status,stderr).toBe(0);return JSON.parse(stdout);
  };
  return {...f,env,run,json,liveJson,node,bin};
}

function desktopFixture(f:ReturnType<typeof cliFixture>){
  const profile=join(f.home,'profiles','desktop'),manifest=join(profile,'package.json');
  mkdirSync(profile,{recursive:true});
  writeFileSync(manifest,JSON.stringify({dsh:{profile:{bundles:['existing']}}}));
  return {profile,manifest};
}

function registerBundledCli(f:ReturnType<typeof cliFixture>){
  const dir=join(f.root,'DeepSeek Harness.app','Contents','Resources','runtime','cli','bin');
  const launcher=join(dir,'dsh');
  mkdirSync(dir,{recursive:true});
  writeFileSync(launcher,`#!${f.node}
import {readFileSync,writeFileSync,mkdirSync,rmSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
const args=process.argv.slice(2),home=process.env.DSH_HOME;
writeFileSync(join(home,'desktop-invocation.json'),JSON.stringify(args));
if(args.join(' ')!=='plugin --profile desktop add agent-capsule@${version}')process.exit(2);
const profile=join(home,'profiles','desktop'),file=join(profile,'package.json');
const manifest=JSON.parse(readFileSync(file,'utf8'));
if(!manifest.dsh.profile.bundles.includes('agent-capsule'))manifest.dsh.profile.bundles.push('agent-capsule');
rmSync(join(profile,'node_modules','agent-capsule'),{recursive:true,force:true});
mkdirSync(join(profile,'node_modules'),{recursive:true});
symlinkSync(${JSON.stringify(resolve(import.meta.dir,'..'))},join(profile,'node_modules','agent-capsule'),'dir');
writeFileSync(file,JSON.stringify(manifest));
`,{mode:0o755});
  rmSync(join(f.bin,'dsh'));symlinkSync(launcher,join(f.bin,'dsh'));
}

test('Web setup skips a registered Desktop launcher even when pnpm is available',()=>{
  const f=cliFixture();
  registerBundledCli(f);
  const result=f.json('setup','--dsh-profile','web');
  expect(result.dshWeb.status).toBe('skipped');
  expect(result.dshWeb.reason).toContain('npm dsh');
  expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
  expect(existsSync(join(f.home,'profiles','web'))).toBe(false);
});

test('conflicting setup profiles fail before changing an initialized Desktop',()=>{
  const f=cliFixture(),{manifest}=desktopFixture(f);
  registerBundledCli(f);
  const original=readFileSync(manifest,'utf8'),files=readdirSync(f.home,{recursive:true});
  const result=f.run('setup','--dsh-desktop','--dsh-profile','web','--json');
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stderr).error).toBe('Choose either --dsh-desktop or --dsh-profile web.');
  expect(readFileSync(manifest,'utf8')).toBe(original);
  expect(readdirSync(f.home,{recursive:true})).toEqual(files);
  expect(readdirSync(f.env.HOME)).toEqual(['capsule']);
  expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
});

function pluginFixture(f:ReturnType<typeof cliFixture>,profileName:DshProfile,source:string,installed='1.0.1'){
  const profile=join(f.home,'profiles',profileName),plugin=join(profile,'node_modules','agent-capsule');
  mkdirSync(join(plugin,'lib'),{recursive:true});
  writeFileSync(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:['agent-capsule']}}}));
  writeFileSync(join(plugin,'package.json'),JSON.stringify({name:'agent-capsule',version:installed,dsh:{bundle:{patch:'patch.yml'}}}));
  writeFileSync(join(plugin,'patch.yml'),'[]\n');
  const entry=join(plugin,'lib','dsh.js');
  writeFileSync(entry,source);
  return entry;
}
function dshVersion(f:ReturnType<typeof cliFixture>,version:string){
  writeFileSync(join(f.bin,'dsh'),`#!${f.node}
if(process.argv[2]!=='--version')throw new Error('Unexpected DSH command');
console.log(${JSON.stringify(version)});
`,{mode:0o755});
}
const legacyEntry="import { canonicalHeader as header } from '@deepseek-ai/dsh-session';\n";

test('doctor rejects a registered Web plugin importing the removed DSH session export',()=>{
  const f=cliFixture();
  dshVersion(f,'0.3.0-rc.3');
  const entry=pluginFixture(f,'web',legacyEntry);
  const report=f.json('doctor');
  expect(report.store.valid).toBe(true);
  expect(report.integrations).toMatchObject({dshProfile:'web',dshWebPlugin:false,dshPlugin:false});
  expect(report.integrations.dshIssues.web).toContain('canonicalHeader');
  const display=doctorText(report,{columns:100});
  expect(display).toContain('DSH Web');
  expect(display).toContain('canonicalHeader');
  expect(display).not.toContain('→ cap setup');
  const setup=f.json('setup','--dsh-profile','web');
  expect(setup.dshWeb.status).toBe('skipped');
  expect(setup.dshWeb.reason).toContain(report.integrations.dshIssues.web);
  expect(readFileSync(entry,'utf8')).toBe(legacyEntry);
  writeFileSync(entry,'');
  expect(f.json('doctor').integrations.dshWebPlugin).toBe(false);
});

test('Web setup upgrades enabled older plugins even if the previous import failed',()=>{
  for(const source of [legacyEntry,'export default {};']){
    const f=cliFixture();
    pluginFixture(f,'web',source);
    const receipt=f.json('setup').dshWeb;
    expect(receipt).toMatchObject({status:'installed',restartRequired:false});
    expect(receipt.reason).toContain('from 1.0.1 to '+version);
    expect(JSON.parse(readFileSync(join(f.home,'manager-invocation.json'),'utf8'))[4]).toBe('link:'+realpathSync(join(import.meta.dir,'..')));
    expect(f.json('doctor').integrations.dshWebPlugin).toBe(true);
    expect(f.json('setup','--dsh-profile','web').dshWeb.status).toBe('already-installed');
  }
});

test('Web skips disabled, same-version and newer packages without invoking the manager',()=>{
  for(const installed of [version,version+'+local','99.0.0-rc.1','1.0.1']){
    const f=cliFixture(),entry=pluginFixture(f,'web','export default {};',installed);
    const profile=join(f.home,'profiles','web'),manifest=join(profile,'package.json');
    const disabled=installed==='1.0.1';
    if(disabled)writeFileSync(manifest,JSON.stringify({dependencies:{'agent-capsule':'*'},dsh:{profile:{bundles:[]}}}));
    const original=readFileSync(manifest,'utf8');
    const receipt=f.json('setup','--dsh-profile','web').dshWeb;
    expect(receipt.status).toBe(disabled?'skipped':'already-installed');
    if(disabled)expect(receipt.reason).toContain('disabled');
    expect(readFileSync(manifest,'utf8')).toBe(original);
    expect(readFileSync(entry,'utf8')).toBe('export default {};');
    expect(existsSync(join(f.home,'manager-invocation.json'))).toBe(false);
  }
  const f=cliFixture();
  pluginFixture(f,'web',legacyEntry);
  writeFileSync(join(f.home,'profiles','web','cordis.patch.yml'),'- id: agent-capsule\n  disabled: true\n');
  expect(f.json('setup').dshWeb.reason).toContain('disabled');
  expect(existsSync(join(f.home,'manager-invocation.json'))).toBe(false);
});

for(const guard of ['lock','running','listener'] as const){
  test('Desktop setup leaves current and newer plugins unchanged with '+guard,async()=>{
    for(const installed of [version,'99.0.0']){
      const f=cliFixture(),entry=pluginFixture(f,'desktop','export default {};',installed);
      registerBundledCli(f);
      const profile=join(f.home,'profiles','desktop'),manifest=join(profile,'package.json'),lock=join(profile,'lock');
      const original=readFileSync(manifest,'utf8'),lockText=guard==='running'?String(process.pid):'stale';
      const stop=guard==='listener'?listener(f.home,'desktop'):undefined;
      if(!stop)writeFileSync(lock,lockText);
      for(const args of [[],['--dsh-desktop']]){
        expect((await f.liveJson('setup',...args)).dshDesktop.status).toBe('already-installed');
        expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
        expect(readFileSync(manifest,'utf8')).toBe(original);
        expect(readFileSync(entry,'utf8')).toBe('export default {};');
        if(!stop)expect(readFileSync(lock,'utf8')).toBe(lockText);
      }
      stop?.();
    }
  });
}

test('Desktop setup preserves disabled plugins even with a profile lock',()=>{
  for(const disabledBy of ['manifest','patch']){
    const f=cliFixture(),entry=pluginFixture(f,'desktop','export default {};');
    registerBundledCli(f);
    const profile=join(f.home,'profiles','desktop'),manifest=join(profile,'package.json'),lock=join(profile,'lock');
    const patch=join(profile,'cordis.patch.yml');
    if(disabledBy==='manifest')writeFileSync(manifest,JSON.stringify({dependencies:{'agent-capsule':'*'},dsh:{profile:{bundles:[]}}}));
    else writeFileSync(patch,'- id: agent-capsule\n  disabled: true\n');
    const original=readFileSync(manifest,'utf8');
    writeFileSync(lock,String(process.pid));
    for(const args of [[],['--dsh-desktop']]){
      const receipt=f.json('setup',...args).dshDesktop;
      expect(receipt.status).toBe('skipped');
      expect(receipt.reason).toContain('disabled');
      expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
      expect(readFileSync(manifest,'utf8')).toBe(original);
      expect(readFileSync(entry,'utf8')).toBe('export default {};');
      expect(readFileSync(lock,'utf8')).toBe(String(process.pid));
      if(disabledBy==='patch')expect(readFileSync(patch,'utf8')).toBe('- id: agent-capsule\n  disabled: true\n');
    }
  }
});

test('Desktop setup reports unverifiable plugins before checking the profile lock',()=>{
  for(const problem of ['entry','version']){
    const f=cliFixture();
    pluginFixture(f,'desktop',problem==='entry'?'':'export default {};',problem==='version'?'unknown':version);
    registerBundledCli(f);
    const lock=join(f.home,'profiles','desktop','lock');
    writeFileSync(lock,'stale');
    for(const args of [[],['--dsh-desktop']]){
      const receipt=f.json('setup',...args).dshDesktop;
      expect(receipt.status).toBe('skipped');
      expect(receipt.reason).toContain(problem==='entry'?'Cannot inspect':'Cannot verify');
      expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
      expect(readFileSync(lock,'utf8')).toBe('stale');
    }
  }
});

for(const profileName of ['desktop','web'] as const){
  test(profileName+' setup checks active package operations before reading plugin state',()=>{
    for(const state of ['current','disabled','malformed']){
      const f=cliFixture();
      pluginFixture(f,profileName,'export default {};',version);
      if(profileName==='desktop')registerBundledCli(f);
      const profile=join(f.home,'profiles',profileName),manifest=join(profile,'package.json');
      if(state==='disabled')writeFileSync(manifest,JSON.stringify({dependencies:{'agent-capsule':'*'},dsh:{profile:{bundles:[]}}}));
      if(state==='malformed')writeFileSync(manifest,'{');
      const original=readFileSync(manifest,'utf8'),run=join(profile,'.plugin-manager','run.json');
      mkdirSync(join(profile,'.plugin-manager'));
      const active=JSON.stringify({pid:process.pid,grouped:false});
      writeFileSync(run,active);
      const receipt=f.json('setup','--dsh-profile',profileName)[profileName==='desktop'?'dshDesktop':'dshWeb'];
      expect(receipt.status).toBe('locked');
      expect(receipt.reason).toContain('installation is still running');
      expect(readFileSync(manifest,'utf8')).toBe(original);
      expect(readFileSync(run,'utf8')).toBe(active);
      expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
      expect(existsSync(join(f.home,'manager-invocation.json'))).toBe(false);
    }
  });
}

test('Desktop upgrade waits for lock release and requests the exact CLI version',()=>{
  const f=cliFixture();
  const entry=pluginFixture(f,'desktop','export default {};');
  registerBundledCli(f);
  const lock=join(f.home,'profiles','desktop','lock');
  writeFileSync(lock,String(process.pid));
  for(const args of [[],['--dsh-desktop']])expect(f.json('setup',...args).dshDesktop.status).toBe('locked');
  expect(readFileSync(lock,'utf8')).toBe(String(process.pid));
  expect(readFileSync(entry,'utf8')).toBe('export default {};');
  expect(existsSync(join(f.home,'desktop-invocation.json'))).toBe(false);
  rmSync(lock);
  const upgraded=f.json('setup','--dsh-desktop').dshDesktop;
  expect(upgraded).toMatchObject({status:'installed',restartRequired:true});
  expect(upgraded.reason).toContain('from 1.0.1 to '+version);
  expect(JSON.parse(readFileSync(join(f.home,'desktop-invocation.json'),'utf8')).at(-1)).toBe('agent-capsule@'+version);
});

test('a successful manager exit cannot mask a version fallback',()=>{
  const f=cliFixture();
  pluginFixture(f,'web','export default {};');
  writeFileSync(join(f.bin,'dsh'),'#!'+f.node+'\nprocess.exit(0);\n',{mode:0o755});
  const result=f.json('setup','--dsh-profile','web').dshWeb;
  expect(result.status).toBe('skipped');
  expect(result.reason).toContain('found 1.0.1');
});

test('DSH compatibility follows the installed import and the matching runtime, independently per profile',()=>{
  const f=cliFixture();
  const entry=pluginFixture(f,'web',legacyEntry);
  dshVersion(f,'0.2.1-rc.4');
  expect(f.json('doctor').integrations.dshWebPlugin).toBe(true);
  pluginFixture(f,'desktop',legacyEntry);
  dshVersion(f,'0.3.0');
  writeFileSync(entry,`// canonicalHeader was moved
import { SessionLogOffset as canonicalHeader } from '@deepseek-ai/dsh-session';
throw new Error('Doctor must never evaluate plugin code');
`);
  const {integrations}=f.json('doctor');
  expect(integrations.dshWebPlugin).toBe(true);
  expect(integrations.dshIssues.web).toBeUndefined();
  expect(integrations.dshIssues.desktop).toContain('Cannot verify');
  expect(integrations.dshDesktopPlugin).toBe(false);
  registerBundledCli(f);
  dshVersion(f,'0.3.0');
  const bundled=f.json('doctor').integrations;
  expect(bundled.dshIssues.desktop).toContain('canonicalHeader');
  expect(bundled.dshWebPlugin).toBe(true);
});

test('doctor ignores an offline Capsule inbox but recognizes other DSH state',()=>{
  const f=cliFixture();
  rmSync(join(f.bin,'dsh'));
  const home=join(f.env.HOME,'.dsh');
  f.env.DSH_HOME=home;
  const dsh=()=>f.json('doctor').harnesses.find((item:{name:string})=>item.name==='dsh');
  const job=submitDshImport(home,id(1),f.project,f.native,true);
  expect(dsh().installed).toBe(false);
  expect(existsSync(job)).toBe(true);
  mkdirSync(join(home,'sessions'));
  expect(dsh().installed).toBe(true);
});

test('explicit Desktop setup never creates a missing DSH home',()=>{
  const f=cliFixture();
  rmSync(f.home,{recursive:true});rmSync(join(f.bin,'dsh'));
  const result=f.json('setup','--dsh-desktop');
  expect(result.dshDesktop.status).toBe('skipped');
  expect(result.dshDesktop.reason).toContain('Desktop');
  expect(existsSync(f.home)).toBe(false);
});

test('an npm CLI configures Web independently and never takes over an initialized Desktop',()=>{
  const f=cliFixture(),{profile,manifest}=desktopFixture(f),original=readFileSync(manifest,'utf8');
  const patch=join(profile,'cordis.patch.yml');
  writeFileSync(patch,'# personal configuration\n');
  const result=f.json('setup');
  expect(result.dshDesktop.status).toBe('skipped');
  expect(result.dshDesktop.reason).toContain('Plugins');
  expect(result.dshWeb).toMatchObject({status:'installed',restartRequired:false});
  expect(readFileSync(manifest,'utf8')).toBe(original);
  expect(existsSync(join(f.home,'wrong-cli'))).toBe(false);
  expect(readFileSync(patch,'utf8')).toBe('# personal configuration\n');
  expect(existsSync(join(profile,'node_modules'))).toBe(false);
  expect(f.json('doctor').integrations).toMatchObject({dshDesktopPlugin:false,dshWebPlugin:true});
  const output=f.run('setup').stdout;
  expect(output).toContain('DeepSeek Harness Desktop');
  expect(output).toContain('DeepSeek Harness Web');
});

test('the registered Desktop CLI requires initialization, an unlocked profile and no listener',()=>{
  const f=cliFixture(),called=join(f.home,'desktop-invocation.json');
  registerBundledCli(f);
  rmSync(join(f.bin,'pnpm'));
  expect(f.json('setup').dshDesktop.status).toBe('skipped');
  expect(readdirSync(f.home)).toEqual([]);
  const {profile,manifest}=desktopFixture(f),lock=join(profile,'lock');
  const original=readFileSync(manifest,'utf8');
  writeFileSync(lock,'stale');
  for(const args of [[],['--dsh-desktop']])expect(f.json('setup',...args).dshDesktop.status).toBe('locked');
  expect(readFileSync(lock,'utf8')).toBe('stale');rmSync(lock);
  const stop=listener(f.home,'desktop');
  expect(f.json('setup','--dsh-profile','desktop').dshDesktop.status).toBe('locked');
  stop();
  expect(readFileSync(manifest,'utf8')).toBe(original);expect(existsSync(called)).toBe(false);
  const installed=f.json('setup');
  expect(installed.dshDesktop.status).toBe('installed');
  expect(installed.dshWeb.status).toBe('skipped');
  expect(JSON.parse(readFileSync(called,'utf8'))).toEqual(['plugin','--profile','desktop','add','agent-capsule@'+version]);
  expect(f.json('setup','--dsh-desktop').dshDesktop.status).toBe('already-installed');
  expect(f.json('doctor').integrations).toMatchObject({dshDesktopPlugin:true,dshWebPlugin:false});
  expect(existsSync(join(f.home,'profiles','web'))).toBe(false);
},15000);

test('both installed DSH profiles keep independent setup and doctor receipts',()=>{
  const f=cliFixture();
  f.json('setup','--dsh-profile','web');
  desktopFixture(f);registerBundledCli(f);
  const both=f.json('setup');
  expect(both.dshDesktop.status).toBe('installed');
  expect(both.dshWeb.status).toBe('already-installed');
  expect(f.json('doctor').integrations).toMatchObject({dshDesktopPlugin:true,dshWebPlugin:true});
  expect(f.json('setup','--dsh-profile','web').dshDesktop.status).toBe('skipped');
});

test('the shipped Node CLI configures web through setup --dsh-profile without persisting a receiver',()=>{
  const f=cliFixture(),result=f.json('setup','--dsh-profile','web');
  expect(result.dshProfile).toBe('web');expect(result.hosts.dsh.status).toBe('installed');
  expect(existsSync(join(f.home,'capsule-imports','receiver.json'))).toBe(false);
  expect(JSON.parse(readFileSync(join(f.home,'profiles','web','package.json'),'utf8')).dsh.profile.bundles)
    .toEqual(['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','agent-capsule']);
  expect(JSON.parse(readFileSync(join(f.home,'manager-invocation.json'),'utf8')).slice(0,4)).toEqual(['plugin','--profile','web','add']);
  expect(existsSync(join(f.home,'profiles','desktop'))).toBe(false);
  const repeated=f.json('setup','--dsh-profile','web');
  expect(repeated.hosts.dsh.status).toBe('already-installed');expect(repeated.dshProfile).toBe('web');
},15000);

test('invalid profile flags fail in the shipped CLI before opening an archive or touching a destination',()=>{
  const f=cliFixture(),archive=join(f.root,'missing.capsule'),target=join(f.root,'untouched-target');
  const cases=[
    {args:['load',archive,'--attach',target,'--to','dsh','--dsh-profile','custom'],message:'Choose the DSH desktop or web profile'},
    {args:['load',archive,'--attach',target,'--to','pi','--dsh-profile','web'],message:'--dsh-profile applies to setup or native migration with --to dsh'},
    {args:['load',archive,'--attach',target,'--to','dsh','--dsh-profile','web','--isolated-state'],message:'--dsh-profile applies to setup or native migration with --to dsh'},
    {args:['setup','--dsh-desktop','--dsh-profile','desktop'],message:'Choose either --dsh-desktop or --dsh-profile desktop'},
  ];
  for(const sample of cases){
    const child=f.run(...sample.args,'--json');
    expect(child.status).toBe(1);expect(child.stdout).toBe('');expect(JSON.parse(child.stderr).error).toContain(sample.message);
    expect(existsSync(target)).toBe(false);expect(readdirSync(f.env.CAPSULE_HOME)).toEqual(['logs']);
    expect(readdirSync(f.home)).toEqual([]);
  }
},15000);

test('shipped CLI load uses the shared inbox after web setup and explains the dual listener default',async()=>{
  const f=cliFixture();f.json('setup','--dsh-profile','web');
  const session=join(f.root,'pi.jsonl'),archive=join(f.root,'synthetic.capsule'),target=join(f.root,'receiver project');
  mkdirSync(target);writeFileSync(join(f.project,'marker.txt'),'synthetic profile routing\n');
  const rows=[
    {type:'session',version:3,id:'synthetic-dsh-route',cwd:f.project,timestamp:'2026-01-01T00:00:00Z'},
    {type:'message',id:'user',parentId:null,timestamp:'2026-01-01T00:00:01Z',message:{role:'user',content:[{type:'text',text:'Remember SYNTHETIC_WEB_ROUTE.'}]}},
    {type:'message',id:'assistant',parentId:'user',timestamp:'2026-01-01T00:00:02Z',message:{role:'assistant',stopReason:'stop',content:[{type:'text',text:'SYNTHETIC_WEB_ROUTE recorded.'}]}},
  ];
  writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  f.json('save','-t','synthetic-route','-w','full','--harness','pi','--session',session,'--workspace',f.project,'-o',archive);
  const restored=f.json('load',archive,'--attach',target,'--to','dsh');
  expect(restored.registration).toMatchObject({status:'queued',profile:'any',workspace:target});
  const queue=join(f.home,'capsule-imports','pending'),jobs=readdirSync(queue);
  expect(jobs).toEqual([restored.sessionId]);
  const request=JSON.parse(readFileSync(join(queue,jobs[0],'request.json'),'utf8'));
  expect(request).toMatchObject({profile:'any',home:f.home,workspace:target});
  expect(restored.registrationReceipt).toBe(join(f.home,'capsule-imports','receipts',restored.sessionId+'.json'));
  expect(readFileSync(join(target,'marker.txt'),'utf8')).toBe('synthetic profile routing\n');
  expect(restored.resume).toContain('Desktop or Web');
  const listen=(profile:DshProfile)=>cleanup.push(watchDshImports(f.home,async(job,sessionId)=>({
    status:'registered',sessionId,workspace:JSON.parse(readFileSync(join(job,'request.json'),'utf8')).workspace,
  }),message=>{throw new Error(message);},profile));
  listen('web');
  await until(()=>existsSync(restored.registrationReceipt));
  expect(JSON.parse(readFileSync(restored.registrationReceipt,'utf8')).profile).toBe('web');
  const moved=await f.liveJson('move','--image','synthetic-route','--to','dsh');
  expect(moved.restored.registration).toMatchObject({status:'registered',profile:'web'});
  listen('desktop');
  const both=await f.liveJson('load',archive,'--attach',target,'--on-conflict','skip-workspace','--to','dsh');
  expect(both.registration).toMatchObject({status:'registered',profile:'desktop'});
  expect(both.resume).toContain('--dsh-profile web');
  expect(existsSync(join(f.home,'profiles','desktop'))).toBe(false);
  expect(readFileSync(join(f.project,'marker.txt'),'utf8')).toBe('synthetic profile routing\n');
},15000);
