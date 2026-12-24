import {restoreCollection,type CollectionSettings,type CollectionTarget} from '../desktop-restore.ts';
import {loadSource,type LoadSourceOptions} from '../load-source.ts';
import type {Store} from '../store.ts';
import type {Harness} from '../types.ts';

// A selector can be a mutable name or an archive whose import publishes a name.
// Resolve it once, before asking the user which members to restore. The executor
// revalidates this exact graph under the store guard after selection.
export async function prepareLoad(store:Store,selector:string,options:LoadSourceOptions){
  const received=await loadSource(store,selector,options);
  const root=received?.image??store.resolve(selector);
  const collection=store.collection(root);
  if(!collection)return {kind:'image' as const,root,received};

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
