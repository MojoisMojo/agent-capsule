import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {terminalAnswer} from './cli-confirm.ts';
import {name,packageRoot} from './integration-files.ts';
import {updateText,type UpdateResult} from './update-notifier.ts';

function npmInstallLocation(){
  const modules=execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim();
  const target=join(modules,name);
  if(existsSync(target) && realpathSync(target)===packageRoot)return {target,prefixArgs:[] as string[]};
  // A one-off npm --prefix install keeps its own bin link after PATH changes.
  const prefix=resolve(packageRoot,'../../..'),bin=join(prefix,'bin','cap');
  if(packageRoot===join(prefix,'lib','node_modules',name) &&
    existsSync(bin) && realpathSync(bin)===join(packageRoot,'lib','cli.js'))
    return {target:packageRoot,prefixArgs:['--prefix',prefix]};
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
  const {target,prefixArgs}=npmInstallLocation();
  execFileSync('npm',['install','-g',name+'@'+result.targetVersion,'--no-fund','--no-audit',...prefixArgs],{stdio:'inherit'});
  // npm can exit successfully in dry-run mode. Read the newly installed
  // manifest from disk before starting setup in a second process.
  const installed=JSON.parse(readFileSync(join(target,'package.json'),'utf8'));
  if(installed.name!==name || installed.version!==result.targetVersion)
    throw new Error('npm did not install '+name+'@'+result.targetVersion+'. Check the npm configuration and retry.');
  try{
    const setupArgs=interactive?['setup']:['setup','--json'];
    execFileSync(process.execPath,[join(target,'lib','cli.js'),...setupArgs],{
      stdio:'inherit',env:{...process.env,CAPSULE_NO_UPDATE_CHECK:'1',CAPSULE_CLI_UPDATED:'1'},
    });
  }catch{
    throw new Error('Installed Capsule '+result.targetVersion+'. Integration setup failed. Rerun cap setup.');
  }
}
