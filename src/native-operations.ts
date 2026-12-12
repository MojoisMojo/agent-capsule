// Plain data is the boundary between a desktop host and its filesystem worker.
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {existsSync,readdirSync} from 'node:fs';
import {fork, load, type LoadOptions} from './image.ts';
import {recentSessions, type DiscoveredSession} from './session-discovery.ts';
import {Store,sync} from './store.ts';
import {createBundle,unbundle} from './bundle.ts';
import {pullRegistry,pushRegistry} from './registry.ts';
import {pullSSH,syncSSH} from './ssh.ts';
import {grab,exportChat} from './chat-pull.ts';
import {querySessions,sessionsText} from './cli-sessions.ts';
import {imagesText,listStoredImages} from './cli-images.ts';
import {chatCapture,chatHandoff,type ChatSource,type ChatMove,type CaptureSettings} from './chat-handoff.ts';
import {hasStoredRef,loadSource} from './load-source.ts';
import {withStoreActivity} from './store-activity.ts';
import {readDenyTerms} from './share-audit.ts';
import {restoreDestination} from './cli-paths.ts';
export type {CaptureDescriptor} from './chat-handoff.ts';
import {setupCapsule,setupText} from './host-setup.ts';
import {planWorkspace} from './plan.ts';
import {nativeSSHTransfer} from './ssh.ts';
import {desktopRestore} from './desktop-restore.ts';
import {runWorkflowCommand} from '../integrations/workflow.ts';
import type {Harness} from './types.ts';

// Discovery binds a file stamp to the original row by identity. An opaque
// ticket lets a later numbered selection recover that same row in this worker.
const tickets=new Map<string,DiscoveredSession>();
async function recent(...args:Parameters<typeof recentSessions>){
  const rows=await recentSessions(...args);
  return ticketed(rows);
}
function ticketed(rows:DiscoveredSession[]){
  return rows.map(row=>{
    const ticket=randomUUID();
    tickets.set(ticket,row);
    if(tickets.size>1536)tickets.delete(tickets.keys().next().value!);
    return {...row,ticket};
  });
}
function checkedRow(selected:DiscoveredSession|undefined) {
  if(!selected)return;
  const row=tickets.get((selected as DiscoveredSession & {ticket:string}).ticket);
  if(!row || row.id!==selected.id || row.session!==selected.session)throw new Error('This list expired. Run /cap sessions and choose the session again.');
  return row;
}

export type HostGrabOptions=NonNullable<Parameters<typeof grab>[4]>;
export type Activate= (recovery:ReturnType<typeof load>)=>Promise<boolean>;
function checkedSource(source:ChatSource):ChatSource {
  return 'descriptor' in source?source:{...source,selected:checkedRow(source.selected)};
}
interface Archive {output:string;base?:string;public?:boolean;denyTerms?:string}
async function archive(store:Store,image:string,options:Archive){
  const {output,base,denyTerms}=options;
  return createBundle(store,image,output,base,{public:options.public,denyTerms:denyTerms?readDenyTerms(denyTerms):undefined});
}

export function operations(bridge:{verify():void; activate:Activate;registerDsh:NonNullable<HostGrabOptions['registerDsh']>}) {
  return {
    recent,
    sessions:async(options:Parameters<typeof querySessions>[0])=>{
      const {shown,total,truncated,scanLimited}=await querySessions(options);
      const text=sessionsText(shown,{all:options.targets.length!==1,total,truncated,scanLimited});
      return {text,rows:ticketed(shown)};
    },
    images:(root:string)=>imagesText(listStoredImages(new Store(root))),
    grab:(root:string,input:string,target:Harness,cwd:string,options:Omit<HostGrabOptions,'registerDsh'>,direct:boolean)=>
      grab(new Store(root),input,target,cwd,{...options,selected:checkedRow(options.selected),...(direct?{registerDsh:bridge.registerDsh}:{})}),
    plan:planWorkspace,
    setup:()=>setupText(setupCapsule()),
    status:(root:string)=>{
      const store=new Store(root);
      const refs=join(store.root,'refs');
      if(!existsSync(refs))return [];
      return readdirSync(refs).filter(name=>!name.endsWith('.lock')&&!name.endsWith('.tmp')).map(name=>name+'  '+store.resolve(name).slice(0,12));
    },
    save:(root:string,source:ChatSource,settings:CaptureSettings,output?:Archive)=>withStoreActivity(root,async()=>{
      const store=new Store(root);
      const {snapshot,options}=await chatCapture(store,checkedSource(source),settings,bridge.verify);
      const saved=snapshot(options);
      if(output){
        try{await archive(store,saved.image,output);}
        catch(error){throw new Error('Saved '+settings.ref+' ('+saved.image+'), but export failed. '+(error instanceof Error?error.message:error));}
      }
      return saved;
    }),
    move:(root:string,source:ChatSource|string,settings:CaptureSettings,job:ChatMove)=>
      chatHandoff(new Store(root),typeof source==='string'?source:checkedSource(source),settings,job,bridge.verify,bridge.registerDsh),
    share:(root:string,source:ChatSource,settings:CaptureSettings,cwd:string,name?:string)=>withStoreActivity(root,async()=>{
      const store=new Store(root);
      const {snapshot,options}=await chatCapture(store,checkedSource(source),{...settings,workspaceMode:'skeleton'},bridge.verify);
      const saved=snapshot(options);
      return {text:await exportChat(store,saved.image,cwd,name),skipped:saved.report.skippedExternalSymlinks};
    }),
    export:(root:string,image:string,output:Archive)=>{
      const store=new Store(root);
      if(!hasStoredRef(store,image) && !(/^[a-f0-9]{64}$/.test(image)&&existsSync(store.objectPath(image))))
        throw new Error('Image not found: '+image+'. Use /cap save first.');
      return archive(store,image,output);
    },
    import:(root:string,input:string,ref?:string,expected?:string|null)=>
      unbundle(new Store(root),input,{ref,expected,autoRef:true}),
    push:(root:string,image:string,target:string,ref?:string,isPublic?:boolean,denyTerms?:string)=>{
      const store=new Store(root);
      if(/^https?:\/\//.test(target))return pushRegistry(store,image,target,ref??(/^[a-f0-9]{64}$/.test(image)?'latest':image),
        {public:isPublic,denyTerms:denyTerms?readDenyTerms(denyTerms):undefined,token:process.env.CAPSULE_REGISTRY_TOKEN??process.env.AGENT_GO_REGISTRY_TOKEN});
      if(target.startsWith('ssh://'))return syncSSH(store,target,image,{ref});
      return sync(store,new Store(target),image,ref??(/^[a-f0-9]{64}$/.test(image)?undefined:image));
    },
    pull:(root:string,image:string,source:string,ref?:string)=>{
      const store=new Store(root);
      if(/^https?:\/\//.test(source))return pullRegistry(store,image,source,ref??(/^[a-f0-9]{64}$/.test(image)?'latest':image),
        {token:process.env.CAPSULE_REGISTRY_TOKEN??process.env.AGENT_GO_REGISTRY_TOKEN});
      if(source.startsWith('ssh://'))return pullSSH(store,source,image,{ref});
      return sync(new Store(source),store,image,ref??(/^[a-f0-9]{64}$/.test(image)?undefined:image));
    },
    workflow:(root:string,command:string,args:string[],values:Parameters<typeof runWorkflowCommand>[3],save:Parameters<typeof runWorkflowCommand>[4],cwd:string)=>
      runWorkflowCommand(new Store(root),command,args,values,save,value=>value==='~'?homedir():resolve(cwd,value.startsWith('~/')?join(homedir(),value.slice(2)):value)),
    fork:(root:string,image:string,ref?:string)=>{
      const store=new Store(root),branch=fork(store,image);
      if(ref)store.publish(ref,branch.image,null);
      return branch;
    },
    sync:(root:string,to:string,image:string,ref?:string)=>sync(new Store(root),new Store(to),image,ref),
    ssh:(root:string,image:string,endpoint:string,into?:string,target?:Harness,options?:LoadOptions)=>
      nativeSSHTransfer(new Store(root),image,endpoint,into,target,options),
    open:(root:string,selector:string,cwd:string,target:Harness,options:LoadOptions,
      job:{into?:string;here:boolean;isolated:boolean;activate:boolean;direct:boolean;ref?:string})=>withStoreActivity(root,async()=>{
      const store=new Store(root);
      const received=await loadSource(store,selector,{cwd,destination:job.into,ref:job.ref});
      const image=received?.image??selector;
      if(!job.isolated)return desktopRestore(store,image,target,cwd,job.into,job.here,
        {...options,...(job.direct?{registerDsh:bridge.registerDsh}:{})});
      const destination=job.into??restoreDestination(image);
      const activate=job.activate;
      let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
      const recovery=load(store,image,destination,target,{...options,
        ...(activate&&options.attach?{onAttachRollback:(rollback:()=>void,accept:()=>void)=>{undo=rollback;commit=accept;}}:{})});
      if(activate){
        try{if(await bridge.activate(recovery))commit?.();else undo?.();}
        catch(error){undo?.();throw error;}
      }
      return recovery;
    }),
  };
}
export type NativeOperations=ReturnType<typeof operations>;
