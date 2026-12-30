import {databasePath,probeT3} from './harnesses/t3code/database.ts';
import {executable,executableLocations,hostLocation,hostVersion} from './host-locations.ts';
import {integrationStatus} from './host-setup.ts';
import { Store } from './store.ts';
import {verifiedVersions,versionTier} from './harness-compatibility.ts';
import {harnessCatalog,harnessHomes,registeredHarnesses} from './harnesses/catalog.ts';
import { sqliteBackend } from './sqlite.ts';
import { zstdBackend } from './platform/compression/zstd.ts';
import {homedir,release} from 'node:os';
import {existsSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {windowsSandboxHelper} from './windows-rebuild.ts';
import {delimiter,join,resolve} from 'node:path';
import {cliVersion,packageRoot} from './integration-files.ts';
import {skillLauncher} from './platform/shell.ts';
import {capsuleHome} from './capsule-paths.ts';
import {diagnosticError,diagnosticText} from './diagnostics/privacy.ts';
import {RunLog} from './run-log.ts';
import type {Harness} from './types.ts';

function harnessCheck(name:Harness) {
  const expected=verifiedVersions[name as keyof typeof verifiedVersions];
  const {binary:path,app,state,stateDetected,detected}=hostLocation(name);
  const canReceive=harnessCatalog[name].canReceive;
  if(name==='t3code'){
    const probe=stateDetected?probeT3(databasePath(state)):undefined;
    return {name,expected,canReceive,installed:detected,path,app,state:stateDetected?state:undefined,
      compatibility:probe?.schema??'unavailable',...probe};
  }
  if(name==='pi-roam')return {name,canReceive,installed:detected,path,app,state:stateDetected?state:undefined,
    version:undefined,expected:'1.11.0',compatibility:detected?'text preview':'unavailable',
    recordValidation:'Chord 4 checked on capture',receiver:'plugin'};
  if (!path) return { name, expected, canReceive, installed:detected, app, state:stateDetected?state:undefined, compatibility:detected?'unverified':'unavailable' };
  const version=hostVersion(path);
  const tier=versionTier(name,version);
  return { name, canReceive, path, app, state:stateDetected?state:undefined, expected, version, installed: true, compatibility: tier==='unsupported' ? 'unverified' : tier, recordValidation:'checked-on-capture' };
}

function sandboxCheck(){
  const dependencies = process.platform === 'darwin' ? ['sandbox-exec'] : process.platform === 'linux' ? ['bwrap', 'socat'] : [];
  let entry:string|undefined;
  try { entry=fileURLToPath(import.meta.resolve('@anthropic-ai/sandbox-runtime')); } catch { /* Optional installation context. */ }
  const sandboxRuntime=!!entry;
  const tools = Object.fromEntries(dependencies.map(name => [name, executable(name) ?? null]));
  if(process.platform==='win32'){
    const helper=entry && windowsSandboxHelper(entry);
    tools['srt-win.exe']=helper && existsSync(helper)?helper:null;
  }
  return {runtimeInstalled:sandboxRuntime,tools,
    dependenciesDetected:sandboxRuntime&&Object.keys(tools).length>0&&Object.values(tools).every(Boolean),boundaryTested:false};
}

function runtimeCheck(){
  return process.versions.bun?{name:'bun',version:process.versions.bun}:{name:'node',version:process.versions.node};
}

export function doctor(store:Store){
  const harnesses=registeredHarnesses.map(harnessCheck);
  return {runtime:runtimeCheck(),integrations:integrationStatus(harnesses.find(h=>h.name==='dsh')),
    codecs:{sqlite:sqliteBackend,zstd:zstdBackend},platform:{os:process.platform,arch:process.arch},harnesses,
    store:{path:store.root,...store.diagnose()},sandbox:sandboxCheck()};
}

function checked<T>(check:()=>T):T|{error:ReturnType<typeof diagnosticError>}{
  try{return check();}catch(error){return {error:diagnosticError(error)};}
}
function realPath(path:string){
  try{return realpathSync(path);}catch{return undefined;}
}
function locations(names:readonly string[]){
  return [...new Set(names.flatMap(name=>[...executableLocations(name)].map(path=>resolve(path))))]
    .map(path=>({path,realPath:realPath(path)}));
}
function runtimeBinary(name:'node'|'bun'){
  const path=executable(name);
  const isActive=runtimeCheck().name===name;
  const pathVersion=path?(realPath(path)===realPath(process.execPath)&&isActive?runtimeCheck().version:hostVersion(path)):undefined;
  return {version:isActive?runtimeCheck().version:pathVersion??null,pathVersion:pathVersion??null,
    executables:locations([name])};
}

function storeHealth(store:Store){
  const {valid,initialized,refs,objects,unreferenced,locks,temporaryRefs,seal,errors}=store.diagnose();
  // Store validation messages can include ref names, malformed records or JSON
  // parser excerpts. Only include integrity results and counts in the report.
  return {valid,initialized,refs:Object.keys(refs).length,objects,unreferenced,locks:locks.length,
    temporaryRefs:temporaryRefs.length,seal:{status:seal.status,bytes:seal.bytes,objects:seal.objects,errorCount:seal.errors.length},
    errorCount:errors.length};
}

function sanitizeMetadata(value:unknown):unknown{
  if(typeof value==='string')return diagnosticText(value);
  if(Array.isArray(value))return value.map(sanitizeMetadata);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,sanitizeMetadata(item)]));
  return value;
}

/** Pasteable Markdown with a stable, bounded log section. Legacy doctor JSON
 *  keeps its existing schema, paths and store diagnostics. */
export function doctorReport(store:Store,limit:number,excludeInvocation?:string){
  const harnesses=registeredHarnesses.map(name=>({name,...checked(()=>{
    const check=harnessCheck(name);
    return {...check,version:check.version??null,expected:check.expected??null,
      stateDirectories:harnessHomes(name,process.env,process.env.HOME||homedir()),executables:locations(harnessCatalog[name].binaryNames)};
  })}));
  const health=checked(()=>storeHealth(store));
  const dsh=harnesses.find(h=>h.name==='dsh');
  const integrations=checked(()=>integrationStatus(dsh&&'path' in dsh?{path:dsh.path,version:dsh.version??undefined}:undefined));
  const sandbox=checked(sandboxCheck);
  const sink=new RunLog();
  const {recent,errors}=sink.recent(limit,excludeInvocation);
  const environment=sanitizeMetadata({
    platform:{os:process.platform,arch:process.arch,release:release()},
    runtime:{active:runtimeCheck(),executable:process.execPath,node:checked(()=>runtimeBinary('node')),bun:checked(()=>runtimeBinary('bun'))},
    capsule:{version:cliVersion,packageRoot,entrypoint:process.argv[1],launcher:join(capsuleHome(),'bin',skillLauncher()),
      executables:checked(()=>locations(['cap','capsule']))},
    searchPath:(process.env.PATH??'').split(delimiter),
    harnesses,integrations,codecs:{sqlite:sqliteBackend,zstd:zstdBackend},store:{path:store.root,...health},sandbox,
  });
  const data={environment,logs:{directory:diagnosticText(sink.directory),limit,recentErrors:errors,recentRuns:recent}};
  const valid='valid' in health&&health.valid&&!harnesses.some(h=>'error' in h)&&!('error' in integrations)&&!('error' in sandbox);
  return {valid,text:'## Capsule diagnostics\n\n```json\n'+JSON.stringify(data,null,2).replaceAll('`','\\u0060')+'\n```'};
}
