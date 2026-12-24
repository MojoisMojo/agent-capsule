// This entry runs on the SSH host before Capsule is available. Only the
// client's pinned version is passed in. stdout is reserved for the CLI path.
import {spawnSync} from 'node:child_process';
import {accessSync,constants,lstatSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,join,resolve,sep} from 'node:path';
import lt from 'semver/functions/lt';
import valid from 'semver/functions/valid';
import {bunInstall,installLoginCommands,remotePrefix} from './ssh-login.ts';

const home=process.env.HOME!,prefix=join(home,remotePrefix),target=process.argv[1];
const executable=(file:string)=>{
  try{accessSync(file,constants.X_OK);return lstatSync(file).isFile()||lstatSync(file).isSymbolicLink();}
  catch{return false;}
};

function version(cli:string,viaBun=false){
  const result=spawnSync(viaBun?process.execPath:cli,viaBun?[cli,'--version']:['--version'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000});
  if(result.status!==0)throw Error('Could not check the remote Capsule version. '+(result.stderr||'').trim());
  const installed=valid(result.stdout.trim());
  if(!installed)throw Error('Could not identify the remote Capsule version. Check the launcher on the SSH host.');
  return installed;
}

// Early releases did not support --version. Recognize the package behind
// an npm bin link, but never update a system prefix or linked checkout.
function capsulePackage(cli:string){
  try{
    const entry=realpathSync(cli),pkg=dirname(dirname(entry));
    if(!['bin.cjs','cli.js'].some(file=>entry===join(pkg,'lib',file)))return;
    const manifest=JSON.parse(readFileSync(join(pkg,'package.json'),'utf8'));
    const installed=valid(manifest.version);
    if(manifest.name!=='agent-capsule' || !installed)return;
    const dir=realpathSync(resolve(dirname(cli),'..'));
    const owned=dir.startsWith(realpathSync(home)+sep) && pkg===join(dir,'lib','node_modules','agent-capsule')
      && lstatSync(pkg).uid===process.getuid?.();
    return {installed,dir:owned?dir:undefined};
  }catch{/* Other launcher or package layout. */}
}

function prepare(){
  if(!valid(target))throw Error('Invalid local Capsule version.');
  const bun=process.versions.bun;
  if(bun && lt(bun,'1.4.0'))process.exit(42);
  const managed=join(prefix,'bin','capsule'),launcher=join(prefix,'commands','capsule');
  const path=(process.env.PATH||'').split(':').filter(dir=>dir.startsWith('/'));
  const candidates=new Set([
    ...path.map(dir=>join(dir,'capsule')).filter(executable),
    ...path.flatMap(dir=>['cap','agent-go'].map(name=>join(dir,name))).filter(cli=>executable(cli) && capsulePackage(cli)),
    managed,
    join(home,'.capsule','bin','cap'),join(home,'.local','bin','capsule'),
  ]);
  let destination:string|undefined;
  for(const cli of candidates){
    if(cli===launcher || !executable(cli))continue;
    const command=cli===managed && executable(launcher)?launcher:cli;
    const pkg=capsulePackage(cli);
    if(!lt(pkg?.installed??version(command),target)){
      // Bun-only hosts cannot use the npm launcher's env node shebang.
      return bun && pkg?'bun:'+cli:command;
    }
    destination??=pkg?.dir;
  }
  // A working CLI above needs no package manager. Ask the shell for a
  // private Node + npm pair only if an installation is actually necessary.
  if(!bun && spawnSync('npm',['--version'],{stdio:'ignore'}).status!==0)process.exit(42);
  const dir=bun?prefix:destination??prefix,spec='agent-capsule@'+target;
  const {args,env}=bun?bunInstall(dir,spec):{
    args:['install','-g','--prefix',dir,'--ignore-scripts','--no-audit','--no-fund',spec],env:process.env};
  const result=spawnSync(bun?process.execPath:'npm',args,{env,stdio:['ignore',2,2]});
  const installed=join(dir,'bin','capsule');
  if(result.status!==0 || version(installed,!!bun)!==target)
    throw Error('Remote Capsule installation failed. Check the npm registry and permissions on the SSH host.');
  if(dir===prefix){
    try{installLoginCommands(home);}
    catch{throw Error('Remote Capsule was installed. Check the login profile, add ~/'+remotePrefix+'/commands to PATH and run cap setup on the SSH host.');}
  }
  const cli=dir===prefix?launcher:installed;
  if(spawnSync(cli,['setup','--json'],{stdio:['ignore','ignore',2]}).status!==0){
    const command=dir===prefix?'~/'+remotePrefix+'/commands/capsule':'capsule';
    throw Error('Remote Capsule was installed but setup failed. Resolve the error and run '+command+' setup on the SSH host.');
  }
  return cli;
}

try{process.stdout.write(prepare());}
catch(error){
  console.error(error instanceof Error?error.message:'Remote Capsule setup failed.');
  process.exitCode=1;
}
