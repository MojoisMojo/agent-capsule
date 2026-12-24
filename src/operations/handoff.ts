import {restoreDestination,resumeCommand} from '../cli-paths.ts';
import {desktopRestore,type DesktopOptions} from '../desktop-restore.ts';
import {load,save,type SaveOptions} from '../image.ts';
import {planReceivingProject} from '../receiving-project.ts';
import {handoffSSH,type SSHOptions} from '../ssh.ts';
import {withStoreActivity} from '../store-activity.ts';
import type {Store} from '../store.ts';
import type {Harness} from '../types.ts';

// Only the original local checkout may use the metadata-only fast path.
// Another project (even on this machine) must apply Git exclusions to skills.
function handoffCapture(source:SaveOptions,existing:boolean,inPlace:boolean,explicitRef?:string):SaveOptions {
  if(!existing)return {...source,workspaceMode:source.workspaceMode??'full'};
  if(source.workspaceMode && source.workspaceMode!=='none' || source.include?.length || source.includeEphemeral)
    throw new Error('An existing project only receives history. Choose an unused directory to transfer workspace files.');
  return {...source,workspaceMode:'none',statCache:false,localHandoff:inPlace,ref:explicitRef};
}

interface HandoffHooks {
  // Running plugins supply the host's checkpoint instead of rereading a log.
  capture?:(options:SaveOptions)=>string;
  confirm?:(capture:SaveOptions,project?:string,existing?:boolean)=>Promise<void>;
}

interface LocalHandoff extends HandoffHooks {
  target:Harness;
  into?:string;
  here?:string;
  isolated:boolean;
  ref?:string;
  loadOptions?:DesktopOptions;
}

// Only the receiving machine knows whether the project already exists.
// Defer live capture until that decision, and never recapture a saved image.
export function remoteHandoff(store:Store,host:string,source:SaveOptions|string,options:SSHOptions,hooks:HandoffHooks={}){
  if(typeof source==='string')return handoffSSH(store,host,source,options);
  return handoffSSH(store,host,async existing=>{
    const capture=handoffCapture(source,existing,false,options.ref);
    await hooks.confirm?.(capture,options.into,existing);
    return hooks.capture?hooks.capture(capture):save(store,capture).image;
  },options);
}

export function localHandoff(store:Store,source:SaveOptions|string,options:LocalHandoff){
  // Keep an unnamed capture reachable through publication of the new session.
  return withStoreActivity(store.root,async()=>{
    const {target,into,here,isolated,ref,loadOptions}=options;
    const snapshot=options.capture??((input:SaveOptions)=>save(store,input).image);
    if(isolated){
      if(typeof source!=='string')await options.confirm?.(source,into);
      const id=typeof source==='string'?source:snapshot(source);
      const restored=load(store,id,into??restoreDestination(id),target,loadOptions);
      return {image:restored.image,restored,resume:resumeCommand(restored,restored.image,store.root)};
    }
    const stored=typeof source==='string'?store.resolve(source):undefined;
    const original=typeof source==='string'?store.image(stored!).cwd:source.workspace;
    const destination=planReceivingProject(into??here??original,store.root);
    if(!into && !destination.existing)
      throw new Error('The source project is unavailable. Use --here to receive in the current project, or --into NEW_PROJECT.');
    const inPlace=destination.existing && destination.project===original;
    let id=stored!;
    if(typeof source!=='string'){
      const capture=handoffCapture(source,destination.existing,inPlace,ref);
      if(options.confirm){
        await options.confirm(capture,destination.project,destination.existing);
        destination.verify();
      }
      id=snapshot(capture);
    }
    destination.verify();
    const attach=destination.existing && into!==undefined && (!inPlace || typeof source==='string');
    const result=await desktopRestore(store,id,target,destination.project,destination.existing?undefined:destination.project,true,
      {...loadOptions,liveHandoff:typeof source!=='string',...(attach?{attach:destination.project,onConflict:'skip-workspace' as const}:{})});
    const restored={...result,workspaceScope:('reused' in result&&result.reused)?'unchanged' as const:destination.existing?'history-only' as const:'workspace' as const,
      workspaceMode:store.image(id).workspaceMode??'full'};
    return {image:restored.image,restored,resume:resumeCommand(restored,restored.image,store.root)};
  });
}
