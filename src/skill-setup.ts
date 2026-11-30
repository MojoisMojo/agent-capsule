// Per-user chat entry points. The launcher belongs to the same installation as
// the invoking plugin, including installs under a desktop profile's package tree.
import { createHash, randomUUID } from 'node:crypto';
import { accessSync, constants, linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capsuleHome, shellWord } from './cli-paths.ts';
import { DatabaseSync } from './sqlite.ts';

type Entry = {path:string; text:string; mode:number};
type Previous = {text:string; mode:number};
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');

function previous(path:string):Previous|undefined {
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if(!stat)return;
  if(!stat.isFile() || stat.size>1024*1024)throw new Error('Existing setup file needs attention: '+path);
  return {text:readFileSync(path,'utf8'),mode:stat.mode & 0o777};
}

// Respect a user-selected host root. From that root every directory this
// installer manages must be a real directory, including pre-existing ones.
function target(root:string,folders:string[],name:string):string {
  mkdirSync(root,{recursive:true,mode:0o700});
  let path=root;
  for(const folder of folders){
    path=join(path,folder);
    mkdirSync(path,{recursive:true,mode:0o700});
    if(!lstatSync(path).isDirectory())throw new Error('Setup directory is a symlink or file: '+path);
  }
  return join(path,name);
}

function publish(entry:Entry,replace:boolean):void {
  const temp=join(dirname(entry.path),'.capsule-install-'+randomUUID());
  try{
    writeFileSync(temp,entry.text,{flag:'wx',mode:entry.mode});
    if(replace)renameSync(temp,entry.path);
    else linkSync(temp,entry.path);
  }finally{rmSync(temp,{force:true});}
}

export function antigravitySkillPath(home=process.env.HOME || homedir()){
  return join(home,'.gemini','config','skills','cap','SKILL.md');
}

function antigravityRecipe(command:string){
  const template=readFileSync(new URL('../skills/antigravity-cap/SKILL.md',import.meta.url),'utf8');
  return template.replace(/^cap /gm,()=>shellWord(command)+' ');
}

export function antigravitySkillInstalled(command:string){
  return previous(antigravitySkillPath())?.text===antigravityRecipe(command);
}

export function setupCapsuleSkills({codexClaude=true,antigravity=false}={}){
  const root=capsuleHome(), userHome=process.env.HOME || homedir();
  const codex=resolve(process.env.CODEX_HOME || join(userHome,'.codex'));
  const claude=resolve(process.env.CLAUDE_CONFIG_DIR || join(userHome,'.claude'));
  const command=target(root,['bin'],'cap');
  const cli=fileURLToPath(new URL('../lib/cli.js',import.meta.url));
  accessSync(cli,constants.X_OK);
  const bound=shellWord(command);
  const template=readFileSync(new URL('../skills/capsule/SKILL.md',import.meta.url),'utf8');
  const launcherNote='Use this installed launcher for every invocation, even when the GUI shell has no Capsule on PATH: `'+bound+'`.';
  const skill=template
    .replace('\n## Save or switch this conversation',()=>'\n'+launcherNote+'\n\n## Save or switch this conversation')
    .replace(/^cap /gm,()=>bound+' ')
    .replace('`cap recent --json`',()=>'`'+bound+' recent --json`');
  const alias=skill.replace(/^name: capsule$/m,'name: cap');
  // Show one recipe in the Codex catalog for a natural-language request.
  // Explicit $cap still loads the complete bound Skill directly.
  const codexAlias=alias.replace(/^description:.*$/m,'description: Explicit $cap shortcut for Capsule. This file contains the same commands as the capsule Skill. Load only the named Skill.');
  // DSH Desktop launches its host as Electron in Node mode. Its installed
  // engine also works from Codex/Claude shells with a minimal PATH.
  const nodeMode=process.versions.electron?'export ELECTRON_RUN_AS_NODE=1\n':'';
  const launcher='#!/bin/sh\n'+nodeMode+'exec '+shellWord(process.execPath)+' '+shellWord(cli)+' "$@"\n';
  const entries:Entry[]=[
    {path:command,text:launcher,mode:0o700},
  ];
  if(codexClaude)entries.push(
    {path:target(codex,['skills','capsule'],'SKILL.md'),text:skill,mode:0o600},
    {path:target(codex,['skills','cap'],'SKILL.md'),text:codexAlias,mode:0o600},
    {path:target(claude,['skills','capsule'],'SKILL.md'),text:skill,mode:0o600},
    {path:target(claude,['commands'],'cap.md'),text:alias+'\nRequest from this chat:\n\n$ARGUMENTS\n',mode:0o600},
  );
  if(antigravity){
    const text=antigravityRecipe(command);
    entries.push({path:target(userHome,['.gemini','config','skills','cap'],'SKILL.md'),text,mode:0o600});
  }
  const index=join(root,'skill-install.sqlite');
  const stat=lstatSync(index,{throwIfNoEntry:false});
  if(stat && !stat.isFile())throw new Error('Unexpected Capsule setup index: '+index);
  const db=new DatabaseSync(index);
  const installed:string[]=[],existing:string[]=[];
  const changed:{entry:Entry;old?:Previous}[]=[];
  try{
    // SQLite releases the installation lock if a desktop process exits. Each
    // file appears atomically, and a retry recognizes exact installed bytes.
    db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE; CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, hash TEXT NOT NULL)');
    const owned=db.prepare('SELECT hash FROM files WHERE path=?');
    const claim=db.prepare('INSERT OR REPLACE INTO files(path,hash) VALUES (?,?)');
    const plan=entries.map(entry=>{
      const old=previous(entry.path);
      if(old && old.text!==entry.text && owned.get(entry.path)?.hash!==digest(old.text))
        throw new Error('Capsule setup found an independently edited file: '+entry.path);
      return {entry,old};
    });
    for(const item of plan){
      const {entry,old}=item;
      if(old?.text===entry.text && (entry.path!==command || (old.mode & 0o100)!==0)){
        existing.push(entry.path);
      }else{
        if(previous(entry.path)?.text!==old?.text)throw new Error('Setup destination changed: '+entry.path);
        publish(entry,!!old);
        changed.push(item);
        installed.push(entry.path);
      }
      claim.run(entry.path,digest(entry.text));
    }
    db.exec('COMMIT');
    return {command,installed,existing};
  }catch(error){
    for(const {entry,old} of changed.reverse()){
      if(previous(entry.path)?.text!==entry.text)continue;
      if(old)publish({path:entry.path,...old},true);
      else rmSync(entry.path);
    }
    throw error;
  }finally{db.close();}
}
