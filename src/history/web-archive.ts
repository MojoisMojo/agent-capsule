import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {readObservation} from '../observation-file.ts';
import {DatabaseSync,openReadOnlyDatabase,sqliteBackend} from '../sqlite.ts';
import {checkedIndex,indexName,sessionTitles} from './index.ts';
import {digest,gaps,timestamp,type Message} from './messages.ts';
import type {Session} from './read.ts';
import type {WebHistoryClient} from './clients.ts';
import {historyMessages} from './web-dates.ts';
import {webCoverage,type WebCoverage} from './web-coverage.ts';

// Export the indexed, normalized transcripts only. Never enumerate browser
// profiles, extension state, downloaded archives, or unindexed JSONL files.
type SnapshotOptions={active?:DatabaseSync;coverage?:WebCoverage;recap?:boolean};
export function* webSnapshot(home:string,selected:WebHistoryClient[],{active,coverage,recap}:SnapshotOptions={}):Generator<Session>{
  if(!selected.length)return;
  const path=join(home,'history');
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir)return;
  if(!dir.isDirectory() || process.getuid && dir.uid!==process.getuid())throw new Error('Unsafe history directory');
  const root=realpathSync(path);
  if(!active && !lstatSync(join(root,indexName),{throwIfNoEntry:false}))return;
  const file=checkedIndex(root);
  const db=active??(sqliteBackend==='node:sqlite'?openReadOnlyDatabase(file):new DatabaseSync(file));
  const invalid=():never=>{throw new Error('Web history is incomplete or changed. Check the local index before exporting.');};
  try{
    if(!active){
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; BEGIN');
      if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state'").get())return;
      const state=db.prepare('SELECT version FROM state').get();
      if(!state)return;
      if(state.version!==1)invalid();
    }
    if(coverage){
      const totals=webCoverage(db);
      for(const name of selected)if(totals[name])coverage[name]=totals[name];
    }
    // Archives retain every version. Recap follows the same reconciled
    // messages as History search, excluding duplicate prefixes and windows.
    const prompts=recap?db.prepare('SELECT * FROM '+historyMessages(db)+
      " WHERE sid=? AND role='user' AND side=0 ORDER BY line"):undefined;
    const getTitle=sessionTitles(db);
    const entries=db.prepare("SELECT id,source,path,sha,gaps FROM sessions WHERE harness=? AND agent=0 ORDER BY id");
    for(const harness of selected){
      for(const row of entries.iterate(harness)){
        const {source,id,path,sha}=row;
        if(typeof source!=='string' || source!=='import:'+harness && !/^import:(browser|agentsview|[a-f0-9]{16})$/.test(source))continue;
        if(typeof path!=='string'||typeof id!=='string'||digest(path)!==id||
           !path.startsWith('sessions/'+digest(source)+'/'+harness+'/')||!/^sessions\/[a-f0-9]{64}\/[a-z-]+\/[a-f0-9]{64}\.jsonl$/.test(path))return invalid();
        const full=join(root,path);
        if(realpathSync(full)!==full)return invalid();
        const bytes=readObservation(full,512*1024*1024);
        if(!bytes||createHash('sha256').update(bytes).digest('hex')!==sha)return invalid();
        const messages:Message[]=[];
        const flags=JSON.parse(String(row.gaps));
        if(!Array.isArray(flags)||flags.length>gaps.length||flags.some(g=>!gaps.includes(g)))return invalid();
        for(const line of bytes.toString('utf8').trimEnd().split('\n')){
          const {id,role,text,time,sidechain,timeBasis}=JSON.parse(line);
          if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)||!['user','assistant'].includes(role)||
            typeof text!=='string'||!text||timestamp(time)!==time||sidechain)return invalid();
          if(timeBasis!==undefined && (timeBasis!=='activity'||!time||harness!=='gemini'))return invalid();
          messages.push({id,role,text,time,...(timeBasis?{timeBasis:'activity' as const}:{})});
        }
        if(prompts){
          const visible:Message[]=[];
          for(const row of prompts.all(id)){
            const m=messages[Number(row.line)-1];
            if(!m || m.role!=='user')return invalid();
            // Recap expects an instant. Do not turn a calendar label into
            // midnight or fall back to the collection date.
            if(typeof row.at!=='number' || row.day===1 || typeof m.time==='string' && m.time.length===10)continue;
            visible.push({...m,time:new Date(row.at).toISOString()});
          }
          if(visible.length)yield {harness,id,profile:digest('web',harness),messages:visible,gaps:flags};
        }else yield {harness,id,profile:digest('web',harness),title:getTitle(id,sha),messages,gaps:flags};
      }
    }
  }finally{if(!active)db.close();}
}
