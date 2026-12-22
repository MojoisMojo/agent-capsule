import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Harness } from './types.ts';

export function capsuleHome(): string {
  const configured = process.env.CAPSULE_HOME || process.env.AGENT_GO_HOME;
  if (configured) return resolve(configured);
  const home = process.env.HOME ? resolve(process.env.HOME) : homedir();
  const primary = join(home, '.capsule');
  const legacy = join(home, '.agent-go');
  if (!existsSync(primary) && existsSync(legacy)) return legacy;
  return primary;
}

export function storePath(explicit?: string, cwd = process.cwd()): string {
  const configured = explicit || process.env.CAPSULE_STORE || process.env.AGENT_GO_STORE;
  if (configured) {
    if (configured.includes('://')) throw new Error('--store is a local directory. Set the endpoint with --from or --to');
    return resolve(cwd, configured);
  }
  return join(capsuleHome(), 'store');
}

export function storeDirectory(explicit?: string, cwd = process.cwd()): string {
  const directory = storePath(explicit,cwd);
  if (!explicit && !process.env.CAPSULE_STORE && !process.env.AGENT_GO_STORE) mkdirSync(directory, { recursive:true, mode:0o700 });
  return directory;
}

export function portableName(value: string): string {
  const stem = basename(value).normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[^A-Za-z0-9]+|[-.]+$/g, '').slice(0, 88);
  return stem || 'project-' + createHash('sha256').update(value).digest('hex').slice(0, 10);
}

export function unusedRef(store:{readRef:(name:string)=>string|null},stem:string){
  let name=stem;
  for(let n=2;store.readRef(name)!==null;n++){
    const suffix='-'+n;
    name=stem.slice(0,128-suffix.length)+suffix;
  }
  return name;
}

export function defaultSaveRef(store:Parameters<typeof unusedRef>[0],workspace:string){
  const stamp=new Date().toISOString().slice(5,16).replaceAll('-','').replace('T','-').replace(':','');
  return unusedRef(store,portableName(workspace)+'-'+stamp);
}

export function workspaceReference(workspace: string): string {
  return portableName(workspace) + '-latest';
}

export function restoreDestination(ref: string): string {
  const parent = join(capsuleHome(), 'restores');
  // Only load creates the private parent, after destination preflight.
  return join(parent, portableName(ref) + '-' + randomUUID());
}

export function shellWord(value: string): string {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

type Restored = { harness: Harness; workspace: string; session: string; sessionId: string; codexHome?: string; claudeHome?:string; piHome?:string; registration?:{status:string;error?:string;profile?:string;notice?:string};registrationReceipt?:string;attachReceipt?:unknown };

// DSH activates imported files through the installed /cap (or /capsule) command in the receiving host.
export function resumeCommand(result: Restored, image: string, store: string,launcher?:{binary:string;node?:string}): string {
  const program=launcher?shellWord(launcher.binary):result.harness;
  const runtime=launcher?.node&&['pi','claude'].includes(result.harness)?'PATH='+shellWord(dirname(launcher.node))+':"$PATH" ':'';
  if(result.harness==='pi-roam'){
    const receipt=result.registration;
    if(!receipt)return 'Isolated Pi Roam history at '+shellWord(result.session)+'. Load without --isolated-state to register it.';
    if(receipt.status==='failed')throw new Error('Pi Roam import failed: '+receipt.error);
    if(receipt.status==='queued')return 'Queued for Pi Roam. Start the instance with the Capsule plugin (cap setup --pi-roam). Registration receipt: '+result.registrationReceipt;
    return 'Open Pi Roam session '+result.sessionId+' on This device in '+shellWord(result.workspace)+'. Send a message when ready.';
  }
  if(result.registration){
    if(result.registration.status==='failed')throw new Error('DSH import failed: '+result.registration.error);
    const profile=result.registration.profile==='web'?'Web':result.registration.profile==='any'?'Desktop or Web':'Desktop';
    const action='Open '+shellWord(result.workspace)+' in DeepSeek Harness '+profile+' and select '+result.sessionId+' in Sessions.';
    const next=result.registration.status==='registered'?action:'Waiting for the Capsule '+profile+' plugin. '+action+' Registration receipt: '+result.registrationReceipt;
    return result.registration.notice?result.registration.notice+' '+next:next;
  }
  if (result.harness==='claude') {
    if (!result.claudeHome) throw new Error('Missing isolated Claude configuration in recovery');
    return 'cd '+shellWord(result.workspace)+' && CLAUDE_CONFIG_DIR='+shellWord(result.claudeHome)+' '+runtime+program+' --resume '+shellWord(result.sessionId);
  }
  if (result.harness === 'codex') {
    if (!result.codexHome) throw new Error('Missing isolated CODEX_HOME in recovery');
    return 'cd ' + shellWord(result.workspace) + ' && CODEX_HOME=' + shellWord(result.codexHome) + ' '+program+' resume ' + shellWord(result.sessionId);
  }
  if (result.harness === 'pi') return 'cd ' + shellWord(result.workspace) + ' && ' +
    (result.piHome?'PI_CODING_AGENT_DIR='+shellWord(result.piHome)+' ':'')+runtime+program+' --session ' + shellWord(result.session);
  // DSH's command parser supports double quotes and backslash escapes, without shell expansion.
  const quote = (value: string) => '"' + value.replace(/["\\]/g, '\\$&') + '"';
  if (result.attachReceipt) return '/cap load ' + image + ' --attach ' + quote(result.workspace) + ' --on-conflict skip-workspace --store ' + quote(store);
  return '/cap load ' + image + ' ' + quote(result.workspace + '-dsh-' + randomUUID().slice(0,8)) + ' --store ' + quote(store);
}
