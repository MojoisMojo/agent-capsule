// Static metadata is safe to import in a reader, CI check or transport. No host
// packages, databases, profiles or plugins are opened when reading this table.
import {homedir} from 'node:os';
import {join, resolve, win32} from 'node:path';

interface HostMetadata {
  displayName:string;
  homeVariable:string;
  defaultHome:string;
  binaryNames:readonly string[];
  appNames:readonly string[];
  alternateStateDirs?:readonly string[];
  setup:'plugin'|'skill'|'workflow'|'none';
  canReceive:boolean;
}

export const harnessCatalog = {
  pi:{displayName:'Pi',homeVariable:'PI_CODING_AGENT_DIR',defaultHome:'.pi/agent',binaryNames:['pi'],appNames:[],setup:'plugin',canReceive:true},
  dsh:{displayName:'DeepSeek Harness',homeVariable:'DSH_HOME',defaultHome:'.dsh',binaryNames:['dsh'],appNames:['DeepSeek Harness.app'],setup:'plugin',canReceive:true},
  codex:{displayName:'Codex',homeVariable:'CODEX_HOME',defaultHome:'.codex',binaryNames:['codex'],appNames:['Codex.app'],setup:'skill',canReceive:true},
  claude:{displayName:'Claude Code',homeVariable:'CLAUDE_CONFIG_DIR',defaultHome:'.claude',binaryNames:['claude'],appNames:[],setup:'skill',canReceive:true},
  t3code:{displayName:'T3 Code',homeVariable:'T3CODE_HOME',defaultHome:'.t3',binaryNames:['t3','t3code'],appNames:['T3 Code.app'],setup:'none',canReceive:true},
  'pi-roam':{displayName:'Pi Roam',homeVariable:'CAPSULE_PI_ROAM_HOME',defaultHome:'.local/share/pi/pis',binaryNames:['pi-roam'],appNames:['Pi Roam.app'],setup:'plugin',canReceive:true},
  antigravity:{displayName:'Antigravity',homeVariable:'CAPSULE_ANTIGRAVITY_HOME',defaultHome:'.gemini/antigravity',binaryNames:['agy','antigravity'],appNames:['Antigravity.app','Antigravity IDE.app'],alternateStateDirs:['.gemini/antigravity-cli','.gemini/antigravity-ide'],setup:'skill',canReceive:false},
} as const satisfies Record<string,HostMetadata>;

export type Harness = keyof typeof harnessCatalog;
export type ReceiverHarness = {[K in Harness]:(typeof harnessCatalog)[K]['canReceive'] extends true?K:never}[Harness];
export type NativeReceiverHarness=Exclude<ReceiverHarness,'t3code'>;
export const registeredHarnesses:readonly Harness[] = Object.freeze(Object.keys(harnessCatalog) as Harness[]);
export const restorableHarnesses:readonly ReceiverHarness[] = Object.freeze(registeredHarnesses.filter((id):id is ReceiverHarness=>harnessCatalog[id].canReceive));
export function isHarness(value:unknown):value is Harness {return typeof value==='string' && Object.hasOwn(harnessCatalog,value);}
export function harnessId(value:string):Harness|undefined {
  if(value==='ag')return 'antigravity';
  if(value==='claude-code')return 'claude';
  if(value==='deepseek-harness')return 'dsh';
  return isHarness(value)?value:undefined;
}
export function requireReceiver(value:unknown):asserts value is ReceiverHarness {
  if(!isHarness(value))throw new Error('Unknown target harness');
  if(!harnessCatalog[value].canReceive)throw new Error('CAPSULE_RECEIVER_UNVERIFIED: '+harnessCatalog[value].displayName+' native session import and resume have not been verified. Choose '+restorableHarnesses.join(', ')+'.');
}
export function harnessHome(host:Harness,env:NodeJS.ProcessEnv=process.env,home:string=env.HOME||homedir()):string {
  const spec=harnessCatalog[host], configured=env[spec.homeVariable]?.trim();
  if(!configured && host==='pi-roam')return piRoamHome(env,home);
  if(!configured)return join(home,spec.defaultHome);
  if(configured==='~')return home;
  return configured.startsWith('~/')||process.platform==='win32'&&configured.startsWith('~\\')?join(home,configured.slice(2)):resolve(configured);
}

// Roam uses the Windows profile even when a shell sets a separate HOME.
export function piRoamUserHome(env:NodeJS.ProcessEnv,home:string,platform=process.platform){
  const profile=env.USERPROFILE;
  return platform==='win32' && profile && win32.isAbsolute(profile)?profile:home;
}

export function piRoamHome(env:NodeJS.ProcessEnv,home:string,platform=process.platform){
  if(platform==='darwin')return join(home,'Library','Application Support','Pi','pis');
  if(platform==='win32'){
    const local=env.LOCALAPPDATA;
    const data=local && win32.isAbsolute(local)?local:join(piRoamUserHome(env,home,platform),'AppData','Local');
    return join(data,'Pi','pis');
  }
  const data=env.XDG_DATA_HOME;
  return data?.startsWith('/')?join(data,'pi','pis'):join(home,harnessCatalog['pi-roam'].defaultHome);
}

// One product can expose separate local stores through Desktop, CLI and IDE.
// A caller-provided profile always wins, including in isolated tests.
export function usesMultipleStateDirs(host:Harness){
  const spec:HostMetadata=harnessCatalog[host];
  return !!spec.alternateStateDirs?.length;
}

export function harnessHomes(host:Harness,env:NodeJS.ProcessEnv,home:string):string[]{
  const spec:HostMetadata=harnessCatalog[host];
  const primary=harnessHome(host,env,home);
  return env[spec.homeVariable]?.trim() ? [primary] : [primary,...(spec.alternateStateDirs??[]).map(dir=>join(home,dir))];
}
