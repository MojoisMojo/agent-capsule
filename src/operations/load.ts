import {desktopRestore,restoreCollection,type CollectionSettings,type CollectionTarget,type DesktopOptions} from '../desktop-restore.ts';
import {load,type LoadOptions} from '../image.ts';
import {loadSource,type LoadSourceOptions} from '../load-source.ts';
import type {Store} from '../store.ts';
import type {Harness} from '../types.ts';

export type Activate=(recovery:ReturnType<typeof load>)=>Promise<boolean>;
type ImageSettings=
  | {isolated:false;project:string;into?:string;here:boolean;loadOptions:DesktopOptions}
  | {isolated:true;destination:string;activate?:Activate;loadOptions:LoadOptions};

async function restoreImage(store:Store,root:string,target:Harness,settings:ImageSettings){
  if(!settings.isolated)
    return desktopRestore(store,root,target,settings.project,settings.into,settings.here,settings.loadOptions);
  const {destination,activate,loadOptions}=settings;
  if(!activate)return load(store,root,destination,target,loadOptions);

  // A live switch can be rejected after the overlay is staged. Only the host
  // can confirm activation, so keep the rollback local to this single restore.
  let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
  const recovery=load(store,root,destination,target,{...loadOptions,
    ...(loadOptions.attach?{onAttachRollback:(rollback:()=>void,accept:()=>void)=>{undo=rollback;commit=accept;}}:{})});
  try{if(await activate(recovery))commit?.();else undo?.();}
  catch(error){undo?.();throw error;}
  return recovery;
}

// A selector can be a mutable name or an archive whose import publishes a name.
// Resolve it once, before asking the user which members to restore. The executor
// revalidates this exact graph under the store guard after selection.
export async function prepareLoad(store:Store,selector:string,options:LoadSourceOptions){
  const {root,received}=await loadSource(store,selector,options);
  const collection=store.collection(root);
  if(!collection)return {
    kind:'image' as const,root,received,
    restore:(target:Harness,settings:ImageSettings)=>restoreImage(store,root,target,settings),
  };

  return {
    kind:'collection' as const,root,collection,
    async restore(selection:Harness|CollectionTarget[],settings:CollectionSettings){
      const targets=typeof selection==='string'
        ?collection.members.map(member=>({member,target:selection}))
        :selection;
      const restored=await restoreCollection(store,root,targets,settings);
      return {...received,image:root,sessionCount:restored.length,restored};
    },
  };
}
