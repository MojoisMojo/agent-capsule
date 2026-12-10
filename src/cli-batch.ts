import {basename,resolve} from 'node:path';
import {harnessCatalog,requireReceiver,type Harness} from './harnesses/catalog.ts';
import {planBatchMigration,preflightBatchMigration,readBatchManifest,runBatchMigration,type BatchManifest,type BatchSummary} from './batch-migration.ts';
import {discoverSessions} from './session-discovery.ts';
import {shellWord,storePath} from './cli-paths.ts';
import {Store} from './store.ts';
import type {DshProfile} from './dsh-inbox.ts';

const clean=(text:string,max=120)=>text.replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,max);
const title=(manifest:BatchManifest,key:string)=>{
  const source=manifest.items.find(item=>item.key===key)!.source;
  return harnessCatalog[source.harness].displayName+' · '+clean(basename(source.workspace),40)+' · '+clean(source.title||source.firstMessage||'Conversation');
};
export function batchResumeCommand(result:BatchSummary,retry=false):string {
  return 'cap migrate --resume '+shellWord(result.manifestPath)+(retry?' --retry-failed':'');
}
export function batchSummaryText(manifest:BatchManifest,result:BatchSummary):string {
  const counts=result.counts;
  const lines=[`${result.dryRun?'Preview':'Batch migration'}: ${result.total} conversation${result.total===1?'':'s'}`,
    `${counts.succeeded} imported · ${counts['already-migrated']} already imported · ${counts.queued+counts.pending} awaiting registration · ${counts.blocked+counts.failed+counts['needs-review']} need attention`];
  for(const item of result.items)lines.push('  '+item.status+' · '+title(manifest,item.key)+(item.reason?' — '+clean(item.reason,240):''));
  if(!result.dryRun){
    lines.push('Results: '+result.ledgerPath,'Continue this batch:',batchResumeCommand(result));
    if(counts.failed)lines.push('Retry failed conversations:',batchResumeCommand(result,true));
    if(counts['needs-review'])lines.push('Uncertain imports need review and will not be published again automatically.');
  }
  return lines.join('\n');
}

export interface BatchCommandOptions {
  workspace:string;harness?:Harness;target?:Harness;into?:string;store?:string;profile?:DshProfile;
  all?:boolean;last?:string;resume?:string;retryFailed?:boolean;dryRun?:boolean;json?:boolean;interactive?:boolean;
}
function flushed(stream:NodeJS.WriteStream,text:string):Promise<void>{
  return new Promise((complete,reject)=>stream.write(text,error=>error?reject(error):complete()));
}
export async function runBatchCommand(options:BatchCommandOptions):Promise<number>{
  if(options.all&&options.last!==undefined||options.resume&&(options.all||options.last!==undefined))throw new Error('Choose --all, --last N, or --resume FILE.');
  if(options.retryFailed&&!options.resume)throw new Error('--retry-failed requires --resume FILE.');
  let manifest:BatchManifest;
  if(options.resume){
    if(options.harness||options.target||options.into||options.profile)throw new Error('A saved batch already fixes its clients and destination. Resume it without changing them.');
    manifest=readBatchManifest(resolve(options.resume));
  }else{
    if(!options.harness)throw new Error('Choose the source client with --harness codex, pi, claude or dsh.');
    if(!options.target)throw new Error('Choose a destination with --to codex, pi, claude or dsh.');
    requireReceiver(options.target);
    if(!options.all&&options.last===undefined)throw new Error('Choose --all or --last N.');
    const last=options.last===undefined?undefined:Number(options.last);
    if(last!==undefined&&(!/^\d+$/.test(options.last!)||!Number.isSafeInteger(last)||last<1))throw new Error('--last needs a positive whole number.');
    const rows=await discoverSessions(options.workspace,{harness:options.harness,includeSkipped:true});
    manifest=planBatchMigration(rows,{workspace:options.workspace,harness:options.harness,selection:options.all?{all:true}:{last:last!},
      target:{harness:options.target,workspace:options.into?resolve(options.into):undefined,profile:options.profile}});
  }
  if(!manifest.items.length)throw new Error('No conversations match this project and source client. Run cap to choose another project.');
  const store=new Store(storePath(options.store));
  const preflight=preflightBatchMigration(manifest,{storeRoot:store.root});
  if(!options.json){
    process.stdout.write(`Selected ${manifest.items.length} conversations for ${harnessCatalog[manifest.items[0].target.harness].displayName}.\n`);
    process.stdout.write('Destination: '+manifest.items[0].target.workspace+'\n');
    process.stdout.write('Conversation history and skills are included. Business files stay in their current projects.\n');
    for(const item of preflight)process.stdout.write('  '+item.status+' · '+title(manifest,item.key)+(item.reasons.length?' — '+clean(item.reasons.join('; '),240):'')+'\n');
  }
  if(options.interactive&&!options.dryRun){
    const ui=await import('@clack/prompts');
    const value=await ui.confirm({message:'Migrate the ready conversations to this project?',initialValue:true,output:process.stderr});
    if(ui.isCancel(value)||!value){ui.cancel('Cancelled. No conversations were imported.',{output:process.stderr});return 0;}
  }
  const controller=new AbortController(),stop=()=>controller.abort();
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  let result:BatchSummary;
  try{
    result=await runBatchMigration(store,manifest,{confirmed:!options.dryRun,dryRun:options.dryRun,mode:options.retryFailed?'retry-failed':'resume',signal:controller.signal,
      onProgress:options.json?undefined:event=>{
        if(event.phase==='result')process.stderr.write(`[${event.index+1}/${event.total}] ${event.result!.status} · ${title(manifest,event.item.key)}\n`);
      }});
  }finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
  await flushed(process.stdout,options.json?JSON.stringify({batch:result,preflight,...(options.dryRun?{manifest}:{})})+'\n':batchSummaryText(manifest,result)+'\n');
  if(!options.json)await flushed(process.stderr,'');
  if(result.cancelled)return 130;
  if(result.counts.blocked||result.counts.failed||result.counts['needs-review'])return 1;
  return result.counts.queued||result.counts.pending?2:0;
}
