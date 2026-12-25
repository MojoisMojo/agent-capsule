import {createHash} from 'node:crypto';
import {dirname,isAbsolute} from 'node:path';
import {rewriteClaudeArchive} from './claude-transcript.ts';
import {defaultSaveRef} from './capsule-paths.ts';
import {rewriteCodexLineage,validateCodexLineageArchive} from './codex-lineage.ts';
import {assertDistributionRef} from './distribution.ts';
import {automaticTextShare,portableWorkspace,projectChat,resourceRoot,withEvidence} from './save-chat.ts';
import {successfulReads} from './save-skills.ts';
import {selectGitDelta} from './git-state.ts';
import {treePaths} from './inspect.ts';
import {maskPersonalPaths,relocateText,scrubText} from './paths.ts';
import type {SaveContent} from './save-options.ts';
import {jsonLines,storeSessionRows,verifiedObjectBuffers} from './session-io.ts';
import {withStoreActivity} from './store-activity.ts';
import {canonical} from './object-format.ts';
import type {Store} from './store.ts';
import {usedWorkspacePaths} from './tool-paths.ts';
import {collectionSummary,type Image,type Json,type RecordValue,type TreeNode} from './types.ts';
import {filterTree,skillResources,workspaceFilter,type WorkspaceMode} from './workspace-mode.ts';

function environment(store:Store,image:Image){
  return store.json<RecordValue>(image.view.header).agentGoEnvironment as RecordValue|undefined;
}

function pathTransform(store:Store,source:Image,mode:SaveContent['paths']){
  const env=environment(store,source);
  const mappings:[string,string][]=[];
  const bind=(path:unknown,target:string)=>{
    if(typeof path==='string' && isAbsolute(path) && dirname(path)!==path)mappings.push([path,target]);
  };
  if(mode!=='keep'){
    bind(source.cwd,portableWorkspace);
    bind(env?.workspaceAlias,portableWorkspace);
    bind(env?.home,'/agent-go/user');
  }
  const text=(value:string)=>{
    const result=relocateText(value,mappings);
    return mode==='mask'?maskPersonalPaths(result):result;
  };
  function rewrite(value:Json):Json{
    if(typeof value==='string')return text(value);
    if(Array.isArray(value))return value.map(rewrite);
    if(!value||typeof value!=='object')return value;
    return Object.fromEntries(Object.entries(value).map(([key,item])=>{
      if(key==='arguments'&&typeof item==='string'){
        try{
          const parsed=JSON.parse(item),mapped=rewrite(parsed);
          if(JSON.stringify(parsed)!==JSON.stringify(mapped))return [key,JSON.stringify(mapped)];
        }catch{/* Shell arguments may be plain text. */}
      }
      return [text(key),rewrite(item)];
    }));
  }
  const tree=(id:string,accept:(path:string)=>boolean=()=>true)=>filterTree(store,id,accept,mappings,'',mode==='mask');
  return {text,rewrite,tree};
}

function relocateSession(store:Store,image:Image,transform:ReturnType<typeof pathTransform>){
  const map=(row:RecordValue)=>transform.rewrite(row) as RecordValue;
  const bytes=function*(){for(const id of image.native)yield* verifiedObjectBuffers(store.objectPath(id),id);};
  const source=jsonLines(bytes(),Infinity);
  const rows=image.harness==='claude'?rewriteClaudeArchive(source,map):(function*(){for(const row of source)yield map(row);})();
  const lineage=image.harness==='codex'?rewriteCodexLineage(store,image,map):undefined;
  const native=lineage?.native??storeSessionRows(store,rows);
  const header=map(store.json(image.view.header));
  let artifacts=image.artifacts?transform.tree(image.artifacts,path=>!lineage||path!=='codex-lineage'):undefined;
  if(lineage){
    header.agentGoCodexLineage=lineage.descriptor as unknown as Json;
    const root=store.json<TreeNode>(artifacts!);
    root.entries.push({name:'codex-lineage',kind:'tree',id:lineage.directory});
    artifacts=store.putJson(root);
  }
  const rewrite=(id:string)=>store.put(Buffer.from(JSON.stringify(map(store.json(id)))));
  const view={...image.view,header:store.put(Buffer.from(JSON.stringify(header))),model:rewrite(image.view.model),messages:image.view.messages.map(rewrite)};
  return {native,view,artifacts};
}

// Rewrite only the authored text before rebuilding both representations.
// Avoid changing object IDs, metadata, code files and the private source.
function shareText(store:Store,image:Image){
  const remap=pathTransform(store,image,'remap');
  let count=0;
  const hide=(label:string)=>()=>{count++;return '['+label+']';};
  const text=(value:string)=>remap.text(value)
    .replace(/\b(?:git|ssh):\/\/[^\s"'<>`]+|\b[\w.-]+@[\w.-]+:[\w./~-]+|https?:\/\/[^\s"'<>`]+\.git\b(?:[?#][^\s"'<>`]*)?/gi,hide('repository'))
    .replace(/\/(?:Users|home)\/(?!shared(?:\/|$))[^/\s"'<>`]+|[A-Z]:[\\/]+Users[\\/]+[^\\/\s"'<>`]+/gi,hide('home'))
    .replace(/(?<![\w-])(?:[a-f\d]{40}|[a-f\d]{64})(?![\w-])/gi,hide('identifier'));
  return {text,get count(){return count;}};
}

// Every filter runs before the ref CAS. No parent edge may pull private planes
// back into a projected archive. A provenance digest is deliberately detached.
export function finishContent(store:Store,input:Image,options:{source?:string;leaf?:string;share?:boolean;protectText?:boolean}={}){
  const {source,leaf}=options;
  const content=input.content;
  if(!content)return input;
  const digest=source??createHash('sha256').update(canonical(input)).digest('hex');
  const protect=options.protectText&&content.chat==='text'&&content.paths==='remap'?shareText(store,input):undefined;
  const selected=projectChat(store,digest,input,content,leaf,options.share,protect?.text);
  if(content.paths==='keep')return selected;
  const transform=pathTransform(store,input,content.paths);
  const {tree,text}=transform;
  const result:Image={
    ...selected,...relocateSession(store,selected,transform),parent:undefined,
    cwd:text(input.cwd),workspace:tree(input.workspace),
    resources:input.resources?tree(input.resources):undefined,
    resourceRoot:input.resourceRoot?text(input.resourceRoot):undefined,
    git:input.git?tree(input.git):undefined,
    notes:selected.notes.map(text),
    redactions:{...selected.redactions,count:selected.redactions.count+(protect?.count??0),excluded:selected.redactions.excluded.map(text),
      skippedExternalSymlinks:selected.redactions.skippedExternalSymlinks?.map(text)},
  };
  validateCodexLineageArchive(store,result);
  return result;
}

export function savedTitle(store:Store,image:Image,title:string,selected:Image=image,protectText=false){
  const value=scrubText(title).text;
  if(!image.content)return value;
  if(image.content.turns||selected.workflow&&selected.workflow.selectedTurns.length<selected.workflow.sourceTurns)return 'Selected turns';
  if(protectText&&image.content.chat==='text'&&image.content.paths==='remap')return shareText(store,image).text(value);
  return pathTransform(store,image,image.content.paths).text(value);
}

interface FromOptions {
  expectedRef?:string|null;
  protectText?:boolean;
  share?:boolean;
  content:SaveContent;
  implicitChat?:boolean;
  workspaceMode?:WorkspaceMode;
  ref?:string;
  leaf?:string;
  include?:string[];
  exclude?:string[];
}

export function saveFromImage(store:Store,selector:string,options:FromOptions){
  return withStoreActivity(store.root,()=>{
    const root=store.resolve(selector),collection=store.collection(root);
    const sources=collection?.members.map(member=>member.image)??[root];
    const first=store.image(sources[0]);
    if(first.harness==='pi-roam'){
      if(options.leaf)throw new Error('Pi Roam: leaf selection is unavailable');
      const header=store.json<RecordValue>(first.view.header).capsulePiRoam as RecordValue;
      if(header.historyOnly){
        if(options.include?.length || options.workspaceMode && options.workspaceMode!=='none' || options.content.skills!=='none')
          throw new Error('Pi Roam history-only requires -w none -s none without includes');
        options={...options,workspaceMode:'none'};
      }
    }
    const ref=options.ref??defaultSaveRef(store,first.cwd);
    assertDistributionRef(ref);
    const expected=options.expectedRef!==undefined?options.expectedRef:options.ref?store.readRef(ref):null;
    const mode=options.workspaceMode??(first.gitState?'git':'used');
    if(mode==='git'&&!first.gitState)throw new Error('The source image has no Git delta. Choose -w used, none or all.');
    const paths=mode==='used'?new Set([...treePaths(store,first.workspace)].map(e=>e.path)):undefined;
    const included=new Set(options.include);
    const auto=options.content.skills==='auto';
    const narrow=automaticTextShare(options)||options.content.turns!==undefined||!!options.leaf;
    const observed=new Set<string>();
    if(paths||auto&&narrow){
      for(const id of sources){
        const image=store.image(id),alias=environment(store,image)?.workspaceAlias;
        const evidence=<T>(read:(messages:Iterable<RecordValue>)=>T)=>
          withEvidence(store,image,options,read);
        if(paths)for(const path of evidence(rows=>usedWorkspacePaths(image.cwd,rows,typeof alias==='string'?alias:undefined,paths)))included.add(path);
        // Offline derivation only selects already captured packages. Never
        // resolve a read from an imported image against the receiver's HOME.
        if(auto&&narrow)evidence(rows=>{
          for(const file of successfulReads(rows)){
            const parts=file.split(/[\/\\]/);
            for(const name of first.globalSkills??[])if(parts.includes(name))observed.add(name);
          }
        });
      }
    }
    // Git images already contain just the selected loose files and the delta.
    const accept=workspaceFilter(mode==='git'?'all':mode,[...included],options.exclude,undefined,true);
    const workspace=filterTree(store,first.workspace,accept);
    const keep=workspaceFilter('all',[],options.exclude);
    const globalSkills=first.globalSkills?.filter(name=>auto&&(!narrow||observed.has(name))&&keep('skills/'+name));
    const exclude=[...options.exclude??[],...first.globalSkills?.filter(name=>!globalSkills?.includes(name)).map(name=>'skills/'+name)??[]];
    const skills=options.content.skills==='none'?undefined:skillResources(store,first.workspace,first.resources,true,true);
    const resources=skills?filterTree(store,skills,workspaceFilter('all',[],exclude)):undefined;
    const git=mode==='git'?selectGitDelta(store,first,options.exclude??[],options.content.skills==='none',options.content.paths!=='keep')
      :{git:undefined,gitState:undefined};
    const members=sources.map((source,index)=>{
      const original=store.image(source);
      const input:Image={
        ...original,workspace,workspaceMode:mode,resources,resourceRoot:resources?resourceRoot:undefined,
        globalSkills:globalSkills?.length?globalSkills:undefined,derivedFrom:source,
        content:original.harness==='t3code'&&options.implicitChat?{...options.content,chat:'text'}:options.content,
        ...git,
        parent:undefined,branch:undefined,policy:undefined,externalServices:undefined,
        redactions:{count:original.redactions.count,excluded:[]},
      };
      const image=finishContent(store,input,{source,leaf:options.leaf,share:options.share,protectText:options.protectText});
      return {...collection?.members[index],image:store.putJson(image),harness:image.harness,
        title:savedTitle(store,input,collection?.members[index].title??'',image,options.protectText),updatedAtMs:collection?.members[index].updatedAtMs??0};
    });
    const saved=store.image(members[0].image);
    const image=collection?store.putJson({...collection,cwd:saved.cwd,workspace:saved.workspace,workspaceMode:mode,members}):members[0].image;
    store.publish(ref,image,expected);
    return {image,ref,source:root,report:saved.redactions,...(collection?collectionSummary(collection):{})};
  });
}
