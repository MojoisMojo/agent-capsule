import {accessSync,constants,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {capsuleHome} from '../../capsule-paths.ts';
import {packageRoot,read,registration} from '../../integration-files.ts';
import {piRoamSkill} from '../../skill-recipe.ts';
import {setupCapsuleSkills} from '../../skill-setup.ts';
import type {PluginIntegration,SkillIntegration} from '../integration-types.ts';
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
  const files=names.map(name=>({
    root:config,parts:['plugins',folder,name],
    text:name==='home.ts'?'export const home='+JSON.stringify(capsuleHome())+';\n':
      readFileSync(join(packageRoot,'integrations','pi-roam',name),'utf8'),
  }));
  return {instance,directory,files};
}

// Roam's prompt plugin scans the working machine's home, independently of
// XDG_CONFIG_HOME, the server's instance directory and classic Pi's profile.
export const roamSkillIntegration={
  kind:'skill',option:'piRoam',healthField:'piRoamSkill',defaultMode:'detected',verifyContents:true,
  setupHint:'Mention @cap in Pi Roam on this machine.',
  files({userHome,launcher}){
    return [{root:userHome,parts:['.config','pi','skills','cap','SKILL.md'],text:piRoamSkill(launcher)}];
  },
} as const satisfies SkillIntegration;

export const piRoamIntegration={
  kind:'plugin',option:'piRoam',healthField:'piRoamPlugin',defaultMode:'detected',
  setupHint:'Run pi-roam apply for the selected Pi or restart Pi Roam. Mention @cap on this machine.',
  install(state:string){
    try{
      const {instance,directory,files}=installation(state);
      // Reuse setup's launcher, ownership hashes, per-file atomic publish
      // and rollback. This also creates the launcher for --pi-roam alone.
      const skills=roamSkillIntegration.files({state,userHome:process.env.HOME||homedir(),launcher:join(capsuleHome(),'bin','cap')});
      const {installed}=setupCapsuleSkills([...skills,...files]);
      return {...registration(installed.length?'installed':'already-installed'),instance,directory};
    }catch(error){
      return registration('skipped',error instanceof Error?error.message:'Pi Roam installation failed');
    }
  },
  healthy(state:string){
    const {files}=installation(state);
    const launcher=join(capsuleHome(),'bin','cap');
    accessSync(launcher,constants.X_OK);
    return lstatSync(launcher).isFile() && files.every(file=>read(join(file.root,...file.parts))===file.text);
  },
} as const satisfies PluginIntegration;
