import {probeCommandSync} from './platform/command.ts';
import {spawnSync} from 'node:child_process';
import {accessSync, constants, readdirSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {delimiter,isAbsolute,join} from 'node:path';
import {instances} from './harnesses/pi-roam/source.ts';
import {harnessCatalog,harnessHome} from './harnesses/catalog.ts';
import {read} from './integration-files.ts';
import type {Harness} from './types.ts';

export function hostVersion(path:string){
  const result = probeCommandSync(path, ['--version'], { encoding: 'utf8', timeout: 2500, maxBuffer: 32768 });
  return result.status === 0 ? (result.stdout + result.stderr).match(/\b\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?\b/)?.[0] : undefined;
}

export function isExecutable(path:string){
  try{accessSync(path,constants.X_OK);return statSync(path).isFile();}catch{return false;}
}
export function* executableLocations(name:string,env:NodeJS.ProcessEnv=process.env):IterableIterator<string> {
  for(const entry of (env.PATH ?? '').split(delimiter).filter(Boolean)){
    const dir=entry.replace(/^"(.*)"$/,'$1');
    if(process.platform==='win32'&&!isAbsolute(dir))continue;
    for(const ext of process.platform==='win32'?['.exe','.cmd','.bat','.com']:['']){
      const file=join(dir,name+ext);
      if(isExecutable(file))yield file;
    }
  }
}
type CodexLauncher={binary:string;noDaemon?:boolean};

function codexHelp(file:string){
  const options={encoding:'utf8',windowsHide:true,timeout:2500,maxBuffer:65536} as const;
  const version=probeCommandSync(file,['--version'],options);
  if(version.status!==0 || !/^codex-cli\s+\d+\./im.test(version.stdout))return;
  const help=probeCommandSync(file,['--help'],options);
  return help.status===0?help.stdout:'';
}

// Never start the similarly named desktop GUI. Only consider CLI locations
// inside the current user's registered package, and verify the executable.
export function bundledCodex(root:string,probe=codexHelp):CodexLauncher|undefined{
  if(!isAbsolute(root) || /[\x00-\x1f]/.test(root))return;
  const check=(binary:string)=>{
    if(!isExecutable(binary))return;
    const help=probe(binary);
    if(help!==undefined)return {binary,noDaemon:/^\s*--no-daemon(?:\s|$)/m.test(help)};
  };
  const usual=join(root,'app','resources','codex.exe');
  const cli=check(usual);
  if(cli)return cli;
  // Walk real package directories only. Recursive Dirent.parentPath can
  // have a different spelling across Node and Bun on Windows.
  const pending=[{dir:root,cliFolder:false}];
  while(pending.length){
    const {dir,cliFolder}=pending.pop()!;
    let entries;
    try{entries=readdirSync(dir,{withFileTypes:true});}catch{continue;}
    for(const entry of entries){
      const name=entry.name.toLowerCase(),file=join(dir,entry.name);
      if(entry.isDirectory()){
        pending.push({dir:file,cliFolder:cliFolder||['resources','bin','cli'].includes(name)});
      }else if(cliFolder&&entry.isFile()&&name==='codex.exe'&&file.toLowerCase()!==usual.toLowerCase()){
        const found=check(file);
        if(found)return found;
      }
    }
  }
}

// Resolve once per CLI invocation. Windows changes the installation root on update.
let desktop:CodexLauncher|null|undefined;
function installedCodex(){
  if(desktop!==undefined)return desktop??undefined;
  desktop=null;
  const system=process.env.SystemRoot;
  if(!system || !isAbsolute(system))return;
  const shell=join(system,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const query='[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Select-Object -First 1 -ExpandProperty InstallLocation';
  const result=spawnSync(shell,['-NoProfile','-NonInteractive','-Command',query],
    {encoding:'utf8',windowsHide:true,timeout:3000,maxBuffer:16384});
  if(result.status===0)desktop=bundledCodex(result.stdout.trim())??null;
  return desktop??undefined;
}

export function windowsCodex(env:NodeJS.ProcessEnv=process.env,installed=installedCodex):CodexLauncher|undefined{
  const explicit=env.CAPSULE_CODEX_BIN;
  if(explicit)return {binary:explicit};
  const bundled=installed();
  if(bundled)return bundled;
  const path=executableLocations('codex',env).next().value;
  if(path)return {binary:path};
  if(env.APPDATA && isAbsolute(env.APPDATA)){
    const shim=join(env.APPDATA,'npm','codex.cmd');
    if(isExecutable(shim))return {binary:shim};
  }
}

export function codexResumeArgs(launcher?:CodexLauncher){
  return launcher?.noDaemon?['--no-daemon','resume']:['resume'];
}

export function executable(name:string):string|undefined {
  if(process.platform==='win32'&&name==='codex')return windowsCodex()?.binary;
  return executableLocations(name).next().value;
}

// Only discount the single package written by --pi when our receipt matches.
function capsuleOnlyPiSettings(state:string){
  try{
    const receipt=read(join(state,'.capsule-extension.json'));
    if(!receipt)return false;
    const {source}=JSON.parse(receipt);
    const settings=JSON.parse(read(join(state,'settings.json'))??'{}');
    return typeof source==='string'&&Object.keys(settings).length===1&&
      Array.isArray(settings.packages)&&settings.packages.length===1&&settings.packages[0]===source;
  }catch{return false;}
}

// Explicit integration installs and offline DSH imports can precede the client.
function hasClientState(name:Harness,state:string){
  if(!statSync(state,{throwIfNoEntry:false})?.isDirectory())return false;
  if(name==='t3code')return !!statSync(join(state,'userdata','statev2.sqlite'),{throwIfNoEntry:false})?.isFile();
  if(name==='pi-roam')return !instances(state).next().done;
  if(name!=='codex'&&name!=='claude'&&name!=='dsh'&&name!=='pi')return true;
  try{
    return readdirSync(state,{withFileTypes:true}).some(entry=>{
      if(name==='pi'){
        if(entry.name==='.capsule-extension.json')return false;
        return entry.name!=='settings.json'||!capsuleOnlyPiSettings(state);
      }
      if(!entry.isDirectory())return true;
      if(name==='dsh')return entry.name!=='capsule-imports';
      if(entry.name==='skills')return readdirSync(join(state,entry.name)).some(skill=>
        skill!=='capsule'&&(name!=='codex'||skill!=='cap'));
      if(name==='claude'&&entry.name==='commands')
        return readdirSync(join(state,entry.name)).some(file=>file!=='cap.md');
      return true;
    });
  }catch{return false;}
}

export function hostLocation(name:Harness){
  const home=process.env.HOME || homedir();
  const state=harnessHome(name,process.env,home);
  const metadata=harnessCatalog[name];
  const app=process.platform==='darwin'
    ? metadata.appNames.flatMap(appName=>[join(home,'Applications',appName),join('/Applications',appName)])
        .find(path=>statSync(path,{throwIfNoEntry:false})?.isDirectory())
    : undefined;
  const binary=metadata.binaryNames.map(executable).find(Boolean);
  const stateDetected=hasClientState(name,state);
  const cliState='alternateStateDirs' in metadata && metadata.alternateStateDirs.some(dir=>statSync(join(home,dir),{throwIfNoEntry:false})?.isDirectory());
  return {state,stateDetected,app,binary,detected:!!(binary || app || stateDetected || cliState)};
}
