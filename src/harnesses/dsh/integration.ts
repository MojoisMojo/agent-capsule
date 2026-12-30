// DesktopProjectManager owns the profile lock. The package manager also records
// an active installation separately in .plugin-manager/run.json.
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readlinkSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {parse} from 'acorn';
import {randomUUID} from 'node:crypto';
import {execCommandSync} from '../../platform/command.ts';
import {executable,hostLocation,hostVersion,isExecutable} from '../../host-locations.ts';
import {dshLiveProfiles,dshProfile,type DshProfile} from '../../dsh-inbox.ts';
import {dirname,join,resolve,sep} from 'node:path';
import {isSeq,parseDocument} from 'yaml';
import {alreadyInstalled,cliVersion,disabledRegistration,json,name,needsUpgrade,object,packageRoot,pluginVersion,read,registration,updateMessage,writeAtomic,type Registration} from '../../integration-files.ts';
import type {PluginIntegration} from '../integration-types.ts';
import {alive,dshDesktopRunning} from './profile-lock.ts';

function livePackageRun(profile:string){
  const text=read(join(profile,'.plugin-manager','run.json'));
  if(text===undefined)return false;
  try{
    const {pid,grouped}=JSON.parse(text);
    if(!Number.isSafeInteger(pid) || pid<=0 || typeof grouped!=='boolean')return true;
    return alive(grouped && process.platform!=='win32'?-pid:pid);
  }catch{return true;}
}
function patchDisabled(text:string){
  const doc=parseDocument(text,{customTags:[{tag:'tag:yaml.org,2002:js',resolve:(value:string)=>value}]});
  if(doc.errors.length || !isSeq(doc.contents))throw new Error('Invalid DSH cordis.patch.yml: '+(doc.errors[0]?.message ?? 'expected a patch list'));
  // A bundle insertion is enabled by default. The final matching override wins.
  const entries=doc.toJS();
  let disabled=false;
  for(const row of entries){
    if(row?.id===name && !row.insert && (!row.name || row.name===name+'/dsh') && 'disabled' in row)
      disabled=!!row.disabled;
  }
  return disabled;
}
function dshManifest(profile:string,profileName:DshProfile='desktop'){
  const path=join(profile,'package.json'),text=read(path);
  // DesktopProjectManager initializes the Desktop profile from PROFILE_TEMPLATES.web.
  const manifest=object(text===undefined?{name:'dsh-profile-'+profileName,private:true,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}}}:JSON.parse(text),path);
  const dsh=object(manifest.dsh ?? {},path),cfg=object(dsh.profile ?? {},path);
  const bundles:unknown=cfg.bundles ?? [];
  if(!Array.isArray(bundles) || !bundles.every(item=>typeof item==='string'))throw new Error('Invalid dsh.profile.bundles in '+path);
  const deps=object(manifest.dependencies ?? {},path);
  return {path,text,manifest,dsh,cfg,bundles,deps};
}
function installedPackage(link:string){
  try{const m=JSON.parse(readFileSync(join(link,'package.json'),'utf8'));
    return m.name===name && typeof m.dsh?.bundle?.patch==='string' && existsSync(join(link,m.dsh.bundle.patch)) && existsSync(join(link,'lib/dsh.js'));
  }catch{return false;}
}
function replaceDirectoryLink(path:string,target:string){
  const staged=join(dirname(path),'.capsule-link-'+randomUUID());
  try{
    symlinkSync(target,staged,'dir');
    renameSync(staged,path);
  }finally{rmSync(staged,{force:true});}
}
// Only dev:install owns a source link and can bootstrap a local test profile.
function linkDevelopmentCheckout(home:string):Registration{
  const profile=join(home,'profiles','desktop'),lock=join(profile,'lock');
  mkdirSync(profile,{recursive:true,mode:0o700});
  let fd:number;
  try{
    fd=openSync(lock,'wx',0o600);
  }catch(error){
    if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
    // Only DSH owns stale profile-lock recovery. Two independent unlink/wx
    // takeovers can otherwise remove each other's freshly acquired PID lock.
    const active=dshDesktopRunning(home);
    if(active && !livePackageRun(profile)){
      const {bundles,deps}=dshManifest(profile),link=join(profile,'node_modules',name);
      const patch=read(join(profile,'cordis.patch.yml')) ?? '[]\n';
      if(deps[name]==='link:'+packageRoot && bundles.includes(name) && existsSync(link)
        && realpathSync(link)===packageRoot && !patchDisabled(patch))
        return {status:'already-installed',restartRequired:true};
    }
    return registration('locked',active?'DSH Desktop is using this profile. Close it and rerun setup.':
      'DSH profile lock needs recovery. Open and close DSH Desktop once, then rerun setup.');
  }
  try{
    writeFileSync(fd,String(process.pid)+'\n');fsyncSync(fd);
    if(livePackageRun(profile))return registration('locked','A DSH package operation is still running in this profile. Wait for it to finish, then rerun cap setup --dsh-desktop (or install in-app via Plugins → Add Plugin).');
    const {path,text,manifest,dsh,cfg,bundles,deps}=dshManifest(profile);
    const modules=join(profile,'node_modules'),link=join(modules,name);
    const patchPath=join(profile,'cordis.patch.yml'),patch=read(patchPath);
    if((Object.hasOwn(deps,name) && !bundles.includes(name)) || patchDisabled(patch??'[]'))return disabledPlugin();
    const linked=lstatSync(link,{throwIfNoEntry:false});
    const previousLink=linked?.isSymbolicLink()?readlinkSync(link):undefined;
    const declared=deps[name];
    const managed=previousLink!==undefined && typeof declared==='string' && declared.startsWith('link:')
      && resolve(modules,previousLink)===resolve(profile,declared.slice(5));
    const npmInstall=!!linked && installedPackage(link) && (previousLink===undefined || resolve(modules,previousLink)!==packageRoot);
    const rebind=(managed && resolve(modules,previousLink!)!==packageRoot) || npmInstall;
    const pin=declared!=='link:'+packageRoot;
    if(linked && !installedPackage(link) && !(rebind && !existsSync(link)))
      throw new Error('DSH profile contains an unrelated or incomplete package at '+link+'. Repair or remove it in the DSH plugin manager, then retry.');
    const selected=bundles.includes(name);
    if(linked && !rebind && !pin && selected && declared)return registration('already-installed');
    manifest.dependencies={...deps,[name]:linked && !rebind && !pin && declared?declared:'link:'+packageRoot};
    manifest.dsh={...dsh,profile:{...cfg,bundles:selected?bundles:[...bundles,name]}};
    mkdirSync(modules,{recursive:true});
    if(!lstatSync(modules).isDirectory())throw new Error('Expected a real DSH node_modules directory: '+modules);
    let newLink=false,rebound=false,patchWritten=false,backup:string|undefined;
    try{
      if(!linked){symlinkSync(packageRoot,link,'dir');newLink=true;}
      if(rebind){
        // pnpm usually leaves a symlink. Preserve an unpacked npm installation
        // next to the profile so a failed switch can restore the directory.
        if(linked?.isDirectory()){
          backup=join(profile,'.capsule-previous-'+randomUUID());
          renameSync(link,backup);
        }
        replaceDirectoryLink(link,packageRoot);rebound=true;
      }
      if(patch===undefined){writeAtomic(patchPath,'[]\n');patchWritten=true;}
      writeAtomic(path,json(manifest));
    }catch(error){
      if(patchWritten)rmSync(patchPath);
      if(backup){
        if(rebound)rmSync(link);
        renameSync(backup,link);
      }else if(rebound)replaceDirectoryLink(link,previousLink!);
      if(newLink)rmSync(link);
      throw error;
    }
    return registration('installed',backup?'Previous package directory: '+backup:undefined);
  }finally{closeSync(fd);rmSync(lock);}
}

// DSH 0.3 moved canonicalHeader out of dsh-session. Inspect the installed
// entry without executing third-party code or assuming it matches this CLI.
function importsLegacyHeader(entry:string){
  const info=lstatSync(entry);
  // Limit inspection of untrusted profile contents, including pipes and oversized files.
  if(!info.isFile()||!info.size||info.size>4*1024*1024)return undefined;
  const source=readFileSync(entry,'utf8');
  if(!source.includes('canonicalHeader'))return false;
  const module=parse(source,{sourceType:'module',ecmaVersion:'latest'});
  return module.body.some(node=>node.type==='ImportDeclaration' && node.source.value==='@deepseek-ai/dsh-session' &&
    node.specifiers.some(item=>item.type==='ImportSpecifier' &&
      (item.imported.type==='Identifier'?item.imported.name:item.imported.value)==='canonicalHeader'));
}

export type DshVersionProbe={path?:string;version?:string};
type ProfileCheck={configured:boolean;reason?:string;disabled?:boolean};
function disabledPlugin():Registration{
  return disabledRegistration('Capsule is disabled in this DSH profile. Enable it in Plugins to use /cap.');
}
export function checkDshProfile(home:string,profileName:DshProfile,targets:ReturnType<typeof detectDshProfiles>,probe?:DshVersionProbe):ProfileCheck{
  const profile=join(home,'profiles',dshProfile(profileName));
  const manifest=dshManifest(profile,profileName),link=join(profile,'node_modules',name);
  const patch=read(join(profile,'cordis.patch.yml')) ?? '[]\n';
  const selected=manifest.bundles.includes(name);
  if((!selected && Object.hasOwn(manifest.deps,name)) || patchDisabled(patch))return {configured:false,disabled:true};
  if(!selected||!installedPackage(link))return {configured:false};
  let legacy;
  try{legacy=importsLegacyHeader(join(link,'lib','dsh.js'));}catch{/* Report a read or parse failure below. */}
  if(legacy===undefined)return {configured:false,reason:'Cannot inspect the Capsule plugin entry. Check agent-capsule in Plugins.'};
  if(legacy){
    const binary=profileName==='web'?targets.webCli:targets.bundled;
    const version=binary && (probe?.path===binary?probe.version:hostVersion(binary));
    if(!version && !targets.live.includes(profileName))
      return {configured:false,reason:'Cannot verify this legacy Capsule plugin without the matching DSH runtime. Check /cap sessions in a new chat.'};
    if(version && !/^0\.[012]\./.test(version))
      return {configured:false,reason:'The installed Capsule plugin imports canonicalHeader from @deepseek-ai/dsh-session, '+
        'unavailable in DSH '+version+'. Update agent-capsule in Plugins, then try /cap sessions.'};
  }
  return {configured:true};
}
// Desktop's Manage dsh Command registers a symlink to its bundled launcher.
// An npm dsh (even with the same version) rejects the reserved desktop profile.
function desktopLauncher(file?:string){
  if(!file||!isExecutable(file))return;
  const path=realpathSync(file);
  if(path.toLowerCase().endsWith(sep+join('resources','runtime','cli','bin','dsh')))return path;
}
export function detectDshProfiles(home:string){
  const {app,binary}=hostLocation('dsh');
  const registered=desktopLauncher(binary);
  const bundled=registered??desktopLauncher(app&&join(app,'Contents','Resources','runtime','cli','bin','dsh'));
  const live=dshLiveProfiles(home);
  const desktop=!!(app||bundled||live.includes('desktop')||existsSync(join(home,'profiles','desktop')));
  const webCli=binary&&!registered?binary:undefined;
  const web=!!(webCli||live.includes('web')||existsSync(join(home,'profiles','web')));
  return {desktop,web,bundled,webCli,live};
}

const inApp='Use Plugins → Add Plugin in DSH Desktop with '+name+'@'+cliVersion+'. Confirm replacement and review any install-script approval.';
function registerProfile(home:string,profile:DshProfile,targets:ReturnType<typeof detectDshProfiles>):Registration{
  const dir=join(home,'profiles',profile);
  const desktop=profile==='desktop';
  const binary=desktop?targets.bundled:targets.webCli;
  if(desktop&&!lstatSync(join(dir,'package.json'),{throwIfNoEntry:false})?.isFile())
    return registration('skipped','Open DSH Desktop once to initialize it. '+inApp);
  if(desktop){
    if(livePackageRun(dir))
      return registration('locked','A DSH plugin installation is still running. Wait for it to finish, then rerun cap setup --dsh-desktop.');
  }else if(livePackageRun(dir)){
    return registration('locked','A DSH plugin installation is still running. Wait for it to finish, then rerun cap setup --dsh-profile web.');
  }
  const before=checkDshProfile(home,profile,targets);
  if(before.disabled)return disabledPlugin();
  const link=join(dir,'node_modules',name);
  const previous=pluginVersion(link);
  // An obsolete import can fail the compatibility probe. A known older
  // version is still upgradable, without ever running its entry point.
  const upgrade=previous!==undefined && needsUpgrade(previous);
  if(!upgrade){
    if(before.reason)return registration('skipped',before.reason);
    if(before.configured && previous)return alreadyInstalled(previous);
    if(lstatSync(link,{throwIfNoEntry:false}))
      return registration('skipped','Cannot verify the installed Capsule package or version. Check agent-capsule in Plugins.');
  }
  if(desktop){
    // Read-only outcomes above do not need Desktop to release its profile.
    // Installation and upgrades must still leave lock ownership to DSH.
    if(dshLiveProfiles(home).includes('desktop')||dshDesktopRunning(home))
      return registration('locked','DSH Desktop is running and holds the profile lock. Quit DSH Desktop fully (Cmd+Q / Ctrl+Q) and rerun cap setup --dsh-desktop. '+inApp);
    if(lstatSync(join(dir,'lock'),{throwIfNoEntry:false}))
      return registration('locked','DSH Desktop left a profile lock on disk. Do not delete the lock file manually; open and quit DSH Desktop once, then rerun cap setup --dsh-desktop. '+inApp);
    if(!binary)return registration('skipped','Desktop’s bundled dsh command was not found. '+inApp);
  }else{
    if(!binary)return registration('skipped','Install the npm dsh CLI or use Plugins → Add Plugin in DSH Web with '+name+'@'+cliVersion+'. Confirm replacement and review any install-script approval.');
    if(!executable('pnpm'))
      return registration('skipped','DSH Web setup requires pnpm. Run npm install -g pnpm, then rerun cap setup --dsh-profile web.');
  }
  // Desktop ships its own package manager. Keep the existing Web link to the
  // CLI package. Both profiles delegate all profile writes to DSH.
  try{
    execCommandSync(binary,['plugin','--profile',profile,'add',desktop?name+'@'+cliVersion:'link:'+packageRoot],{
      env:{...process.env,DSH_HOME:resolve(home)},stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:2*1024**2,
    });
  }catch{
    const detail=desktop?'Desktop plugin installation failed. Quit DSH Desktop fully and retry cap setup --dsh-desktop, or '+inApp:
      'Web plugin installation failed. Check Plugins, then retry cap setup --dsh-profile web.';
    return registration('skipped',[before.reason,detail].filter(Boolean).join(' '));
  }
  const after=checkDshProfile(home,profile,targets);
  if(after.reason)return registration('skipped',after.reason);
  if(!after.configured)
    return registration('skipped','Capsule is not enabled in the DSH '+profile+' profile. Check agent-capsule in Plugins.');
  const installed=pluginVersion(link);
  if(installed!==cliVersion)
    return registration('skipped','Expected Capsule '+cliVersion+', found '+(installed??'an unknown version')+'. Check the plugin manager and retry setup.');
  const hint=desktop?'Reopen DSH Desktop to load /cap.':'Running DSH Web instances hot-load /cap within a few seconds. Otherwise start dsh web.';
  return registration('installed',upgrade?updateMessage(previous)+' '+hint:desktop?undefined:hint,desktop);
}

export const dshIntegration={
  setupHint:'Reopen DSH Desktop to load /cap.',
  kind:'plugin',option:'dshDesktop',healthField:'dshDesktopPlugin',defaultMode:'detected',
  install(home:string,development:boolean,profile:DshProfile='desktop',targets=detectDshProfiles(home)){
    dshProfile(profile);
    if(development&&profile==='desktop')return linkDevelopmentCheckout(home);
    try{return registerProfile(home,profile,targets);}
    catch{return registration('skipped','Check the DSH '+profile+' profile and enable agent-capsule in Plugins.');}
  },
  healthy(state:string,profile:DshProfile='desktop'){return checkDshProfile(state,profile,detectDshProfiles(state)).configured;},
} as const satisfies PluginIntegration;
