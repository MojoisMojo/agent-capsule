import type {Harness} from '../catalog.ts';

export type T3Provider='claude'|'codex';

export function t3Provider(source?:Harness,explicit?:T3Provider):T3Provider {
  if(explicit!==undefined&&explicit!=='claude'&&explicit!=='codex')throw new Error('Invalid T3 provider');
  return explicit??(source==='claude'?'claude':'codex');
}

export interface T3Receipt {
  provider:T3Provider;
  status:'isolated'|'manual'|'project-imported'|'unconfirmed';
  reason:string;
  instructions:string;
  projectId?:string;
  workspaceRoot?:string;
  importedCount?:number;
  skippedCount?:number;
}

export function t3Delivery(provider:T3Provider|undefined,desktop:boolean):{requestedHarness?:'t3code';t3code?:T3Receipt}{
  if(!provider)return {};
  return {requestedHarness:'t3code',t3code:desktop?{
    provider,status:'manual',reason:'T3 Code RPC is not configured.',
    instructions:'Open the receiving project in T3 Code, review and import local '+(provider==='claude'?'Claude Code':'Codex')+
      ' sessions, then select the imported conversation to continue. Check the project scope before importing.',
  }:{
    provider,status:'isolated',reason:'Isolated state is outside the active provider profile.',
    instructions:'Use the native resume command or load again without --isolated-state for T3 Code.',
  }};
}
