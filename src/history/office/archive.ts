import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {readObservation} from '../../observation-file.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../../sqlite.ts';
import {checkedIndex,indexName,sessionPath,sessionTitles} from '../index.ts';
import {digest,gaps,timestamp,type Message} from '../messages.ts';
import {doubaoClients,isQoderProfile,type OfficeClient,type OfficeSelector} from '../clients.ts';
import type {Session} from '../read.ts';
import {officeTime} from './common.ts';

const invalid=():never=>{throw new Error('Office history changed or is incomplete. Refresh the selected history before export.');};
function hash(value:unknown){
  if(typeof value!=='string' || !/^[0-9a-f]{64}$/.test(value))return invalid();
  return value;
}

// Package only previously indexed transcripts. Never open a client database
// or include deleted files that still exist in the local sessions directory.
export function* officeArchive(home:string,selectors:OfficeSelector[],profileId?:string,active?:DatabaseSync,importsOnly=false):Generator<Session>{
  const path=join(home,'history');
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir)return;
  if(!dir.isDirectory() || process.getuid && dir.uid!==process.getuid())invalid();
  const root=realpathSync(path);
  if(!lstatSync(join(root,indexName),{throwIfNoEntry:false}))return;
  const file=checkedIndex(root);
  const db=active??(sqliteBackend==='node:sqlite'?openReadOnlyDatabase(file):new DatabaseSync(file));
  try{
    if(!active){
      db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='office_profiles'").get())return;
      if(db.prepare('SELECT version FROM state').get()?.version!==1)invalid();
    }
    const getTitle=sessionTitles(db);
    const rows=db.prepare('SELECT s.id,s.path,s.source,s.sha,s.gaps,p.profile,p.native_id FROM sessions s '+
      'LEFT JOIN office_profiles p ON p.sid=s.id WHERE s.harness=? AND s.agent=0 ORDER BY s.id');
    const clients=new Set<OfficeClient>();
    for(const selector of selectors){
      if(selector==='doubao')for(const client of doubaoClients)clients.add(client);
      else clients.add(selector);
    }
    for(const harness of clients){
      const readTime=isQoderProfile(harness)?timestamp:officeTime;
      const selected=rows.all(harness).filter(row=>!String(row.source).startsWith('ssh:') && (!importsOnly || row.source!=='local'));
      const profiles=new Set(selected.map(row=>hash(row.profile)));
      const matches=[...profiles].filter(key=>profileId===undefined || key.slice(0,12)===profileId);
      if(profileId && !importsOnly && matches.length>1)
        throw new Error('Ambiguous '+harness+' profile ID.');
      for(const row of selected){
        if(profileId && !matches.includes(String(row.profile)))continue;
        const profile=hash(row.profile);
        const id=hash(row.native_id),source=String(row.source);
        if(source!=='local' && source!=='import:'+harness && !/^import:[0-9a-f]{16}$/.test(source))invalid();
        const relative=sessionPath(source,harness,profile,id);
        if(relative!==row.path || digest(relative)!==row.id)invalid();
        const full=join(root,relative);
        if(realpathSync(full)!==full)invalid();
        const bytes=readObservation(full,512*1024**2);
        if(!bytes || createHash('sha256').update(bytes).digest('hex')!==row.sha)return invalid();
        const flags=JSON.parse(String(row.gaps));
        if(!Array.isArray(flags) || flags.length>gaps.length || flags.some(g=>!gaps.includes(g)))invalid();
        const messages:Message[]=[];
        for(const line of bytes.toString('utf8').trimEnd().split('\n')){
          const {id,role,time,text,sidechain}=JSON.parse(line);
          if(sidechain || !['user','assistant'].includes(role) || readTime(time)!==time || !text || typeof text!=='string')invalid();
          messages.push({id:hash(id),role,time,text});
        }
        yield {harness,id,profile,title:getTitle(String(row.id),String(row.sha)),messages,gaps:flags};
      }
    }
  }finally{if(!active)db.close();}
}
