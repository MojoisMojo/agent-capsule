import {readGitSelection,workspaceGit} from '../tree.ts';
import {realpathSync} from 'node:fs';
import {relocateFileNode} from '../file-stream.ts';
import {assertName} from '../object-format.ts';
import type {Store} from '../store.ts';
import type {TreeNode} from '../types.ts';

export const workspaceModes=['none','used','git','all','full','skills','skeleton'] as const;
export type WorkspaceMode = typeof workspaceModes[number];
export const instructions=['AGENTS.md','CLAUDE.md','GEMINI.md'];
export const skillRoots=['skills','.agents/skills','.pi/skills','.dsh/skills','.claude/skills','.codex/skills','.gemini/skills'];
export const projectMetadata=[...instructions,...skillRoots];
export function isProjectMetadata(path:string){
  return instructions.includes(path)||skillRoots.some(root=>path===root||path.startsWith(root+'/'));
}
export function projectSelection(exclude?:string[]){
  return workspaceFilter('none',projectMetadata,exclude);
}

export function workspacePath(path:string){
  if(process.platform==='win32')path=path.replaceAll('\\','/');
  if(path.startsWith('/') || /^[a-z]:/i.test(path))throw new Error('Expected a relative workspace path');
  const parts=path.split('/').filter(part=>part!=='' && part!=='.');
  if(!parts.length)throw new Error('Expected a workspace file or subdirectory');
  for(const part of parts){
    assertName(part);
    if(part.toLowerCase()==='.git')throw new Error('Workspace paths cannot include Git metadata');
  }
  return parts.join('/');
}

// Use the same NUL-delimited inventory for the Git delta and the tree
// walk. Only '? ' entries are untracked. Tracked files travel as patches.
export function deltaInventory(workspace:string,includeEphemeral=false){
  if(workspaceGit(workspace)?.root!==realpathSync(workspace))
    throw new Error('Git mode needs a repository root. Use -w used or -w all.');
  return readGitSelection(workspace,includeEphemeral);
}

export function workspaceFilter(mode: WorkspaceMode, include: readonly string[] = [], exclude:readonly string[]=[],inventory?:Buffer, separateSkills=false) {
  if (!workspaceModes.includes(mode)) throw new Error('Unknown workspace mode');
  const roots=new Set(include.map(workspacePath));
  if(mode==='git'){
    for(const entry of inventory?.toString('utf8').split('\0')??[])
      if(entry.startsWith('? '))roots.add(entry.slice(2));
  }else if(!separateSkills&&mode!=='none')for(const path of projectMetadata)roots.add(path);
  const omitted=new Set(exclude.map(workspacePath));
  const ancestors=new Set<string>();
  for(const root of roots){
    for(let i=root.indexOf('/');i>=0;i=root.indexOf('/',i+1))ancestors.add(root.slice(0,i));
  }
  return (path:string)=>{
    if(separateSkills&&isProjectMetadata(path))return false;
    let selected=mode==='full'||mode==='all'||ancestors.has(path);
    for(let p=path;p;p=p.substring(0,p.lastIndexOf('/'))){
      if(omitted.has(p))return false;
      if(roots.has(p))selected=true;
    }
    return selected;
  };
}

export function skillsOnly(path:string) { return skillRoots.some(p=>p===path||p.startsWith(path+'/')||path.startsWith(p+'/')); }

// For in-place handoffs probe only these immediate names. All other entries
// in the project can be numerous, inaccessible or changing independently.

export function metadataChildren(prefix:string,includeTopLevelSkills=false):string[]|undefined {
  if (skillRoots.some(path => path===prefix || prefix.startsWith(path+'/'))) return;
  const start=prefix ? prefix+'/' : '';
  const roots=includeTopLevelSkills?projectMetadata:projectMetadata.filter(path=>path!=='skills');
  return [...new Set(roots.filter(path=>path.startsWith(start)).map(path=>path.slice(start.length).split('/')[0]))];
}

export function filterTree(store:Store,id:string,accept:(path:string)=>boolean,mappings:[string,string][]=[],prefix='',mask=false):string {
  const node=store.json<TreeNode>(id);
  const entries:TreeNode['entries']=[];
  for(const entry of node.entries){
    const path=prefix?prefix+'/'+entry.name:entry.name;
    if (!accept(path)) continue;
    if(entry.kind==='tree')entries.push({...entry,id:filterTree(store,entry.id!,accept,mappings,path,mask)});
    else if(entry.kind==='file'&&mappings.length)entries.push({...entry,id:relocateFileNode(store,entry.id!,mappings,mask)});
    else entries.push(entry);
  }
  return store.putJson({...node,entries});
}

/** Preserve project skill folders even when a template omits its workspace. */
export function skillResources(store:Store,project:string,resource?:string,keepInstructions=false,topLevel=false) {
  const folders = new Map<string,TreeNode['entries'][number]>();
  const trees=new Map<string,TreeNode>();
  function tree(id:string):TreeNode {
    let node=trees.get(id);
    if(!node){node=store.json<TreeNode>(id);trees.set(id,node);}
    return node;
  }
  function read(root:string,path:string){
    let current=root;
    for (const name of path.split('/')) {
      const entry=tree(current).entries.find(item=>item.name===name);
      if (!entry || entry.kind!=='tree') return;
      current=entry.id!;
    }
    for (const entry of tree(current).entries) if(entry.kind==='tree'||topLevel&&entry.kind==='file') folders.set(entry.name,entry);
  }
  for (const path of skillRoots) if(resource) read(resource,path);
  for (const path of skillRoots.slice(topLevel?0:1)) read(project,path);
  const entries:TreeNode['entries']=[];
  if(keepInstructions){
    for(const name of instructions){
      const find=(id:string)=>tree(id).entries.find(e=>e.name===name && e.kind==='file');
      const entry=find(project) ?? (resource?find(resource):undefined);
      if(entry)entries.push(entry);
    }
  }
  if(folders.size){
    const id=store.putJson({kind:'tree',entries:[...folders.values()].sort((a,b)=>a.name<b.name?-1:1)});
    entries.push({name:'skills',kind:'tree',id});
  }
  return entries.length?store.putJson({kind:'tree',entries}):undefined;
}
