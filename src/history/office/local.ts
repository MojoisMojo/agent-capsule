import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,isAbsolute,join} from 'node:path';
import {qoderCliProfiles} from '../../harnesses/qoder/cli/history.ts';
import {qoderAppProfiles} from '../../harnesses/qoder/desktop/history.ts';
import type {Source} from '../collect.ts';
import {digest,historyTitle} from '../messages.ts';
import {isQoderProfile,type ProfileClient} from '../clients.ts';
import type {SourceResult} from '../read.ts';
import {invalid,nativeId,result,snapshot} from './common.ts';
import {officeDatabase} from './database.ts';
import {readLog} from './log.ts';

type Candidate={profile:string;absent?:true;read:()=>Iterable<SourceResult>};

function* logs(root:string,depth:number):Generator<string>{
  if(!lstatSync(root).isDirectory() || realpathSync(root)!==root)invalid();
  for(const entry of readdirSync(root,{withFileTypes:true})){
    const path=join(root,entry.name);
    if(entry.isDirectory() && depth>0 && !['agents','subagents'].includes(entry.name))yield* logs(path,depth-1);
    if(entry.isFile() && entry.name.endsWith('.jsonl'))yield path;
  }
}

function workBuddy(home:string):Candidate[]{
  const harness='workbuddy';
  const root=join(home,'.workbuddy');
  const path=join(root,'workbuddy.db');
  if(!lstatSync(path,{throwIfNoEntry:false}))return [];
  const db=snapshot(path);
  const profiles=new Map<string,Map<string,string|undefined>>();
  try{
    const columns=new Set(db.prepare('PRAGMA table_info(sessions)').all().map(col=>col.name));
    // WorkBuddy also sets is_playground on ordinary chats started without a project.
    const filters=["transport='local'","coalesce(deleted_at,-1)<=0",
      "lower(coalesce(status,'')) NOT IN ('archived','deleted')"];
    for(const name of ['archived_at','is_archived','archived','is_subagent'])
      if(columns.has(name))filters.push('coalesce('+name+',0)<=0');
    if(columns.has('parent_session_id'))filters.push("coalesce(parent_session_id,'')=''");
    // Retain an empty selection when the final chat was deleted. Otherwise
    // its previous local snapshot could never be retired by a refresh.
    const title=columns.has('title')?',title':'';
    const rows=db.prepare('SELECT id'+title+',cast(user_id AS TEXT) AS owner,('+filters.join(' AND ')+") AS active FROM sessions WHERE transport='local'");
    for(const row of rows.iterate()){
      const profile=digest(harness,nativeId(row.owner));
      const sessions=profiles.get(profile)??new Map<string,string|undefined>();
      if(row.active)sessions.set(nativeId(row.id),historyTitle(row.title));
      profiles.set(profile,sessions);
    }
  }finally{db.close();}
  return [...profiles].map(([profile,sessions])=>({profile,*read():Generator<SourceResult>{
    if(!sessions.size)return;
    const paths=new Map<string,string|null>();
    for(const path of logs(join(root,'projects'),1)){
      const id=basename(path,'.jsonl');
      if(sessions.has(id))paths.set(id,paths.has(id)?null:path);
    }
    for(const [id,title] of sessions){
      try{
        const path=paths.get(id);
        if(!path)invalid();
        const out=readLog(path,harness,id);
        out.title=title;
        yield result(harness,profile,out);
      }catch{yield {harness,reason:'unreadable-session',id:digest(profile,id)};}
    }
  }}));
}

function partitions(harness:'qwenwork'|'dumate',root:string,...relative:string[]):Candidate[]{
  const choices:Candidate[]=[];
  if(!lstatSync(root,{throwIfNoEntry:false}))return choices;
  if(realpathSync(root)!==root)invalid();
  for(const entry of readdirSync(root,{withFileTypes:true})){
    if(!entry.isDirectory())continue;
    const file=join(root,entry.name,...relative);
    if(!lstatSync(file,{throwIfNoEntry:false}))continue;
    const profile=digest(harness,'partition',entry.name);
    choices.push({profile,read:()=>officeDatabase(harness,file,profile)});
  }
  return choices;
}

function duMate(home:string):Candidate[]{
  // Read the desktop profile only. Its router, memory store and any
  // separately installed OpenCode client are not conversation sources.
  const data=process.platform==='darwin'?join(home,'Library','Application Support'):
    process.platform==='win32' && process.env.APPDATA?process.env.APPDATA:join(home,'AppData','Roaming');
  return partitions('dumate',join(data,'qianfan-desktop-app','qianfan_desk_xdg'),'data','opencode','opencode.db');
}

function qwenWork(home:string):Candidate[]{
  const harness='qwenwork';
  const root=join(home,'.qwenworkcn');
  const choices=partitions(harness,join(root,'.harness'),'qwenwork','qwenwork.db');
  if(choices.length || !lstatSync(join(root,'projects'),{throwIfNoEntry:false}))return choices;
  const profile=digest(harness,'projects');
  return [{profile,*read():Generator<SourceResult>{
    const seen=new Set<string>();
    for(const path of logs(join(root,'projects'),5)){
      try{
        const out=readLog(path,harness);
        if(out.id!==basename(path,'.jsonl') || seen.has(out.id))invalid();
        seen.add(out.id);
        yield result(harness,profile,out);
      }catch{yield {harness,reason:'unreadable-session'};}
    }
  }}];
}

export type OfficeSelection={clients:ProfileClient[];profile?:string;ifInstalled?:ProfileClient[]};

const readers:Record<ProfileClient,(home:string,ifInstalled:boolean)=>Candidate[]>={
  workbuddy:workBuddy,qwenwork:qwenWork,dumate:duMate,
  'qoder-cli':(home,optional)=>qoderCliProfiles(home,'qoder-cli',optional),
  'qoder-cn-cli':(home,optional)=>qoderCliProfiles(home,'qoder-cn-cli',optional),
  'qoder-app':(home,optional)=>qoderAppProfiles(home,'qoder-app',optional),
  'qoder-cn-app':(home,optional)=>qoderAppProfiles(home,'qoder-cn-app',optional),
};

export function officeSource({clients,profile,ifInstalled}:OfficeSelection,home=homedir()){
  const profiles=new Map<string,string|null>(),absent=new Map<ProfileClient,string>();
  const sources=new Map<ProfileClient,Candidate[]|undefined>();
  for(const client of clients){
    const optional=ifInstalled?.includes(client)??false;
    let choices:Candidate[];
    try{
      // A shell HOME override is not a Windows Qoder profile root.
      const sourceHome=process.platform==='win32' && isQoderProfile(client)?homedir():home;
      if(!isAbsolute(sourceHome))invalid();
      choices=readers[client](realpathSync(sourceHome),optional);
    }catch{sources.set(client,undefined);continue;}
    // Only the checked profile is known to be gone; other roots stay indexed.
    const missing=optional && !profile?choices.find(c=>c.absent):undefined;
    if(missing){absent.set(client,missing.profile);continue;}
    const matches=profile?choices.filter(c=>c.profile.startsWith(profile)):choices;
    if(profile && matches.length!==1){
      const ids=choices.map(c=>c.profile.slice(0,12));
      throw new Error('Choose one '+client+' profile with --profile. Available IDs: '+ids.join(', '));
    }
    // A full refresh owns every partition, including ones removed since the last scan.
    // Qoder reads one configured root, so it owns only that root's profile.
    profiles.set(client,isQoderProfile(client)?matches[0].profile:profile?matches[0].profile:null);
    sources.set(client,matches);
  }
  return {name:'local',profiles,absent,*read():Generator<SourceResult>{
    for(const [harness,choices] of sources){
      if(!choices){yield {harness,reason:'unreadable-source'};continue;}
      for(const source of choices){
        try{yield* source.read();}
        catch{yield {harness,reason:'unreadable-source'};}
      }
    }
  }} satisfies Source;
}
