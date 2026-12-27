import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join} from 'node:path';
import type {Source} from '../collect.ts';
import {digest} from '../messages.ts';
import type {OfficeClient} from '../options.ts';
import type {SourceResult} from '../read.ts';
import {invalid,nativeId,result,snapshot} from './common.ts';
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
    const filters=["transport='local'","coalesce(deleted_at,-1)<=0","coalesce(is_playground,0)=0",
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
        yield result(harness,profile,readLog(path,id));
      }catch{yield {harness,reason:'unreadable-session',id:digest(profile,id)};}
    }
  }}));
}

export function officeSource(values:Record<string,unknown>,home=homedir()):Source{
  const {harness,profile}=values;
  if(!values.local || typeof harness!=='string' || Object.keys(values).some(key=>!['local','harness','profile','json'].includes(key)))
    throw new Error('Use cap recall --local --harness workbuddy [--profile ID].');
  const selected=[...new Set(harness.split(',').map(id=>id.trim().toLowerCase()))];
  if(profile!==undefined && (selected.length!==1 || typeof profile!=='string' || !/^[a-f0-9]{12}$/.test(profile)))
    throw new Error('Choose one office client and one 12-character --profile ID.');
  const office=new Map<string,string>();
  const sources=new Map<OfficeClient,Candidate|undefined>();
  for(const client of selected){
    if(client!=='workbuddy')throw new Error('Choose workbuddy for local office history.');
    let choices:Candidate[];
    try{choices=workBuddy(realpathSync(home));}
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
