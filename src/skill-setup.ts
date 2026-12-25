// Per-user chat entry points. The launcher belongs to the same installation as
// the invoking plugin, including installs under a desktop profile's package tree.
import { createHash, randomUUID } from 'node:crypto';
import { accessSync, constants, linkSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {capsuleHome} from './capsule-paths.ts';
import {shellWord} from './cli-paths.ts';
import type {SkillFile} from './harnesses/integration-types.ts';
import { DatabaseSync } from './sqlite.ts';
import {cmdLauncher,skillLauncher} from './history/windows.ts';

type Entry = {path:string; text:string; mode:number};
type Previous = {text:string; mode:number};
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');

function previous(path:string,refresh=false):Previous|undefined {
  const stat=lstatSync(path,{throwIfNoEntry:false});
  if(!stat)return;
  if(!stat.isFile() || stat.size>1024*1024){
    if(refresh)return;
    throw new Error('Existing setup file needs attention: '+path);
  }
  return {text:readFileSync(path,'utf8'),mode:stat.mode & 0o777};
}

// Respect a user-selected host root. From that root every directory this
// installer manages must be a real directory, including pre-existing ones.
function target(root:string,folders:string[],name:string,refresh:boolean){
  if(!refresh)mkdirSync(root,{recursive:true,mode:0o700});
  let path=root;
  for(const folder of folders){
    path=join(path,folder);
    if(!refresh)mkdirSync(path,{recursive:true,mode:0o700});
    if(!lstatSync(path,{throwIfNoEntry:false})?.isDirectory()){
      if(refresh)return;
      throw new Error('Setup directory is a symlink or file: '+path);
    }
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

export function setupCapsuleSkills(files:readonly SkillFile[],mode:'install'|'refresh'='install'){
  const refresh=mode==='refresh';
  const root=capsuleHome();
  const command=join(root,'bin',skillLauncher());
  const installed:string[]=[],existing:string[]=[];
  const result={command,installed,existing};
  const index=join(root,'skill-install.sqlite');
  const stat=lstatSync(index,{throwIfNoEntry:false});
  if(refresh && !stat?.isFile())return result;
  if(stat && !stat.isFile())throw new Error('Unexpected Capsule setup index: '+index);
  if(!target(root,['bin'],skillLauncher(),refresh))return result;
  const cli=fileURLToPath(new URL('../lib/cli.js',import.meta.url));
  accessSync(cli,constants.X_OK);
  // DSH Desktop launches its host as Electron in Node mode. Its installed
  // engine also works from Codex/Claude shells with a minimal PATH.
  const nodeMode=process.versions.electron?'export ELECTRON_RUN_AS_NODE=1\n':'';
  const posix=' '+shellWord(cli)+' "$@"\n';
  const {invocation,launcher}=process.platform==='win32'?cmdLauncher(command,process.execPath,cli,!!process.versions.electron):
    {invocation:posix,launcher:'#!/bin/sh\n'+nodeMode+'exec '+shellWord(process.execPath)+posix};
  const entries:Entry[]=refresh?[]:[{path:command,text:launcher,mode:0o700}];
  const db=new DatabaseSync(index);
  const changed:{entry:Entry;old?:Previous}[]=[];
  try{
    // SQLite releases the installation lock if a desktop process exits. Each
    // file appears atomically, and a retry recognizes exact installed bytes.
    db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
    if(!refresh)db.exec('CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, hash TEXT NOT NULL)');
    const owned=db.prepare('SELECT hash FROM files WHERE path=?');
    // Multiple checkouts and plugin installations can share this home. Only
    // the CLI already selected by setup may refresh its recipes. Keep the
    // original runtime binding even when the build runs under another runtime.
    if(refresh){
      const current=previous(command,true);
      if(!current?.text.endsWith(invocation) || owned.get(command)?.hash!==digest(current.text))return result;
    }
    const claim=db.prepare('INSERT OR REPLACE INTO files(path,hash) VALUES (?,?)');
    const newCompanions=new Set<string>();
    for(const {root,parts,text,companionOf} of files){
      const name=parts.at(-1);
      if(!name)throw new Error('Missing skill file name');
      let create=!refresh;
      if(refresh && companionOf){
        // Older installations have no receipt for this resource. Only extend
        // a still-owned, unchanged skill, never claim a pre-existing file.
        const owner=target(root,companionOf.slice(0,-1),companionOf.at(-1)!,true);
        const current=owner && previous(owner,true);
        if(!owner || !current || owned.get(owner)?.hash!==digest(current.text))continue;
        const destination=join(root,...parts);
        if(!owned.get(destination)){
          if(lstatSync(destination,{throwIfNoEntry:false}))throw new Error('Unmanaged skill resource');
          newCompanions.add(destination);
          create=true;
        }
      }
      const path=target(root,parts.slice(0,-1),name,!create);
      if(path)entries.push({path,text,mode:0o600});
    }
    const plan=entries.flatMap(entry=>{
      const hash=owned.get(entry.path)?.hash;
      if(refresh && !hash && !newCompanions.has(entry.path))return [];
      const old=previous(entry.path,refresh);
      if(refresh && newCompanions.has(entry.path) && old)throw new Error('Skill resource appeared during refresh');
      if(refresh && (!old && hash || old?.text===entry.text))return [];
      if(old && old.text!==entry.text && hash!==digest(old.text)){
        if(refresh)return [];
        throw new Error('Capsule setup found an independently edited file: '+entry.path);
      }
      return [{entry,old}];
    });
    for(const item of plan){
      const {entry,old}=item;
      if(old?.text===entry.text && (process.platform==='win32' || entry.path!==command || (old.mode & 0o100)!==0)){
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
    return result;
  }catch(error){
    for(const {entry,old} of changed.reverse()){
      if(previous(entry.path)?.text!==entry.text)continue;
      if(old)publish({path:entry.path,...old},true);
      else rmSync(entry.path);
    }
    throw error;
  }finally{db.close();}
}
