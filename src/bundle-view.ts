import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {unbundle} from './bundle.ts';
import {Store} from './store.ts';
import {withStoreActivity} from './store-activity.ts';

/** Verify the archive in a disposable store. An optional local store supplies delta base objects. */
export async function withBundle<T>(file:string,base:Store|undefined,inspect:(view:Store,root:string)=>T) {
  const open=async()=>{
    const root=mkdtempSync(join(tmpdir(),'agent-go-bundle-view-'));
    try{
      const view=new class extends Store {
        override objectPath(id:string) {
          const path=super.objectPath(id);
          if(existsSync(path)||!base)return path;
          const candidate=base.objectPath(id);
          return existsSync(candidate)?candidate:path;
        }
      }(root);
      const {image}=await unbundle(view,file);
      return inspect(view,image);
    }finally{rmSync(root,{recursive:true,force:true});}
  };
  return base?withStoreActivity(base.root,open):open();
}
