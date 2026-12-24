import {save,saveCollection,type MemberInput,type SaveOptions} from '../image.ts';
import {assertSessionUnchanged,type DiscoveredSession} from '../session-discovery.ts';
import {saveWithReview,type Review} from '../share-review.ts';
import type {Store} from '../store.ts';

// Keep the exact discovery row for the last check before publication.
export function selectedSession(row:DiscoveredSession){
  return {
    harness:row.harness,session:row.session,record:row.record,workspace:row.workspace,
    workspaceAlias:row.association!=='runtime_workspace_roots' && row.nativeCwd!==row.workspace?row.nativeCwd:undefined,
    verifySelection:()=>assertSessionUnchanged(row),
  };
}

// A picker can yield just one session. Only multiple members need a collection
// manifest. Both forms must write into the store chosen for the share review.
export function saveSelection(store:Store,selection:SaveOptions|MemberInput[],review?:Review){
  const first=Array.isArray(selection)?selection[0]?.options:selection;
  if(!first)throw new Error('Choose sessions to save.');
  const {ref,newRef,share}=first;
  return saveWithReview(store,{ref:ref!,newRef,share},target=>
    Array.isArray(selection)&&selection.length>1?saveCollection(target,selection):save(target,first),review);
}
