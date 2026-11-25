import {relocateFileNode} from './file-stream.ts';
import {Store,assertName} from './store.ts';
import type {TreeNode} from './types.ts';

export type WorkspaceMode = 'full'|'skeleton'|'none';
const scaffolding = ['AGENTS.md','CLAUDE.md','.agents/skills','.pi/skills','.dsh/skills','.claude/skills'];

export function workspaceFilter(mode: WorkspaceMode, include: readonly string[] = []) {
  if (!['full','skeleton','none'].includes(mode)) throw new Error('Unknown workspace mode');
  if (include.length && mode!=='skeleton') throw new Error('--include requires skeleton mode');
  for (const path of include) for (const part of path.split('/')) {
    assertName(part);
    if (part.toLowerCase()==='.git') throw new Error('Skeleton paths cannot include Git metadata');
  }
  const paths=[...scaffolding,...include];
  return (path:string) => mode==='full'||(mode==='skeleton' && paths.some(p=>p===path||path.startsWith(p+'/')||p.startsWith(path+'/')));
}

export const skillRoots=['skills','.agents/skills','.pi/skills','.dsh/skills','.claude/skills'];
export function skillsOnly(path:string) { return skillRoots.some(p=>p===path||p.startsWith(path+'/')||path.startsWith(p+'/')); }

export function filterTree(store:Store,id:string,accept:(path:string)=>boolean,mappings:[string,string][]=[],prefix=''):string {
  const node=store.json<TreeNode>(id);
  const entries:TreeNode['entries']=[];
  for(const entry of node.entries){
    const path=prefix?prefix+'/'+entry.name:entry.name;
    if (!accept(path)) continue;
    if(entry.kind==='tree')entries.push({...entry,id:filterTree(store,entry.id!,accept,mappings,path)});
    else if(entry.kind==='file'&&mappings.length)entries.push({...entry,id:relocateFileNode(store,entry.id!,mappings)});
    else entries.push(entry);
  }
  return store.putJson({...node,entries});
}

/** Preserve project skill folders even when a template omits its workspace. */
export function skillResources(store:Store,project:string,resource?:string) {
  const folders = new Map<string,TreeNode['entries'][number]>();
  function read(root:string,path:string){
    let current=root;
    for (const name of path.split('/')) {
      const entry=store.json<TreeNode>(current).entries.find(item=>item.name===name);
      if (!entry || entry.kind!=='tree') return;
      current=entry.id!;
    }
    for (const entry of store.json<TreeNode>(current).entries) if(entry.kind==='tree') folders.set(entry.name,entry);
  }
  for (const path of skillRoots) if(resource) read(resource,path);
  for (const path of skillRoots.slice(1)) read(project,path);
  if (!folders.size) return undefined;
  const id=store.putJson({kind:'tree',entries:[...folders.values()].sort((a,b)=>a.name<b.name?-1:1)});
  return store.putJson({kind:'tree',entries:[{name:'skills',kind:'tree',id}]});
}
