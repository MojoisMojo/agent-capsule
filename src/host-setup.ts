import {displayText,pairs,theme,type Display,type Pair} from './cli-ui.ts';
import {accessSync,constants,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {capsuleHome} from './cli-paths.ts';
import {hostLocation} from './host-locations.ts';
import {read,registration,type Registration} from './integration-files.ts';
import {harnessCatalog,harnessHome,registeredHarnesses,type Harness} from './harnesses/catalog.ts';
import {hostIntegrations} from './harnesses/install-registry.ts';
import type {SkillFile,HostIntegration} from './harnesses/integration-types.ts';
import {setupCapsuleSkills} from './skill-setup.ts';
import {detectDshProfiles} from './harnesses/dsh/integration.ts';
import {dshLiveProfiles,type DshProfile} from './dsh-inbox.ts';
export {dshDesktopRunning} from './harnesses/dsh/profile-lock.ts';

type Integration=(typeof hostIntegrations)[Harness];
type SetupOptions=Partial<Record<Integration['option'],boolean>> & {developmentCheckout?:boolean;dshProfile?:DshProfile};
const launcher=()=>join(capsuleHome(),'bin','cap');
const skillFilePath=(file:SkillFile)=>join(file.root,...file.parts);

// Upgrades must not discover new clients, register plugins, or trust arbitrary
// destinations from an old receipt. Derive the allowed paths just as setup does.
export function refreshInstalledSkills(){
  const command=launcher(),userHome=process.env.HOME || homedir();
  const files=registeredHarnesses.flatMap(id=>{
    const integration:HostIntegration=hostIntegrations[id];
    return integration.kind==='skill'
      ? integration.files({state:harnessHome(id),userHome,launcher:command}):[];
  });
  return setupCapsuleSkills(files,'refresh').installed.length;
}

export function setupCapsule(options:SetupOptions={}){
  const command=launcher();
  const userHome=process.env.HOME || homedir();
  const defaults=!options.dshProfile && registeredHarnesses.every(id=>!options[hostIntegrations[id].option]);
  const dshHome=hostLocation('dsh').state;
  const detectedDsh=detectDshProfiles(dshHome);
  const desktop=options.dshDesktop||options.dshProfile==='desktop'||defaults&&detectedDsh.desktop;
  const web=options.dshProfile==='web'||defaults&&detectedDsh.web;
  const configurations=registeredHarnesses.map(id=>{
    const integration:HostIntegration=hostIntegrations[id];
    const {detected,state}=hostLocation(id);
    const selected=options[hostIntegrations[id].option] || defaults && (integration.defaultMode==='always' || detected);
    const files=selected && integration.kind==='skill' ? integration.files({userHome,state,launcher:command}):[];
    return {id,integration,state,selected,files};
  });
  // Detect every host before creating any directories. One ownership transaction
  // claims the launcher and every selected Skill/alias across host homes.
  const files=configurations.flatMap(c=>c.files);
  const skills=files.length ? setupCapsuleSkills(files):{command,installed:[] as string[],existing:[] as string[]};
  const dshDesktop=desktop?hostIntegrations.dsh.install(dshHome,!!options.developmentCheckout,'desktop',detectedDsh):registration('skipped');
  const dshWeb=web?hostIntegrations.dsh.install(dshHome,!!options.developmentCheckout,'web',detectedDsh):registration('skipped');
  // Older clients read one profile and its matching hosts.dsh receipt.
  const dshProfile:DshProfile|undefined=web&&(!desktop||dshDesktop.status==='skipped')?'web':desktop?'desktop':undefined;
  const hosts={} as Record<Harness,Registration>;
  for(const {id,integration,state,selected,files} of configurations){
    if(id==='dsh'){hosts.dsh=dshProfile==='web'?dshWeb:dshDesktop;continue;}
    if(!selected){hosts[id]=registration('skipped');continue;}
    hosts[id]=integration.kind==='plugin'
      ? integration.install(state,!!options.developmentCheckout)
      : registration(files.some(file=>skills.installed.includes(skillFilePath(file)))?'installed':'already-installed');
  }
  // Keep the original named receipts for callers of the v1 CLI.
  return {...skills,hosts,antigravity:hosts.antigravity,dshDesktop,dshWeb,pi:hosts.pi,dshProfile};
}

export function setupText(result:ReturnType<typeof setupCapsule>,view:Display={}){
  const lines:string[]=[],rows:Pair[]=[];
  const t=theme(view.color);
  for(const id of registeredHarnesses){
    const config=hostIntegrations[id],name=harnessCatalog[id].displayName;
    const report=(label:string,item:Registration)=>{
      if(item.status==='skipped' && !item.reason)return;
      const hint=item.reason ?? (config.kind==='skill'||item.restartRequired?config.setupHint:'');
      if(view.columns){
        const mark=item.status==='locked'?'!':item.status==='skipped'?'·':'✓';
        rows.push([(mark==='·'?t.dim(mark):t.status(mark))+' '+label,[item.status,displayText(hint)].filter(Boolean).join(' · ')]);
      }else lines.push([label+' — '+item.status+'.',displayText(hint)].filter(Boolean).join(' '));
    };
    if(id==='dsh'){
      report(name+' Desktop',result.dshDesktop);
      report(name+' Web',result.dshWeb);
    }else report(name,result.hosts[id]);
  }
  if(view.columns)lines.push(...pairs(rows,view.columns,text=>text));
  return lines.join('\n')||'No supported clients detected.';
}
export function integrationStatus(){
  const path=launcher(),userHome=process.env.HOME || homedir();
  const safe=(check:()=>boolean)=>{try{return check();}catch{return false;}};
  const statuses={} as Record<Integration['healthField'],boolean>;
  for(const id of registeredHarnesses){
    const configuration:HostIntegration=hostIntegrations[id];
    statuses[hostIntegrations[id].healthField]=safe(()=>{
      const {state}=hostLocation(id);
      if(configuration.kind==='plugin')return configuration.healthy(state);
      const files=configuration.files({state,userHome,launcher:path});
      return files.length>0 && files.every(file=>{
        const target=skillFilePath(file);
        return configuration.verifyContents ? read(target)===file.text : !!statSync(target,{throwIfNoEntry:false})?.isFile();
      });
    });
  }
  const dshHome=hostLocation('dsh').state;
  const dshWebPlugin=safe(()=>hostIntegrations.dsh.healthy(dshHome,'web'));
  const profile=dshLiveProfiles(dshHome)[0]??(!statuses.dshDesktopPlugin&&dshWebPlugin?'web':'desktop');
  const dshPlugin=profile==='web'?dshWebPlugin:statuses.dshDesktopPlugin;
  return {launcherPath:safe(()=>{accessSync(path,constants.X_OK);return statSync(path).isFile();}),...statuses,dshWebPlugin,dshProfile:profile,dshPlugin};
}
