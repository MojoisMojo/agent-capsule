import {withTemporaryStore} from './bundle-view.ts';
import {defaultSaveRef} from './capsule-paths.ts';
import {saveFromImage} from './save-content.ts';
import {auditShare} from './share-audit.ts';
import {Store,sync} from './store.ts';

export interface ShareReview {
  passed:boolean;
  counts:Record<string,number>;
  omittedTurns:number;
  warnings:string[];
}
export type Review=(review:ShareReview|undefined,ref:string,previous:string|null)=>Promise<string>;

const labels:Record<string,string>={
  credential:'possible credentials', 'personal-path':'personal paths', 'host-path':'host addresses',
  'git-remote':'Git remote addresses', 'high-entropy':'strings that may be tokens',
  'sensitive-name':'sensitive file names', 'inherited-private-history':'inherited private history',
  'source-history':'source history', 'opaque-file':'files that could not be scanned',
  'unreviewable-json':'JSON that could not be scanned', 'invalid-source-digest':'invalid source information',
};

function reviewShare(store:Store,id:string):ShareReview {
  const {passed,counts}=auditShare(store,id);
  const members=store.collection(id)?.members.map(member=>member.image)??[id];
  let omittedTurns=0;
  for(const member of members){
    const {workflow,content}=store.image(member);
    if(workflow&&content?.chat==='text'&&content.turns===undefined)
      omittedTurns+=workflow.sourceTurns-workflow.selectedTurns.length;
  }
  return {passed,counts,omittedTurns,warnings:Object.keys(counts).map(rule=>labels[rule]??rule)};
}

// Only the audited graph crosses into the user's library. In particular, the
// unfiltered native transcript and a cancelled export stay in the temporary store.
export async function saveWithReview<T extends {image:string}>(store:Store,options:{ref:string;newRef?:boolean;share?:boolean},
  capture:(target:Store)=>T,review?:Review):Promise<T & {ref:string;shareReview?:ShareReview;renamedFrom?:string}>{
  const {ref}=options;
  if(!options.share)return {...capture(store),ref};
  const previous=options.newRef?null:store.readRef(ref);
  return withTemporaryStore(store,async target=>{
    const saved=capture(target);
    const shareReview=reviewShare(target,saved.image);
    const name=review?await review(shareReview,ref,previous):ref;
    sync(target,store,saved.image);
    store.publish(name,saved.image,name===ref?previous:null);
    return {...saved,ref:name,shareReview,...(name===ref?{}:{renamedFrom:ref})};
  },store.root);
}

export async function deriveWithReview(store:Store,selector:string,
  options:Parameters<typeof saveFromImage>[2],review?:Review){
  const root=store.resolve(selector);
  const ref=options.ref??defaultSaveRef(store,store.image(store.collection(root)?.members[0].image??root).cwd);
  if(!options.share){
    const previous=options.ref?store.readRef(ref):null;
    const name=review?await review(undefined,ref,previous):ref;
    const saved=saveFromImage(store,root,{...options,ref:name,expectedRef:ref===name?previous:null});
    return {...saved,...(ref===name?{}:{renamedFrom:ref})};
  }
  return saveWithReview(store,{ref,newRef:!options.ref,share:true},
    target=>saveFromImage(target,root,{...options,ref}),review);
}
