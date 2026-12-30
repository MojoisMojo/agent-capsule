import type {Harness} from '../../types.ts';

export interface RestoredSession {
  harness:Harness;
  workspace:string;
  session:string;
  sessionId:string;
  codexHome?:string;
  claudeHome?:string;
  piHome?:string;
  registration?:{status:string;error?:string;profile?:string;notice?:string};
  registrationReceipt?:string;
  attachReceipt?:unknown;
}

// Validate each member before starting the next one, even when the caller
// will render the whole batch later. A queued registration is still usable.
export function resumeTarget(session:RestoredSession){
  const {registration,harness}=session;
  if(harness==='pi-roam'){
    if(registration?.status==='failed')throw new Error('Pi Roam import failed: '+registration.error);
    return {kind:harness,registration} as const;
  }
  if(registration){
    if(registration.status==='failed')throw new Error('DSH import failed: '+registration.error);
    return {kind:'registration' as const,registration};
  }
  if(harness==='claude'){
    if(!session.claudeHome)throw new Error('Missing isolated Claude configuration in recovery');
    return {kind:harness,home:session.claudeHome} as const;
  }
  if(harness==='codex'){
    if(!session.codexHome)throw new Error('Missing isolated CODEX_HOME in recovery');
    return {kind:harness,home:session.codexHome} as const;
  }
  return {kind:harness} as const;
}
