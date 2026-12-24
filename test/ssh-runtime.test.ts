import {afterEach,expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {remotePrefix} from '../src/ssh-login.ts';
import {version} from '../package.json' with {type:'json'};
import {remoteTransport} from '../src/ssh-remote.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const shell=Bun.which('sh')!;
const node=process.env.CAPSULE_NODE24??Bun.which('node')!;

function fixture(system='Linux',machine='x86_64',target='linux-x64'){
  const home=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap ssh-'));
  roots.push(home);
  const bin=join(home,'bin'),prefix=join(home,remotePrefix),runtime=join(prefix,'runtime');
  const install=remoteTransport(true),base='node-'+install.match(/base="node-(v[\d.]+)-/)![1]+'-'+target;
  const archive=join(home,'node.tar.gz'),tools=join(home,base,'bin');
  mkdirSync(bin);
  for(const cmd of ['cp','tar','gzip','mktemp','mkdir','rm',Bun.which('sha256sum')?'sha256sum':'shasum']){
    symlinkSync(Bun.which(cmd)!,join(bin,cmd));
  }
  const script=(name:string,body:string)=>writeFileSync(join(bin,name),'#!'+shell+'\n'+body+'\n',{mode:0o700});
  script('uname','if [ "$1" = -s ]; then echo '+system+'; else echo '+machine+'; fi');
  script('curl',`
[ "$4" = '=https' ] && [ "$5" = -o ] || exit 2
echo "$7" >> "$HOME/downloads"
cp "$HOME/node.tar.gz" "$6"
`);
  mkdirSync(tools,{recursive:true});
  symlinkSync(node,join(tools,'node'));
  // Only npm and the helper are stand-ins. Real tar, hashing, Node and shell
  // exercise the bootstrap over the same descriptors as transport-stdio.
  writeFileSync(join(tools,'npm'),'#!'+shell+`
if [ "$1" = --version ]; then exit 0; fi
[ "$1" = install ] && [ "$3" = --prefix ] || exit 3
echo "$0" >> "$HOME/installed"
echo "$8" >> "$HOME/packages"
mkdir -p "$4/bin"
cp "$HOME/helper" "$4/bin/capsule"
`,{mode:0o700});
  writeFileSync(join(home,'helper'),'#!'+shell+`
node --version >/dev/null || exit 5
if [ "$1" = --version ]; then echo '${version}'; exit 0; fi
if [ "$1" = setup ]; then echo 'setup' >> "$HOME/setups"; echo 'setup'; exit 0; fi
IFS= read -r frame
echo "$1 $frame"
`,{mode:0o700});
  execFileSync('tar',['-czf',archive,'-C',home,base]);
  const digest=createHash('sha256').update(readFileSync(archive)).digest('hex');
  const bootstrap=install.replace(/expected=[0-9a-f]{64}/g,'expected='+digest);
  const run=(command=bootstrap,env:Record<string,string>={})=>spawnSync(shell,['-c',command],{
    env:{HOME:home,PATH:bin,...env},encoding:'utf8',input:'hello\n',timeout:5000,
  });
  return {home,bin,prefix,runtime,run,script,base,digest};
}

test('SSH bootstraps a verified private runtime and reuses it without a system node or a Skill launcher',()=>{
  const f=fixture(),probe=remoteTransport(false);
  expect(f.run(probe).status).toBe(127);
  expect(existsSync(f.prefix)).toBe(false);
  const first=f.run();
  expect(first.status,first.stderr).toBe(0);
  expect(first.stdout).toBe('transport-stdio hello\n');
  expect(readFileSync(join(f.home,'downloads'),'utf8')).toEndWith('/'+f.base+'.tar.gz\n');
  expect(readFileSync(join(f.home,'installed'),'utf8').trim()).toBe(join(f.runtime,'bin','npm'));
  expect(readdirSync(f.prefix).some(file=>file.startsWith('.node.'))).toBe(false);
  f.script('curl','exit 4');
  expect(f.run(probe).stdout).toBe(first.stdout);
  // If the CLI is removed, prefer the working private pair over another npm.
  rmSync(join(f.prefix,'bin','capsule'));
  symlinkSync(node,join(f.bin,'node'));
  f.script('npm','exit 6');
  const again=f.run();
  expect(again.status,again.stderr).toBe(0);
  expect(again.stdout).toBe(first.stdout);
});

test('SSH rejects a bad checksum before extraction, cleans staging and allows a retry',()=>{
  const f=fixture();
  f.script('unzip','exit 9');
  const failed=f.run(remoteTransport(true));
  expect(failed.status).toBe(1);
  expect(failed.stdout).toBe('');
  expect(failed.stderr).toContain('SHA-256');
  expect(readFileSync(join(f.home,'downloads'),'utf8').trim().split('\n')).toHaveLength(1);
  expect(readdirSync(f.prefix)).toEqual([]);
  expect(existsSync(join(f.home,'installed'))).toBe(false);
  expect(f.run().status).toBe(0);
});

test('SSH verifies the fallback Bun archive before invoking unzip',()=>{
  const f=fixture();
  f.script('curl','case "$7" in *nodejs.org*) exit 7 ;; *) cp "$HOME/node.tar.gz" "$6" ;; esac');
  f.script('unzip','echo bad > "$HOME/unzipped"');
  const failed=f.run(remoteTransport(true));
  expect(failed.status).toBe(1);
  expect(failed.stderr).toContain('bun archive failed SHA-256');
  expect(existsSync(join(f.home,'unzipped'))).toBe(false);
  expect(readdirSync(f.prefix)).toEqual([]);
});

test('SSH rejects unavailable downloads and unsupported targets before npm runs',()=>{
  const f=fixture();
  f.script('curl','exit 7');
  expect(f.run().stderr).toContain('nodejs.org');
  expect(readdirSync(f.prefix)).toEqual([]);
  const other=fixture('OtherOS','other');
  expect(other.run().stderr).toContain('No private Node.js build');
  expect(existsSync(join(other.home,'downloads'))).toBe(false);
});

test('SSH selects the archive for the remote host when Node is too old or npm is broken',()=>{
  for(const [system,arch,target] of [['Darwin','arm64','darwin-arm64'],['Darwin','x86_64','darwin-x64'],['Linux','aarch64','linux-arm64']]){
    const f=fixture(system,arch,target);
    if(system==='Linux')symlinkSync(node,join(f.bin,'node'));
    else f.script('node','exit 1');
    f.script('npm',system==='Linux'?'exit 1':'exit 0');
    const result=f.run();
    expect(result.status,result.stderr).toBe(0);
    expect(readFileSync(join(f.home,'downloads'),'utf8')).toEndWith('/'+f.base+'.tar.gz\n');
  }
});

test('login exposes only Capsule, preserves profile content and does not duplicate PATH entries',()=>{
  const f=fixture(),env={SHELL:'bash'},profile=join(f.home,'.bash_profile');
  writeFileSync(profile,'export EXISTING=kept');
  const first=f.run(undefined,env);
  expect(first.status,first.stderr).toBe(0);
  expect(existsSync(join(f.home,'.profile'))).toBe(false);
  rmSync(join(f.prefix,'bin','capsule'));
  expect(f.run(undefined,env).status).toBe(0);
  expect(readFileSync(profile,'utf8').match(/# Capsule SSH commands/g)).toHaveLength(1);
  const login=f.run(`
. "$HOME/.bash_profile"
. "$HOME/.bash_profile"
echo "$EXISTING"
echo "$PATH"
cap version
capsule setup
command -v node || command -v npm || echo private
`,env);
  expect(login.status,login.stderr).toBe(0);
  expect(login.stdout.split('\n')).toEqual(['kept',f.bin+':'+join(f.prefix,'commands'),'version hello','setup','private','']);
});

test('Zsh login leaves existing commands and system runtimes in place',()=>{
  const f=fixture(),env={SHELL:'zsh',ZDOTDIR:f.bin};
  expect(f.run(undefined,env).status).toBe(0);
  f.script('cap','echo existing');
  f.script('node','exit 5');
  f.script('npm','exit 6');
  const result=f.run(`
. "$ZDOTDIR/.zprofile"
cap
capsule version
command -v node
command -v npm
`,env);
  expect(result.stdout.split('\n')).toEqual(['existing','version hello',join(f.bin,'node'),join(f.bin,'npm'),'']);
});

test('SSH refuses to follow login profile symlinks or overwrite unrelated launchers',()=>{
  for(const conflict of ['.profile',join(remotePrefix,'commands','cap')]){
    const f=fixture(),target=join(f.home,'user-file');
    mkdirSync(join(f.prefix,'commands'),{recursive:true});
    writeFileSync(target,'kept');
    symlinkSync(target,join(f.home,conflict));
    const run=f.run();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('Check the login profile');
    expect(readFileSync(target,'utf8')).toBe('kept');
    expect(run.stdout).toBe('');
  }
});

test('SSH and login keep the system pair chosen after rejecting a broken private runtime',()=>{
  const f=fixture();
  mkdirSync(join(f.runtime,'bin'),{recursive:true});
  for(const tool of ['node','npm']){
    writeFileSync(join(f.runtime,'bin',tool),'#!'+shell+'\nexit 8\n',{mode:0o700});
    symlinkSync(join(f.home,f.base,'bin',tool),join(f.bin,tool));
  }
  const first=f.run();
  expect(first.status,first.stderr).toBe(0);
  expect(existsSync(join(f.home,'downloads'))).toBe(false);
  expect(f.run(remoteTransport(false)).stdout).toBe(first.stdout);
  expect(f.run('. "$HOME/.profile"; cap version').stdout).toBe('version hello\n');
});

test('SSH upgrades an older private CLI once, verifies the pinned version and preserves newer releases',()=>{
  const f=fixture();
  expect(f.run().status).toBe(0);
  const helper=join(f.prefix,'bin','capsule');
  const report=(installed:string)=>writeFileSync(helper,'#!'+shell+'\nif [ "$1" = --version ]; then echo '+installed+'; else echo reused; fi\n');
  report('0.9.0');
  const upgraded=f.run();
  expect(upgraded.status,upgraded.stderr).toBe(0);
  expect(upgraded.stdout).toBe('transport-stdio hello\n');
  expect(f.run().stdout).toBe(upgraded.stdout);
  report('99.0.0-beta.1');
  expect(f.run().stdout).toBe('reused\n');
  const pinned='agent-capsule@'+version+'\n';
  expect(readFileSync(join(f.home,'packages'),'utf8')).toBe(pinned.repeat(2));
  expect(readFileSync(join(f.home,'setups'),'utf8')).toBe('setup\nsetup\n');
  expect(readFileSync(join(f.home,'downloads'),'utf8').trim().split('\n')).toHaveLength(1);
  report('0.9.0');
  writeFileSync(join(f.runtime,'bin','npm'),'#!'+shell+'\nexit 0\n');
  expect(f.run().stderr).toContain('installation failed');
});

test('SSH upgrades an existing user npm install in its own prefix without touching login files',()=>{
  const f=fixture(),prefix=join(f.home,'user npm'),bin=join(prefix,'bin');
  const pkg=join(prefix,'lib','node_modules','agent-capsule');
  mkdirSync(bin,{recursive:true});
  mkdirSync(join(pkg,'lib'),{recursive:true});
  writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'agent-capsule',version:'0.1.0'}));
  const entry=join(pkg,'lib','bin.cjs');
  // Early package releases did not implement --version.
  writeFileSync(entry,'#!'+shell+'\nexit 1\n',{mode:0o700});
  symlinkSync(entry,join(bin,'capsule'));
  symlinkSync(node,join(bin,'node'));
  symlinkSync(join(f.home,f.base,'bin','npm'),join(bin,'npm'));
  const result=f.run(undefined,{PATH:bin+':'+f.bin});
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout).toBe('transport-stdio hello\n');
  expect(existsSync(f.prefix)).toBe(false);
  expect(existsSync(join(f.home,'.profile'))).toBe(false);
  expect(readFileSync(join(f.home,'packages'),'utf8')).toBe('agent-capsule@'+version+'\n');
});

test('recall prepares an empty selected host and preserves the history stream on first use and upgrade',()=>{
  const f=fixture(),local=join(f.home,'local');
  const sessions=join(f.home,'.pi','agent','sessions','--demo--');
  mkdirSync(sessions,{recursive:true});
  mkdirSync(local);
  writeFileSync(join(sessions,'chat.jsonl'),[
    {type:'session',version:3,id:'demo'},
    {type:'message',id:'a',message:{role:'user',content:'sample question'}},
  ].map(row=>JSON.stringify(row)+'\n').join(''));
  // Only the digest of the synthetic runtime archive is substituted. The
  // SSH command and stdin come from the packaged CLI, as on a real host.
  writeFileSync(join(local,'ssh'),'#!'+node+'\n'+`
const args=process.argv.slice(2);
if(args.at(-2)!=='selected')process.exit(64);
const command=args.at(-1).replace(/expected=[0-9a-f]{64}/g,'expected='+process.env.DIGEST);
const result=require('node:child_process').spawnSync(process.env.SHELL,['-c',command],{
  stdio:'inherit',cwd:process.env.PEER,env:{HOME:process.env.PEER,PATH:process.env.BIN}});
process.exit(result.status??1);
`,{mode:0o700});
  const collect=()=>{
    const result=spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),'recall','--host','selected','--json'],{
      cwd:local,env:{HOME:local,PATH:local,PEER:f.home,BIN:f.bin,SHELL:shell,DIGEST:f.digest},encoding:'utf8',timeout:8000});
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout).sources.find((row:any)=>row.source==='ssh:selected');
  };
  expect(collect()).toMatchObject({status:'complete',complete:1,issues:{}});
  const helper=join(f.prefix,'bin','capsule');
  writeFileSync(helper,'#!'+shell+'\necho 0.1.0\n');
  expect(collect()).toMatchObject({status:'complete',complete:1,issues:{}});
  expect(collect()).toMatchObject({status:'complete',complete:1,issues:{}});
  expect(readFileSync(join(f.home,'packages'),'utf8')).toBe(('agent-capsule@'+version+'\n').repeat(2));
  expect(readFileSync(join(f.home,'downloads'),'utf8').trim().split('\n')).toHaveLength(1);
  writeFileSync(helper,'#!'+shell+'\necho 0.1.0\n');
  writeFileSync(join(f.runtime,'bin','npm'),'#!'+shell+'\n[ "$1" = --version ] || exit 1\n');
  expect(collect()).toMatchObject({status:'partial',complete:1,issues:{'remote-setup-failed':1}});
},30000);

test('Bun prepares a private CLI from an isolated registry, including fallback after a Node download failure',async()=>{
  const f=fixture(),pkg=join(f.home,'package');
  const bin={cap:'lib/bin.cjs',capsule:'lib/bin.cjs'};
  mkdirSync(join(pkg,'lib'),{recursive:true});
  writeFileSync(join(pkg,'package.json'),JSON.stringify({name:'agent-capsule',version,bin}));
  writeFileSync(join(pkg,'lib','bin.cjs'),`#!/usr/bin/env node
const fs=require('node:fs');
if(process.argv[2]==='--version')console.log(require('../package.json').version);
else if(process.argv[2]==='setup')fs.appendFileSync(process.env.HOME+'/setup-log','setup');
else console.log(process.argv[2]+' '+fs.readFileSync(0,'utf8').trim());
`,{mode:0o700});
  const body=execFileSync('tar',['-czf','-','-C',f.home,'package']);
  const integrity='sha512-'+createHash('sha512').update(body).digest('base64');
  const registry=Bun.serve({port:0,hostname:'127.0.0.1',fetch(request){
    const url=new URL(request.url);
    if(url.pathname==='/package.tgz')return new Response(body);
    const item={name:'agent-capsule',version,bin,dist:{tarball:url.origin+'/package.tgz',integrity}};
    return Response.json({name:item.name,versions:{[version]:item},'dist-tags':{latest:version}});
  }});
  try{
    for(const fallback of [false,true]){
      const host=fixture();
      if(fallback){
        host.script('curl',`case "$7" in
  *nodejs.org*) exit 7 ;;
  *bun-linux-x64-baseline.zip) cp "$HOME/node.tar.gz" "$6" ;;
  *) exit 8 ;;
esac`);
        host.script('unzip',`mkdir -p "$4/bun-linux-x64-baseline"
"${node}" -e 'require("node:fs").symlinkSync(process.argv[1],process.argv[2])' "${process.execPath}" "$4/bun-linux-x64-baseline/bun"`);
      }else{
        symlinkSync(process.execPath,join(host.bin,'bun'));
        // Upgrade a private npm install on a host that no longer has Node.
        const old=join(host.prefix,'lib','node_modules','agent-capsule');
        mkdirSync(join(old,'lib'),{recursive:true});
        mkdirSync(join(host.prefix,'bin'));
        writeFileSync(join(old,'package.json'),JSON.stringify({name:'agent-capsule',version:'0.1.0',bin}));
        writeFileSync(join(old,bin.cap),'#!/usr/bin/env node\nprocess.exit(1)\n',{mode:0o700});
        for(const name of Object.keys(bin))symlinkSync(join(old,bin.cap),join(host.prefix,'bin',name));
      }
      const command=remoteTransport(true).replace(/expected=[0-9a-f]{64}/g,'expected='+host.digest);
      for(let i=0;i<2;i++){
        const child=Bun.spawn([shell,'-c',command],{cwd:host.home,env:{HOME:host.home,PATH:host.bin,
          BUN_CONFIG_REGISTRY:registry.url.href,npm_config_registry:registry.url.href},stdin:Buffer.from('hello\n'),stdout:'pipe',stderr:'pipe'});
        const [code,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
        expect(code,err).toBe(0);
        expect(out).toBe('transport-stdio hello\n');
      }
      expect(readFileSync(join(host.home,'setup-log'),'utf8')).toBe('setup');
      expect(host.run('. "$HOME/.profile"; cap --version').stdout.trim()).toBe(version);
      expect(existsSync(join(host.prefix,'bin','cap'))).toBe(true);
      expect(existsSync(join(host.prefix,'bun','bun'))).toBe(fallback);
      expect(existsSync(join(host.home,'.bun','install','global'))).toBe(false);
    }
  }finally{registry.stop(true);}
},20000);
