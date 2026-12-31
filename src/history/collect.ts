import {chmodSync,closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readdirSync,readSync,realpathSync,renameSync,unlinkSync,writeFileSync,type Stats} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {hostname} from 'node:os';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {HistoryBusy} from './browser-failure.ts';
import {displayText} from '../cli-ui.ts';
import {harnessCatalog,isHarness,type Harness} from '../harnesses/catalog.ts';
import {readObservation} from '../observation-file.ts';
import {DatabaseSync} from '../sqlite.ts';
import {fileBuffers} from '../session-io.ts';
import {digest,projectLabel,type Gap} from './messages.ts';
import {beginIndex,checkedIndex,epoch,indexName,sessionPath,type Refreshed} from './index.ts';
import {historyReaders,isHistoryClient,isProfileClient,isSSHReader,officeName,profileReaders,qoderProfiles,type ProfileClient} from './clients.ts';
import {officeSource,type OfficeSelection} from './office/local.ts';
import {readHistory,type SourceResult,type Session,type Problem,type Reuse} from './read.ts';
import {chineseUI,webImportHint,webLines,type WebCoverage} from './web-coverage.ts';

const sourceFailures=['unreachable','unknown-host-key','authentication','runtime-missing','remote-setup-failed','timeout','interrupted',
  'invalid-stream','ssh-unavailable','ssh-config','reader-unavailable'] as const;
type Failure=typeof sourceFailures[number];
export class SourceError extends Error {
  readonly name='HistorySourceError';
  constructor(readonly reason:Failure){super(reason);}
}
export interface Source {
  profiles?:ReadonlyMap<string,string|null>;
  selectedProfiles?:readonly ProfileClient[];
  absent?:ReadonlyMap<ProfileClient,string>;
  authorOnly?:true;
  name:string;
  read:()=>Iterable<SourceResult>|AsyncIterable<SourceResult>;
}
// A combined export streams each local record to the archive and the index
// under the same history lock. It never re-reads a changing native log.
type LocalWriter={name:'local';profiles?:Source['profiles'];absent?:Source['absent'];write:(accept:(row:SourceResult)=>void,db:DatabaseSync)=>Promise<void>};
type Status='complete'|'partial'|'failed';
interface SourceReport {
  first?:string;
  last?:string;
  source:string;
  clients:Partial<Record<Session['harness'],{sessions:number;messages:number;skipped:number;partial:number;searchable:boolean;accounts?:number;profileIds?:string[]}>>;
  status:Status;
  complete:number;
  partial:number;
  issues:Partial<Record<Failure|Problem['reason']|Gap,number>>;
  lastComplete?:string;
}
export interface Entry extends Omit<Session,'messages'> {
  source:string;
  path:string;
  count:number;
  sha256:string;
}
export interface Receipt {
  indexDeferred?:boolean;
  warnings?:string[];
  directory:string;
  machine:string;
  status:Status;
  complete:number;
  partial:number;
  sources:SourceReport[];
  web:WebCoverage;
}

function directory(parent:string,name:string){
  const path=join(parent,name);
  if(!lstatSync(path,{throwIfNoEntry:false}))mkdirSync(path,{mode:0o700});
  const state=lstatSync(path);
  if(!state.isDirectory() || process.getuid && process.getuid()!==state.uid)throw new Error('Unsafe history directory');
  if(process.platform!=='win32' && state.mode&0o077)chmodSync(path,0o700);
  return path;
}

const ownedHistoryFile=(state:Stats)=>state.isFile() && state.nlink===1 && (!process.getuid || state.uid===process.getuid());
const backupName=/^([a-f0-9]{64}\.jsonl)\.[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.prev$/;

function transcriptSha(path:string){
  try{
    if(!ownedHistoryFile(lstatSync(path)) || realpathSync(path)!==path)return;
    const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try{
      if(!ownedHistoryFile(fstatSync(fd)))return;
      const hash=createHash('sha256'),bytes=Buffer.allocUnsafe(64*1024);
      for(let n;(n=readSync(fd,bytes,0,bytes.length,null));)hash.update(bytes.subarray(0,n));
      return hash.digest('hex');
    }finally{closeSync(fd);}
  }catch{return;}
}

function reconcileBackups(folder:string,db:DatabaseSync){
  const root=realpathSync(folder),indexed=db.prepare('SELECT sha FROM sessions WHERE path=?');
  const entries=(path:string)=>{
    try{
      const state=lstatSync(path);
      if(!state.isDirectory() || process.getuid && state.uid!==process.getuid() || realpathSync(path)!==path)return [];
      return readdirSync(path,{withFileTypes:true});
    }catch{return [];}
  };
  let failures=0;
  for(const machine of entries(root)){
    if(!machine.isDirectory() || !/^[a-f0-9]{64}$/.test(machine.name))continue;
    const machineDir=join(root,machine.name);
    for(const client of entries(machineDir)){
      if(!client.isDirectory() || !isHistoryClient(client.name))continue;
      const dir=join(machineDir,client.name),backups=new Map<string,string[]>();
      for(const file of entries(dir)){
        const match=file.isFile()?backupName.exec(file.name):null;
        if(!match)continue;
        const copies=backups.get(match[1])??[];
        copies.push(join(dir,file.name));backups.set(match[1],copies);
      }
      for(const [name,copies] of backups){
        // Only the committed index determines which version is safe to keep.
        const expected=indexed.get(['sessions',machine.name,client.name,name].join('/'))?.sha;
        if(typeof expected!=='string')continue;
        const path=join(dir,name);
        try{
          const actual=transcriptSha(path);
          if(actual===undefined && lstatSync(path,{throwIfNoEntry:false}))continue;
          if(actual!==expected){
            const match=copies.find(backup=>transcriptSha(backup)===expected);
            if(!match)continue;
            renameSync(match,path);
          }
          for(const backup of copies){
            try{
              const state=lstatSync(backup,{throwIfNoEntry:false});
              if(state && ownedHistoryFile(state))unlinkSync(backup);
            }catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')failures++;}
          }
        }catch{failures++;}
      }
    }
  }
  if(failures)process.stderr.write('Could not reconcile '+failures+' interrupted history backup operation(s).\n');
}

type Backup={path:string;backup:string;published:boolean};
type Journal={backups:Backup[];created:string[]};

function atomic(path:string,body:string,journal?:Journal){
  const temp=path+'.'+randomUUID()+'.tmp';
  let replacement:Backup|undefined;
  try{
    writeFileSync(temp,body,{flag:'wx',mode:0o600});
    if(journal){
      if(lstatSync(path,{throwIfNoEntry:false})){
        // Copy rollback bytes without taking the published pathname away from readers.
        const backup=path+'.'+randomUUID()+'.prev';
        const original=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
        try{
          if(!ownedHistoryFile(fstatSync(original)))throw new Error('Unsafe history file');
          const fd=openSync(backup,'wx',0o600);
          replacement={path,backup,published:false};
          journal.backups.push(replacement);
          try{
            const bytes=Buffer.allocUnsafe(64*1024);
            for(let n;(n=readSync(original,bytes,0,bytes.length,null));)writeFileSync(fd,bytes.subarray(0,n));
          }finally{closeSync(fd);}
        }finally{closeSync(original);}
      }else journal.created.push(path);
    }
    renameSync(temp,path);
    if(replacement)replacement.published=true;
  }finally{if(lstatSync(temp,{throwIfNoEntry:false}))unlinkSync(temp);}
}

export function exportDirectory(home:string){
  mkdirSync(home,{recursive:true,mode:0o700});
  return directory(home,'exports');
}

export function prepareSession(root:string,source:string,session:Session){
  const {messages,...meta}=session;
  // Source names and native IDs never become path components.
  const relative=sessionPath(source,session.harness,session.profile,session.id);
  const [_,machine,,filename]=relative.split('/');
  const folder=directory(directory(root,machine),session.harness);
  const path=join(folder,filename);
  const body=messages.map(m=>JSON.stringify(m)+'\n').join('');
  const sha256=createHash('sha256').update(body).digest('hex');
  const entry:Entry={...meta,source,path:relative,count:messages.length,sha256};
  return {entry,path,body};
}

function saveSession(root:string,source:string,session:Session,journal?:Journal):Entry{
  const {entry,path,body}=prepareSession(root,source,session);
  const state=lstatSync(path,{throwIfNoEntry:false});
  let unchanged=false;
  if(state?.isFile() && state.size===Buffer.byteLength(body) && (process.platform==='win32' || !(state.mode&0o077))){
    const hash=createHash('sha256');
    for(const block of fileBuffers(path))hash.update(block);
    unchanged=hash.digest('hex')===entry.sha256;
  }
  if(!unchanged)atomic(path,body,journal);
  return entry;
}

// Never open a path supplied by a prior receipt. Reconstruct it from
// locally enumerated identity and require matching input and output hashes.
function previousRollouts(root:string):Reuse{
  const versions=new Map<string,Entry>();
  try{
    const raw=readObservation(join(root,'manifest.json'),32*1024*1024);
    const manifest=raw && JSON.parse(raw.toString('utf8'));
    if(manifest?.version===1)for(const item of manifest.sessions){
      if(item?.source==='local' && item.harness==='codex' && typeof item.localVersion==='string')
        versions.set(item.localVersion,item);
    }
  }catch{/* Optional cache. */}
  return (profile,localVersion)=>{
    const item=versions.get(localVersion);
    if(!item || item.profile!==profile || !/^[a-f0-9]{64}$/.test(item.id))return;
    try{
      const folder=directory(directory(join(root,'sessions'),digest('local')),'codex');
      const bytes=readObservation(join(folder,digest(profile,item.id)+'.jsonl'),64*1024*1024);
      if(!bytes || createHash('sha256').update(bytes).digest('hex')!==item.sha256)return;
      const messages=bytes.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
      if(!messages.length || messages.some(m=>typeof m?.text!=='string' || !['user','assistant'].includes(m.role)))return;
      if(item.localOwner && !/^[a-f0-9]{64}$/.test(item.localOwner))return;
      if(item.localParents && (!Array.isArray(item.localParents) || item.localParents.length>32 ||
         item.localParents.some(p=>!/^[a-f0-9]{64}$/.test(p?.key) || !/^[a-f0-9]{64}$/.test(p?.version))))return;
      return {harness:'codex',id:item.localOwner??item.id,profile,localVersion,messages,gaps:[],project:projectLabel(item.project),
        ...(item.localParents?{localParents:item.localParents}:{}),
        ...(item.subagent?{subagent:true}:{})};
    }catch{return;}
  };
}

// A previous receipt is only a time hint for a failed source.
function priorSuccess(path:string,reports:SourceReport[]){
  const missing=new Map(reports.filter(s=>s.status!=='complete').map(s=>[s.source,s]));
  if(!missing.size)return;
  try{
    const bytes=readObservation(path,32*1024*1024);
    if(!bytes)return;
    const manifest=JSON.parse(bytes.toString('utf8'));
    if(manifest.version!==1 || manifest.selected || !Array.isArray(manifest.sources))return;
    for(const source of manifest.sources){
      const report=missing.get(source?.source);
      if(!report)continue;
      const time=source.status==='complete'?manifest.finished:source.lastComplete;
      if(typeof time==='string' && time.length===24 && Number.isFinite(Date.parse(time)) &&
         new Date(time).toISOString()===time)report.lastComplete=time;
    }
  }catch{/* A missing or damaged previous manifest cannot block a new run. */}
}

function lockHistory(root:string,create=true){
  // A zero-content SQLite lock releases automatically on process death.
  // The marker also protects custom history locations in workspace snapshots.
  const marker=join(root,'.capsule-history');
  if(create && !lstatSync(marker,{throwIfNoEntry:false}))writeFileSync(marker,'',{flag:'wx',mode:0o600});
  const state=lstatSync(marker);
  if(!state.isFile() || state.nlink!==1 || process.getuid && state.uid!==process.getuid())throw new Error('Unsafe history lock');
  const lock=new DatabaseSync(marker);
  try{lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');}
  catch(error){
    lock.close();
    if(error instanceof Error && /database is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(error.message))
      throw new HistoryBusy();
    throw error;
  }
  return lock;
}

// After a forced exit, a read-only connection cannot roll back uncommitted
// pages (SQLITE_READONLY_ROLLBACK). Let SQLite decide if recovery is needed
// before recall reads the index for the picker or starts a browser job.
export function recoverInterruptedHistory(home=capsuleHome(),notice?:()=>void){
  const path=join(home,'history');
  const dir=lstatSync(path,{throwIfNoEntry:false});
  if(!dir)return;
  if(!dir.isDirectory() || process.getuid && dir.uid!==process.getuid())throw new Error('Unsafe history directory');
  const root=realpathSync(path);
  const journal=join(root,indexName+'-journal');
  if(!lstatSync(journal,{throwIfNoEntry:false}))return;
  const lock=lockHistory(root,false);
  try{
    const file=checkedIndex(root);
    for(const suffix of ['-journal','-wal','-shm']){
      const state=lstatSync(file+suffix,{throwIfNoEntry:false});
      if(state && (!state.isFile() || state.nlink!==1 || process.getuid && state.uid!==process.getuid()))
        throw new Error('Unsafe history index sidecar');
    }
    // No application writes, schema changes, or manual journal deletion.
    notice?.();
    const db=new DatabaseSync(file);
    try{
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA busy_timeout=3000');
      db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get();
    }finally{db.close();}
  }finally{lock.close();}
}

export async function withHistory<T>(home:string,work:(root:string,folder:string,started:string,index:ReturnType<typeof beginIndex>)=>Promise<T>,
  settleFiles?:(failure:unknown)=>void){
  mkdirSync(home,{mode:0o700,recursive:true});
  const root=directory(home,'history');
  const lock=lockHistory(root);
  let index:ReturnType<typeof beginIndex>|undefined,failure:unknown;
  try{
    const folder=directory(root,'sessions');
    index=beginIndex(root,new Date().toISOString());
    return await work(root,folder,index.run,index);
  }catch(error){failure=error;throw error;}
  finally{
    // A rollback must finish before another writer can publish its files.
    try{settleFiles?.(failure);}finally{try{index?.close();}finally{lock.close();}}
  }
}

export type RecallProgress={stage:Harness|'start'|'ssh'|'finish';sessions:number};
export async function collectHistory(remotes:Source[]=[],home=capsuleHome(),local?:Source|LocalWriter,workspace=process.cwd(),selected?:readonly Harness[],
  notify?:(update:RecallProgress)=>void,office?:OfficeSelection):Promise<Receipt>{
  const journal:Journal={backups:[],created:[]};
  let committed=false;
  const settleFiles=(failure:unknown)=>{
    const failed:{path:string;backup?:string;error:unknown}[]=[];
    const remove=(path:string)=>{
      try{unlinkSync(path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')failed.push({path,error});}
    };
    if(committed){
      for(const {backup} of journal.backups)remove(backup);
      if(failed.length)process.stderr.write('Could not remove '+failed.length+' history backup file(s).\n');
      return;
    }
    for(const {path,backup,published} of [...journal.backups].reverse()){
      if(!published){remove(backup);continue;}
      try{renameSync(backup,path);}catch(error){failed.push({path,backup,error});}
    }
    for(const path of journal.created)remove(path);
    if(failed.length){
      const message=failure instanceof Error?failure.message:String(failure);
      const files=failed.map(({path,backup})=>displayText(path)+(backup?' (backup: '+displayText(backup)+')':''));
      const recovery='Save any listed .prev backups first. After fixing the I/O error, rerun Recall for the affected source ' +
        '(cap recall --local for local history) with the same configuration. Recall reconciles verified backups before refreshing the index from current logs.';
      throw new AggregateError([failure,...failed.map(({error})=>error)],
        [message+' Could not restore '+failed.length+' history file(s).',...files,recovery].join('\n'),{cause:failure});
    }
  };
  return withHistory<Receipt>(home,async(root,folder,started,current)=>{
    reconcileBackups(folder,current.db);
    const sessions:Entry[]=[],failures:(Problem&{source:string})[]=[];
    let stage:RecallProgress['stage']='start',last=0;
    function announce(next:RecallProgress['stage']){
      if(!notify || stage===next && Date.now()-last<200)return;
      last=Date.now();
      stage=next;
      notify({stage,sessions:sessions.length});
    }
    const sources:SourceReport[]=[];
    const run=async (source:Source|LocalWriter)=>{
      const report:SourceReport={source:source.name,status:'complete',complete:0,partial:0,issues:{},clients:{}};
      sources.push(report);
      const accounts=new Map<string,Set<string>>();
      try{
        const accept=(result:SourceResult)=>{
          const client:NonNullable<SourceReport['clients'][Session['harness']]>=report.clients[result.harness]??={sessions:0,messages:0,skipped:0,partial:0,searchable:false};
          if('reason' in result){
            client.skipped++;
            failures.push({...result,source:source.name});
            report.issues[result.reason]=(report.issues[result.reason]??0)+1;
          }else{
            const entry=saveSession(folder,source.name,result,journal);
            // Match the default history query. Internal jobs and sidechains
            // must not extend the date range shown for a user's chats.
            for(const message of result.messages){
              if(result.subagent || message.sidechain)continue;
              client.searchable=true;
              const ms=epoch(message.time);
              if(ms===null)continue;
              const date=new Date(ms).toISOString();
              if(!report.first || date<report.first)report.first=date;
              if(!report.last || date>report.last)report.last=date;
            }
            if(source.name==='local' && isProfileClient(result.harness)){
              const ids=accounts.get(result.harness)??new Set<string>();
              if(!ids.has(result.profile)){
                ids.add(result.profile);
                accounts.set(result.harness,ids);
                client.accounts=ids.size;
                (client.profileIds??=[]).push(result.profile.slice(0,12));
              }
            }
            client.sessions++;
            client.messages+=entry.count;
            current.add(entry,result.messages);
            // Keep free-form conversation titles out of the machine scan receipt.
            const {title,...metadata}=entry;
            sessions.push(metadata);
            announce(stage);
            for(const gap of result.gaps)report.issues[gap]=(report.issues[gap]??0)+1;
            if(result.gaps.length){report.partial++;client.partial++;}
            else report.complete++;
          }
        };
        if('write' in source)await source.write(accept,current.db);
        else for await(const result of source.read())accept(result);
      }catch(error){
        // The standalone CLI bundler can emit separate class identities
        // for the SSH and local modules. Only accept our typed source errors.
        if(!(error instanceof Error) || error.name!=='HistorySourceError' ||
           !sourceFailures.includes((error as SourceError).reason))throw error;
        report.issues[(error as SourceError).reason]=1;
      }
      if(Object.keys(report.issues).length || report.partial)
        report.status=report.complete+report.partial?'partial':'failed';
    };
    // Only an explicit local selection can add a Roam instance to a scan.
    // All selected clients publish under the same lock, run ID and source.
    const roam=local && 'read' in local && local.profiles?.has('pi-roam')?local:undefined;
    const readers=selected??(roam?[]:historyReaders);
    const officeSelection=office??{clients:selected?[]:profileReaders,ifInstalled:qoderProfiles};
    const desktop=local?(roam && office?.clients.length?officeSource(office):undefined):officeSource(officeSelection);
    function* ordinaryLocal(){
      if(readers.length)yield* readHistory(process.env,workspace,readers.includes('codex')?previousRollouts(root):undefined,readers,announce);
      if(desktop)yield* desktop.read();
    }
    if(roam && (readers.length || desktop)){
      await run({name:'local',async *read(){
        yield* ordinaryLocal();
        yield* roam.read();
      }});
    }else await run(local??{name:'local',read:ordinaryLocal});
    if(remotes.length)announce('ssh');
    // Bound open connections. A slow machine does not stall other readers.
    let next=0;
    const results=await Promise.allSettled(Array.from({length:Math.min(remotes.length,3)},async()=>{
      while(next<remotes.length)await run(remotes[next++]);
    }));
    for(const result of results)if(result.status==='rejected')throw result.reason;
    announce('finish');
    const complete=sources.reduce((sum,s)=>sum+s.complete,0),partial=sessions.length-complete;
    const status=sources.every(s=>s.status==='complete')?'complete':sessions.length?'partial':'failed';
    const manifest=join(root,'manifest.json');
    priorSuccess(manifest,sources);
    // A damaged tail is a partial conversation, not an incomplete directory
    // walk. An enumerated source can retire obsolete paths in this case too.
    const finished=new Date().toISOString();
    const profiles=roam?.profiles && desktop?new Map([...desktop.profiles,...roam.profiles]):local?.profiles??desktop?.profiles;
    const refreshed=new Map<string,ReadonlyMap<string,Refreshed>>();
    const remoteProfiles=new Map(remotes.map(source=>[source.name,source.profiles]));
    const retained=new Set<string>();
    for(const report of sources){
      if(sourceFailures.some(reason=>report.issues[reason]))continue;
      const localScan=report.source==='local';
      const accounts=localScan?profiles:remoteProfiles.get(report.source);
      const clients=new Map<string,Refreshed>(readers.filter(id=>localScan || isSSHReader(id)).map(id=>[id,null]));
      for(const [client,owner] of accounts??[])clients.set(client,owner);
      if(localScan)for(const [client,profile] of local?.absent??desktop?.absent??[])clients.set(client,{absent:profile});
      const profile=accounts?.get('pi-roam');
      for(const f of failures){
        if(f.source!==report.source)continue;
        if(profile && f.harness==='pi-roam' && f.id && f.reason!=='unreadable-source')
          retained.add(digest(sessionPath(report.source,f.harness,profile,f.id)));
        else if(f.reason!=='no-visible-text' || isProfileClient(f.harness) || f.harness==='pi-roam')
          clients.delete(f.harness);
      }
      refreshed.set(report.source,clients);
    }
    // A supplied profile source doesn't make a full-scan request; its ownership only allows pruning.
    const scoped=selected!==undefined || (local && 'read' in local?
      local.profiles!==undefined || local.absent!==undefined:
      officeSelection.profile!==undefined || profileReaders.some(client=>!officeSelection.clients.includes(client)));
    const remoteSelection=remotes.flatMap<string>(source=>source.selectedProfiles??[...(source.profiles?.keys()??[])]);
    const selection=scoped?[...new Set([...readers,...(profiles?.keys()??[]),...remoteSelection])]:undefined;
    const localStatus=selection && sources[0].status==='complete'?'scoped':sources[0].status;
    const warnings=roam?.authorOnly?[chineseUI()?
      '仅包含所选 Pi Roam 发言人的主线用户原话，可能来自共享会话。离线筛选无法验证当前用户身份。':
      'Only the selected Pi Roam speaker’s main user messages, including shared chats. Offline selection cannot verify account ownership.']:
      sources[0].clients['pi-roam']?.searchable?[chineseUI()?
        'Pi Roam 共享会话可能有多位发言人。离线记录无法确认哪些用户发言来自你本人。':
        'Shared Pi Roam sessions may include several people. Offline history cannot verify which user messages are yours.']:undefined;
    const indexDeferred=current.finish({finished,status:localStatus,refreshed,retained});
    committed=true;
    atomic(manifest,JSON.stringify({version:1,started,finished,selected:selection,
      status,complete,partial,sources,sessions,failures,warnings},null,2)+'\n');
    return {directory:root,machine:hostname(),status,complete,partial,sources,web:current.web(),
      ...(warnings?{warnings}:{}),
      ...(indexDeferred?{indexDeferred:true}:{})};
  },settleFiles);
}

export function canBrowse(source:SourceReport){
  return Object.values(source.clients).some(client=>client.searchable);
}

export function sourceCoverage(row:SourceReport){
  const ready:string[]=[],gaps:string[]=[];
  const chinese=chineseUI();
  for(const [id,client] of Object.entries(row.clients)){
    const label=isHarness(id)?harnessCatalog[id].displayName:isProfileClient(id)?officeName(id,chinese):id;
    const name=client.accounts?label+' ('+client.accounts+(chinese?' 个本地账号':client.accounts===1?' local account':' local accounts')+')':label;
    if(client.searchable)ready.push(name);
    if(client.partial || client.skipped)gaps.push(name);
  }
  const first=row.first?.slice(0,10),last=row.last?.slice(0,10);
  const dates=first && last?(first===last?first:first+(chinese?' 至 ':' to ')+last):'';
  const result=ready.join(', ') || (row.status==='failed'?(chinese?'不可用':'Unavailable'):
    row.complete+row.partial?(chinese?'仅有内部记录':'Internal activity only'):(chinese?'没有可读取的聊天':'No readable chats'));
  const issues=sourceFailures.filter(reason=>row.issues[reason]).map(reason=>reason.replaceAll('-',' '));
  return [result,dates,gaps.length?(chinese?'部分聊天不完整或已跳过 · ':'Partial or skipped chats in ')+gaps.join(', '):'',...issues,
    row.lastComplete?(chinese?'上次完整收集 · ':'Last complete scan ')+row.lastComplete.slice(0,10):''].filter(Boolean).join(' · ');
}

export function historyText(receipt:Receipt,command='cap',suggestWeb=true){
  const chinese=chineseUI();
  return [(chinese?'本机历史 · ':'History on ')+displayText(receipt.machine)+' · '+displayText(receipt.directory),
    ...receipt.sources.map(row=>(row.source==='local'?(chinese?'本机':'This computer'):row.source.replace(/^ssh:/,''))+' · '+sourceCoverage(row)),
    ...(receipt.warnings??[]),
    ...webLines(receipt.web),
    receipt.indexDeferred && (chinese?'部分历史文件不可用，已暂缓重建全文索引。请重新收集对应来源。':
      'Full-text indexing deferred. Run recall again for sources with missing or changed history files.'),
    receipt.sources.some(canBrowse)||Object.keys(receipt.web).length?
      command==='/cap'?(chinese?'现在可以直接问我之前聊过什么。':'You can now ask about earlier chats.'):
      (chinese?'可用 '+command+' history 检索已有聊天。':'Ask about earlier chats now or browse with '+command+' history.'):'',
    suggestWeb && receipt.status!=='failed' && webImportHint(command,receipt.web),
  ].filter(Boolean).join('\n');
}
