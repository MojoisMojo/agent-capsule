import {accessSync,constants,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {capsuleHome} from './cli-paths.ts';
import {hostLocation} from './host-locations.ts';
import {read,registration,type Registration} from './integration-files.ts';
import {harnessCatalog,registeredHarnesses,type Harness} from './harnesses/catalog.ts';
import {hostIntegrations} from './harnesses/install-registry.ts';
import type {SkillFile,HostIntegration} from './harnesses/integration-types.ts';
import {setupCapsuleSkills} from './skill-setup.ts';
import {configuredDshProfile,dshLiveProfiles,selectDshProfile,type DshProfile} from './dsh-inbox.ts';
export {dshDesktopRunning} from './harnesses/dsh/profile-lock.ts';

type Integration=(typeof hostIntegrations)[Harness];
type SetupOptions=Partial<Record<Integration['option'],boolean>> & {developmentCheckout?:boolean;dshProfile?:DshProfile};
const launcher=()=>join(capsuleHome(),'bin','cap');
const skillFilePath=(file:SkillFile)=>join(file.root,...file.parts);

export function setupCapsule(options:SetupOptions={}){
  const command=launcher();
  const userHome=process.env.HOME || homedir();
  const defaults=!options.dshProfile && registeredHarnesses.every(id=>!options[hostIntegrations[id].option]);
  const dshLocation=hostLocation('dsh');
  const wantsDsh=options.dshDesktop || options.dshProfile || defaults && dshLocation.detected;
  const dshProfile=wantsDsh ? options.dshProfile ?? (options.dshDesktop?'desktop':configuredDshProfile(dshLocation.state) ??
    (dshLiveProfiles(dshLocation.state).length?selectDshProfile(dshLocation.state):dshLocation.app?'desktop':dshLocation.binary?'web':'desktop')) : undefined;
  const configurations=registeredHarnesses.map(id=>{
    const integration=hostIntegrations[id];
    const {detected,state}=hostLocation(id);
    const selected=id==='dsh' && !!options.dshProfile || options[integration.option] || defaults && (integration.defaultMode==='always' || detected);
    const files=selected && integration.kind==='skill' ? integration.files({userHome,state,launcher:command}):[];
    return {id,integration,state,selected,files};
  });
  // Detect every host before creating any directories. One ownership transaction
  // claims the launcher and every selected Skill/alias across host homes.
  const files=configurations.flatMap(c=>c.files);
  const skills=files.length ? setupCapsuleSkills(files):{command,installed:[] as string[],existing:[] as string[]};
  const hosts={} as Record<Harness,Registration>;
  for(const {id,integration,state,selected,files} of configurations){
    if(!selected){hosts[id]=registration('skipped');continue;}
    hosts[id]=id==='dsh'?hostIntegrations.dsh.install(state,!!options.developmentCheckout,dshProfile):integration.kind==='plugin'
      ? integration.install(state,!!options.developmentCheckout)
      : registration(files.some(file=>skills.installed.includes(skillFilePath(file)))?'installed':'already-installed');
  }
  // Keep the original named receipts for callers of the v1 CLI.
  return {...skills,hosts,antigravity:hosts.antigravity,dshDesktop:hosts.dsh,pi:hosts.pi,dshProfile};
}

export function setupText(result:ReturnType<typeof setupCapsule>){
  const lines:string[]=[];
  for(const id of registeredHarnesses){
    const item=result.hosts[id];
    if(item.status==='skipped' && !item.reason)continue;
    const config=hostIntegrations[id];
    const hint=item.reason ?? (id==='dsh' && result.dshProfile==='web' && item.restartRequired?'Start dsh --profile web to load /cap.':config.kind==='skill'||item.restartRequired ? config.setupHint:'');
    lines.push([harnessCatalog[id].displayName+' — '+item.status+'.',hint].filter(Boolean).join(' '));
  }
  return lines.join('\n').trim();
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
  let profile:DshProfile|undefined;
  const dshPlugin=safe(()=>{profile=selectDshProfile(dshHome);return hostIntegrations.dsh.healthy(dshHome,profile);});
  return {launcherPath:safe(()=>{accessSync(path,constants.X_OK);return statSync(path).isFile();}),...statuses,dshProfile:profile,dshPlugin};
}
