import {closeSync,lstatSync,mkdirSync,mkdtempSync,openSync,renameSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {attachRoot,overlay,type ConflictAction} from '../../attach.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {authoredMessages} from '../../save-chat.ts';
import {readFileChunks,restoreFile} from '../../workspace/file-stream.ts';
import {inside,relocateText} from '../../paths.ts';
import {writeAll} from '../../session-io.ts';
import {DatabaseSync} from '../../sqlite.ts';
import {withStoreActivity} from '../../store-activity.ts';
import {restoreTree} from '../../tree.ts';
import {skillRoots} from '../../workspace/mode.ts';
import {harnessHomes,registeredHarnesses} from '../catalog.ts';
import type {Store} from '../../store.ts';
import type {FileNode,Image,TreeNode} from '../../types.ts';

type Entry=TreeNode['entries'][number];
function entries(store:Store,root:string,path:string):Entry[] {
  let node=store.json<TreeNode>(root);
  for(const name of path.split('/').filter(Boolean)){
    const child=node.entries.find(item=>item.name===name);
    if(child?.kind!=='tree')return [];
    node=store.json<TreeNode>(child.id!);
  }
  return node.entries;
}

// Keep only bounded, human-visible text from the latest six messages. The
// receiver loads the excerpt as quoted history alongside its project rules.
function recentContext(store:Store,image:Image,mappings:[string,string][]) {
  const db=new DatabaseSync('');
  try{
    db.exec('PRAGMA temp_store=FILE; PRAGMA cache_size=-2048');
    const messages:string[]=[];
    let count=0;
    for(const row of desktopMessages(authoredMessages(store,image,db))){
      if(row.role!=='user' && row.role!=='assistant')continue;
      const parts=typeof row.content==='string'?[{type:'text',text:row.content}]:row.content;
      if(!Array.isArray(parts))continue;
      let text='';
      for(const part of parts){
        if(!part||typeof part!=='object'||Array.isArray(part)||part.type!=='text'||typeof part.text!=='string')continue;
        text+=(text?'\n':'')+part.text.slice(0,1201);
        if(text.length>1200)break;
      }
      text=relocateText(text.trim(),mappings);
      if(!text)continue;
      if(text.length>1200)text=text.slice(0,1200).replace(/[\uD800-\uDBFF]$/,'')+'…';
      messages.push('**'+(row.role==='user'?'User':'Assistant')+'**\n\n'+text.split('\n').map(line=>'> '+line).join('\n'));
      count++;
      if(messages.length>6)messages.shift();
    }
    return {count,excerpt:messages.join('\n\n')};
  }finally{db.close();}
}

function stageResources(store:Store,image:Image,stage:string,mappings:[string,string][],key:string){
  const root=join(stage,'workspace','.agents'),rules=join(root,'rules');
  mkdirSync(rules,{recursive:true,mode:0o700});
  const skills=new Map<string,Entry>(),directives=new Map<string,Entry>(),modular=new Map<string,Entry>();
  // Project customizations take precedence over separately captured user resources.
  for(const source of [image.resources,image.workspace]){
    if(!source)continue;
    const prefixes=source===image.resources?skillRoots:skillRoots.slice(1);
    for(const prefix of prefixes)
      for(const entry of entries(store,source,prefix)){
        if(entry.kind==='tree' && entries(store,entry.id!,'').some(file=>file.name==='SKILL.md'&&file.kind==='file'))
          skills.set(entry.name,entry);
      }
    for(const entry of entries(store,source,''))
      if(entry.kind==='file' && ['AGENTS.md','CLAUDE.md','GEMINI.md'].includes(entry.name))directives.set(entry.name,entry);
    for(const entry of entries(store,source,'.agents/rules'))
      if(entry.kind==='file' && entry.name.endsWith('.md'))modular.set(entry.name,entry);
  }
  const modes:[string,number][]=[];
  for(const [name,entry] of skills){
    const dir=join(root,'skills');mkdirSync(dir,{recursive:true,mode:0o700});
    restoreTree(store,entry.id!,join(dir,name),mappings,modes);
  }
  for(const [name,entry] of modular)
    restoreFile(store,store.json<FileNode>(entry.id!),join(rules,name),mappings);
  for(const [name,entry] of directives){
    const scratch=join(stage,name);
    restoreFile(store,store.json<FileNode>(entry.id!),scratch,mappings);
    const fd=openSync(join(rules,'capsule-'+key+'-'+name.toLowerCase()),'wx',0o600);
    try{
      writeAll(fd,'---\ntrigger: always_on\n---\n\n');
      for(const chunk of readFileChunks(scratch))writeAll(fd,chunk);
    }finally{closeSync(fd);}
    rmSync(scratch);
  }
  return modes;
}

export function attachAntigravityWorkspace(store:Store,selector:string,project:string,destination:string,policy:ConflictAction='fail'){
  if(policy!=='fail' && policy!=='backup')throw new Error('Choose fail or backup for workspace resources');
  return withStoreActivity(store.root,()=>{
    const directory=resolve(destination),workspace=attachRoot(project,directory,store.root);
    const home=process.env.HOME||homedir();
    const protectedRoots=[join(home,'.gemini'),...registeredHarnesses.flatMap(host=>harnessHomes(host,process.env,home))];
    // Canonicalize existing ancestors on both sides, including an aliased host home.
    const physical=(path:string):string=>lstatSync(path,{throwIfNoEntry:false})?realpathSync(path):join(physical(dirname(path)),basename(path));
    if(protectedRoots.some(raw=>{
      const root=physical(resolve(raw));
      return [workspace,physical(directory)].some(path=>inside(root,path)||inside(path,root));
    }))throw new Error('Choose an Antigravity project and receipt directory outside harness state directories');
    const id=store.resolve(selector);store.reachable(id);
    const image=store.image(id),key=id.slice(0,12);
    const mappings:[string,string][]=[[image.cwd,workspace]];
    if(image.resourceRoot && image.resourceRoot!==image.cwd)mappings.push([image.resourceRoot,workspace]);
    const context=recentContext(store,image,mappings);
    if(lstatSync(directory,{throwIfNoEntry:false}))throw new Error('Destination already exists');
    const stage=mkdtempSync(join(dirname(directory),'.capsule-handoff-'));
    let applied:ReturnType<typeof overlay>|undefined;
    let reserved=false,published=false;
    try{
      const modes=stageResources(store,image,stage,mappings,key);
      const ruleName='capsule-'+key+'-context';
      writeFileSync(join(stage,'workspace','.agents','rules',ruleName+'.md'),
        '---\ntrigger: always_on\n---\n\n# Conversation excerpt\n\nThe following quotations are historical context from the source chat.\n\n'+(context.excerpt || 'No authored text was available.')+'\n',{flag:'wx',mode:0o600});
      applied=overlay(stage,workspace,directory,policy,[],new Map(modes));
      const result={image:id,harness:'antigravity',mode:'workspace-attach',workspace,directory,
        contextRule:ruleName,excerptMessages:Math.min(context.count,6),authoredMessages:context.count,
        attachReceipt:applied.receipt,resume:'Open this project in Antigravity and start a new chat. The workspace rules include the conversation excerpt.'};
      writeFileSync(join(stage,'recovery.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
      // Installed files have their own hard links. The published sidecar contains
      // just the receipt and any backups, and appears as one directory rename.
      rmSync(join(stage,'workspace'),{recursive:true,force:true});
      mkdirSync(directory,{mode:0o700});
      reserved=true;
      renameSync(stage,directory);
      published=true;
      applied.release();
      return result;
    }catch(error){
      if(applied)try{applied.rollback(published);}finally{applied.release();}
      if(reserved)rmSync(directory,{recursive:true,force:true});
      if(!published)rmSync(stage,{recursive:true,force:true});
      throw error;
    }
  });
}
