import {createHash,randomBytes} from 'node:crypto';
import {closeSync,constants,createReadStream,createWriteStream,lstatSync,mkdirSync,openSync,statfsSync,unlinkSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {createGunzip,createGzip} from 'node:zlib';
import {capsuleHome} from '../capsule-paths.ts';
import {byteSize} from '../cli-progress.ts';
import {displayText} from '../cli-ui.ts';
import {readObservation} from '../observation-file.ts';
import {canBrowse,collectHistory,exportDirectory,prepareSession,recoverInterruptedHistory,sourceCoverage,withHistory} from './collect.ts';
import {harnessScope,selectedProfile} from './harness-scope.ts';
import {webSnapshot} from './web-archive.ts';
import {missingWebIndexes,webDateIndex} from './web-dates.ts';
import {indexName,sessionPath} from './index.ts';
import type {DatabaseSync} from '../sqlite.ts';
import {webImportHint,webLines,type WebCoverage} from './web-coverage.ts';
import {historyFrames} from './frames.ts';
import {digest} from './messages.ts';
import {readHistory,type Session,type SourceResult} from './read.ts';
import {receiveHistory} from './ssh.ts';
import {readAgentsView} from './agentsview.ts';
import {browserChats,previewLimit} from './browser.ts';
import {readWebFiles,type WebClient} from './web.ts';
import {officeSource} from './office/local.ts';
import {officeArchive} from './office/archive.ts';
import {type WebHistoryClient,acceptsTranscriptFile,acceptsWebFile,isWebHistoryClient,historyReaders,isOfficeClient,isProfileClient,officeName,isOfficeSelector,isQoderProfile,isWebClient} from './clients.ts';
import {officeFile} from './office/file.ts';

const suffix='.hcapsule';
const maxBytes=8*1024**3;
function space(dir:string,size=0){
  const {bavail,bsize}=statfsSync(dir);
  if(bavail*bsize<size+128*1024**2)throw new Error('Low disk space. Free space before transferring history.');
}

// A random installation identifier survives renames and distinguishes
// machines with identical user names and profile paths.
function deviceId(home:string){
  mkdirSync(home,{recursive:true,mode:0o700});
  const file=join(home,'history-device');
  if(!lstatSync(file,{throwIfNoEntry:false}))writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600});
  const bytes=readObservation(file,32,true);
  if(!bytes)throw new Error('Invalid history device identifier');
  return bytes.toString('hex');
}

// Indexed copies lack local project labels and can have a different field order.
// Compare the portable transcript without retaining message bodies across sessions.
function officeVersion(session:Session){
  const hash=createHash('sha256');
  hash.update(JSON.stringify([session.harness,session.profile,[...session.gaps].sort()]));
  for(const {id,role,time,text} of session.messages)hash.update(JSON.stringify([id,role,time,text]));
  return hash.digest('hex');
}

export async function exportHistory(path:string|undefined,workspace:string,home=capsuleHome(),env=process.env,index=false,scope='all',profile?:unknown){
  const selected=harnessScope(scope);
  const profileId=selectedProfile(selected,profile);
  const all=scope.trim().toLowerCase()==='all';
  const clients=all?undefined:[...selected.native,...selected.web,...selected.indexed];
  // A named office snapshot remains usable offline. Full exports and indexed
  // refreshes read desktop databases once, alongside the programming clients.
  const fresh=all || index || selected.native.length>0;
  const profileClients=fresh?selected.indexed.filter(isProfileClient):[],userHome=env.HOME||homedir();
  // On POSIX, an empty HOME also empties homedir(); don't silently drop desktop clients.
  if(profileClients.length && !isAbsolute(userHome))throw new Error('Set HOME to an absolute path before exporting history.');
  const desktop=officeSource({clients:profileClients,profile:profileId,ifInstalled:selected.ifInstalled},userHome);
  const indexedOffices=all?[...selected.indexed,'doubao' as const]:selected.indexed;
  if(path===undefined){
    const prefix=clients?.every(id=>isOfficeSelector(id) && !isQoderProfile(id))?'office-':'chats-';
    const name=prefix+new Date().toISOString().replace(/[:.]/g,'-')+suffix;
    path=index?join(exportDirectory(home),name):name;
  }
  const file=resolve(workspace,path);
  if(!file.toLowerCase().endsWith(suffix))throw new Error('Use a file ending in '+suffix);
  space(dirname(file));
  const device=deviceId(home);
  const web:WebCoverage={};
  let sessions=0,partial=0,skipped=0,messages=0;
  const accounts=new Map<string,Set<string>>();
  const officeVersions=new Map<string,string>();
  function include(result:SourceResult){
    if('reason' in result){skipped++;return true;}
    if(isOfficeClient(result.harness)){
      const version=officeVersion(result),previous=officeVersions.get(result.id);
      if(previous===version)return false;
      if(previous!==undefined)throw new Error('Multiple versions of one office session. Export a single version before transferring.');
      officeVersions.set(result.id,version);
      const ids=accounts.get(result.harness)??new Set<string>();
      ids.add(result.profile);
      accounts.set(result.harness,ids);
    }
    sessions++;messages+=result.messages.length;
    if(result.gaps.length)partial++;
    return true;
  }
  function* indexed(db?:DatabaseSync){
    yield* webSnapshot(home,selected.web,db,web);
    if(indexedOffices.length)yield* officeArchive(home,indexedOffices,profileId,db,fresh);
  }
  function* local(accept?:(row:SourceResult)=>void,db?:DatabaseSync){
    for(const result of indexed(db))if(include(result))yield result;
    function* scan(){
      yield* readHistory(env,workspace,undefined,selected.native);
      yield* desktop.read();
    }
    for(const result of scan()){
      // --index still needs every local observation, even if an imported
      // copy already supplied the one permitted archive entry for this ID.
      const emit=include(result);
      accept?.(result);
      if(emit)yield result;
    }
  }
  function* bounded(accept?:(row:SourceResult)=>void,db?:DatabaseSync){
    let size=0;
    for(const bytes of historyFrames(local(accept,db),device)){
      size+=bytes.length;
      if(size>maxBytes)throw new Error('History exceeds the archive limit.');
      yield bytes;
    }
    if(!all)for(const id of selected.indexed){
      if(isProfileClient(id) && (fresh || selected.ifInstalled.includes(id)))continue;
      if(id==='doubao'?[...accounts.keys()].some(key=>key.startsWith('doubao-')):accounts.has(id))continue;
      throw new Error('No indexed '+id+' sessions to export.');
    }
    if(!sessions)throw new Error('No readable local conversations to export.');
  }
  let created=false;
  async function write(accept?:(row:SourceResult)=>void,db?:DatabaseSync){
    const fd=openSync(file,'wx',0o600);
    created=true;
    await pipeline(bounded(accept,db),createGzip({level:6}),createWriteStream(file,{fd}));
  }
  try{
    const refresh=index && (selected.native.length>0 || selected.indexed.some(isProfileClient));
    if(!refresh && (selected.web.length || selected.indexed.length))recoverInterruptedHistory(home);
    if(!refresh)await write();
    const filter=selected.native.length===historyReaders.length?undefined:selected.native;
    // The requested office selection decides whether the index counts as fully refreshed.
    const history=refresh?await collectHistory([],home,{
      name:'local',write,profiles:desktop.profiles,absent:desktop.absent,
    },workspace,filter,undefined,{clients:profileClients,profile:profileId,...(selected.ifInstalled.length?{ifInstalled:selected.ifInstalled}:{})}):undefined;
    const officeAccounts=Object.fromEntries([...accounts].map(([key,ids])=>[key,ids.size]));
    return {action:'export' as const,file,officeAccounts,sessions,partial,skipped,messages,bytes:lstatSync(file).size,encrypted:false,history,web,clients};
  }catch(error){
    if(created)unlinkSync(file);
    throw error;
  }
}

// An incremental collection may not send any batches at all. Upgrade
// existing previews even in that case, leaving offline queries read-only.
export async function upgradeBrowserHistory(home=capsuleHome()){
  if(!lstatSync(join(home,'history',indexName),{throwIfNoEntry:false}))return;
  await withHistory(home,async(_root,_folder,_started,index)=>{
    if(!missingWebIndexes(index.db))return;
    webDateIndex(index.db,clients=>webSnapshot(home,clients,index.db)).reconcile();
    index.finish();
  });
}

export async function importSessions(home:string,keepBoth:boolean,read:(add:(source:string,result:SourceResult)=>void)=>Promise<void|number>){
  return withHistory(home,async(directory,folder,_started,index)=>{
    const created:string[]=[],conflictIds:string[]=[];
    let imported=0,duplicates=0,conflicts=0,skipped=0,partial=0,messages=0;
    const sources=new Set<string>();
    // Pi emits a main path before its siblings. A conflicting main can be
    // skipped or kept under a new ID. Its children must follow that decision.
    const piVersions=new Map<string,{id?:string}|null>();
    let hasWeb=false;
    let dates:ReturnType<typeof webDateIndex>|undefined;
    try{
      const ignored=await read((source,result)=>{
        sources.add(source);
        if(isWebHistoryClient(result.harness))hasWeb=true;
        if('reason' in result){skipped++;return;}
        const piMain=result.harness==='pi' && !result.messages[0]?.sidechain;
        if(result.harness==='pi' && result.linkedParent){
          const owner=piVersions.get(digest(source,result.profile,result.linkedParent));
          if(owner===null){skipped++;return;}
          // An equal main from another source has no local parent in this
          // archive. Keep unique side text searchable without crossing sources.
          if(owner)result={...result,linkedParent:owner.id,id:owner.id?digest(result.id,owner.id):result.id};
        }
        const piBranch=result.harness==='pi' && result.linkedParent;
        let file=prepareSession(folder,source,result);
        const web=isWebClient(result.harness);
        if(web)dates??=webDateIndex(index.db,clients=>webSnapshot(home,clients,index.db));
        // When both formats spell the timestamp identically, their paths
        // collide. Keep both originals so later activity can revise a match.
        if(source==='import:gemini' && dates){
          const {id,harness,profile,path,gaps}=file.entry;
          const versionPath=(sha:string)=>sessionPath(source,harness,profile,digest(id,sha));
          if(dates.complementsTakeout(digest(path),gaps.includes('single-turn'),versionPath)){
            result={...result,id:digest(id,'takeout-complement')};
            file=prepareSession(folder,source,result);
          }
        }
        const existing=index.existing(file.entry);
        // The same alternate may belong to two kept versions. Deduplicate
        // within its owner, not against a different version's identical text.
        if(piBranch?existing===file.entry.sha256:index.refreshDuplicate(file.entry,result.messages)){
          if(piMain && existing!==file.entry.sha256){
            const other=prepareSession(folder,source,{...result,id:digest(result.id,file.entry.sha256)});
            const owner=index.existing(other.entry)===file.entry.sha256?{id:other.entry.id}:{};
            piVersions.set(digest(source,result.profile,result.id),owner);
          }
          duplicates++;return;
        }
        if(existing || lstatSync(file.path,{throwIfNoEntry:false})){
          conflicts++;
          if(conflictIds.length<20)conflictIds.push(digest(file.entry.path).slice(0,16));
          const version=digest(result.id,file.entry.sha256);
          if(piMain)piVersions.set(digest(source,result.profile,result.id),keepBoth?{id:version}:null);
          if(!keepBoth)return;
          file=prepareSession(folder,source,{...result,id:version});
          if(piBranch && index.existing(file.entry)===file.entry.sha256){duplicates++;return;}
          if(index.existing(file.entry))throw new Error('History version conflict');
        }
        space(folder,Buffer.byteLength(file.body));
        const fd=openSync(file.path,'wx',0o600);
        created.push(file.path);
        try{writeFileSync(fd,file.body);}finally{closeSync(fd);}
        index.add(file.entry,result.messages);
        if(web)dates!.add(digest(file.entry.path),result.harness,result.gaps,result.messages);
        imported++;messages+=file.entry.count;
        if(result.gaps.length)partial++;
      });
      // Publishing the index is the last step. A failed checksum or a
      // truncated stream rolls back every addition and leaves scans intact.
      skipped+=ignored??0;
      dates?.reconcile();
      const web=hasWeb?index.web():undefined;
      index.finish();
      return {action:'import' as const,directory,sources:[...sources],web,imported,partial,messages,duplicates,
        conflicts,conflictIds,keptBoth:keepBoth?conflicts:0,skipped};
    }catch(error){
      for(const path of created)unlinkSync(path);
      throw error;
    }
  });
}

export function importBrowserChats(bytes:Buffer|undefined,keepBoth=false,home=capsuleHome(),expected?:WebClient|readonly WebClient[],
  window?:{from:number;to:number;first:string;last:string}){
  return importSessions(home,keepBoth,async add=>{
    const allowed=typeof expected==='string'?[expected]:expected;
    for(const session of browserChats(bytes)){
      if(allowed && !allowed.some(id=>session.harness===id))throw new Error('Choose a preview for the selected service only.');
      if(window && session.messages.some(({time})=>typeof time!=='string' || (time.length===10 ?
        time<window.first || time>window.last : Date.parse(time)<window.from || Date.parse(time)>window.to)))
        throw new Error('Web message outside the selected date range.');
      add('import:browser',session);
    }
  });
}

export async function importHistory(file:string,keepBoth=false,home=capsuleHome(),expected?:WebHistoryClient){
  const state=lstatSync(file);
  if(/\.capchat$/i.test(file) && state.isFile() && (!expected || isWebClient(expected)))
    return importBrowserChats(readObservation(file,previewLimit),keepBoth,home,expected);
  if(expected && !acceptsWebFile(expected))throw new Error('Choose a .capchat preview for this client.');
  if(/\.zip$/i.test(file) && state.isFile()){
    const {readWebZip}=await import('./web-zip.ts');
    return importSessions(home,keepBoth,add=>readWebZip(file,add,expected));
  }
  if(/\.html$/i.test(file) && state.isFile() && (!expected || expected==='gemini')){
    const {readTakeout}=await import('./takeout.ts');
    return importSessions(home,keepBoth,async add=>readTakeout(file,session=>add('import:gemini',session)));
  }
  if(state.isDirectory() || /\.json$/i.test(file))
    return importSessions(home,keepBoth,add=>readWebFiles(file,add,expected));
  if(expected==='deepseek')throw new Error('Choose the DeepSeek web ZIP, conversations.json or chat_sessions folder.');
  if(expected)throw new Error('Choose the web export ZIP, extracted chat file or .capchat preview.');
  if(!state.isFile() || state.size>maxBytes)throw new Error('Expected a regular history archive up to 8 GiB.');
  return importSessions(home,keepBoth,async add=>{
    const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    await pipeline(createReadStream(file,{fd}),createGunzip(),async stream=>{
      let source='',size=0;
      async function* bounded(){
        for await(const chunk of stream){
          size+=chunk.length;
          if(size>maxBytes)throw new Error('History exceeds the archive limit.');
          yield chunk;
        }
      }
      const reader=receiveHistory(bounded(),device=>{source='import:'+device.slice(0,16);});
      while(true){
        let next;
        try{next=await reader.next();}
        catch{throw new Error('Invalid or incomplete history archive. No conversations imported.');}
        if(next.done)break;
        add(source,next.value);
      }
    });
  });
}

export async function transferHistory(args:string[],values:Record<string,unknown>,cwd:string){
  const [action,file]=args;
  const allowed=(...keys:string[])=>Object.keys(values).every(k=>k==='json'||keys.includes(k));
  if(action==='export' && args.length===1 && allowed('index','output','harness','profile')){
    const output=values.output===undefined?undefined:String(values.output);
    return exportHistory(output,cwd,undefined,undefined,values.index===true,String(values.harness??'all'),values.profile);
  }
  const keepBoth=values['on-conflict']==='keep-both';
  if(values['on-conflict']===undefined || keepBoth){
    if(action==='import' && args.length===2 && file && allowed('harness','on-conflict')){
      const client=values.harness;
      if(acceptsTranscriptFile(client)){
        return importSessions(capsuleHome(),keepBoth,async add=>{
          for(const row of officeFile(client,resolve(cwd,file)))add('import:'+row.harness,row);
        });
      }
      if(client!==undefined && !isWebHistoryClient(client))throw new Error('Choose a supported file import client.');
      return importHistory(resolve(cwd,file),keepBoth,undefined,client);
    }
    if(action==='agentsview' && args.length===3 && (file==='chatgpt'||file==='gemini') && args[2] && allowed('on-conflict')){
      const path=resolve(cwd,args[2]);
      return importSessions(capsuleHome(),keepBoth,async add=>
        readAgentsView(path,file,session=>add('import:agentsview',session)));
    }
  }
  throw new Error('Usage: cap recall export [--index] [--harness all|client,...] [-o chats.hcapsule] or cap recall import <file> [--on-conflict keep-both] or cap recall agentsview <chatgpt|gemini> <sessions.db>');
}

export function transferText(receipt:Awaited<ReturnType<typeof transferHistory>>,command='cap'){
  const chat=command==='/cap';
  if(receipt.action==='export'){
    const local=receipt.history?.sources[0];
    const kind=!receipt.clients?'local':receipt.clients.every(id=>isOfficeSelector(id) && !isQoderProfile(id))?'indexed office':'selected';
    return [
      receipt.history && local?'Packed on '+displayText(receipt.history.machine)+' · '+sourceCoverage(local):
        'Exported '+receipt.sessions+' '+kind+' sessions · '+receipt.messages+' messages · '+
        receipt.partial+' partial · '+receipt.skipped+' skipped',
      !local && Object.entries(receipt.officeAccounts).map(([id,n])=>isProfileClient(id)?
        officeName(id,false)+' ('+n+(n===1?' account':' accounts')+')':'').filter(Boolean).join(', '),
      displayText(receipt.file)+' · '+byteSize(receipt.bytes)+' · Private, compressed and unencrypted.',
      ...(local && canBrowse(local)?[chat?'You can ask about earlier chats here. No import needed here.':'Ask about earlier chats now or browse with '+command+' history. No import needed here.']:[]),
      'To transfer, copy the file securely to the other device without unpacking it.',
      chat?'Tell the agent on that device where the file is and ask it to import the chats.':'On that device, run '+command+' recall import "<path to .hcapsule>".',
      ...(Object.keys(receipt.web).length?['Included in this archive:',...webLines(receipt.web)]:[]),
      !chat && !receipt.clients && webImportHint(command,receipt.web),
    ].filter(Boolean).join('\n');
  }
  return 'Imported '+receipt.imported+' sessions · '+receipt.messages+' messages · '+receipt.partial+' partial · '+
    receipt.skipped+' skipped · '+receipt.duplicates+' duplicates · '+receipt.conflicts+' conflicts · '+
    receipt.keptBoth+' kept both\n'+displayText(receipt.directory)+
    (receipt.web?'\n'+webLines(receipt.web).join('\n'):'')+
    (receipt.conflicts && !receipt.keptBoth?chat?'\nOriginals kept. Ask to keep both versions if needed.':'\nOriginals kept. To save both versions, repeat with --on-conflict keep-both.':'');
}
