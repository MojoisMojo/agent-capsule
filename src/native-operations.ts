// Plain data is the boundary between a desktop host and its filesystem worker.
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {existsSync,readdirSync} from 'node:fs';
import {saveCaptureRecords, fork, load, type LoadOptions, type CaptureRecords} from './image.ts';
import {recentSessions, type DiscoveredSession} from './session-discovery.ts';
import {Store,sync} from './store.ts';
import {unbundle} from './bundle.ts';
import {pullRegistry,pushRegistry} from './registry.ts';
import {pullSSH,syncSSH} from './ssh.ts';
import {grab,exportChat} from './chat-pull.ts';
import {rowsFromFile} from './session-io.ts';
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
  if(!row || row.id!==selected.id || row.session!==selected.session)throw new Error('This list expired. Run /cap recent and choose the session again.');
  return row;
}

export type HostGrabOptions=NonNullable<Parameters<typeof grab>[4]>;
export type Activate= (recovery:ReturnType<typeof load>)=>Promise<boolean>;
export type SaveJob=Parameters<typeof saveCaptureRecords>[2];
export type CaptureDescriptor=Omit<CaptureRecords,'verifySource'|'native'|'messages'> & {directory:string};

export function operations(bridge:{verify():void; activate:Activate;registerDsh:NonNullable<HostGrabOptions['registerDsh']>}) {
  return {
    recent,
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
    save:(root:string,descriptor:CaptureDescriptor,options:SaveJob)=>{
      const {directory,...record}=descriptor;
      return saveCaptureRecords(new Store(root),{...record,native:rowsFromFile(join(directory,'native')),messages:rowsFromFile(join(directory,'messages'))},options,bridge.verify);
    },
    export:(root:string,image:string,cwd:string,name?:string)=>exportChat(new Store(root),image,cwd,name),
    import:(root:string,input:string,ref?:string,expected?:string|null)=>
      unbundle(new Store(root),input,{ref,expected}),
    push:(root:string,image:string,target:string,ref?:string)=>{
      const store=new Store(root);
      if(/^https?:\/\//.test(target))return pushRegistry(store,image,target,ref??(/^[a-f0-9]{64}$/.test(image)?'latest':image),
        {token:process.env.CAPSULE_REGISTRY_TOKEN??process.env.AGENT_GO_REGISTRY_TOKEN});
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
    eject:(root:string,image:string,target:Harness,cwd:string,options:LoadOptions,direct=false)=>desktopRestore(new Store(root),image,target,cwd,undefined,true,{...options,...(direct?{registerDsh:bridge.registerDsh}:{})}),
    load:async(root:string,image:string,destination:string,target:Harness,options:LoadOptions,activate=false)=>{
      let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
      const recovery=load(new Store(root),image,destination,target,{...options,
        ...(activate&&options.attach?{onAttachRollback:(rollback:()=>void,accept:()=>void)=>{undo=rollback;commit=accept;}}:{})});
      if(activate){
        try{if(await bridge.activate(recovery))commit?.();else undo?.();}
        catch(error){undo?.();throw error;}
      }
      return recovery;
    },
  };
}
export type NativeOperations=ReturnType<typeof operations>;
