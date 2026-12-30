import {execFileSync} from 'node:child_process';
import {executable} from '../host-locations.ts';
import {execCommandSync,probeCommandSync} from '../platform/command.ts';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter,join,resolve} from 'node:path';
import {terminalAnswer} from './confirm.ts';
import {name,packageRoot} from '../integration-files.ts';
import {bunInstall,remotePrefix} from '../transport/ssh/login.ts';
import {updateText,type UpdateResult} from '../update-notifier.ts';

function installLocation(){
  // Skill launchers bind Node by absolute path and can have an empty PATH.
  // Only the SSH package that owns the npm bin link may use its private npm.
  const prefix=resolve(packageRoot,'../../..'),bin=join(prefix,'bin','cap');
  const ownsBin=packageRoot===join(prefix,'lib','node_modules',name) &&
    existsSync(bin) && ['cli.js','bin.cjs'].some(file=>realpathSync(bin)===join(packageRoot,'lib',file));
  const ssh=join(homedir(),remotePrefix),tools=join(prefix,'runtime','bin');
  const node=join(tools,'node'),npm=join(tools,'npm');
  const managed=ownsBin && existsSync(ssh) && realpathSync(ssh)===prefix;
  if(managed && process.versions.bun)return {target:packageRoot,bunPrefix:prefix};
  if(managed && existsSync(node) && realpathSync(node)===process.execPath && existsSync(npm)){
    const env={...process.env,PATH:[tools,process.env.PATH].filter(Boolean).join(delimiter)};
    return {target:packageRoot,prefixArgs:['--prefix',prefix],npm,env};
  }
  const globalNpm=process.platform==='win32'?executable('npm'):'npm';
  if(!globalNpm)throw new Error('Install npm before updating Capsule.');
  const modules=process.platform==='win32'
    ? probeCommandSync(globalNpm,['root','-g'],{encoding:'utf8'}).stdout?.trim()
    : execFileSync(globalNpm,['root','-g'],{encoding:'utf8'}).trim();
  if(!modules)throw new Error('Could not read the active npm global prefix.');
  const target=join(modules,name);
  if(existsSync(target) && realpathSync(target)===packageRoot)return {target,npm:globalNpm,prefixArgs:[] as string[]};
  // A one-off npm --prefix install keeps its own bin link after PATH changes.
  if(ownsBin)return {target:packageRoot,prefixArgs:['--prefix',prefix]};
  throw new Error('The active npm global prefix does not own this CLI. Select its npm and rerun cap update.');
}

export async function offerUpdate(result:UpdateResult,interactive:boolean,yes:boolean,print:(text:string)=>Promise<void>){
  const canInstall=result.updateAvailable && result.source==='cli' && (interactive || yes);
  await print(updateText(result,!canInstall));
  if(!canInstall)return;
  if(!yes){
    const answer=await terminalAnswer('Install Capsule '+result.targetVersion+' and sync integrations now? [y/N] ');
    if(!/^(y|yes)$/i.test(answer))return;
  }
  const {target,prefixArgs,npm='npm',env=process.env,bunPrefix}=installLocation();
  const spec=name+'@'+result.targetVersion;
  if(bunPrefix!==undefined){
    const install=bunInstall(bunPrefix,spec);
    execFileSync(process.execPath,install.args,{stdio:'inherit',env:install.env});
  }else{
    execCommandSync(npm,['install','-g',spec,'--no-fund','--no-audit',...prefixArgs],{stdio:'inherit',env});
  }
  // npm can exit successfully in dry-run mode. Read the newly installed
  // manifest from disk before starting setup in a second process.
  const installed=JSON.parse(readFileSync(join(target,'package.json'),'utf8'));
  if(installed.name!==name || installed.version!==result.targetVersion)
    throw new Error((bunPrefix?'Bun':'npm')+' did not install '+name+'@'+result.targetVersion+'. Check the npm configuration and retry.');
  try{
    const setupArgs=interactive?['setup']:['setup','--json'];
    execFileSync(process.execPath,[join(target,'lib','cli.js'),...setupArgs],{
      stdio:'inherit',env:{...env,CAPSULE_NO_UPDATE_CHECK:'1',CAPSULE_CLI_UPDATED:'1'},
    });
  }catch{
    throw new Error('Installed Capsule '+result.targetVersion+'. Integration setup failed. Rerun cap setup.');
  }
}
