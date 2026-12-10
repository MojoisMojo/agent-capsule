import {basename,resolve} from 'node:path';
import {harnessCatalog,requireReceiver,restorableHarnesses,type Harness} from './harnesses/catalog.ts';
import {planBatchMigration,preflightBatchMigration,readBatchManifest,runBatchMigration,type BatchManifest,type BatchSummary} from './batch-migration.ts';
import {discoverSessions,type DiscoveredSession} from './session-discovery.ts';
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
    const continuations=result.items.filter(item=>item.continuation&&['succeeded','already-migrated','pending','queued'].includes(item.status));
    if(continuations.length){
      lines.push('Continue a migrated conversation:');
      for(const item of continuations.slice(0,5))lines.push('  '+title(manifest,item.key),item.continuation!);
      if(continuations.length>5)lines.push('More continuation commands are recorded in the results file.');
    }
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
type BatchExecutionOptions=Pick<BatchCommandOptions,'store'|'retryFailed'|'dryRun'|'json'|'interactive'>&{
  displayPlan?:boolean;onResult?:(result:BatchSummary,manifest:BatchManifest)=>Promise<void>;
};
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
  return runPreparedBatchCommand(manifest,options);
}

export async function runPreparedBatchCommand(manifest:BatchManifest,options:BatchExecutionOptions={}):Promise<number>{
  if(!manifest.items.length)throw new Error('No conversations match this project and source client. Run cap to choose another project.');
  const store=new Store(storePath(options.store));
  const preflight=preflightBatchMigration(manifest,{storeRoot:store.root});
  if(!options.json&&options.displayPlan!==false){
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
  await options.onResult?.(result,manifest);
  if(result.cancelled)return 130;
  if(result.counts.blocked||result.counts.failed||result.counts['needs-review'])return 1;
  return result.counts.queued||result.counts.pending?2:0;
}

type Prompts=typeof import('@clack/prompts');
class BatchCancelled extends Error {}
async function chosen<T>(pending:Promise<T>):Promise<Exclude<T,symbol>>{
  const value=await pending;if(typeof value==='symbol')throw new BatchCancelled();return value as Exclude<T,symbol>;
}
export async function runBatchWizard(ui:Prompts,rows:DiscoveredSession[],chooseProject:(source:string)=>Promise<string>,
  onResult?:BatchExecutionOptions['onResult']):Promise<number>{
  try{
    const groups=new Map<string,DiscoveredSession[]>();
    for(const row of rows){const key=JSON.stringify([row.harness,row.workspace]);const group=groups.get(key)??[];group.push(row);groups.set(key,group);}
    if(!groups.size)throw new Error('No conversations match these filters. Reset a filter and try again.');
    const keys=[...groups.keys()];
    const key=keys.length===1?keys[0]:await chosen(ui.autocomplete({message:'Which project and client should supply the conversations?',
      options:keys.map(value=>{const group=groups.get(value)!;return {value,label:harnessCatalog[group[0].harness].displayName+' · '+clean(basename(group[0].workspace)),
        hint:clean(group[0].workspace,200)+' · '+group.length+' conversations'};}),maxItems:8,output:process.stderr}));
    const selected=groups.get(key)!,source=selected[0];
    const range=await chosen(ui.select({message:'How many matching conversations would you like to move?',initialValue:'last5',options:[
      {value:'last5',label:'Most recent 5'},{value:'last10',label:'Most recent 10'},
      {value:'all',label:'All '+selected.length+' matching conversations'},{value:'choose',label:'Choose conversations'},
    ],output:process.stderr}));
    let selection:Parameters<typeof planBatchMigration>[1]['selection'];
    if(range==='choose'){
      const ids=await chosen(ui.multiselect({message:'Choose conversations; use Space to select',required:true,
        options:selected.map(row=>({value:row.id,label:clean(row.title||row.firstMessage||'Conversation'),hint:row.skipped?'Unavailable: '+clean(row.skipped):undefined})),
        maxItems:8,output:process.stderr}));
      selection={ids};
    }else selection=range==='all'?{all:true}:{last:range==='last5'?5:10};
    const target=await chosen(ui.select({message:'Where should these conversations continue?',options:restorableHarnesses.map(value=>({value,label:harnessCatalog[value].displayName})),output:process.stderr}));
    const workspace=await chooseProject(source.workspace);
    const manifest=planBatchMigration(selected,{workspace:source.workspace,harness:source.harness,selection,target:{harness:target,workspace}});
    const preflight=preflightBatchMigration(manifest),blocked=preflight.filter(item=>item.status==='blocked').length;
    ui.note(harnessCatalog[source.harness].displayName+' · '+clean(source.workspace,180)+'\n'+
      manifest.items.length+' selected · '+blocked+' blocked\nDestination: '+harnessCatalog[target].displayName+' · '+clean(workspace,180)+'\n'+
      'History and skills move; business files stay in their current projects.','Batch preview',{output:process.stderr});
    for(const item of preflight.filter(item=>item.reasons.length))ui.log.warn(title(manifest,item.key)+': '+clean(item.reasons.join('; '),240),{output:process.stderr});
    if(blocked===manifest.items.length){ui.log.warn('No selected conversation is ready. Review the reasons above.',{output:process.stderr});return 1;}
    const ready=manifest.items.length-blocked;
    if(!await chosen(ui.confirm({message:'Migrate '+ready+' ready conversation'+(ready===1?'':'s')+' to '+harnessCatalog[target].displayName+'?',initialValue:true,output:process.stderr})))throw new BatchCancelled();
    return await runPreparedBatchCommand(manifest,{displayPlan:false,onResult});
  }catch(error){if(error instanceof BatchCancelled){ui.cancel('Cancelled. No conversations were imported.',{output:process.stderr});return 130;}throw error;}
}
