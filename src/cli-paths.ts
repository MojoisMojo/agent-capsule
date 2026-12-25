import {randomUUID} from 'node:crypto';
import {dirname} from 'node:path';
import {resumeTarget,type RestoredSession} from './restore-receipt.ts';

export function shellWord(value: string): string {
  return /^[A-Za-z0-9_./:-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

// Keep the two existing JSON shapes: single loads and collection members
// carry their own command, while local moves wrap the recovery.
export function withResume<T extends RestoredSession & {image:string}>(session:T,store:string){
  return {...session,resume:resumeCommand(session,session.image,store)};
}

export function withHandoffResume<T extends {image:string;restored:RestoredSession}>(receipt:T,store:string){
  return {...receipt,resume:resumeCommand(receipt.restored,receipt.image,store)};
}

// DSH activates imported files through the installed /cap (or /capsule) command in the receiving host.
export function resumeCommand(result: RestoredSession, image: string, store: string,launcher?:{binary:string;node?:string}): string {
  const program=launcher?shellWord(launcher.binary):result.harness;
  const runtime=launcher?.node&&['pi','claude'].includes(result.harness)?'PATH='+shellWord(dirname(launcher.node))+':"$PATH" ':'';
  const target=resumeTarget(result);
  if(target.kind==='pi-roam'){
    const receipt=target.registration;
    if(!receipt)return 'Isolated Pi Roam history at '+shellWord(result.session)+'. Load without --isolated-state to register it.';
    if(receipt.status==='queued')return 'Queued for Pi Roam. Start the instance with the Capsule plugin (cap setup --pi-roam). Registration receipt: '+result.registrationReceipt;
    return 'Open Pi Roam session '+result.sessionId+' on This device in '+shellWord(result.workspace)+'. Send a message when ready.';
  }
  if(target.kind==='registration'){
    const {registration}=target;
    const profile=registration.profile==='web'?'Web':registration.profile==='any'?'Desktop or Web':'Desktop';
    const action='Open '+shellWord(result.workspace)+' in DeepSeek Harness '+profile+' and select '+result.sessionId+' in Sessions.';
    const next=registration.status==='registered'?action:'Waiting for the Capsule '+profile+' plugin. '+action+' Registration receipt: '+result.registrationReceipt;
    return registration.notice?registration.notice+' '+next:next;
  }
  if (target.kind==='claude') {
    return 'cd '+shellWord(result.workspace)+' && CLAUDE_CONFIG_DIR='+shellWord(target.home)+' '+runtime+program+' --resume '+shellWord(result.sessionId);
  }
  if (target.kind === 'codex') {
    return 'cd ' + shellWord(result.workspace) + ' && CODEX_HOME=' + shellWord(target.home) + ' '+program+' resume ' + shellWord(result.sessionId);
  }
  if (target.kind === 'pi') return 'cd ' + shellWord(result.workspace) + ' && ' +
    (result.piHome?'PI_CODING_AGENT_DIR='+shellWord(result.piHome)+' ':'')+runtime+program+' --session ' + shellWord(result.session);
  // DSH's command parser supports double quotes and backslash escapes, without shell expansion.
  const quote = (value: string) => '"' + value.replace(/["\\]/g, '\\$&') + '"';
  if (result.attachReceipt) return '/cap load ' + image + ' --attach ' + quote(result.workspace) + ' --on-conflict skip-workspace --store ' + quote(store);
  return '/cap load ' + image + ' ' + quote(result.workspace + '-dsh-' + randomUUID().slice(0,8)) + ' --store ' + quote(store);
}
