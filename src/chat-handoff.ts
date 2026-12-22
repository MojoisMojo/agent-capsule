import {join} from 'node:path';
import {handoffCapture,localHandoff} from './cli-handoff.ts';
import {type CaptureRecords,save,saveCaptureRecords,type SaveOptions,type LoadOptions} from './image.ts';
import {rowsFromFile} from './session-io.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,resolveWorkspace,type DiscoveredSession} from './session-discovery.ts';
import {worktreeRoots} from './worktree-roots.ts';
import type {Store} from './store.ts';
import type {Harness} from './types.ts';
import {handoffSSH,pullSSH} from './ssh.ts';
import type {RegisterDsh} from './desktop-restore.ts';
import {assertDistributionRef} from './distribution.ts';

export type CaptureDescriptor=Omit<CaptureRecords,'verifySource'|'native'|'messages'> & {directory:string};
export type ChatSource=
  | {descriptor:CaptureDescriptor;session:string;workspace:string}
  | {selector:string;selected?:DiscoveredSession;cwd:string;workspace?:string;harness?:Harness};
export type CaptureSettings=Pick<SaveOptions,'protectText'|'share'|'implicitChat'|'content'|'leaf'|'workspaceMode'|'include'|'exclude'|'includeEphemeral'|'strictSymlinks'|'statCache'|'resources'|'ref'|'newRef'>;

export async function chatCapture(store:Store,source:ChatSource,settings:CaptureSettings,verify:()=>void){
  if(settings.ref!==undefined)assertDistributionRef(settings.ref);
  if('descriptor' in source){
    const {directory,...record}=source.descriptor;
    const options:SaveOptions={...settings,session:source.session,workspace:source.workspace,harness:record.harness};
    const snapshot=(capture:SaveOptions,target=store)=>saveCaptureRecords(target,{
      ...record,native:rowsFromFile(join(directory,'native')),messages:rowsFromFile(join(directory,'messages')),
    },capture,verify);
    return {options,snapshot};
  }
  const {selector,selected,harness}=source;
  const workspace=resolveWorkspace(source.workspace,source.cwd).workspace;
  const row=selected??pickDiscovered(await discoverSessions(workspace,{harness,includeSkipped:true}),selector);
  if(row.skipped)throw new Error('Session skipped: '+row.skipped);
  if(harness && row.harness!==harness)throw new Error('Selected session does not match --harness');
  if(source.workspace && !worktreeRoots(workspace).has(row.workspace))
    throw new Error('Selected session does not belong to the requested project');
  assertSessionUnchanged(row);
  const options:SaveOptions={...settings,harness:row.harness,session:row.session,record:row.record,workspace:row.workspace,
    workspaceAlias:row.association!=='runtime_workspace_roots' && row.nativeCwd!==row.workspace?row.nativeCwd:undefined,
    verifySelection:()=>assertSessionUnchanged(row)};
  return {options,snapshot:(capture:SaveOptions,target=store)=>save(target,capture)};
}

export interface ChatMove {
  target:Harness;
  into?:string;
  here?:string;
  isolated:boolean;
  host?:string;
  from?:string;
  loadOptions:LoadOptions;
  direct:boolean;
}

export async function chatHandoff(store:Store,source:ChatSource|string,settings:CaptureSettings,job:ChatMove,
  verify:()=>void,registerDsh:RegisterDsh){
  const {host,from,into,here,target,isolated,loadOptions}=job;
  const ref=settings.ref;
  const remote={into,target,ref,native:!isolated,loadOptions};
  if(from){
    if(typeof source!=='string')throw new Error('--from requires a saved image');
    return pullSSH(store,from,source,remote);
  }
  const local={target,here,into,ref,isolated,loadOptions:{...loadOptions,...(job.direct?{registerDsh}:{})}};
  if(typeof source==='string'){
    return host?handoffSSH(store,host,source,remote):localHandoff(store,source,local);
  }
  const {options,snapshot}=await chatCapture(store,source,settings,verify);
  const capture=(input:SaveOptions)=>snapshot(input).image;
  if(host)return handoffSSH(store,host,async existing=>capture(handoffCapture(options,existing,false,ref)),remote);
  return localHandoff(store,options,{...local,capture});
}
