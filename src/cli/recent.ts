import {savedBoundary} from '../migration/capture/boundary.ts';
import {createHash,randomUUID} from 'node:crypto';
import {fstatSync,mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {assertSessionProofUnchanged,discoverSessions,freezeSessionSelection,markChangedDuringScan,type DiscoveredSession,type SelectionStamp,type SessionSelectionProof} from '../session-discovery.ts';
import {prefixDigest,SessionChangedError,stamp} from '../session-io.ts';

interface Selection {
  id:string;
  harness:DiscoveredSession['harness'];
  workspace:string;
  session:string;
  fingerprint:SelectionStamp;
  workspaceMissing?:boolean;
  previous?:{end:number|string;digest:string};
  ancestors?:SessionSelectionProof['files'];
}

// Only an append to the same file can preserve the original selection.
function listedStamp(path:string,before:SelectionStamp,after:SelectionStamp,digest:string){
  if(!('size' in before)||!('size' in after)||before.dev!==after.dev||before.ino!==after.ino||
    Number(after.size)<=Number(before.size))return before;
  if(prefixDigest(path,Number(before.size))!==digest)throw new SessionChangedError();
  return after;
}

function listPath(cwd:string) {
  const directory = join(capsuleHome(),'recent');
  const terminal = process.env.TERM_SESSION_ID || process.env.WT_SESSION || process.env.TMUX_PANE || process.env.SSH_TTY ||
    (process.stdin.isTTY?'tty-'+fstatSync(0).rdev:'');
  const key = createHash('sha256').update(JSON.stringify([cwd,terminal])).digest('hex');
  return {directory, file:join(directory,key + '.json')};
}

// Persist only identifiers needed to resolve the exact list printed by this
// terminal. The sealed session content and title stay in the host's profile.
export function rememberCliRecent(rows:DiscoveredSession[],cwd=process.cwd()) {
  const selections:(Selection|null)[]=rows.map(row=>{
    if(row.skipped)return null;
    const {id,harness,workspace,session}=row;
    const proof=freezeSessionSelection(row);
    const [source,...ancestors]=proof.files;
    const fingerprint=source.stamp,end=savedBoundary(row);
    const previous=end!==undefined && source.prefixHash?{end,digest:source.prefixHash}:undefined;
    try{
      // Check the latest file, but remember the original bytes. Selection
      // will re-read the log and require the same completed turn or submitted question.
      if(previous)source.stamp=listedStamp(session,fingerprint,stamp(session),previous.digest);
      assertSessionProofUnchanged(proof);
    }
    catch(error){
      markChangedDuringScan(row,error);
      return null;
    }
    return {id,harness,workspace,session,fingerprint,workspaceMissing:row.workspaceMissing,previous,...(ancestors.length?{ancestors}:{})};
  });
  const {file,directory}=listPath(cwd);
  mkdirSync(directory,{recursive:true,mode:0o700});
  const tmp=join(directory,randomUUID()+'.tmp');
  try {
    writeFileSync(tmp,JSON.stringify(selections),{mode:0o600,flag:'wx'});
    renameSync(tmp,file);
  } finally { rmSync(tmp,{force:true}); }
}

// Watch mode follows new generations of this exact session. One-shot
// selection also checks the frozen source generation and its ancestors.
export async function refreshCliSelection(row:Pick<Selection,'workspace'|'harness'|'id'|'session'>) {
  const ready=(await discoverSessions(row.harness==='pi-roam'?undefined:row.workspace,{harness:row.harness})).find(
    candidate=>candidate.session===row.session && candidate.id===row.id && candidate.workspace===row.workspace);
  if(!ready)throw new Error('This conversation is no longer available. Run cap sessions again.');
  return ready;
}

export async function cliRecentSelection(number:number,cwd=process.cwd()){
  return (await cliRecentSelections([number],cwd))[0];
}

export async function cliRecentSelections(numbers:Iterable<number>,cwd=process.cwd()){
  let selections:(Selection|null)[];
  try {selections=JSON.parse(readFileSync(listPath(cwd).file,'utf8'));}
  catch {throw new Error('Run cap sessions in this directory first.');}
  const batches=new Map<string,DiscoveredSession[]>();
  const result:DiscoveredSession[]=[];
  const requested=Array.from(numbers,number=>{
    const row=selections[number-1];
    if(row===null)throw new Error('This session was skipped. Run cap sessions to see why.');
    if(!row)throw new Error('Choose a number shown by cap sessions.');
    return row;
  });
  const selectedPaths=new Set(requested.map(row=>row.session));
  for(const row of requested){
    const key=JSON.stringify([row.workspace,row.harness]);
    let batch=batches.get(key);
    if(!batch){
      batch=await discoverSessions(row.harness==='pi-roam'?undefined:row.workspace,{harness:row.harness,selectedPaths});
      batches.set(key,batch);
    }
    const ready=batch.find(candidate=>candidate.session===row.session && candidate.id===row.id && candidate.workspace===row.workspace);
    if(!ready)throw new Error('This conversation is no longer available. Run cap sessions again.');
    const [source,...ancestors]=freezeSessionSelection(ready).files;
    if(!!row.workspaceMissing!==!!ready.workspaceMissing)throw new SessionChangedError();
    if(row.previous && savedBoundary(ready)!==row.previous.end)throw new SessionChangedError();
    const expected=row.previous?listedStamp(ready.session,row.fingerprint,source.stamp,row.previous.digest):row.fingerprint;
    if(JSON.stringify(source.stamp)!==JSON.stringify(expected))throw new SessionChangedError();
    assertSessionProofUnchanged({version:1,files:[source]});
    if(JSON.stringify(ancestors)!==JSON.stringify(row.ancestors??[]))
      throw new Error('Session changed since selection. Run cap sessions again.');
    result.push(ready);
  }
  return result;
}
