import {execFileSync} from 'node:child_process';
import {existsSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {terminalAnswer} from './cli-confirm.ts';
import {name,packageRoot} from './integration-files.ts';
import {updateText,type UpdateResult} from './update-notifier.ts';

export async function offerUpdate(result:UpdateResult,interactive:boolean,yes:boolean,print:(text:string)=>Promise<void>){
  const canInstall=result.updateAvailable && result.source==='cli' && (interactive || yes);
  await print(updateText(result,!canInstall));
  if(!canInstall)return;
  if(!yes){
    const answer=await terminalAnswer('Install Capsule '+result.targetVersion+' and sync integrations now? [y/N] ');
    if(!/^(y|yes)$/i.test(answer))return;
  }
  // PATH may select npm from a different Node installation than this launcher.
  const modules=execFileSync('npm',['root','-g'],{encoding:'utf8'}).trim();
  const target=join(modules,name);
  if(!existsSync(target) || realpathSync(target)!==packageRoot)
    throw new Error('The active npm global prefix does not own this CLI. Select its npm and rerun cap update.');
  execFileSync('npm',['install','-g',name+'@'+result.targetVersion,'--no-fund','--no-audit'],{stdio:'inherit'});
  try{
    const setupArgs=interactive?['setup']:['setup','--json'];
    execFileSync(process.execPath,[join(target,'lib','cli.js'),...setupArgs],{
      stdio:'inherit',env:{...process.env,CAPSULE_NO_UPDATE_CHECK:'1'},
    });
  }catch{
    throw new Error('Installed Capsule '+result.targetVersion+'. Integration setup failed. Rerun cap setup.');
  }
}
