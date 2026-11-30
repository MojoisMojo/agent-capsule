// Static metadata is safe to import in a reader, CI check or transport. No host
// packages, databases, profiles or plugins are opened when reading this table.
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';

interface HostMetadata {
  displayName:string;
  homeVariable:string;
  defaultHome:string;
  binaryNames:readonly string[];
  appNames:readonly string[];
  alternateStateDirs?:readonly string[];
  setup:'plugin'|'skill'|'workflow';
  canReceive:boolean;
}

export const harnessCatalog = {
  pi:{displayName:'Pi',homeVariable:'PI_CODING_AGENT_DIR',defaultHome:'.pi/agent',binaryNames:['pi'],appNames:[],setup:'plugin',canReceive:true},
  dsh:{displayName:'DeepSeek Harness',homeVariable:'DSH_HOME',defaultHome:'.dsh',binaryNames:['dsh'],appNames:['DeepSeek Harness.app'],setup:'plugin',canReceive:true},
  codex:{displayName:'Codex',homeVariable:'CODEX_HOME',defaultHome:'.codex',binaryNames:['codex'],appNames:['Codex.app'],setup:'skill',canReceive:true},
  claude:{displayName:'Claude Code',homeVariable:'CLAUDE_CONFIG_DIR',defaultHome:'.claude',binaryNames:['claude'],appNames:[],setup:'skill',canReceive:true},
  antigravity:{displayName:'Antigravity',homeVariable:'CAPSULE_ANTIGRAVITY_HOME',defaultHome:'.gemini/antigravity',binaryNames:['agy','antigravity'],appNames:['Antigravity.app','Antigravity IDE.app'],alternateStateDirs:['.gemini/antigravity-cli'],setup:'skill',canReceive:false},
} as const satisfies Record<string,HostMetadata>;

export type Harness = keyof typeof harnessCatalog;
export type ReceiverHarness = {[K in Harness]:(typeof harnessCatalog)[K]['canReceive'] extends true?K:never}[Harness];
export const registeredHarnesses:readonly Harness[] = Object.freeze(Object.keys(harnessCatalog) as Harness[]);
export const restorableHarnesses:readonly ReceiverHarness[] = Object.freeze(registeredHarnesses.filter((id):id is ReceiverHarness=>harnessCatalog[id].canReceive));
export function isHarness(value:unknown):value is Harness {return typeof value==='string' && Object.hasOwn(harnessCatalog,value);}
export function requireReceiver(value:unknown):asserts value is ReceiverHarness {
  if(!isHarness(value))throw new Error('Unknown target harness');
  if(!harnessCatalog[value].canReceive)throw new Error('CAPSULE_RECEIVER_UNVERIFIED: '+harnessCatalog[value].displayName+' native session import and resume have not been verified. Choose '+restorableHarnesses.join(', ')+'.');
}
export function harnessHome(host:Harness,env:NodeJS.ProcessEnv=process.env,home:string=env.HOME||homedir()):string {
  const spec=harnessCatalog[host], configured=env[spec.homeVariable]?.trim();
  if(!configured)return join(home,spec.defaultHome);
  if(configured==='~')return home;
  return configured.startsWith('~/')?join(home,configured.slice(2)):resolve(configured);
}
