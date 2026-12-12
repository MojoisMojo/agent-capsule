// Local import receipts locate immutable source archives when a receiver saves
// its native session again. Only session artifacts travel; business files do not.
import {createHash,randomUUID} from 'node:crypto';
import {chmodSync,copyFileSync,existsSync,lstatSync,mkdirSync,readlinkSync,readdirSync,realpathSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {capsuleHome} from './cli-paths.ts';
import {hashFile} from './file-stream.ts';
import {harnessCatalog,isHarness,type Harness} from './harnesses/catalog.ts';
import {readObservation} from './observation-file.ts';
import {assertContainedLink} from './paths.ts';
import {rowsFromFile} from './session-io.ts';
import type {CaptureSpool} from './session-spool.ts';

const historyDirectory='capsule-history';
const maxBytes=512*1024**2,maxEntries=10_000,maxReceiptBytes=4*1024**2;
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const hashPattern=/^[0-9a-f]{64}$/;
const object=(value:unknown):value is Record<string,any>=>!!value&&typeof value==='object'&&!Array.isArray(value);
function fail(message:string):never{throw new Error('CAPSULE_SOURCE_HISTORY: '+message);}
interface Witness {path:string;kind:'file'|'directory'|'link';mode:number;size?:number;sha256?:string;target?:string}
interface Origin {
  version:1;session:string;sessionId:string;harness:Harness;directory:string;image:string;
  sourceHarness?:Harness;archive?:{sha256:string;size:number};artifacts?:Witness[];
}
export interface RestoredHistoryLocation {
  directory:string;session:string;sessionId:string;harness:Harness;workspace:string;image:string;
  artifacts?:string;source?:{harness:Harness;archive:string};
}

function localPath(path:unknown):path is string{return typeof path==='string'&&isAbsolute(path)&&resolve(path)===path;}
function receiptPath(session:string){return join(capsuleHome(),'origins',digest(resolve(session))+'.json');}
function identityReceiptPath(harness:Harness,id:string){return join(capsuleHome(),'origins','by-id',harness,digest(id)+'.json');}
function readJson(path:string):unknown {
  const bytes=readObservation(path,maxReceiptBytes);
  if(!bytes)fail('import receipt is not a bounded regular file');
  try{return JSON.parse(bytes.toString('utf8'));}catch{fail('import receipt is malformed');}
}
function regular(path:string){
  const state=lstatSync(path);
  if(!state.isFile()||state.size>maxBytes)fail('archive is not a bounded regular file');
  return state;
}
function inventory(root:string):Witness[]{
  if(realpathSync(root)!==root||!lstatSync(root).isDirectory())fail('artifact directory changed');
  const result:Witness[]=[];let bytes=0;
  const walk=(directory:string,depth:number)=>{
    if(depth>32)fail('artifact nesting exceeds the history budget');
    for(const name of readdirSync(directory).sort()){
      const path=join(directory,name),state=lstatSync(path),local=relative(root,path);
      if(result.length>=maxEntries)fail('artifact count exceeds the history budget');
      const entry:Witness={path:local,kind:state.isDirectory()?'directory':state.isSymbolicLink()?'link':'file',mode:state.mode&0o777};
      if(state.isDirectory()){result.push(entry);walk(path,depth+1);}
      else if(state.isSymbolicLink()){
        const target=readlinkSync(path);assertContainedLink(root,path,target);result.push({...entry,target});
      }else if(state.isFile()){
        bytes+=state.size;if(bytes>maxBytes)fail('artifact bytes exceed the history budget');
        result.push({...entry,size:state.size,sha256:hashFile(path)});
      }else fail('unsupported artifact file type');
    }
  };
  walk(root,0);return result;
}
function originFromRecovery(value:unknown,session:string):Origin|undefined {
  if(!object(value)||value.session!==session||!localPath(value.directory)||!isHarness(value.harness)||
    typeof value.sessionId!=='string'||!value.sessionId||typeof value.image!=='string'||!hashPattern.test(value.image))return;
  const directory=realpathSync(value.directory);
  const archive=value.source?.archive;
  if(archive!==undefined&&archive!==join(value.directory,'source-native.jsonl'))fail('unexpected source archive location');
  if(value.artifacts!==undefined&&value.artifacts!==join(value.directory,'artifacts'))fail('unexpected session artifact location');
  if(!archive&&!value.artifacts)return;
  const result:Origin={version:1,session,sessionId:value.sessionId,harness:value.harness,directory,image:value.image};
  if(archive){
    if(!isHarness(value.source.harness))fail('invalid source archive client');
    const source=join(directory,'source-native.jsonl'),state=regular(source);
    result.sourceHarness=value.source.harness;
    result.archive={size:state.size,sha256:hashFile(source)};
  }
  if(value.artifacts)result.artifacts=inventory(join(directory,'artifacts'));
  if(!result.archive&&!result.artifacts?.length)return;
  if((result.archive?.size??0)+(result.artifacts??[]).reduce((total,entry)=>total+(entry.size??0),0)>maxBytes)
    fail('source history bytes exceed the history budget');
  return result;
}
function adjacentRecovery(session:string):unknown {
  let cursor=dirname(session);
  for(let depth=0;depth<8;depth++){
    const path=join(cursor,'recovery.json');
    if(existsSync(path)){
      // A user's project can have an unrelated file with this name. Registered
      // receipts remain strict; optional legacy discovery must not block it.
      let value:unknown;try{value=readJson(path);}catch{value=undefined;}
      if(object(value)&&value.session===session)return value;
    }
    const parent=dirname(cursor);if(parent===cursor)break;cursor=parent;
  }
}
function validateOrigin(value:unknown,session:string):Origin {
  if(!object(value)||value.version!==1||value.session!==session||!localPath(value.directory)||
    !isHarness(value.harness)||typeof value.sessionId!=='string'||!value.sessionId||
    typeof value.image!=='string'||!hashPattern.test(value.image)||
    value.archive!==undefined&&(!object(value.archive)||!hashPattern.test(value.archive.sha256)||!Number.isSafeInteger(value.archive.size)||value.archive.size<0||value.archive.size>maxBytes)||
    value.archive!==undefined&&!isHarness(value.sourceHarness)||
    value.artifacts!==undefined&&!Array.isArray(value.artifacts)||!value.archive&&!value.artifacts)fail('invalid import receipt');
  if(value.artifacts){
    if(value.artifacts.length>maxEntries)fail('artifact count exceeds the history budget');
    const names=new Set<string>();
    for(const entry of value.artifacts){
      if(!object(entry)||typeof entry.path!=='string'||!entry.path||isAbsolute(entry.path)||
        entry.path.split(/[\\/]/).some((part:string)=>!part||part==='.'||part==='..')||names.has(entry.path)||
        !['file','directory','link'].includes(entry.kind)||!Number.isSafeInteger(entry.mode)||entry.mode<0||entry.mode>0o777||
        entry.kind==='file'&&(!hashPattern.test(entry.sha256)||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>maxBytes)||
        entry.kind==='link'&&typeof entry.target!=='string')fail('invalid artifact receipt');
      names.add(entry.path);
    }
  }
  return value as Origin;
}
function findOrigin(session:string,harness?:Harness,id?:string):Origin|undefined {
  const locator=receiptPath(session);
  if(existsSync(locator))return validateOrigin(readJson(locator),session);
  if(harness&&id){
    const alias=identityReceiptPath(harness,id);
    if(existsSync(alias)){
      const value=readJson(alias);
      const origin=validateOrigin(value,object(value)?value.session:session);
      if(origin.harness!==harness||origin.sessionId!==id)fail('the import identity receipt does not match');
      return origin;
    }
  }
  const recovery=adjacentRecovery(session);
  if(object(recovery)&&localPath(recovery.directory)){
    const local=join(recovery.directory,'source-history.json');
    if(existsSync(local))return validateOrigin(readJson(local),session);
  }
  return originFromRecovery(recovery,session);
}

/** A receipt can change independently of a native transcript: bypass single-file caches. */
export function hasRestoredHistory(session:string,harness?:Harness):boolean {
  const path=resolve(session);
  if(existsSync(receiptPath(path)))return true;
  // Native registries can move or compress an imported log after registration.
  // Until cache receipts include these alias dependencies, stay conservative.
  if(harness&&existsSync(join(capsuleHome(),'origins','by-id',harness)))return true;
  const value=adjacentRecovery(path);
  return object(value)&&!!(value.source?.archive||value.artifacts);
}

/** Called after a private restore, and again when its native profile path is published. */
export function registerRestoredHistory(location:RestoredHistoryLocation,options:{localOnly?:boolean}={}):void {
  const session=resolve(location.session),origin=originFromRecovery({...location,session},session);
  if(!origin)return;
  const targets=options.localOnly?[join(origin.directory,'source-history.json')]:[receiptPath(session),identityReceiptPath(origin.harness,origin.sessionId)];
  for(const path of targets){
    const directory=dirname(path);mkdirSync(directory,{recursive:true,mode:0o700});
    const temporary=join(directory,randomUUID()+'.tmp');
    try{
      const bytes=JSON.stringify(origin)+'\n';
      if(Buffer.byteLength(bytes)>maxReceiptBytes)fail('import receipt exceeds the history budget');
      writeFileSync(temporary,bytes,{mode:0o600,flag:'wx'});renameSync(temporary,path);
    }finally{rmSync(temporary,{force:true});}
  }
}

function makeDirectory(root:string,directory:string){
  const local=relative(root,directory);
  if(isAbsolute(local)||local.split(/[\\/]/).includes('..'))fail('archive destination escapes its staging directory');
  const base=lstatSync(root,{throwIfNoEntry:false});
  if(base&&!base.isDirectory())fail('archive staging directory was replaced');
  if(!base)mkdirSync(root,{recursive:true,mode:0o700});
  let current=root;
  for(const part of local.split(/[\\/]/).filter(Boolean)){
    current=join(current,part);const state=lstatSync(current,{throwIfNoEntry:false});
    if(state&&!state.isDirectory())fail('archive path contains a non-directory or symlink');
    if(!state)mkdirSync(current,{mode:0o700});
  }
}
function copyRegular(source:string,destination:string,sha256:string,mode:number){
  regular(source);if(hashFile(source)!==sha256)fail('an earlier archive changed; restore it before saving again');
  if(lstatSync(destination,{throwIfNoEntry:false})){
    regular(destination);if(hashFile(destination)!==sha256)fail('conflicting inherited archive');return;
  }
  mkdirSync(dirname(destination),{recursive:true,mode:0o700});copyFileSync(source,destination);
  chmodSync(destination,mode);
  if(hashFile(destination)!==sha256||hashFile(source)!==sha256)fail('an earlier archive changed while being captured');
}
function copyWitness(root:string,destination:string,entry:Witness){
  const source=join(root,entry.path),target=join(destination,entry.path);
  makeDirectory(destination,dirname(target));
  if(entry.kind==='directory'){
    if(existsSync(target)&&!lstatSync(target).isDirectory())fail('conflicting inherited directory');
    makeDirectory(destination,target);
  }else if(entry.kind==='file')copyRegular(source,target,entry.sha256!,entry.mode);
  else{
    assertContainedLink(root,source,entry.target!);
    assertContainedLink(destination,target,entry.target!);
    mkdirSync(dirname(target),{recursive:true,mode:0o700});
    if(lstatSync(target,{throwIfNoEntry:false})){
      if(!lstatSync(target).isSymbolicLink()||readlinkSync(target)!==entry.target)fail('conflicting inherited link');
    }else symlinkSync(entry.target!,target);
  }
}

/** Carry prior native archives alongside the receiver's current effective history. */
export function inheritRestoredHistory(spool:CaptureSpool,originalSession:string):void {
  // Source-only adapters can use a different archive format and never receive
  // a native import receipt. Do not impose the receiver JSONL contract on them.
  if(!harnessCatalog[spool.harness].canReceive)return;
  const rows=rowsFromFile(spool.nativePath);let first;
  try{
    do{first=rows.next().value;}while(first && spool.harness==='claude' && first.sessionId===undefined);
  }finally{rows.return(undefined);}
  const id=spool.harness==='codex'?first?.payload?.id:spool.harness==='claude'?first?.sessionId:first?.id;
  const origin=findOrigin(resolve(originalSession),spool.harness,typeof id==='string'?id:undefined);if(!origin)return;
  if(origin.harness!==spool.harness||origin.sessionId!==id)fail('the import receipt belongs to a different native session');
  if(realpathSync(origin.directory)!==origin.directory)fail('the earlier restore directory changed');
  const sourceArtifacts=join(origin.directory,'artifacts');
  if(origin.artifacts&&JSON.stringify(inventory(sourceArtifacts))!==JSON.stringify(origin.artifacts))
    fail('earlier session artifacts changed; restore them before saving again');
  const artifacts=spool.artifactsPath??join(spool.directory,'artifacts');
  makeDirectory(artifacts,artifacts);
  const history=join(artifacts,historyDirectory);makeDirectory(artifacts,history);
  const earlier=(origin.artifacts??[]).filter(entry=>entry.path===historyDirectory||entry.path.startsWith(historyDirectory+'/'));
  // Existing history is copied at the same relative location, rather than nested
  // again for every hop. CAS file objects remain shared between later images.
  for(const entry of earlier)copyWitness(sourceArtifacts,artifacts,entry);
  const supplemental=(origin.artifacts??[]).filter(entry=>entry.path!==historyDirectory&&!entry.path.startsWith(historyDirectory+'/'));
  if(origin.archive||supplemental.length){
    const directory=join(history,origin.image);makeDirectory(artifacts,directory);
    if(origin.archive)copyRegular(join(origin.directory,'source-native.jsonl'),join(directory,'native.jsonl'),origin.archive.sha256,0o600);
    const auxiliary=join(directory,'artifacts');
    for(const entry of supplemental)copyWitness(sourceArtifacts,auxiliary,entry);
    const manifest={version:1,image:origin.image,sourceHarness:origin.sourceHarness,
      sourceArchive:origin.archive?{path:'native.jsonl',...origin.archive}:undefined,artifactDirectory:'artifacts',artifacts:supplemental};
    const path=join(directory,'manifest.json'),bytes=JSON.stringify(manifest)+'\n';
    if(existsSync(path)){
      if(hashFile(path)!==digest(bytes))fail('conflicting inherited source manifest');
    }else writeFileSync(path,bytes,{mode:0o600,flag:'wx'});
  }
  if(origin.artifacts&&JSON.stringify(inventory(sourceArtifacts))!==JSON.stringify(origin.artifacts))
    fail('earlier session artifacts changed while being captured');
  inventory(artifacts); // Enforce a single budget across all inherited hops.
  spool.artifactsPath=artifacts;
  if(!spool.notes.includes('Earlier source archives retained as session artifacts.'))spool.notes.push('Earlier source archives retained as session artifacts.');
}
