import {randomBytes} from 'node:crypto';
import {closeSync,constants,createReadStream,createWriteStream,lstatSync,mkdirSync,openSync,statfsSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {createGunzip,createGzip} from 'node:zlib';
import {capsuleHome} from '../capsule-paths.ts';
import {byteSize} from '../cli-progress.ts';
import {displayText} from '../cli-ui.ts';
import {readObservation} from '../observation-file.ts';
import {canBrowse,collectHistory,exportDirectory,prepareSession,recoverInterruptedHistory,sourceCoverage,withHistory} from './collect.ts';
import {harnessScope,selectedProfile} from './harness-scope.ts';
import {webSnapshot} from './web-archive.ts';
import {needsPreviewIndex,webDateIndex} from './web-dates.ts';
import {indexName} from './index.ts';
import type {DatabaseSync} from '../sqlite.ts';
import {webImportHint,webLines,type WebCoverage} from './web-coverage.ts';
import {historyFrames} from './frames.ts';
import {digest} from './messages.ts';
import {readHistory,type SourceResult} from './read.ts';
import {receiveHistory} from './ssh.ts';
import {readAgentsView} from './agentsview.ts';
import {browserChats,previewLimit} from './browser.ts';
import {readWebFiles,type WebClient} from './web.ts';
import {officeArchive} from './office/archive.ts';
import {acceptsWebFile,historyReaders,isOfficeSelector,isWebClient} from './clients.ts';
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

export async function exportHistory(path:string|undefined,workspace:string,home=capsuleHome(),env=process.env,index=false,scope='all',profile?:unknown){
  const selected=harnessScope(scope);
  const profileId=selectedProfile(selected,profile);
  if(index && selected.indexed.length)throw new Error('Office export uses the existing index. Omit --index.');
  const clients=selected.indexed.length?[...selected.native,...selected.web,...selected.indexed]:undefined;
  if(path===undefined){
    const prefix=clients?.every(isOfficeSelector)?'office-':'chats-';
    const name=prefix+new Date().toISOString().replace(/[:.]/g,'-')+suffix;
    path=index?join(exportDirectory(home),name):name;
  }
  const file=resolve(workspace,path);
  if(!file.toLowerCase().endsWith(suffix))throw new Error('Use a file ending in '+suffix);
  space(dirname(file));
  const device=deviceId(home);
  const web:WebCoverage={};
  let sessions=0,partial=0,skipped=0,messages=0;
  function* indexed(db?:DatabaseSync){
    yield* webSnapshot(home,selected.web,db,web);
    if(selected.indexed.length)yield* officeArchive(home,selected.indexed,profileId);
  }
  function* local(accept?:(row:SourceResult)=>void,db?:DatabaseSync){
    // Indexed rows retain their original identity. Only freshly scanned
    // native sessions go through the local writer.
    for(const result of indexed(db)){
      sessions++;messages+=result.messages.length;
      if(result.gaps.length)partial++;
      yield result;
    }
    if(!selected.native.length)return;
    for(const result of readHistory(env,workspace,undefined,selected.native)){
      if('reason' in result)skipped++;
      else {
        sessions++;messages+=result.messages.length;
        if(result.gaps.length)partial++;
      }
      accept?.(result);
      yield result;
    }
  }
  function* bounded(accept?:(row:SourceResult)=>void,db?:DatabaseSync){
    let size=0;
    for(const bytes of historyFrames(local(accept,db),device)){
      size+=bytes.length;
      if(size>maxBytes)throw new Error('History exceeds the archive limit.');
      yield bytes;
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
    const refresh=index && selected.native.length>0;
    if(!refresh && (selected.web.length || selected.indexed.length))recoverInterruptedHistory(home);
    if(!refresh)await write();
    const filter=selected.native.length===historyReaders.length?undefined:selected.native;
    const history=refresh?await collectHistory([],home,{name:'local',write},workspace,filter):undefined;
    return {action:'export' as const,file,sessions,partial,skipped,messages,bytes:lstatSync(file).size,encrypted:false,history,web,clients};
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
    if(!needsPreviewIndex(index.db))return;
    webDateIndex(index.db,()=>webSnapshot(home,['chatgpt','gemini'],index.db)).reconcile();
    index.finish();
  });
}

export async function importSessions(home:string,keepBoth:boolean,read:(add:(source:string,result:SourceResult)=>void)=>Promise<void|number>){
  return withHistory(home,async(directory,folder,_started,index)=>{
    const created:string[]=[],conflictIds:string[]=[];
    let imported=0,duplicates=0,conflicts=0,skipped=0,partial=0,messages=0;
    const sources=new Set<string>();
    let hasWeb=false;
    let dates:ReturnType<typeof webDateIndex>|undefined;
    try{
      const ignored=await read((source,result)=>{
        sources.add(source);
        if(result.harness==='chatgpt'||result.harness==='gemini')hasWeb=true;
        if('reason' in result){skipped++;return;}
        let file=prepareSession(folder,source,result);
        const web=result.harness==='chatgpt'||result.harness==='gemini';
        if(web)dates??=webDateIndex(index.db,()=>webSnapshot(home,['chatgpt','gemini'],index.db));
        if(index.has(file.entry)){duplicates++;return;}
        if(index.existing(file.entry) || lstatSync(file.path,{throwIfNoEntry:false})){
          conflicts++;
          if(conflictIds.length<20)conflictIds.push(digest(file.entry.path).slice(0,16));
          if(!keepBoth)return;
          file=prepareSession(folder,source,{...result,id:digest(result.id,file.entry.sha256)});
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

export function importBrowserChats(bytes:Buffer|undefined,keepBoth=false,home=capsuleHome(),expected?:WebClient,
  window?:{from:number;to:number;first:string;last:string}){
  return importSessions(home,keepBoth,async add=>{
    for(const session of browserChats(bytes)){
      if(expected && session.harness!==expected)throw new Error('Choose a preview for the selected service only.');
      if(window && session.messages.some(({time})=>typeof time!=='string' || (time.length===10 ?
        time<window.first || time>window.last : Date.parse(time)<window.from || Date.parse(time)>window.to)))
        throw new Error('Web message outside the selected date range.');
      add('import:browser',session);
    }
  });
}

export async function importHistory(file:string,keepBoth=false,home=capsuleHome(),expected?:WebClient){
  const state=lstatSync(file);
  if(/\.zip$/i.test(file) && state.isFile()){
    const {readWebZip}=await import('./web-zip.ts');
    return importSessions(home,keepBoth,add=>readWebZip(file,add,expected));
  }
  if(/\.html$/i.test(file) && state.isFile() && expected!=='chatgpt'){
    const {readTakeout}=await import('./takeout.ts');
    return importSessions(home,keepBoth,async add=>readTakeout(file,session=>add('import:gemini',session)));
  }
  if(/\.capchat$/i.test(file) && state.isFile())
    return importBrowserChats(readObservation(file,previewLimit),keepBoth,home,expected);
  if(state.isDirectory() || /\.json$/i.test(file))
    return importSessions(home,keepBoth,add=>readWebFiles(file,add,expected));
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
      if(isOfficeSelector(client)){
        return importSessions(capsuleHome(),keepBoth,async add=>{
          for(const row of officeFile(client,resolve(cwd,file)))add('import:'+row.harness,row);
        });
      }
      if(client!==undefined && !acceptsWebFile(client))throw new Error('Choose a supported file import client.');
      return importHistory(resolve(cwd,file),keepBoth,undefined,client);
    }
    if(action==='agentsview' && args.length===3 && isWebClient(file) && args[2] && allowed('on-conflict')){
      const path=resolve(cwd,args[2]);
      return importSessions(capsuleHome(),keepBoth,async add=>
        readAgentsView(path,file,session=>add('import:agentsview',session)));
    }
  }
  throw new Error('Usage: cap recall export [--index] [--harness all|client,...] [-o chats.hcapsule] or cap recall import <file> [--on-conflict keep-both] or cap recall agentsview <chatgpt|gemini> <sessions.db>');
}

export function transferText(receipt:Awaited<ReturnType<typeof transferHistory>>,command='cap'){
  if(receipt.action==='export'){
    const local=receipt.history?.sources[0];
    const kind=!receipt.clients?'local':receipt.clients.every(isOfficeSelector)?'indexed office':'selected';
    return [
      receipt.history && local?'Packed on '+displayText(receipt.history.machine)+' · '+sourceCoverage(local):
        'Exported '+receipt.sessions+' '+kind+' sessions · '+receipt.messages+' messages · '+
        receipt.partial+' partial · '+receipt.skipped+' skipped',
      displayText(receipt.file)+' · '+byteSize(receipt.bytes)+' · Private, compressed and unencrypted.',
      ...(local && canBrowse(local)?['Ask about earlier chats now or browse with '+command+' history. No import needed here.']:[]),
      'To transfer, copy the file securely to the other device without unpacking it.',
      'On that device, run '+command+' recall import "<path to .hcapsule>".',
      ...(Object.keys(receipt.web).length?['Included in this archive:',...webLines(receipt.web)]:[]),
      !receipt.clients && webImportHint(command,receipt.web),
    ].filter(Boolean).join('\n');
  }
  return 'Imported '+receipt.imported+' sessions · '+receipt.messages+' messages · '+receipt.partial+' partial · '+
    receipt.skipped+' skipped · '+receipt.duplicates+' duplicates · '+receipt.conflicts+' conflicts · '+
    receipt.keptBoth+' kept both\n'+displayText(receipt.directory)+
    (receipt.web?'\n'+webLines(receipt.web).join('\n'):'')+
    (receipt.conflicts && !receipt.keptBoth?'\nOriginals kept. To save both versions, repeat with --on-conflict keep-both.':'');
}
