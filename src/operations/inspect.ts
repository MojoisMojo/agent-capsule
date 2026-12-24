import {existsSync} from 'node:fs';
import {withBundle} from '../bundle-view.ts';
import {inspectImage} from '../inspect.ts';
import {auditShare,type ShareOptions} from '../share-audit.ts';
import type {Store} from '../store.ts';

// For inspect/audit an existing archive takes precedence over a local name.
// Only an explicitly supplied store may contribute the base of a delta archive.
export function inspectArchive(command:'inspect'|'audit',file:string,options:ShareOptions,base?:Store){
  if(!/\.(?:capsule|agb)$/i.test(file)||!existsSync(file))return;
  return withBundle(file,base,(view,id)=>command==='inspect'?inspectImage(view,id):auditShare(view,id,options));
}
