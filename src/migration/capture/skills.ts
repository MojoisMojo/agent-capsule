import {lstatSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inside} from '../../paths.ts';
import type {Store} from '../../store.ts';
import {snapshotTree} from '../../tree.ts';
import type {Image,RecordValue,TreeNode} from '../../types.ts';
import {skillResources} from '../../workspace/mode.ts';

const userRoots=['.codex/skills','.claude/skills','.agents/skills','.pi/agent/skills','.pi/skills','.dsh/skills','.gemini/skills'];

// Read arguments are evidence only when the matching tool completed successfully.
// In particular, never treat a path in prose, output, or an arbitrary shell word
// as permission to collect a directory from HOME.
function* reads(call:RecordValue):Generator<string>{
  let args=call.arguments;
  if(typeof args==='string')try{args=JSON.parse(args);}catch{return;}
  if(!args||typeof args!=='object'||Array.isArray(args))return;
  if(/^(read|read_file|readfile|view_file)$/i.test(String(call.name))){
    const file=args.file_path??args.filePath??args.path??args.absolute_path??args.AbsolutePath;
    if(typeof file==='string')yield file;
  }else if(/^(exec_command|shell|shell_command|bash)$/i.test(String(call.name))){
    const command=args.cmd??args.command;
    const text=Array.isArray(command)?command.at(-1):command;
    if(typeof text!=='string')return;
    for(const match of text.matchAll(/(?:^|&&|;|\n)\s*(?:cat|head|tail|less|sed)\s+([^|;&\n]+)/g)){
      for(const token of match[1].matchAll(/"([^"]+)"|'([^']+)'|([^\s"']+)/g))yield token[1]??token[2]??token[3];
    }
  }
}

export function* successfulReads(messages:Iterable<RecordValue>){
  const pending=new Map<string,string[]>();
  for(const message of messages){
    if(message.role==='assistant'&&Array.isArray(message.content)){
      for(const part of message.content)if(part&&typeof part==='object'&&!Array.isArray(part)&&part.type==='toolCall'&&typeof part.id==='string'){
        pending.set(part.id,[...reads(part)]);
      }
    }else if(message.role==='toolResult'){
      const id=String(message.toolCallId),files=pending.get(id);
      pending.delete(id);
      if(!files||message.isError)continue;
      yield* files;
    }
  }
}

export function readSkills(messages:Iterable<RecordValue>,workspace:string){
  const home=process.env.HOME||homedir(),roots=userRoots.map(path=>join(home,path));
  const skills=new Map<string,string>();
  for(const file of successfulReads(messages)){
    try{
      const absolute=file.startsWith('file://')?fileURLToPath(file):resolve(workspace,file.replace(/^(?:~|\$HOME|\$\{HOME\})\//,home+'/'));
      const root=roots.find(root=>inside(root,absolute));
      if(!root || !lstatSync(absolute).isFile() || realpathSync(absolute)!==absolute)continue;
      for(let dir=dirname(absolute);dir!==root&&inside(root,dir);dir=dirname(dir)){
        if(!lstatSync(join(dir,'SKILL.md'),{throwIfNoEntry:false})?.isFile())continue;
        skills.set(basename(dir),dir);
        break;
      }
    }catch{/* Missing, malformed and inaccessible paths confer no access. */}
  }
  return skills;
}

export function captureSkills(store:Store,project:string,extra:string|undefined,global:Map<string,string>,report:Image['redactions'],includeExtra=false){
  let local=skillResources(store,project,extra,true,true);
  if(extra&&includeExtra){
    const tree=store.json<TreeNode>(extra);
    const selected=local?store.json<TreeNode>(local).entries:[];
    const names=new Set(selected.map(entry=>entry.name));
    tree.entries=[...tree.entries.filter(entry=>!names.has(entry.name)),...selected].sort((a,b)=>a.name<b.name?-1:1);
    local=store.putJson(tree);
  }
  if(!global.size)return {resources:local};
  const root:TreeNode=local?store.json(local):{kind:'tree',entries:[]};
  const folder=root.entries.find(e=>e.name==='skills');
  const skills:TreeNode=folder?store.json(folder.id!):{kind:'tree',entries:[]};
  const names:string[]=[];
  for(const [name,dir] of global){
    if(skills.entries.some(e=>e.name===name)||inside(dir,store.root))continue;
    const id=snapshotTree(store,dir,report,'resources');
    if(!store.json<TreeNode>(id).entries.some(e=>e.name==='SKILL.md'&&e.kind==='file'))continue;
    names.push(name);
    skills.entries.push({name,id,kind:'tree'});
  }
  if(!names.length)return {resources:local};
  skills.entries.sort((a,b)=>a.name<b.name?-1:1);
  const id=store.putJson(skills);
  if(folder)folder.id=id;
  else root.entries.push({name:'skills',kind:'tree',id});
  return {resources:store.putJson(root),globalSkills:names.sort()};
}
