import {accessSync,constants,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {skillLauncher} from '../../history/windows.ts';
import {capsuleHome} from '../../capsule-paths.ts';
import {packageRoot,read,registration} from '../../integration-files.ts';
import {genericSkillFiles} from '../../skill-recipe.ts';
import {setupCapsuleSkills} from '../../skill-setup.ts';
import type {PluginIntegration,SkillContext,SkillIntegration} from '../integration-types.ts';
import {roamTarget} from './target.ts';

const folder='agentcapsule.capsule';
// Publish the manifest last. Roam builds TypeScript facets on startup or
// apply, against the host's own SDK and React.
const names=['package.json','README.md','tsconfig.json','plugin.ts','contract.ts',
  'actions.ts','home.ts','history.ts','inbox.ts','worker.ts','server.ts','web.tsx','plugin.json'];

function installation(state:string){
  const {instance,config,plugins}=roamTarget(state);
  const directory=join(plugins,folder);
  for(const path of [config,plugins,directory]){
    const info=lstatSync(path,{throwIfNoEntry:false});
    if(info && !info.isDirectory())throw new Error('Unexpected Pi Roam plugin directory or symlink');
  }
  if(lstatSync(directory,{throwIfNoEntry:false}) && readdirSync(directory).some(name=>!names.includes(name)))
    throw new Error('The Capsule plugin folder contains independent files');
  // Node cannot execFile a .cmd shim. Bind the same runtime directly on
  // Windows so a palette value never passes through a shell.
  const home=capsuleHome();
  const launcher=process.platform==='win32'
    ?[process.execPath,join(packageRoot,'lib','cli.js')]:[join(home,'bin',skillLauncher())];
  const settings='export const home='+JSON.stringify(home)+';\n'+
    'export const launcher='+JSON.stringify(launcher)+';\n'+
    'export const electron='+Boolean(process.platform==='win32'&&process.versions.electron)+';\n';
  const files=names.map(name=>({
    root:config,parts:['plugins',folder,name],
    text:name==='home.ts'?settings:
      readFileSync(join(packageRoot,'integrations','pi-roam',name),'utf8'),
  }));
  return {instance,directory,files};
}

// Roam's prompt plugin scans the working machine's home, independently of
// XDG_CONFIG_HOME, the server's instance directory and classic Pi's profile.
const skillDirectory=['.config','pi','skills','cap'];
const fallbackMarker='<!-- agent-capsule:roam-fallback -->';
export const roamSkillIntegration={
  kind:'skill',option:'piRoam',healthField:'piRoamSkill',defaultMode:'detected',verifyContents:true,
  setupHint:'With Home folder skills enabled, mention @cap in Pi Roam on this machine.',
  files({userHome,launcher}){
    const files=genericSkillFiles(userHome,skillDirectory,launcher);
    files[0].text=files[0].text.replace(/^name: agent-capsule$/m,'name: cap')+'\n'+fallbackMarker+'\n';
    return files;
  },
} as const satisfies SkillIntegration;

// The dedicated Roam Skill uses the same @cap path and ownership database.
// Leave it in place even when running an older CLI. Setup still checks the
// ownership hash before updating an existing fallback.
export function canInstallRoamFallback(userHome:string){
  try{
    let directory=userHome;
    for(const part of skillDirectory){
      directory=join(directory,part);
      const info=lstatSync(directory,{throwIfNoEntry:false});
      if(!info)return true;
      if(!info.isDirectory())return false;
    }
    const recall=lstatSync(join(directory,'recall'),{throwIfNoEntry:false});
    if(recall && !recall.isDirectory())return false;
    const skill=join(directory,'SKILL.md');
    const info=lstatSync(skill,{throwIfNoEntry:false});
    return !info || info.isFile() && info.size<=1024*1024 && !!read(skill)?.includes(fallbackMarker);
  }catch{return false;}
}

// A personal @cap or guide must not prevent setup of the server panel or
// another client's Skills. Keep this optional pair in its own transaction.
export function installRoamFallback(context:SkillContext){
  const skipped=(reason:string)=>({receipt:registration('skipped',reason),installed:[],existing:[]});
  if(!canInstallRoamFallback(context.userHome))
    return skipped('Kept the existing Pi Roam Skill directory. Use your Skill or the local CLI.');
  try{
    const {installed,existing}=setupCapsuleSkills(roamSkillIntegration.files(context));
    return {installed,existing,receipt:registration(installed.length?'installed':'already-installed',undefined,false)};
  }catch(error){
    return skipped(error instanceof Error?error.message:'Pi Roam Skill installation failed');
  }
}

export const piRoamIntegration={
  kind:'plugin',option:'piRoam',healthField:'piRoamPlugin',defaultMode:'detected',
  setupHint:'Run pi-roam apply for the selected Pi or restart Pi Roam to load Capsule.',
  install(state:string){
    try{
      const {instance,directory,files}=installation(state);
      // Reuse setup's launcher, ownership hashes, per-file atomic publish
      // and rollback. This also creates the launcher for --pi-roam alone.
      const {installed}=setupCapsuleSkills(files);
      return {...registration(installed.length?'installed':'already-installed'),instance,directory};
    }catch(error){
      return registration('skipped',error instanceof Error?error.message:'Pi Roam installation failed');
    }
  },
  healthy(state:string){
    const {files}=installation(state);
    const launcher=join(capsuleHome(),'bin',skillLauncher());
    accessSync(launcher,constants.X_OK);
    return lstatSync(launcher).isFile() && files.every(file=>read(join(file.root,...file.parts))===file.text);
  },
} as const satisfies PluginIntegration;
