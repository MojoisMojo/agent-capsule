import {randomBytes} from 'node:crypto';
import {closeSync,constants,createReadStream,createWriteStream,lstatSync,mkdirSync,openSync,statfsSync,unlinkSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {createGunzip,createGzip} from 'node:zlib';
import {capsuleHome} from '../capsule-paths.ts';
import {byteSize} from '../cli-progress.ts';
import {displayText} from '../cli-ui.ts';
import {readObservation} from '../observation-file.ts';
import {canBrowse,collectHistory,exportDirectory,prepareSession,sourceCoverage,webImportHint,withHistory} from './collect.ts';
import {historyFrames} from './frames.ts';
import {digest} from './messages.ts';
import {readHistory,type SourceResult} from './read.ts';
import {receiveHistory} from './ssh.ts';
import {readAgentsView} from './agentsview.ts';
import {browserChats,previewLimit} from './browser.ts';
import {readWebFiles} from './web.ts';
import {archiveClients,officeArchive} from './office/archive.ts';
import {isOfficeSelector,type OfficeSelector} from './options.ts';
import {officeFile} from './office/file.ts';
import {numberedFlags} from './hosts.ts';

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

export async function exportHistory(path:string,workspace:string,home=capsuleHome(),env=process.env,index=false,office?:{clients:OfficeSelector[];profile?:string}){
  if(index && office)throw new Error('Office export uses the existing index. Omit --index.');
  const file=resolve(workspace,path);
  if(!file.toLowerCase().endsWith(suffix))throw new Error('Use a file ending in '+suffix);
  space(dirname(file));
  const device=deviceId(home);
  let sessions=0,partial=0,skipped=0,messages=0;
  function* local(accept?:(row:SourceResult)=>void){
    const rows=office?officeArchive(home,office.clients,office.profile):readHistory(env,workspace);
    for(const result of rows){
      if('reason' in result)skipped++;
      else {
        sessions++;messages+=result.messages.length;
        if(result.gaps.length)partial++;
      }
      accept?.(result);
      yield result;
    }
  }
  function* bounded(accept?:(row:SourceResult)=>void){
    let size=0;
    for(const bytes of historyFrames(local(accept),device)){
      size+=bytes.length;
      if(size>maxBytes)throw new Error('History exceeds the archive limit.');
      yield bytes;
    }
    if(!sessions)throw new Error('No readable local conversations to export.');
  }
  let created=false;
  async function write(accept?:(row:SourceResult)=>void){
    const fd=openSync(file,'wx',0o600);
    created=true;
    await pipeline(bounded(accept),createGzip({level:6}),createWriteStream(file,{fd}));
  }
  try{
    if(!index)await write();
    const history=index?await collectHistory([],home,{name:'local',write},workspace):undefined;
    return {action:'export' as const,file,sessions,partial,skipped,messages,bytes:lstatSync(file).size,encrypted:false,history,...(office?{clients:office.clients}:{})};
  }catch(error){
    if(created)unlinkSync(file);
    throw error;
  }
}

export async function importSessions(home:string,keepBoth:boolean,read:(add:(source:string,result:SourceResult)=>void)=>Promise<void|number>){
  return withHistory(home,async(directory,folder,_started,index)=>{
    const created:string[]=[],conflictIds:string[]=[];
    let imported=0,duplicates=0,conflicts=0,skipped=0,partial=0,messages=0;
    const sources=new Set<string>();
    try{
      const ignored=await read((source,result)=>{
        sources.add(source);
        if('reason' in result){skipped++;return;}
        let file=prepareSession(folder,source,result);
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
        imported++;messages+=file.entry.count;
        if(result.gaps.length)partial++;
      });
      // Publishing the index is the last step. A failed checksum or a
      // truncated stream rolls back every addition and leaves scans intact.
      skipped+=ignored??0;
      index.finish();
      return {action:'import' as const,directory,sources:[...sources],imported,partial,messages,duplicates,
        conflicts,conflictIds,keptBoth:keepBoth?conflicts:0,skipped};
    }catch(error){
      for(const path of created)unlinkSync(path);
      throw error;
    }
  });
}

export function importBrowserChats(bytes:Buffer|undefined,keepBoth=false,home=capsuleHome()){
  return importSessions(home,keepBoth,async add=>{
    for(const session of browserChats(bytes))add('import:browser',session);
  });
}

export async function importHistory(file:string,keepBoth=false,home=capsuleHome()){
  const state=lstatSync(file);
  if(/\.html$/i.test(file) && state.isFile()){
    const {readTakeout}=await import('./takeout.ts');
    return importSessions(home,keepBoth,async add=>readTakeout(file,session=>add('import:gemini',session)));
  }
  if(/\.capchat$/i.test(file) && state.isFile())
    return importBrowserChats(readObservation(file,previewLimit),keepBoth,home);
  if(state.isDirectory() || /\.json$/i.test(file))
    return importSessions(home,keepBoth,async add=>readWebFiles(file,add));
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
  if(values.harness!==undefined || values.profile!==undefined){
    const client=values.harness;
    if(action==='export' && args.length===1 && typeof client==='string' &&
        Object.keys(values).every(k=>['harness','profile','output','json'].includes(k))){
      const clients=archiveClients(client);
      const name='office-'+new Date().toISOString().replace(/[:.]/g,'-')+suffix;
      return exportHistory(String(values.output??name),cwd,undefined,undefined,false,{clients,profile:values.profile as string|undefined});
    }
    if(action==='import' && args.length===2 && file && isOfficeSelector(client) &&
        Object.keys(values).every(k=>['harness','on-conflict','json'].includes(k)) &&
        (values['on-conflict']===undefined || values['on-conflict']==='keep-both')){
      return importSessions(capsuleHome(),values['on-conflict']==='keep-both',async add=>{
        for(const row of officeFile(client,resolve(cwd,file)))add('import:'+row.harness,row);
      });
    }
    throw new Error('Use cap recall import <file> --harness <office-client> or cap recall --local --harness workbuddy,qwenwork,dumate.');
  }
  if(!values.local && values.host===undefined && !values['list-hosts'] && !values['all-hosts'] && !numberedFlags.some(key=>values[key]!==undefined)){
    if(action==='export' && args.length===1 && values['on-conflict']===undefined){
      const index=values.index===true;
      const name='chats-'+new Date().toISOString().replace(/[:.]/g,'-')+suffix;
      let output=values.output;
      if(index && output===undefined){
        output=join(exportDirectory(capsuleHome()),name);
      }
      return exportHistory(String(output??name),cwd,undefined,undefined,index);
    }
    const keepBoth=values['on-conflict']==='keep-both';
    if(!values.index && values.output===undefined && (values['on-conflict']===undefined || keepBoth)){
      if(action==='import' && args.length===2 && file)return importHistory(resolve(cwd,file),keepBoth);
      const client=args[1];
      if(action==='agentsview' && args.length===3 && (client==='chatgpt'||client==='gemini') && args[2]){
        const path=resolve(cwd,args[2]);
        return importSessions(capsuleHome(),keepBoth,async add=>
          readAgentsView(path,client,session=>add('import:agentsview',session)));
      }
    }
  }
  throw new Error('Usage: cap recall export [--index] [-o chats.hcapsule] or cap recall import <file> [--on-conflict keep-both] or cap recall agentsview <chatgpt|gemini> <sessions.db>');
}

export function transferText(receipt:Awaited<ReturnType<typeof transferHistory>>,command='cap'){
  if(receipt.action==='export'){
    const local=receipt.history?.sources[0];
    return [
      receipt.history && local?'Packed on '+displayText(receipt.history.machine)+' · '+sourceCoverage(local):
        'Exported '+receipt.sessions+('clients' in receipt && receipt.clients?' indexed office':' local')+' sessions · '+receipt.messages+' messages · '+
        receipt.partial+' partial · '+receipt.skipped+' skipped',
      displayText(receipt.file)+' · '+byteSize(receipt.bytes)+' · Private, compressed and unencrypted.',
      ...(local && canBrowse(local)?['Ask about earlier chats now or browse with '+command+' history. No import needed here.']:[]),
      'To transfer, copy the file securely to the other device without unpacking it.',
      'On that device, run '+command+' recall import "<path to .hcapsule>".',
      webImportHint(command),
    ].join('\n');
  }
  return 'Imported '+receipt.imported+' sessions · '+receipt.messages+' messages · '+receipt.partial+' partial · '+
    receipt.skipped+' skipped · '+receipt.duplicates+' duplicates · '+receipt.conflicts+' conflicts · '+
    receipt.keptBoth+' kept both\n'+displayText(receipt.directory)+
    (receipt.conflicts && !receipt.keptBoth?'\nOriginals kept. To save both versions, repeat with --on-conflict keep-both.':'');
}
