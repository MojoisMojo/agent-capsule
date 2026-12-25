import {lstatSync} from 'node:fs';
import {join} from 'node:path';
import {canonicalDirectory,worktreeRoots} from '../../worktree-roots.ts';
import {withT3Rpc} from './rpc.ts';
import type {T3Receipt} from './target.ts';

export function validProjectId(id:unknown):id is string {
  return typeof id==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,255}$/.test(id);
}
interface Candidate {
  path:string;
  projectId?:string;
  sources:string[];
  alreadyImported:boolean;
  threadCount:number;
  lastActiveAt:string|null;
}
function object(row:unknown):row is Record<string,unknown>{
  return !!row&&typeof row==='object'&&!Array.isArray(row);
}
function count(value:unknown):value is number{
  return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
}
function candidate(c:unknown):c is Candidate {
  return object(c)&&typeof c.path==='string'&&c.path.trim()===c.path&&!/[\x00-\x1f\x7f]/.test(c.path)&&
    (c.projectId===undefined||validProjectId(c.projectId))&&typeof c.alreadyImported==='boolean'&&
    Array.isArray(c.sources)&&c.sources.every(s=>['codex','claudeAgent','pi'].includes(s))&&
    count(c.threadCount)&&(c.lastActiveAt===null||typeof c.lastActiveAt==='string');
}

function projectRoots(checkout:string){
  const allowed=new Set([checkout]);
  // Upstream groups linked worktrees under the main checkout. A sibling
  // worktree, nested repository or prefix match cannot authorize an import.
  if(lstatSync(join(checkout,'.git'),{throwIfNoEntry:false})?.isFile()){
    for(const root of worktreeRoots(checkout)){
      if(lstatSync(join(root,'.git'),{throwIfNoEntry:false})?.isDirectory()&&worktreeRoots(root).has(checkout))
        allowed.add(root);
    }
  }
  return allowed;
}

interface Claim {
  workspace:string;
  projectId?:string;
  mtime:number;
  beforeImport:(pending:T3Receipt)=>void;
}

export async function claimT3(native:T3Receipt,input:Claim):Promise<T3Receipt>{
  if(!process.env.CAPSULE_T3_WS_TICKET&&!process.env.CAPSULE_T3_TOKEN)return native;
  let pending:T3Receipt|undefined;
  try{
    return await withT3Rpc<T3Receipt>(async call=>{
      const scan=await call('agentSessions.scan',{});
      if(!object(scan)||!Array.isArray(scan.candidates)||!scan.candidates.every(candidate)||
          scan.truncated!==undefined&&scan.truncated!==false)
        return {...native,reason:'T3 Code scan was incomplete or incompatible. No import requested.'};
      const allowed=projectRoots(input.workspace);
      const matches=scan.candidates.filter(c=>allowed.has(canonicalDirectory(c.path)??''));
      const match=matches[0];
      if(matches.length!==1||!match.alreadyImported||!match.projectId||
          scan.candidates.filter(c=>c.projectId===match.projectId).length!==1)
        return {...native,reason:'T3 Code did not find one registered project for this checkout.'};
      const project={...native,projectId:match.projectId,workspaceRoot:match.path};
      if(match.threadCount!==1||match.sources.length!==1||match.sources[0]!== (native.provider==='claude'?'claudeAgent':'codex'))
        return {...project,reason:'T3 Code imports the entire project. The scan did not isolate one matching provider session.'};
      // Scanner.lastActiveAt is the latest transcript mtime, at millisecond
      // precision. It narrows the scope but does not prove a native ID.
      if(!match.lastActiveAt||Date.parse(match.lastActiveAt)!==input.mtime)
        return {...project,reason:'T3 Code scan did not match the published transcript timestamp.'};
      if(!input.projectId)
        return {...project,reason:'T3 Code import covers the whole project. To authorize it, repeat with --t3-import-project '+match.projectId+'.'};
      if(input.projectId!==match.projectId)
        return {...project,reason:'T3 Code project ID differs from the authorized project. No import requested.'};
      const uncertain:T3Receipt={...project,status:'unconfirmed',
        reason:'T3 Code project import has no confirmed result. Capsule will not repeat it automatically.',
        instructions:'Check the project in T3 Code for this session before any manual import. The native session remains available.'};
      input.beforeImport(uncertain);
      pending=uncertain;
      const result=await call('agentSessions.import',{projectId:match.projectId,expectedWorkspaceRoot:match.path});
      if(!object(result)||!count(result.importedCount)||!count(result.skippedCount))return uncertain;
      const {importedCount,skippedCount}=result;
      if(importedCount!==1||skippedCount!==0)return {...uncertain,importedCount,skippedCount,
        reason:'T3 Code reported project totals that do not confirm this session. No automatic retry.'};
      return {...project,status:'project-imported',importedCount,skippedCount,
        reason:'T3 Code reported a project import. The server does not confirm individual session IDs.',
        instructions:'Open the T3 Code project, verify the imported conversation and select it to continue.'};
    });
  }catch{
    // Transport errors may include bearer credentials, ticket URLs or arbitrary server text.
    return pending??{...native,reason:'T3 Code local server, authorization or scan unavailable. No import requested.'};
  }
}
