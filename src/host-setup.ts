// See pinned DSH DesktopProjectManager.withLock, plugin-manager activeRecordedRun,
// app-boot loadProfileDirectory and Pi FileSettingsStorage.withLock.
import {closeSync, constants, accessSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, rmdirSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname, isAbsolute, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isSeq, parseDocument} from 'yaml';
import {capsuleHome} from './cli-paths.ts';
import {executable, hostLocation} from './host-locations.ts';
import {antigravitySkillInstalled,antigravitySkillPath,setupCapsuleSkills} from './skill-setup.ts';

const name='agent-capsule';
const packageRoot=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
type Status='installed'|'already-installed'|'skipped'|'locked';
type Registration={status:Status;restartRequired:boolean;reason?:string};
function registration(status:Status,reason?:string):Registration{
  return {status,restartRequired:status==='installed',...(reason?{reason}:{})};
}
function alive(pid:number){
  try{process.kill(pid,0);return true;}catch(e){return (e as NodeJS.ErrnoException).code!=='ESRCH';}
}
function read(path:string):string|undefined{
  const info=lstatSync(path,{throwIfNoEntry:false});
  if(!info)return;
  if(!info.isFile())throw new Error('Expected a regular file: '+path);
  return readFileSync(path,'utf8');
}
export function dshDesktopRunning(home:string):boolean{
  const path=join(home,'profiles','desktop','lock');
  if(!lstatSync(path,{throwIfNoEntry:false})?.isFile())return false;
  let text:string;
  try{text=readFileSync(path,'utf8').trim();}catch(e){
    if((e as NodeJS.ErrnoException).code==='ENOENT')return false;
    throw e;
  }
  return !!text && /^\d+$/.test(text) && Number.isSafeInteger(+text) && +text>0 && alive(+text);
}
function livePackageRun(profile:string){
  const text=read(join(profile,'.plugin-manager','run.json'));
  if(text===undefined)return false;
  try{
    const {pid,grouped}=JSON.parse(text);
    if(!Number.isSafeInteger(pid) || pid<=0 || typeof grouped!=='boolean')return true;
    return alive(grouped && process.platform!=='win32'?-pid:pid);
  }catch{return true;}
}
function writeAtomic(path:string,text:string){
  const temp=join(dirname(path),'.capsule-'+randomUUID());
  try{
    writeFileSync(temp,text,{flag:'wx',mode:lstatSync(path,{throwIfNoEntry:false})?.mode ?? 0o600});
    renameSync(temp,path);
  }finally{rmSync(temp,{force:true});}
}
function json(value:unknown){return JSON.stringify(value,null,2)+'\n';}

function object(value:unknown,label:string):Record<string,any>{
  if(!value || typeof value!=='object' || Array.isArray(value))throw new Error('Expected an object in '+label);
  return value as Record<string,any>;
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
function dshManifest(profile:string){
  const path=join(profile,'package.json'),text=read(path);
  // DesktopProjectManager initializes the Desktop profile from PROFILE_TEMPLATES.web.
  const manifest=object(text===undefined?{name:'dsh-profile-desktop',private:true,dsh:{profile:{bundles:['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']}}}:JSON.parse(text),path);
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
function registerDsh(home:string,development:boolean):Registration{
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

function piPackages(settings:Record<string,any>):unknown[]{
  const items=settings.packages ?? [];
  if(!Array.isArray(items))throw new Error('Pi settings packages must be an array');
  return items;
}
function piSource(item:unknown){
  return typeof item==='string'?item:(item as {source?:unknown}|null)?.source;
}
function isPiExtension(directory:string){
  try{
    const pkg=JSON.parse(readFileSync(join(directory,'package.json'),'utf8'));
    return pkg.name===name && Array.isArray(pkg.pi?.extensions) && pkg.pi.extensions.some((entry:unknown)=>
      typeof entry==='string' && statSync(join(directory,entry),{throwIfNoEntry:false})?.isFile());
  }catch{return false;}
}
function isCapsuleNpm(source:unknown){
  return typeof source==='string' && (source==='npm:'+name || source.startsWith('npm:'+name+'@'));
}
function hasPiPackage(items:unknown[],state:string){
  return items.some(item=>{
    const source=piSource(item);
    if(typeof source!=='string')return false;
    if(isCapsuleNpm(source)){
      if(isPiExtension(join(state,'npm','node_modules',name)))return true;
      // Pi also recognizes installations made before its per-user npm tree.
      const npm=executable('npm');
      if(!npm)return false;
      const global=spawnSync(npm,['root','-g'],{encoding:'utf8',timeout:2000,maxBuffer:8192});
      const dir=global.stdout?.trim();
      return global.status===0 && !!dir && isAbsolute(dir) && isPiExtension(join(dir,name));
    }
    return isPiExtension(isAbsolute(source)?source:resolve(state,source));
  });
}
function registerPi(state:string,development:boolean):Registration{
  mkdirSync(state,{recursive:true,mode:0o700});
  const path=join(state,'settings.json'),lock=path+'.lock';
  // Pi's proper-lockfile uses a sibling directory with realpath:false.
  try{mkdirSync(lock);}catch(e){if((e as NodeJS.ErrnoException).code==='EEXIST')return registration('locked','Pi settings are being updated. Retry setup.');throw e;}
  try{
    const settings=object(JSON.parse(read(path) ?? '{}'),path),items=piPackages(settings);
    // Only entries installed by this command may be rebound when an npm prefix
    // moves. A separate receipt avoids interpreting another extension's path
    // or rewriting a user's package filters. The settings file commits last.
    const receipt=join(state,'.capsule-extension.json'),previous=read(receipt);
    const record=previous===undefined?{}:object(JSON.parse(previous),receipt);
    const ownedSources=[record.source,record.previousSource].filter(source=>typeof source==='string');
    const matches=items.map((item,index)=>{
      const source=piSource(item);
      const local=development && typeof source==='string' && !source.startsWith('npm:') && isPiExtension(resolve(state,source));
      if(typeof source!=='string')return -1;
      return ownedSources.includes(source) || development && (isCapsuleNpm(source) || local) ? index : -1;
    }).filter(i=>i!==-1);
    if(development && matches.length>1)throw new Error('Multiple Capsule entries in Pi settings. Keep one set of package filters and retry.');
    const oldIndex=matches[0] ?? -1;
    const oldSource=oldIndex>=0?piSource(items[oldIndex]):undefined;
    if((oldIndex===-1 && hasPiPackage(items,state)) || (oldIndex>=0 && oldSource===packageRoot))return registration('already-installed');
    if(oldIndex===-1 && items.some(item=>isCapsuleNpm(piSource(item))))
      return registration('skipped','An existing Pi npm registration has no verified local extension. Check its requested version with pi list.');
    const next=[...items];
    if(oldIndex===-1)next.push(packageRoot);
    else if(typeof next[oldIndex]==='string')next[oldIndex]=packageRoot;
    else next[oldIndex]={...object(next[oldIndex],path),source:packageRoot};
    writeAtomic(receipt,json({source:packageRoot,previousSource:oldSource}));
    try{writeAtomic(path,json({...settings,packages:next}));}
    catch(error){
      if(previous===undefined)rmSync(receipt);else writeAtomic(receipt,previous);
      throw error;
    }
    return registration('installed');
  }finally{rmdirSync(lock);}
}
export function setupCapsule(options:{skills?:boolean;antigravity?:boolean;pi?:boolean;dshDesktop?:boolean;developmentCheckout?:boolean}={}){
  const defaults=!options.skills && !options.pi && !options.dshDesktop && !options.antigravity;
  // Detect before installing skills, which can create previously absent host dirs.
  const dsh=hostLocation('dsh'),pi=hostLocation('pi');
  const antigravity=options.antigravity ?? false;
  const installAntigravity=antigravity || defaults && hostLocation('antigravity').detected;
  const installOtherSkills=defaults || !!options.skills;
  const skills=installOtherSkills || installAntigravity?setupCapsuleSkills({codexClaude:installOtherSkills,antigravity:installAntigravity}):{command:join(capsuleHome(),'bin','cap'),installed:[],existing:[]};
  return {...skills,
    antigravity:registration(!installAntigravity?'skipped':skills.installed.includes(antigravitySkillPath())?'installed':'already-installed'),
    dshDesktop:options.dshDesktop || defaults && dsh.detected?registerDsh(dsh.state,!!options.developmentCheckout):registration('skipped'),
    pi:options.pi || defaults && pi.detected?registerPi(pi.state,!!options.developmentCheckout):registration('skipped')};
}

export function setupText(result:ReturnType<typeof setupCapsule>){
  const lines:string[]=[];
  if([...result.installed,...result.existing].some(file=>file.endsWith('/skills/capsule/SKILL.md')))lines.push('Capsule skills ready. Use $cap in Codex or /cap in Claude Code.');
  if(result.antigravity.status!=='skipped')lines.push('Antigravity /cap skill '+result.antigravity.status+'. Open a new chat, or run /skills reload in the CLI.');
  for(const [host,item] of [['DSH Desktop',result.dshDesktop],['Pi',result.pi]] as const)
    if(item.status!=='skipped' || item.reason)lines.push(host+' — '+item.status+'. '+(item.reason ?? (item.restartRequired?'Restart the host to load /cap.':'')));
  return lines.join('\n').trim();
}
export function integrationStatus(){
  const path=join(capsuleHome(),'bin','cap');
  const codex=hostLocation('codex').state,claude=hostLocation('claude').state;
  const pi=hostLocation('pi').state,profile=join(hostLocation('dsh').state,'profiles','desktop');
  const file=(path:string)=>statSync(path,{throwIfNoEntry:false})?.isFile() ?? false;
  const safe=(check:()=>boolean)=>{try{return check();}catch{return false;}};
  return {
    launcherPath:safe(()=>{accessSync(path,constants.X_OK);return file(path);}),
    antigravitySkill:safe(()=>antigravitySkillInstalled(path)),
    codexSkill:['cap','capsule'].every(n=>file(join(codex,'skills',n,'SKILL.md'))),
    claudeSkill:file(join(claude,'skills','capsule','SKILL.md')) && file(join(claude,'commands','cap.md')),
    dshDesktopPlugin:safe(()=>{const m=dshManifest(profile),p=read(join(profile,'cordis.patch.yml')) ?? '[]\n';return m.bundles.includes(name) && installedPackage(join(profile,'node_modules',name)) && p===ensureEnabled(p);}),
    piExtension:safe(()=>hasPiPackage(piPackages(object(JSON.parse(read(join(pi,'settings.json')) ?? '{}'),'Pi settings')),pi)),
  };
}
