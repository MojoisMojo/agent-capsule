import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {exportDirectory,prepareSession,recoverInterruptedHistory,type Entry} from './collect.ts';
import type {WebClient} from './clients.ts';
import {webSnapshot} from './web-archive.ts';

// Recap reads a History v1 manifest and follows its relative JSONL paths.
// Keep this opt-in projection separate from the last local/SSH scan receipt.
export function exportWebRecap(client:WebClient,home=capsuleHome()){
  recoverInterruptedHistory(home);
  const started=new Date().toISOString();
  const directory=mkdtempSync(join(exportDirectory(home),'recap-'));
  const root=join(directory,'history');
  const sessions:Entry[]=[];
  let prompts=0;
  try{
    mkdirSync(root,{mode:0o700});
    writeFileSync(join(root,'.capsule-history'),'',{mode:0o600,flag:'wx'});
    const folder=join(root,'sessions');
    mkdirSync(folder,{mode:0o700});
    for(const session of webSnapshot(home,[client],{recap:true})){
      const {path,entry,body}=prepareSession(folder,'history',session);
      writeFileSync(path,body,{mode:0o600,flag:'wx'});
      sessions.push(entry);
      prompts+=entry.count;
    }
    if(!prompts)throw new Error('No timestamped user prompts in History for '+client+'.');
    const manifest={version:1,started,finished:new Date().toISOString(),status:'complete',
      selected:[client],sessions,failures:[]};
    writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest)+'\n',{mode:0o600,flag:'wx'});
    return {action:'recap' as const,client,prompts,sessions:sessions.length,directory,encrypted:false};
  }catch(error){
    rmSync(directory,{recursive:true,force:true});
    throw error;
  }
}
