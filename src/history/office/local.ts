import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join} from 'node:path';
import type {Source} from '../collect.ts';
import {digest} from '../messages.ts';
import type {OfficeClient} from '../options.ts';
import type {SourceResult} from '../read.ts';
import {invalid,nativeId,result,snapshot} from './common.ts';
import {officeDatabase} from './database.ts';
import {readLog} from './log.ts';

type Candidate={profile:string;read:()=>Iterable<SourceResult>};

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
  const db=snapshot(join(root,'workbuddy.db'));
  const profiles=new Map<string,Set<string>>();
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
    const rows=db.prepare('SELECT id,cast(user_id AS TEXT) AS owner,('+filters.join(' AND ')+") AS active FROM sessions WHERE transport='local'");
    for(const row of rows.iterate()){
      const profile=digest(harness,nativeId(row.owner));
      const sessions=profiles.get(profile)??new Set<string>();
      if(row.active)sessions.add(nativeId(row.id));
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
    for(const id of sessions){
      try{
        const path=paths.get(id);
        if(!path)invalid();
        yield result(harness,profile,readLog(path,harness,id));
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
  if(choices.length)return choices;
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

export function officeSource(values:Record<string,unknown>,home=homedir()):Source{
  const {harness,profile}=values;
  if(!values.local || typeof harness!=='string' || Object.keys(values).some(key=>!['local','harness','profile','json'].includes(key)))
    throw new Error('Use cap recall --local --harness workbuddy,qwenwork,dumate [--profile ID].');
  const selected=[...new Set(harness.split(',').map(id=>id.trim().toLowerCase()))];
  if(profile!==undefined && (selected.length!==1 || typeof profile!=='string' || !/^[a-f0-9]{12}$/.test(profile)))
    throw new Error('Choose one office client and one 12-character --profile ID.');
  const office=new Map<string,string>();
  const sources=new Map<OfficeClient,Candidate|undefined>();
  for(const client of selected){
    if(client!=='workbuddy' && client!=='qwenwork' && client!=='dumate')throw new Error('Choose workbuddy, qwenwork or dumate for local office history.');
    let choices:Candidate[];
    try{choices=({workbuddy:workBuddy,qwenwork:qwenWork,dumate:duMate})[client](realpathSync(home));}
    catch{sources.set(client,undefined);continue;}
    const matches=choices.filter(c=>!profile || c.profile.startsWith(String(profile)));
    if(matches.length!==1 && (choices.length || profile)){
      const ids=choices.map(c=>c.profile.slice(0,12));
      throw new Error('Choose one '+client+' profile with --profile. Available IDs: '+ids.join(', '));
    }
    const candidate=matches[0];
    if(candidate)office.set(client,candidate.profile);
    sources.set(client,candidate);
  }
  return {name:'local',office,*read():Generator<SourceResult>{
    for(const [harness,source] of sources){
      if(!source){yield {harness,reason:'unreadable-source'};continue;}
      try{yield* source.read();}
      catch{yield {harness,reason:'unreadable-source'};}
    }
  }};
}
