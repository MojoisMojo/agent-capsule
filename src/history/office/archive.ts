import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {readObservation} from '../../observation-file.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../../sqlite.ts';
import {checkedIndex,sessionPath} from '../index.ts';
import {digest,gaps,type Message} from '../messages.ts';
import {doubaoClients,isOfficeSelector,type OfficeClient,type OfficeSelector} from '../options.ts';
import type {Session} from '../read.ts';
import {officeTime} from './common.ts';

export function archiveClients(input:string){
  const names=[...new Set(input.toLowerCase().split(',').map(id=>id.trim()))];
  if(!names.every(isOfficeSelector))throw new Error('Choose office clients by name for indexed export.');
  return names;
}

const invalid=():never=>{throw new Error('Office history changed or is incomplete. Refresh the selected history before export.');};
function hash(value:unknown){
  if(typeof value!=='string' || !/^[0-9a-f]{64}$/.test(value))return invalid();
  return value;
}

// Package only previously indexed transcripts. Never open a client database
// or include deleted files that still exist in the local sessions directory.
export function* officeArchive(home:string,selectors:OfficeSelector[],profileId?:string):Generator<Session>{
  const path=join(home,'history');
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir?.isDirectory() || process.getuid && dir.uid!==process.getuid())invalid();
  const root=realpathSync(path),file=checkedIndex(root);
  const db=sqliteBackend==='node:sqlite'?openReadOnlyDatabase(file):new DatabaseSync(file);
  try{
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN');
    if(db.prepare('SELECT version FROM state').get()?.version!==1 ||
      !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='office_profiles'").get())invalid();
    const rows=db.prepare('SELECT s.id,s.path,s.source,s.sha,s.gaps,p.profile,p.native_id FROM sessions s '+
      'LEFT JOIN office_profiles p ON p.sid=s.id WHERE s.harness=? AND s.agent=0 ORDER BY s.id');
    const emitted=new Set<string>();
    const clients=new Set<OfficeClient>();
    const indexed=db.prepare('SELECT 1 FROM sessions WHERE harness=? AND agent=0 LIMIT 1');
    for(const selector of selectors){
      if(selector!=='doubao'){clients.add(selector);continue;}
      const available=doubaoClients.filter(client=>indexed.get(client));
      if(!available.length)throw new Error('No indexed doubao sessions to export.');
      for(const client of available)clients.add(client);
    }
    for(const harness of clients){
      const selected=rows.all(harness);
      const profiles=new Set(selected.map(row=>hash(row.profile)));
      const matches=[...profiles].filter(key=>profileId===undefined || key.slice(0,12)===profileId);
      if(!profiles.size)throw new Error('No indexed '+harness+' sessions to export.');
      if(matches.length!==1 || profileId!==undefined && clients.size!==1)
        throw new Error('Select one '+harness+' profile with --profile. Available IDs: '+[...profiles].map(p=>p.slice(0,12)).join(', '));
      const profile=matches[0];
      for(const row of selected){
        if(row.profile!==profile)continue;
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
          if(sidechain || !['user','assistant'].includes(role) || officeTime(time)!==time || !text || typeof text!=='string')invalid();
          messages.push({id:hash(id),role,time,text});
        }
        if(emitted.has(id))throw new Error('Multiple versions of one office session. Export a single version before transferring.');
        emitted.add(id);
        yield {harness,id,profile,messages,gaps:flags};
      }
    }
  }finally{db.close();}
}
