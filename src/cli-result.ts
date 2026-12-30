import {previousTurnNote,questionsOnlyNote,unansweredNote,missingWorkspaceNote} from './migration/capture/boundary.ts';
import {harnessCatalog,isHarness,type Harness} from './harnesses/catalog.ts';
import {assertGitDestination} from './workspace/git-state.ts';
import {shellWord} from './cli-paths.ts';
import {byteSize} from './cli/progress.ts';
import {displayText,pairs,theme,type Display,type Pair} from './cli-ui.ts';
import type {TransferResult} from './ssh.ts';
import type {StatCacheStats} from './workspace/stat-cache.ts';
import type {ShareReview} from './share-review.ts';
import type {Image} from './types.ts';

// Local loads return the session directly. Handoffs and archive loads wrap
// it in a restore receipt. The JSON result remains the original object.
type Receipt=Partial<NonNullable<TransferResult['restored']>> & {
  directory?:string;
  source?:{harness:Harness};
};
type Transfer=Pick<TransferResult,'transferredBytes'|'transferredObjects'>;
interface Result extends Receipt,Partial<Transfer> {
  image:string;
  name?:string;
  ref?:string;
  archive?:string;
  savedPath?:string;
  sessionCount?:number;
  notes?:string[];
  renamedFrom?:string;
  shareReview?:ShareReview;
  estimate?:string;
  bundle?:Transfer;
  statCache?:StatCacheStats;
  report?:{count?:number;skippedExternalSymlinks?:string[]};
  restored?:Receipt;
}
interface Context extends Display {
  elapsed:number;
  image?:Image;
  store?:string;
  isolated:boolean;
  into?:string;
  attach?:string;
  workspaceHandoff:boolean;
}

function sessionStatus(receipt:Receipt){
  const {status,codexIndex,registration}=receipt;
  if(receipt.t3code){
    if(receipt.t3code.status==='project-imported')return '✓ T3 Code project import reported';
    if(receipt.t3code.status==='unconfirmed')return '! T3 Code · project import unconfirmed';
    return '! T3 Code · native session only';
  }
  if(registration?.status==='failed')return '✗ Registration failed';
  if(status==='queued'||registration?.status==='queued')return '… Queued for plugin registration';
  if(codexIndex?.status==='unavailable')return '! Imported · Codex indexing unavailable';
  if(status==='pending'||codexIndex?.status==='pending')return '! Imported · Codex indexing pending';
  if(status==='prepared')return '! Prepared · launcher unavailable';
  if(codexIndex?.status==='indexed')return '✓ Imported · Codex indexed';
  if(status==='ready'||registration?.status==='registered')return '✓ Ready';
  return '✓ Restored';
}

function workspaceSummary(receipt:Receipt,context:Context){
  if(receipt.reused||receipt.workspaceScope==='unchanged')return 'unchanged';
  if(receipt.workspaceScope==='history-only')return 'existing project files preserved';
  if(context.attach)return 'attached to existing project';
  if(context.image?.gitState && !context.isolated)return 'Git delta restored';
  if(context.isolated)return 'isolated restore';
  if(receipt.workspaceScope==='workspace'||context.into)return 'new project';
  return 'reused existing project';
}

function client(host?:Harness){
  return isHarness(host)?harnessCatalog[host].displayName:undefined;
}

export function resultText(command:string,result:Result,context:Context){
  const receipt=result.restored??result;
  const {image,elapsed}=context;
  const lines:string[]=[];
  const duration=elapsed<100?'<0.1s':(elapsed/1000).toFixed(1)+'s';
  const t=theme(context.color);
  const details:Pair[]=[];
  const detail=(key:string,value:string)=>details.push([key,displayText(value)]);
  const heading=(text:string)=>lines.push(t.status(displayText(text))+t.dim(' · '+duration));
  const transfer=(label:string,item:Partial<Transfer>)=>{
    if(item.transferredBytes!==undefined && item.transferredObjects!==undefined)
      detail(label,byteSize(item.transferredBytes)+' · '+item.transferredObjects+' objects');
  };
  let next:string|undefined;
  if(context.workspaceHandoff){
    heading('✓ Attached Antigravity workspace resources');
    detail('Project',receipt.workspace!);
    detail('Receipt',receipt.directory+'/recovery.json');
    next=receipt.resume;
  }else if(['save','export','import'].includes(command)){
    const name=result.name??result.ref??result.image;
    const action=command==='save'?'Saved':command==='import'?'Imported':command==='export'?'Exported':'Packed';
    heading('✓ '+action+' '+name+(name===result.image?'':' · '+result.image.slice(0,12)));
    if(result.sessionCount)detail('Sessions',String(result.sessionCount));
    if(result.estimate)detail('Estimate',result.estimate);
    if(result.shareReview){
      const {passed,warnings,omittedTurns}=result.shareReview;
      if(result.report?.count)detail('Masked',result.report.count+' sensitive value(s)');
      if(omittedTurns)detail('Omitted',omittedTurns+' incomplete input(s)');
      detail('Privacy',passed?'No matches. Review the text before sending.':'Review before sending — '+warnings.join(', '));
    }
    if(result.savedPath)detail('Saved at',result.savedPath);
    if(result.renamedFrom)detail('Renamed',result.renamedFrom+(command==='import'?' already exists, imported as ':' already exists, saved as ')+name);
    if(image)detail('Scope',(image.workspaceMode??'full')+' · '+client(image.harness));
    if(image?.harness==='t3code')for(const note of image.notes)detail('Source',note);
    if(image?.harness==='pi-roam')for(const note of image.notes)detail('Capture',note);
    if(image?.gitState?.base)detail('Git base',image.gitState.base);
    const stats=result.statCache;
    if(stats)detail('Files',(stats.hits+stats.misses)+' · '+byteSize(stats.sourceLogicalBytes)+' before deduplication');
    if(result.archive){
      detail('Archive',result.archive);
      transfer('Payload',result.bundle??result);
    }
    const skipped=result.report?.skippedExternalSymlinks;
    if(skipped?.length)detail('Skipped',skipped.length+' external symlink(s), including '+skipped[0]);
    const selector=command==='import'?name:result.archive??name;
    next='cap load '+shellWord(selector)+(context.store?' --store '+shellWord(context.store):'')+
      (image && !harnessCatalog[image.harness].canReceive?' --to codex':'');
    if(command==='save'&&image?.gitState){
      try{assertGitDestination(process.cwd(),image.gitState);}
      catch{
        detail('Restore',image.gitState.base&&!image.gitState.origins?.length?
          'Use a clean checkout of the saved branch with this base commit. An empty directory lacks the base.':
          'Use a clean checkout of the saved branch.');
        next='cap inspect '+shellWord(name)+(context.store?' --store '+shellWord(context.store):'');
      }
    }else if(command==='save'&&image?.content&&image.content.paths!=='keep')next+=' --here';
    if(result.shareReview&&!result.shareReview.passed)next='cap audit '+shellWord(name)+(context.store?' --store '+shellWord(context.store):'');
  }else{
    const from=client(receipt.source?.harness??image?.harness),to=client(receipt.harness);
    heading(sessionStatus(receipt)+' · '+(from && from!==to?from+' → ':'')+(to??'session'));
    if(receipt.sessionId)detail(receipt.harness==='pi-roam'&&receipt.registration?.status==='queued'?'Import':'Session',receipt.sessionId+(receipt.reused?' (reused)':''));
    if(receipt.workspace)detail('Project',receipt.workspace);
    const mode=receipt.workspaceMode??(image && (image.workspaceMode??'full'));
    detail('Workspace',workspaceSummary(receipt,context)+(mode?' · image scope '+mode:''));
    transfer('Transferred',result);
    if(receipt.t3code){
      const t3=receipt.t3code;
      if(t3.projectId)detail('T3 project',t3.projectId);
      if(t3.workspaceRoot)detail('T3 root',t3.workspaceRoot);
      if(t3.importedCount!==undefined)detail('T3 project totals',t3.importedCount+' imported, '+t3.skippedCount+' skipped');
      lines.push('  '+displayText(t3.reason),'  '+displayText(t3.instructions));
    }
    if(receipt.launcher?.message)lines.push('  '+displayText(receipt.launcher.message));
    if(receipt.codexIndex?.message)lines.push('  '+displayText(receipt.codexIndex.message));
    if(receipt.status==='pending'||receipt.codexIndex && receipt.codexIndex.status!=='indexed')
      lines.push('  The session may not appear in the sidebar yet.');
    if(receipt.registration?.status!=='failed')next=receipt.sshResume??receipt.resume??result.resume;
    if(next && receipt.codexIndex?.status==='indexed' && !receipt.codexIndex.message && displayText(next)===next)
      lines.push('  Codex may take a moment to show this session in the sidebar. You can resume it now.');
  }
  for(const note of [previousTurnNote,questionsOnlyNote,unansweredNote,missingWorkspaceNote]){
    if(image?.notes?.includes(note)||result.notes?.includes(note))detail('History',note);
  }
  lines.splice(1,0,...pairs(details,context.columns??Infinity,t.dim));
  // A redacted or flattened path is no longer a valid command to paste.
  if(next)lines.push(displayText(next)===next?t.status('→ '+next):'  Resume instructions hidden because they contain sensitive or control characters.');
  return lines.join('\n');
}
