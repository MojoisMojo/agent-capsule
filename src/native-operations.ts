// Plain data is the boundary between a desktop host and its filesystem worker.
import {randomUUID} from 'node:crypto';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join,resolve} from 'node:path';
import {existsSync,readdirSync} from 'node:fs';
import {fork, load, save, saveCollection, type LoadOptions, type SaveOptions} from './image.ts';
import {assertSessionUnchanged, discoverSessions, recentSessions, resolveWorkspace, type DiscoveredSession} from './session-discovery.ts';
import {Store,sync} from './store.ts';
import {assertDistributionRef} from './distribution.ts';
import {createBundle,unbundle} from './bundle.ts';
import {transferImage} from './image-transfer.ts';
import {collectHistory,historyText,type Receipt} from './history/collect.ts';
import {historyOutput} from './history/search.ts';
import {sshSources} from './history/ssh.ts';
import {listedHosts,hostListText,type RecallScope} from './history/hosts.ts';
import {transferHistory,transferText} from './history/transfer.ts';
import {grab} from './chat-pull.ts';
import {isMainSession, querySessions, sessionsText, sessionTitle} from './cli-sessions.ts';
import {listRemotes, updateRemote} from './remotes.ts';
import {worktreeRoots} from './worktree-roots.ts';
import {imagesText,listStoredImages} from './cli-images.ts';
import {chatCapture,chatHandoff,type ChatSource,type ChatMove,type CaptureSettings} from './chat-handoff.ts';
import {hasStoredRef,loadSource} from './load-source.ts';
import {withStoreActivity} from './store-activity.ts';
import {deriveWithReview,saveWithReview} from './share-review.ts';
import {defaultSaveRef,restoreDestination} from './cli-paths.ts';
export type {CaptureDescriptor} from './chat-handoff.ts';
import {checkUpdate,setupUpdateNotice,updateText} from './update-notifier.ts';
import {integrationsCurrent,setupCapsule,setupText} from './host-setup.ts';
import {companionSetupHint} from './onboarding-hint.ts';
import {planWorkspace} from './plan.ts';
import {nativeSSHTransfer} from './ssh.ts';
import {desktopRestore,restoreCollection} from './desktop-restore.ts';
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
interface Archive {output:string;base?:string;force?:boolean}
async function archive(store:Store,image:string,options:Archive){
  const {output,base}=options;
  return createBundle(store,image,output,base,{force:options.force});
}

function historyNotice(receipt:Receipt|Awaited<ReturnType<typeof transferHistory>>){
  const cli=fileURLToPath(new URL('../lib/cli.js',import.meta.url));
  const lookup={cli,args:['history','--json'],help:['history','--help'],read:['history','--session','<id>','--json']};
  if('action' in receipt){
    if(receipt.action==='import'){
      const {web,imported,skipped,duplicates,conflicts}=receipt;
      return web?JSON.stringify({web,imported,skipped,duplicates,conflicts,lookup}):undefined;
    }
    if(!receipt.history)return;
    receipt=receipt.history;
  }
  const {directory,machine,status,complete,partial}=receipt;
  const issues=receipt.sources.filter(s=>s.status!=='complete').length;
  return JSON.stringify({directory,machine,status,complete,partial,
    sourcesWithGaps:issues,web:receipt.web,lookup});
}

export function operations(bridge:{verify():void; activate:Activate;registerDsh:NonNullable<HostGrabOptions['registerDsh']>}) {
  return {
    recent,
    historyFile:async(args:string[],values:Record<string,unknown>,cwd:string)=>{
      const receipt=await transferHistory(args,values,cwd);
      return {text:transferText(receipt,'/cap'),notice:historyNotice(receipt)};
    },
    history:(args:string[],values:Record<string,unknown>)=>historyOutput(args,values,'/cap'),
    recall:async(cwd:string,scope:RecallScope)=>{
      if(scope==='list'||scope==='choose'){
        const list=listedHosts();
        if(scope==='list'||list.hosts.length||list.incomplete)
          return {text:hostListText(list,'/cap'),notice:undefined};
        scope=[];
      }
      const receipt=await collectHistory(sshSources(scope),undefined,undefined,cwd);
      return {text:historyText(receipt,'/cap'),notice:historyNotice(receipt)};
    },
    sessions:async(options:Parameters<typeof querySessions>[0])=>{
      const {shown,candidates,total,truncated,scanLimited}=await querySessions(options);
      const text=sessionsText(shown,{all:options.targets.length!==1,candidates,total,truncated,scanLimited});
      return {text,rows:ticketed(shown)};
    },
    images:(root:string)=>imagesText(listStoredImages(new Store(root))),
    grab:(root:string,input:string,target:Harness,cwd:string,options:Omit<HostGrabOptions,'registerDsh'>,direct:boolean)=>
      grab(new Store(root),input,target,cwd,{...options,selected:checkedRow(options.selected),...(direct?{registerDsh:bridge.registerDsh}:{})}),
    plan:planWorkspace,
    update:async()=>updateText(await checkUpdate()),
    setup:async()=>{
      const setup=setupCapsule(),text=setupText(setup);
      if(!integrationsCurrent(setup))return text;
      const result=await checkUpdate({automatic:true});
      return result.updateAvailable?text+'\n'+setupUpdateNotice+'\n/cap update — '+updateText(result):text;
    },
    onboardingHint:()=>companionSetupHint(),
    status:(root:string)=>{
      const store=new Store(root);
      const refs=join(store.root,'refs');
      if(!existsSync(refs))return [];
      return readdirSync(refs).filter(name=>!name.endsWith('.lock')&&!name.endsWith('.tmp')).map(name=>name+'  '+store.resolve(name).slice(0,12));
    },
    save:(root:string,source:ChatSource,settings:CaptureSettings,output?:Archive)=>withStoreActivity(root,async()=>{
      const store=new Store(root);
      const {snapshot,options}=await chatCapture(store,checkedSource(source),settings,bridge.verify);
      if(options.newRef)options.ref=defaultSaveRef(store,options.workspace);
      const saved=await saveWithReview(store,{...settings,ref:options.ref!},target=>snapshot(options,target));
      if(output){
        try{await archive(store,saved.image,output);}
        catch(error){throw new Error('Saved '+options.ref+' ('+saved.image+'), but export failed. '+(error instanceof Error?error.message:error));}
      }
      return saved;
    }),
    saveMany:(root:string,workspace:string,request:{rows?:DiscoveredSession[];recent?:number;harness?:Harness;constrainWorkspace?:boolean},
      settings:CaptureSettings,output?:Archive)=>withStoreActivity(root,async()=>{
      const store=new Store(root);
      let selected:DiscoveredSession[];
      if(request.rows?.length){
        selected=request.rows.map(row=>{
          const checked=checkedRow(row);
          if(!checked)throw new Error('Run /cap sessions and choose a session from that list.');
          assertSessionUnchanged(checked);
          return checked;
        });
        if(request.harness && selected.some(row=>row.harness!==request.harness))throw new Error('Selected session does not match --harness');
        if(request.constrainWorkspace){
          const scope=worktreeRoots(resolveWorkspace(undefined,workspace).workspace);
          if(selected.some(row=>!scope.has(row.workspace)))throw new Error('Selected session does not belong to the requested project');
        }
      }else if(request.recent){
        const project=resolveWorkspace(undefined,workspace).workspace;
        const rows=(await discoverSessions(project,{harness:request.harness}))
          .filter(row=>!row.skipped && isMainSession(row))
          .sort((a,b)=>b.completedAtMs-a.completedAtMs);
        selected=rows.slice(0,request.recent);
        if(!selected.length)throw new Error('No ready sessions found.');
        for(const row of selected)assertSessionUnchanged(row);
      }else throw new Error('Choose sessions to save.');
      const ref=settings.ref??defaultSaveRef(store,selected[0].workspace);
      const items:SaveOptions[]=selected.map(row=>({
        ...settings,ref,harness:row.harness,session:row.session,record:row.record,workspace:row.workspace,
        workspaceAlias:row.association!=='runtime_workspace_roots' && row.nativeCwd!==row.workspace?row.nativeCwd:undefined,
        verifySelection:()=>assertSessionUnchanged(row),
      }));
      const saved=await saveWithReview(store,{...settings,ref},target=>items.length>1
        ? saveCollection(target,selected.map((row,i)=>({
            options:items[i],title:sessionTitle(row),updatedAtMs:row.updatedAtMs??row.completedAtMs,
          })))
        : save(target,items[0]));
      if(output){
        try{await archive(store,saved.image,output);}
        catch(error){throw new Error('Saved '+ref+' ('+saved.image+'), but export failed. '+(error instanceof Error?error.message:error));}
      }
      return {...saved,ref,count:selected.length};
    }),
    rm:(root:string,name:string)=>new Store(root).removeRef(name),
    rename:(root:string,from:string,to:string,force=false)=>{
      assertDistributionRef(from);
      assertDistributionRef(to);
      return new Store(root).renameRef(from,to,force);
    },
    remote:(action:'ls'|'add'|'rm',name?:string,target?:string)=>
      action==='ls'?listRemotes():updateRemote(name!,action==='add'?target:undefined),
    move:(root:string,source:ChatSource|string,settings:CaptureSettings,job:ChatMove)=>
      chatHandoff(new Store(root),typeof source==='string'?source:checkedSource(source),settings,job,bridge.verify,bridge.registerDsh),
    saveFrom:(root:string,selector:string,settings:CaptureSettings,output?:Archive)=>withStoreActivity(root,async()=>{
      if(!settings.content)throw new Error('Missing save settings');
      const store=new Store(root);
      const saved=await deriveWithReview(store,selector,{...settings,content:settings.content});
      if(output){
        try{await archive(store,saved.image,output);}
        catch(error){throw new Error('Saved '+saved.ref+' ('+saved.image+'), but export failed. '+(error instanceof Error?error.message:error));}
      }
      return saved;
    }),
    export:(root:string,image:string,output:Archive)=>{
      const store=new Store(root);
      if(!hasStoredRef(store,image) && !(/^[a-f0-9]{64}$/.test(image)&&existsSync(store.objectPath(image))))
        throw new Error('Image not found: '+image+'. Use /cap save first.');
      return archive(store,image,output);
    },
    import:(root:string,input:string,ref?:string,expected?:string|null,force=false)=>
      unbundle(new Store(root),input,{ref,expected,autoRef:true,force}),
    transfer:(root:string,direction:'push'|'pull',image:string,address:string,
      options:{ref?:string;expected?:string|null;installRemote?:boolean})=>
      transferImage(new Store(root),direction,image,address,options),
    workflow:(root:string,command:string,args:string[],values:Parameters<typeof runWorkflowCommand>[3],cwd:string)=>
      runWorkflowCommand(new Store(root),command,args,values,value=>value==='~'?homedir():resolve(cwd,value.startsWith('~/')?join(homedir(),value.slice(2)):value)),
    fork:(root:string,image:string,ref?:string,exclusive=false)=>{
      const store=new Store(root);
      if(!exclusive)return fork(store,image,ref);
      const branch=fork(store,image);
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
      const image=received?.image??store.resolve(selector);
      const collection=store.collection(image);
      const loadOptions={...options,...(job.direct?{registerDsh:bridge.registerDsh}:{})};
      if(collection){
        // A single Pi attach stages a switch with rollback. A batch registers
        // all members in the requested host and leaves the current chat open.
        const isolated=job.isolated && !(job.activate && options.attach);
        return restoreCollection(store,image,collection.members.map(member=>({member,target})),
          {project:cwd,into:job.into,here:job.here,isolated,loadOptions});
      }
      if(!job.isolated)return desktopRestore(store,image,target,cwd,job.into,job.here,loadOptions);
      const destination=job.into??restoreDestination(image);
      const activate=job.activate;
      let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
      const recovery=load(store,image,destination,target,{...options,
        freshSession:activate&&target==='dsh',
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
