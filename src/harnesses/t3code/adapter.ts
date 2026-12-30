import {nativeAdmission} from '../../json-admission.ts';
import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,openSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,extname,join} from 'node:path';
import {desktopMessages} from '../../desktop-text.ts';
import {singleLine} from '../../display-text.ts';
import {MAX_SESSION_RECORD_BYTES,SessionChangedError,stamp,writeJsonRows} from '../../session-io.ts';
import type {CaptureSpool} from '../../sessions/spool.ts';
import type {RecordValue} from '../../types.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';
import {harnessDialects} from '../tool-catalog.ts';
import type {HarnessAdapter,IndexedSession,SessionRecord} from '../types.ts';
import {t3Provider} from './target.ts';
import {checkBridge,nativeLookup} from './bridge.ts';
import {t3Format,threadId} from './format.ts';
import {databasePath,listT3,readThread,type Attachment,type Thread} from './database.ts';

const imageSuffix=new Map([['image/png','.png'],['image/jpeg','.jpg'],['image/jpg','.jpg'],['image/webp','.webp'],
  ['image/gif','.gif'],['image/avif','.avif'],['image/bmp','.bmp'],['image/heic','.heic'],['image/heif','.heif'],
  ['image/svg+xml','.svg'],['image/tiff','.tiff']]);
const imageExtensions=new Set([...imageSuffix.values(),'.jpeg','.ico']);
function filename(file:Attachment){
  const ext=extname(file.name).toLowerCase();
  const suffix=file.type==='image'?imageSuffix.get(file.mimeType.toLowerCase())??(imageExtensions.has(ext)?ext:'.bin'):
    /^\.[a-z0-9]{1,10}$/.test(ext)&&ext!=='.part'?ext:'.bin';
  return file.id+suffix;
}

// Never use a display name or a provider-supplied path to open an attachment.
function attachment(path:string,file:Attachment){
  const root=join(dirname(path),'attachments'),source=join(root,filename(file));
  if(!lstatSync(root,{throwIfNoEntry:false})?.isDirectory())return;
  const stat=lstatSync(source,{throwIfNoEntry:false});
  if(!stat?.isFile()||stat.nlink!==1||stat.size!==file.sizeBytes||stat.size>50*1024*1024)return;
  return {source,stat};
}

export function snapshot(path:string,id:string){
  const thread=readThread(path,id);
  const hash=createHash('sha256').update(thread.revision);
  for(const m of thread.messages)for(const file of m.attachments){
    const found=attachment(path,file);
    hash.update(found?JSON.stringify(stamp(found.source)):'missing');
  }
  return {...thread,revision:hash.digest('hex')};
}
export function selectedThread(path:string,record?:SessionRecord){
  if(record?.harness!=='t3code')throw new Error('Select a T3 Code thread with cap sessions t3code and cap save <id>');
  const thread=snapshot(path,record.id);
  if(thread.revision!==record.revision)throw new SessionChangedError();
  if(record.bridge)checkBridge(path,thread,record.bridge);
  return thread;
}

function stageMedia(path:string,thread:Thread,spool:CaptureSpool){
  const files=new Map<string,string>();
  const written=new Set<string>();
  let missing=0,total=0;
  for(const message of thread.messages)for(const file of message.attachments){
    const name=filename(file);
    if(files.has(name))continue;
    const found=attachment(path,file);
    if(!found||total+file.sizeBytes>128*1024*1024){missing++;continue;}
    total+=file.sizeBytes;
    const fd=openSync(found.source,constants.O_RDONLY|constants.O_NOFOLLOW);
    try{
      const info=fstatSync(fd);
      if(info.dev!==found.stat.dev||info.ino!==found.stat.ino||info.size!==file.sizeBytes)throw new SessionChangedError();
      const bytes=readFileSync(fd);
      if(bytes.length!==file.sizeBytes)throw new SessionChangedError();
      const digest=createHash('sha256').update(bytes).digest('hex');
      const relative='attachments/'+digest+extname(name);
      const root=spool.artifactsPath??=join(spool.directory,'artifacts');
      mkdirSync(join(root,'attachments'),{recursive:true,mode:0o700});
      if(!written.has(relative))writeFileSync(join(root,relative),bytes,{mode:0o600,flag:'wx'});
      written.add(relative);
      files.set(name,relative);
    }finally{closeSync(fd);}
  }
  if(missing)spool.notes.push('T3 Code omitted '+missing+' missing, unsafe or oversized attachment(s).');
  return files;
}

function capture(path:string,directory:string,thread:Thread){
  const spool:CaptureSpool={
    version:1,harness:'t3code',harnessVersion:t3Format,directory,sourceStamp:stamp(path),
    nativePath:join(directory,'native.jsonl'),messagesPath:join(directory,'messages.jsonl'),
    headerPath:join(directory,'header.json'),modelPath:join(directory,'model.json'),
    notes:['T3 Code text history. Activity summaries are archival only.'],
    memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'bounded-linear',
      metadata:'surface positions, validator coordinates and v1 object identifiers'},
  };
  if(thread.imported)spool.notes.push('T3 Code imported history. Only messages retained in this thread are included.');
  if(thread.historyOnly)spool.notes.push('T3 Code task folder: conversation only, workspace and skills omitted.');
  const media=stageMedia(path,thread,spool);
  const messages=thread.messages.map(m=>{
    const attachments=m.attachments.map(file=>({name:file.name,type:file.type,
      artifact:media.get(filename(file))??null}));
    const labels=attachments.map(file=>'[Attachment: '+file.name+(file.artifact?'':' · unavailable')+']');
    return {type:'message',role:m.role,text:[m.text,...labels].filter(Boolean).join('\n'),attachments};
  });
  writeJsonRows(spool.nativePath,[{type:'thread',version:1,id:thread.id},...messages,
    ...thread.activities.map(({type,...item})=>({type:'activity',kind:type,...item}))]);
  writeJsonRows(spool.messagesPath,messages.map(m=>({role:m.role,content:[{type:'text',text:m.text}]})));
  writeJsonRows(spool.headerPath,[{capsuleT3:{id:thread.id,cwd:thread.cwd}}]);
  writeJsonRows(spool.modelPath,[{}]);
  return spool;
}

interface Candidate extends IndexedSession {cwd:string;lookup?:ReturnType<typeof nativeLookup>}
export const t3codeAdapter:HarnessAdapter<'t3code'>={
  id:'t3code',dialect:harnessDialects.t3code,visibleMessages:desktopMessages,
  ...nativeAdmission('t3code'),
  captureFiles:'sidecars',caller:null,receiver:{via:t3Provider},
  *files(home,_includeSkipped,context){
    const session=databasePath(home);
    let rows;
    try{rows=listT3(session);}
    catch(error){
      // A future T3 schema must not disable discovery for other clients.
      if(context?.explicit===false)return;
      throw error;
    }
    const lookup=context&&nativeLookup(context.env,context.userHome);
    for(const {id,modified,cwd} of rows){
      yield {session,modified,cwd,lookup,record:{harness:'t3code',id,revision:''}} satisfies Candidate;
    }
  },
  async discover(session,workspace,roots,includeSkipped,indexed){
    if(!indexed)return;
    const cwd=canonicalDirectory((indexed as Candidate).cwd);
    if(!cwd||workspace!==undefined&&!roots.has(cwd))return;
    const {record}=indexed;
    let thread;
    try{thread=snapshot(session,record.id);}
    catch(error){
      if(!includeSkipped||!(error instanceof Error)||!error.message.startsWith('T3 Code: '))return;
      if(/active |unfinished|pending |streaming|no complete/.test(error.message))return;
      return {harness:'t3code',id:record.id,workspace:cwd,nativeCwd:cwd,session,completedAtMs:0,
        title:'T3 Code thread',skipped:error.message};
    }
    if(canonicalDirectory(thread.cwd)!==cwd)return;
    // The lightweight index supplies only identity and sort order. Seal the
    // actual thread generation before the discovery layer freezes its proof.
    record.revision=thread.revision;
    if(thread.historyOnly)record.historyOnly=true;
    const bridge=await (indexed as Candidate).lookup?.(session,thread);
    if(bridge)record.bridge=bridge;
    const users=thread.messages.filter(m=>m.role==='user');
    return {harness:'t3code',workspace:cwd,nativeCwd:thread.cwd,session,id:record.id,version:t3Format,
      ...(bridge?{nativeProvider:bridge.harness,nativeId:bridge.id}:{}),
      association:workspace&&workspace!==cwd?'worktree':'cwd',updatedAtMs:thread.modified,completedAtMs:thread.modified,
      title:(bridge?'[T3 → '+bridge.harness+'] ':thread.historyOnly?'[Task folder · history only] ':'')+singleLine(thread.title),
      firstMessage:singleLine(users[0].text),lastMessage:singleLine(users.at(-1)!.text)};
  },
  assertRecord(path,record){
    try{selectedThread(path,record);}catch{throw new SessionChangedError();}
  },
  parse({session,directory,record,leafId}){
    if(leafId)throw new Error('T3 Code does not support --leaf');
    return capture(session,directory,selectedThread(session,record));
  },
  nativeHeader(header,workspace){
    const native=header.capsuleT3 as RecordValue;
    if(typeof native?.cwd!=='string'||realpathSync(native.cwd)!==realpathSync(workspace))
      throw new Error('T3 Code workspace mismatch');
    return {capsuleT3:native};
  },
  sourceId:threadId,
};
