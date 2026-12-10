// DesktopProjectManager owns the profile lock. The package manager also records
// an active installation separately in .plugin-manager/run.json.
import {closeSync,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readlinkSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {executable} from '../../host-locations.ts';
import {dshProfile,saveDshProfile,type DshProfile} from '../../dsh-inbox.ts';
import {dirname,join,resolve} from 'node:path';
import {isSeq,parseDocument} from 'yaml';
import {json,name,object,packageRoot,read,registration,writeAtomic,type Registration} from '../../integration-files.ts';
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
function ensureEnabled(text:string){
  const doc=parseDocument(text,{customTags:[{tag:'tag:yaml.org,2002:js',resolve:(value:string)=>value}]});
  if(doc.errors.length || !isSeq(doc.contents))throw new Error('Invalid DSH cordis.patch.yml: '+(doc.errors[0]?.message ?? 'expected a patch list'));
  // A bundle insertion is enabled by default. The final matching override wins.
  // Append only if a switch actually disables it, preserving user comments/tags.
  const entries=doc.toJS();
  let disabled=false;
  for(const row of entries){
    if(row?.id===name && !row.insert && (!row.name || row.name===name+'/dsh') && 'disabled' in row)
      disabled=!!row.disabled;
  }
  if(!disabled)return text;
  doc.add({id:name,disabled:false});return String(doc);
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
function registerDesktop(home:string,development:boolean):Registration{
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
    if(development && active && !livePackageRun(profile)){
      const {bundles,deps}=dshManifest(profile),link=join(profile,'node_modules',name);
      const patch=read(join(profile,'cordis.patch.yml')) ?? '[]\n';
      if(deps[name]==='link:'+packageRoot && bundles.includes(name) && existsSync(link)
        && realpathSync(link)===packageRoot && patch===ensureEnabled(patch))
        return {status:'already-installed',restartRequired:true};
    }
    return registration('locked',active?'DSH Desktop is using this profile. Close it and rerun setup.':
      'DSH profile lock needs recovery. Open and close DSH Desktop once, then rerun setup.');
  }
  try{
    writeFileSync(fd,String(process.pid)+'\n');fsyncSync(fd);
    if(livePackageRun(profile))return registration('locked','A DSH package operation still owns the profile.');
    const {path,text,manifest,dsh,cfg,bundles,deps}=dshManifest(profile);
    const modules=join(profile,'node_modules'),link=join(modules,name);
    const patchPath=join(profile,'cordis.patch.yml'),patch=read(patchPath),enabled=ensureEnabled(patch ?? '[]\n');
    const linked=lstatSync(link,{throwIfNoEntry:false});
    const previousLink=linked?.isSymbolicLink()?readlinkSync(link):undefined;
    const declared=deps[name];
    const managed=previousLink!==undefined && typeof declared==='string' && declared.startsWith('link:')
      && resolve(modules,previousLink)===resolve(profile,declared.slice(5));
    const npmInstall=development && !!linked && installedPackage(link) && (previousLink===undefined || resolve(modules,previousLink)!==packageRoot);
    const rebind=(managed && resolve(modules,previousLink!)!==packageRoot) || npmInstall;
    const pin=development && declared!=='link:'+packageRoot;
    if(linked && !installedPackage(link) && !(rebind && !existsSync(link)))
      throw new Error('DSH profile contains an unrelated or incomplete package at '+link+'. Repair or remove it in the DSH plugin manager, then retry.');
    const selected=bundles.includes(name);
    if(linked && !rebind && !pin && selected && declared && patch===enabled)return registration('already-installed');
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
      if(patch!==enabled){writeAtomic(patchPath,enabled);patchWritten=true;}
      writeAtomic(path,json(manifest));
    }catch(error){
      if(patchWritten){if(patch===undefined)rmSync(patchPath);else writeAtomic(patchPath,patch);}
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

function healthyProfile(home:string,profileName:DshProfile){
  const profile=join(home,'profiles',dshProfile(profileName));
  const manifest=dshManifest(profile,profileName);
  const patch=read(join(profile,'cordis.patch.yml')) ?? '[]\n';
  return manifest.bundles.includes(name) && installedPackage(join(profile,'node_modules',name)) && patch===ensureEnabled(patch);
}
function registerWeb(home:string):Registration{
  const profile=join(home,'profiles','web'),link=join(profile,'node_modules',name);
  const previous=dshManifest(profile,'web');
  if(healthyProfile(home,'web')&&previous.deps[name]==='link:'+packageRoot&&realpathSync(link)===packageRoot)
    return registration('already-installed');
  const binary=executable('dsh');
  if(!binary)return registration('skipped','Install the official DSH CLI before configuring its web profile.');
  if(!executable('pnpm'))return registration('skipped','DSH web setup requires pnpm. Run npm install -g pnpm, then rerun cap setup --dsh-profile web.');
  // The official manager initializes the shipped web template and coordinates
  // package.json.lock, pnpm, bundle selection and linked-package peer resolution.
  try{
    execFileSync(binary,['plugin','--profile','web','add','link:'+packageRoot],{
      env:{...process.env,DSH_HOME:resolve(home)},stdio:['ignore','pipe','pipe'],timeout:120000,maxBuffer:2*1024**2,
    });
  }catch{
    throw new Error('Official DSH web profile installation failed. Run dsh plugin --profile web add agent-capsule to inspect its local diagnostics.');
  }
  if(!healthyProfile(home,'web'))
    return registration('skipped','Capsule is not enabled in the DSH web profile. Enable it in Plugins, then rerun setup.');
  return registration('installed');
}
export const dshIntegration={
  setupHint:'Restart the selected DSH profile to load /cap.',
  kind:'plugin',option:'dshDesktop',healthField:'dshDesktopPlugin',defaultMode:'detected',
  install(home:string,development:boolean,profile:DshProfile='desktop'){
    const result=dshProfile(profile)==='web'?registerWeb(home):registerDesktop(home,development);
    if(result.status==='installed'||result.status==='already-installed')saveDshProfile(home,profile);
    return result;
  },
  healthy(state:string,profile:DshProfile='desktop'){return healthyProfile(state,profile);},
} as const satisfies PluginIntegration;
