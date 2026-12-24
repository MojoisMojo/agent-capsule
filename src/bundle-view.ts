import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unbundle} from './bundle.ts';
import {Store} from './store.ts';
import {withStoreActivity} from './store-activity.ts';

/** Verify the archive in a disposable store. An optional local store supplies delta base objects. */
export async function withBundle<T>(file:string,base:Store|undefined,inspect:(view:Store,root:string)=>T) {
  return withTemporaryStore(base,async view=>{
    const {image}=await unbundle(view,file);
    return inspect(view,image);
  });
}

// The overlay can read base objects but writes new ones only to its private directory.
export async function withTemporaryStore<T>(base:Store|undefined,run:(view:Store)=>Promise<T>,parent=tmpdir()) {
  const open=async()=>{
    const root=mkdtempSync(join(parent,'agent-go-bundle-view-'));
    try{
      const view=new class extends Store {
        override objectPath(id:string) {
          const path=super.objectPath(id);
          if(existsSync(path)||!base)return path;
          const candidate=base.objectPath(id);
          return existsSync(candidate)?candidate:path;
        }
      }(root);
      return await run(view);
    }finally{rmSync(root,{recursive:true,force:true});}
  };
  return base?withStoreActivity(base.root,open):open();
}
