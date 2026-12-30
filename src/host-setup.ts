import {displayText,pairs,theme,type Display,type Pair} from './cli-ui.ts';
import {accessSync,constants,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {capsuleHome} from './capsule-paths.ts';
import {hostLocation} from './host-locations.ts';
import {read,registration,type Registration} from './integration-files.ts';
import {harnessCatalog,harnessHome,type Harness} from './harnesses/catalog.ts';
import {hostIntegrations,installableHarnesses} from './harnesses/install-registry.ts';
import {canInstallRoamFallback,installRoamFallback,roamSkillIntegration} from './harnesses/pi-roam/integration.ts';
import type {SkillFile,HostIntegration,SkillIntegration} from './harnesses/integration-types.ts';
import {setupCapsuleSkills} from './skill-setup.ts';
import {checkDshProfile,detectDshProfiles,type DshVersionProbe} from './harnesses/dsh/integration.ts';
import type {DshProfile} from './dsh-inbox.ts';
export {dshDesktopRunning} from './harnesses/dsh/profile-lock.ts';

type Integration=(typeof hostIntegrations)[keyof typeof hostIntegrations];
type SetupOptions=Partial<Record<Integration['option'],boolean>> & {developmentCheckout?:boolean;dshProfile?:DshProfile};
import {skillLauncher} from './history/windows.ts';
const launcher=()=>join(capsuleHome(),'bin',skillLauncher());
const skillFilePath=(file:SkillFile)=>join(file.root,...file.parts);

// Upgrades must not discover new clients, register plugins, or trust arbitrary
// destinations from an old receipt. Derive the allowed paths just as setup does.
export function refreshInstalledSkills(){
  const command=launcher(),userHome=process.env.HOME || homedir();
  const files=installableHarnesses.flatMap(id=>{
    const integration:HostIntegration=id==='pi-roam' && canInstallRoamFallback(userHome)
      ?roamSkillIntegration:hostIntegrations[id];
    return integration.kind==='skill'
      ? integration.files({state:harnessHome(id),userHome,launcher:command}):[];
  });
  return setupCapsuleSkills(files,'refresh').installed.length;
}

export function setupCapsule(options:SetupOptions={}){
  const command=launcher();
  const userHome=process.env.HOME || homedir();
  const defaults=!options.dshProfile && installableHarnesses.every(id=>!options[hostIntegrations[id].option]);
  const dshHome=hostLocation('dsh').state;
  const detectedDsh=detectDshProfiles(dshHome);
  const desktop=options.dshDesktop||options.dshProfile==='desktop'||defaults&&detectedDsh.desktop;
  const web=options.dshProfile==='web'||defaults&&detectedDsh.web;
  const configurations=installableHarnesses.map(id=>{
    const integration:HostIntegration=hostIntegrations[id];
    const {detected,state}=hostLocation(id);
    const selected=options[hostIntegrations[id].option] ||
      options.skills && integration.kind==='skill' && detected ||
      defaults && (integration.defaultMode==='always' || detected);
    const files=selected && integration.kind==='skill' ? integration.files({userHome,state,launcher:command}):[];
    return {id,integration,state,selected,files,detected};
  });
  // Detect every host before creating any directories. One ownership transaction
  // claims the launcher and selected dedicated Skills/aliases across host homes.
  const files=configurations.flatMap(c=>c.files);
  const skills=files.length ? setupCapsuleSkills(files):{command,installed:[] as string[],existing:[] as string[]};
  const dshDesktop=desktop?hostIntegrations.dsh.install(dshHome,!!options.developmentCheckout,'desktop',detectedDsh):registration('skipped');
  const dshWeb=web?hostIntegrations.dsh.install(dshHome,!!options.developmentCheckout,'web',detectedDsh):registration('skipped');
  // Older clients read one profile and its matching hosts.dsh receipt.
  const dshProfile:DshProfile|undefined=web&&(!desktop||dshDesktop.status==='skipped')?'web':desktop?'desktop':undefined;
  const hosts={} as Record<keyof typeof hostIntegrations,Registration & {skillOnly?:true;skill?:Registration}>;
  for(const {id,integration,state,selected,files,detected} of configurations){
    if(id==='dsh'){hosts.dsh=dshProfile==='web'?dshWeb:dshDesktop;continue;}
    if(id==='pi-roam' && (selected || options.skills && detected)){
      const fallback=installRoamFallback({state,userHome,launcher:command});
      skills.installed.push(...fallback.installed);
      skills.existing.push(...fallback.existing.filter(path=>!skills.installed.includes(path) && !skills.existing.includes(path)));
      hosts[id]=selected
        ? {...hostIntegrations[id].install(state),skill:fallback.receipt}
        : {...fallback.receipt,skillOnly:true};
      continue;
    }
    if(!selected||integration.kind==='none'){hosts[id]=registration('skipped');continue;}
    hosts[id]=integration.kind==='plugin'
      ? integration.install(state,!!options.developmentCheckout)
      : registration(files.some(file=>skills.installed.includes(skillFilePath(file)))?'installed':'already-installed');
  }
  // Keep the original named receipts for callers of the v1 CLI.
  return {...skills,hosts,antigravity:hosts.antigravity,dshDesktop,dshWeb,pi:hosts.pi,piRoam:hosts['pi-roam'],dshProfile};
}

export function integrationsCurrent(result:ReturnType<typeof setupCapsule>){
  const {dsh:legacy,...hosts}=result.hosts;
  const selected=[...Object.values(hosts),...(result.piRoam.skill?[result.piRoam.skill]:[]),result.dshDesktop,result.dshWeb]
    .filter(item=>item.status!=='skipped'||(item.reason&&!item.disabled));
  return selected.length>0 && selected.every(item=>item.status==='already-installed'&&!item.reason);
}

export function setupText(result:ReturnType<typeof setupCapsule>,view:Display={}){
  const lines:string[]=[],rows:Pair[]=[],actions:string[]=[];
  const t=theme(view.color);
  const addAction=(key:'dshDesktop'|'dshWeb'|'pi'|Harness,label:string,item:Registration)=>{
    if(item.disabled || (item.status!=='locked' && !(item.status==='skipped' && item.reason)))return;
    if(key==='dshDesktop'){
      actions.push(item.status==='locked'
        ? '→ DeepSeek Harness Desktop: Quit DSH Desktop fully and rerun "cap setup --dsh-desktop" (or use Plugins → Add Plugin). Never delete the lock file manually.'
        : '→ DeepSeek Harness Desktop: Follow the hint above and rerun "cap setup --dsh-desktop", or use Plugins → Add Plugin.');
    }else if(key==='dshWeb'){
      actions.push('→ DeepSeek Harness Web: Follow the hint above and rerun "cap setup --dsh-profile web".');
    }else if(key==='pi'){
      actions.push(item.status==='locked'
        ? '→ Pi: Wait for the settings lock to clear and rerun "cap setup --pi" (or run "pi install npm:agent-capsule").'
        : '→ Pi: Follow the hint above and rerun "cap setup --pi".');
    }else{
      const flag=key==='codex'||key==='claude'?'--skills':'--'+key;
      actions.push(`→ ${label}: Follow the hint above and rerun "cap setup ${flag}".`);
    }
  };
  for(const id of installableHarnesses){
    const name=harnessCatalog[id].displayName;
    const report=(key:'dshDesktop'|'dshWeb'|Harness,label:string,item:Registration,config:HostIntegration=hostIntegrations[id])=>{
      if(item.status==='skipped' && !item.reason)return;
      if(config!==roamSkillIntegration)addAction(key,label,item);
      const hint=item.reason ?? (config.kind==='skill'||item.restartRequired?config.setupHint:'');
      if(view.columns){
        const mark=item.status==='locked'?'!':item.status==='skipped'?'·':'✓';
        rows.push([(mark==='·'?t.dim(mark):t.status(mark))+' '+label,[item.status,displayText(hint)].filter(Boolean).join(' · ')]);
      }else lines.push([label+' — '+item.status+'.',displayText(hint)].filter(Boolean).join(' '));
    };
    if(id==='dsh'){
      report('dshDesktop',name+' Desktop',result.dshDesktop);
      report('dshWeb',name+' Web',result.dshWeb);
    }else if(id==='pi-roam'){
      if(!result.piRoam.skillOnly)report(id,name,result.piRoam);
      const skill=result.piRoam.skillOnly?result.piRoam:result.piRoam.skill;
      if(skill)report(id,name+' Skill',skill,roamSkillIntegration);
    }else report(id,name,result.hosts[id]);
  }
  if(view.columns)lines.push(...pairs(rows,view.columns,text=>text));
  if(actions.length){
    if(lines.length)lines.push('');
    lines.push(...actions.map(t.status),t.status('→ Run "cap doctor" after resolving the items above to verify.'));
  }
  return lines.join('\n')||'No supported clients detected.';
}
export function integrationStatus(dshProbe?:DshVersionProbe){
  const path=launcher(),userHome=process.env.HOME || homedir();
  const safe=(check:()=>boolean)=>{try{return check();}catch{return false;}};
  const skillHealthy=(integration:SkillIntegration,state:string)=>{
    const files=integration.files({state,userHome,launcher:path});
    return files.length>0 && files.every(file=>{
      const target=skillFilePath(file);
      return integration.verifyContents ? read(target)===file.text : !!statSync(target,{throwIfNoEntry:false})?.isFile();
    });
  };
  const statuses={} as Record<Integration['healthField'],boolean>;
  for(const id of installableHarnesses){
    if(id==='dsh')continue;
    const configuration:HostIntegration=hostIntegrations[id];
    if(configuration.kind==='none')continue;
    statuses[hostIntegrations[id].healthField]=safe(()=>{
      const {state}=hostLocation(id);
      if(configuration.kind==='plugin')return configuration.healthy(state);
      return skillHealthy(configuration,state);
    });
  }
  const dshHome=hostLocation('dsh').state,targets=detectDshProfiles(dshHome);
  const issues:Partial<Record<DshProfile,string>>={};
  const check=(profile:DshProfile)=>safe(()=>{
    const result=checkDshProfile(dshHome,profile,targets,dshProbe);
    if(result.reason)issues[profile]=result.reason;
    return result.configured;
  });
  statuses.dshDesktopPlugin=check('desktop');
  const dshWebPlugin=check('web');
  // A broken Web-only installation still needs to be identified as Web.
  const profile=targets.live[0]??(!statuses.dshDesktopPlugin&&(dshWebPlugin||issues.web)?'web':'desktop');
  const dshPlugin=profile==='web'?dshWebPlugin:statuses.dshDesktopPlugin;
  const piRoamSkill=safe(()=>canInstallRoamFallback(userHome) && skillHealthy(roamSkillIntegration,harnessHome('pi-roam')));
  return {launcherPath:safe(()=>{accessSync(path,constants.X_OK);return statSync(path).isFile();}),...statuses,piRoamSkill,dshWebPlugin,dshProfile:profile,dshPlugin,
    ...(Object.keys(issues).length?{dshIssues:issues}:{})};
}
