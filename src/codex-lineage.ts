// Frozen Codex rollout dependencies use physical file IDs, independently of
// stable thread IDs. The newest complete checkpoint in the frozen closure bounds
// the portable view; otherwise the same projector strictly replays the frozen
// closure. The complete native ancestry remains archived in either case.
import {createHash} from 'node:crypto';
import {closeSync,existsSync,lstatSync,mkdirSync,mkdtempSync,openSync,opendirSync,readFileSync,readSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {previousTurnNote,unansweredNote} from './save-boundary.ts';
import {CodexSaveBoundary,captureCodexSpool,codexQuestionRows,codexId,completeCodexCompaction,CodexRolloutError,validateCodexRow} from './codex-rollout.ts';
import {codexBuffers,compressedRollout} from './codex-io.ts';
import {assertStamp,fileBuffers,jsonLines,positionedRows,stamp,storeSessionRows,verifiedObjectBuffers,writeAll,type SourceStamp} from './session-io.ts';
import {relocate,scrubCodexRecord} from './paths.ts';
import {repairCodexReasoningRow} from './codex-receiver.ts';
import {canonical} from './object-format.ts';
import type {Store} from './store.ts';
import type {CaptureSpool} from './session-spool.ts';
import type {FileNode,Image,Json,RecordValue,TreeNode} from './types.ts';

const uuid='[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const validId=new RegExp('^'+uuid+'$','i');
const rolloutName=new RegExp('^rollout-(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2})-('+uuid+')(?:_('+uuid+'))?\\.jsonl(?:\\.zstd?)?$','i');
const maxBytes=512*1024**2,maxDepth=32,maxEntries=100000;
const fail=(detail:string):never=>{throw new CodexRolloutError('CODEX_LINEAGE',detail);};
const object=(value:unknown):value is RecordValue=>value!==null&&typeof value==='object'&&!Array.isArray(value);
function integer(value:unknown,label:string):number {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)return fail('invalid '+label);
  return value;
}
interface HistoryBase {thread_id:string;end_ordinal_exclusive:number;end_byte_offset:number}
function historyBase(value:unknown):HistoryBase|undefined {
  if(value==null)return;
  if(!object(value)||Object.keys(value).sort().join(',')!=='end_byte_offset,end_ordinal_exclusive,thread_id'||
    typeof value.thread_id!=='string'||!validId.test(value.thread_id))return fail('unsupported history_base shape');
  const end=integer(value.end_ordinal_exclusive,'frozen ordinal'),bytes=integer(value.end_byte_offset,'frozen byte cutoff');
  if(!end||!bytes||bytes>maxBytes)return fail('invalid frozen prefix bounds');
  return {thread_id:value.thread_id.toLowerCase(),end_ordinal_exclusive:end,end_byte_offset:bytes};
}
function header(path:string):RecordValue {
  const rows=jsonLines(codexBuffers(path));try{const first=rows.next();if(first.done||!object(first.value))return fail('missing rollout header');return first.value;}
  finally{rows.return(undefined);}
}
export function codexHasHistoryBase(path:string):boolean {const row=header(path);return object(row.payload)&&row.payload.history_base!=null;}
function identity(path:string):{owner:string;physical:string} {
  const match=rolloutName.exec(basename(path));
  if(!match||!Number.isFinite(Date.parse(match[1].replace(/T(\d{2})-(\d{2})-(\d{2})$/,'T$1:$2:$3')+'Z')))return fail('unsupported physical rollout filename');
  return {owner:match[2].toLowerCase(),physical:(match[3]??match[2]).toLowerCase()};
}
// Physical IDs, not mtimes, identify frozen parents. Only a single chain
// covering every candidate can disambiguate files of one stable thread.
export function codexCallerLeaf(files:string[]):string|undefined {
  const ids=new Map<string,string>(),parents=new Set<string>();
  for(const path of files){
    const match=rolloutName.exec(basename(path));
    if(!match)return;
    const id=(match[3]??match[2]).toLowerCase();
    if(ids.has(id))return;
    ids.set(id,path);
    const base=historyBase(validateCodexRow(header(path),true,true).history_base);
    if(base)parents.add(base.thread_id);
  }
  const leaves=[...ids].filter(([id])=>!parents.has(id));
  if(leaves.length!==1)return;
  const leaf=leaves[0][1],resolved=resolveCodexLineage(leaf);
  const paths=new Set(resolved.segments.map(segment=>segment.path));
  if(files.every(path=>paths.has(resolve(path))))return leaf;
}

function sourceHome(path:string):string {
  for(let current=dirname(path);dirname(current)!==current;current=dirname(current))
    if(['sessions','archived_sessions'].includes(basename(current)))return dirname(current);
  return fail('inherited rollout must be under sessions or archived_sessions');
}
function* prefix(path:string,end?:number):Generator<Buffer> {
  if(end===undefined)return yield* codexBuffers(path);
  if(compressedRollout(path)){
    for(const block of codexBuffers(path)){
      yield block.subarray(0,end);
      end-=block.length;
      if(end<=0)return;
    }
    return fail('truncated frozen prefix');
  }
  const fd=openSync(path,'r'),bytes=Buffer.allocUnsafe(64*1024);
  try{for(let position=0;position<end;){const size=readSync(fd,bytes,0,Math.min(bytes.length,end-position),position);if(!size)return fail('truncated frozen prefix');position+=size;yield bytes.subarray(0,size);}}
  finally{closeSync(fd);}
}
interface Scan {endsComplete:boolean;header:RecordValue;start:number;end:number;bytes:number;hash:string;checkpoint?:number;payload?:RecordValue;turnState?:boolean}
function scan(source:Iterable<Uint8Array>,turns?:CodexSaveBoundary):Scan {
  let endsComplete=false,first:RecordValue|undefined,start=0,last=-1,bytes=0,checkpoint:number|undefined,payload:RecordValue|undefined,turnState:boolean|undefined;
  const hash=createHash('sha256');
  function* observed(){for(const block of source){bytes+=block.byteLength;if(bytes>maxBytes)return fail('frozen archive exceeds its byte bound');hash.update(block);yield block;}}
  function* track(){
    if(!turns)return yield* jsonLines(observed());
    for(const {row,end} of positionedRows(observed())){turns.observe(row,end);yield row;}
  }
  for(const row of track()){
    if(!object(row)||typeof row.timestamp!=='string'||!Number.isFinite(Date.parse(row.timestamp))||typeof row.type!=='string'||!object(row.payload))return fail('invalid archival rollout envelope');
    if(!first){
      const p=validateCodexRow(row,true,true),base=historyBase(p.history_base);
      first=row;start=base?.end_ordinal_exclusive??0;last=start-1;
    }else if(row.type==='session_meta')return fail('duplicate archival session metadata');
    const ordinal=integer(row.ordinal,'record ordinal');
    if(ordinal!==last+1||ordinal===Number.MAX_SAFE_INTEGER)return fail('non-contiguous or overflowing rollout ordinal');
    last=ordinal;
    if(row.type==='compacted'){checkpoint=ordinal;payload=row.payload;}
    endsComplete=row.type==='event_msg' && ['task_complete','turn_complete'].includes(String(row.payload.type));
    if(row.type==='event_msg'){
      if(['task_started','turn_started'].includes(String(row.payload.type)))turnState=true;
      if(['task_complete','turn_complete','turn_aborted'].includes(String(row.payload.type)))turnState=false;
    }
  }
  if(!first)return fail('empty frozen rollout');
  return {endsComplete,header:first,start,end:last+1,bytes,hash:hash.digest('hex'),checkpoint,payload,turnState};
}
function checkpoint(values:Scan[]):number|null {
  const p=values.at(-1)!.header.payload as RecordValue;
  if(p.history_mode!=='paginated')return fail('inherited replay requires paginated history');
  const latest=values.findLast(value=>value.checkpoint!==undefined);
  // An incomplete newest checkpoint requires strict replay of the full closure.
  // Never search past it for an older replacement history.
  return latest?.payload&&completeCodexCompaction(latest.payload,p.history_mode)?latest.checkpoint!:null;
}
export interface CodexSourceDependency {path:string;stamp:SourceStamp;prefixBytes:number;prefixHash:string}
interface SourceSegment {path:string;physical:string;owner:string;scan:Scan}
export interface CodexLineageSegment {physical:string;owner:string;file:string|null;bytes:number;end:number;hash:string}
export interface CodexLineageDescriptor {version:1;leaf:string;checkpoint:number|null;segments:CodexLineageSegment[]}
export function resolveCodexLineage(session:string,recover=false,includeArchived=true) {
  const turns=new CodexSaveBoundary();
  const selected=resolve(session),home=realpathSync(sourceHome(selected));
  const dependencies:CodexSourceDependency[]=[],segments:SourceSegment[]=[],seen=new Set<string>();
  let inventory:Map<string,string[]>|undefined,readBytes=0,totalBytes=0;
  function candidates(id:string):string[]{
    if(!inventory){
      inventory=new Map();let entries=0;
      function walk(directory:string,depth:number){
        if(!existsSync(directory))return;
        const iterator=opendirSync(directory);
        try{for(let entry=iterator.readSync();entry;entry=iterator.readSync()){
          if(++entries>maxEntries)return fail('native rollout inventory exceeds its bound');
          const path=join(directory,entry.name);
          if(entry.isDirectory()&&depth<4)walk(path,depth+1);
          if(entry.isFile()){
            const match=rolloutName.exec(entry.name);if(!match)continue;
            const physical=(match[3]??match[2]).toLowerCase(),known=inventory!.get(physical)??[];
            known.push(path);inventory!.set(physical,known);
          }
        }}finally{iterator.closeSync();}
      }
      walk(join(home,'sessions'),0);
      if(includeArchived)walk(join(home,'archived_sessions'),0);
    }
    return (inventory.get(id)??[]).sort();
  }
  function read(path:string,cutoff?:HistoryBase):SourceSegment {
    if(realpathSync(path)!==path||!lstatSync(path).isFile())return fail('aliased or nonregular source rollout');
    const ids=identity(path),before=stamp(path),compressed=compressedRollout(path);
    const length=cutoff?.end_byte_offset??(compressed?undefined:integer(Number(before.size),'source bytes'));
    if(length!==undefined&&(length>maxBytes||!compressed&&length>Number(before.size)))return fail('frozen prefix extends beyond its source or byte bound');
    const source=(function*(){for(const block of prefix(path,length)){readBytes+=block.length;if(readBytes>2*maxBytes)return fail('lineage resolution exceeds its read bound');yield block;}})();
    const result=scan(source,!cutoff&&recover?turns:undefined);
    assertStamp(path,before);
    if(String((result.header.payload as RecordValue).id).toLowerCase()!==ids.owner)return fail('filename and stable thread identity disagree');
    if(cutoff&&(result.end!==cutoff.end_ordinal_exclusive||result.bytes!==cutoff.end_byte_offset))return fail('frozen byte and ordinal cutoffs disagree');
    dependencies.push({path,stamp:before,prefixBytes:result.bytes,prefixHash:result.hash});
    return {path,...ids,scan:result};
  }
  let current=read(selected);
  for(;;){
    if(seen.has(current.physical)||segments.length>=maxDepth)return fail('cyclic or excessively deep frozen lineage');
    seen.add(current.physical);segments.unshift(current);totalBytes+=current.scan.bytes;
    if(totalBytes>maxBytes)return fail('frozen lineage exceeds its archive byte bound');
    const base=historyBase((current.scan.header.payload as RecordValue).history_base);if(!base)break;
    const paths=candidates(base.thread_id);if(!paths.length)return fail('missing physical ancestor rollout');
    const copies=paths.map(path=>read(path,base)),first=copies[0];
    if(copies.some(copy=>copy.scan.hash!==first.scan.hash||copy.owner!==first.owner))return fail('ambiguous physical ancestor copies');
    current=first;
  }
  // A new fork may have only a header and pending input. Its header alone
  // selects the parent's exact frozen range if that range ends in a completed
  // turn. Never search backwards inside the parent's immutable commitment.
  const end=turns.cutoff??(segments.at(-2)?.scan.endsComplete?turns.inheritedCutoff:undefined);
  if(end!==undefined){
    const leaf=segments.at(-1)!;
    leaf.scan=scan(prefix(leaf.path,end));
    dependencies[0].prefixBytes=leaf.scan.bytes;
    dependencies[0].prefixHash=leaf.scan.hash;
  }
  let openTurn=false;for(const source of segments.slice(0,-1))if(source.scan.turnState!==undefined)openTurn=source.scan.turnState;
  const verify=()=>{for(const source of dependencies)assertStamp(source.path,source.stamp);};
  const question=end!==undefined?turns.stoppedQuestion:undefined;
  verify();return {home,segments,dependencies,openTurn,question,previousTurn:end!==undefined,checkpoint:checkpoint(segments.map(segment=>segment.scan)),verify};
}

function* projectedRows(header:RecordValue,sources:Iterable<RecordValue>[],checkpoint:number|null):Generator<{row:RecordValue;covered:boolean}> {
  yield {row:header,covered:false};
  for(const source of sources)for(const row of source){
    if(row.type==='session_meta')continue;
    yield {row,covered:checkpoint!==null&&Number(row.ordinal)<checkpoint};
  }
}
export function codexLineageProjectionRows(resolved:Pick<ReturnType<typeof resolveCodexLineage>,'segments'|'checkpoint'>) {
  return projectedRows(resolved.segments.at(-1)!.scan.header,
    resolved.segments.map(segment=>jsonLines(prefix(segment.path,segment.scan.bytes))),resolved.checkpoint);
}

export type CodexLineage=ReturnType<typeof resolveCodexLineage>;

export function captureCodexLineageSpool(session:string,directory:string,original=session,caller?:CodexLineage):CaptureSpool {
  if(!caller&&resolve(session)!==resolve(original))return fail('missing verified caller lineage');
  let resolved=caller??resolveCodexLineage(session,true);
  if(caller){
    caller.verify();
    const leaf=caller.segments.at(-1)!;
    if(leaf.path!==resolve(original))return fail('caller leaf changed');
    // Recompute checkpoint and bounds after removing the active turn. The
    // physical identity and frozen ancestors still belong to the original.
    const staged=scan(fileBuffers(session));
    if(JSON.stringify(staged.header)!==JSON.stringify(leaf.scan.header)||staged.end>leaf.scan.end)
      return fail('invalid caller prefix');
    const segments=[...caller.segments.slice(0,-1),{...leaf,path:session,scan:staged}];
    resolved={...caller,segments,checkpoint:checkpoint(segments.map(segment=>segment.scan))};
  }
  const local=resolved.checkpoint!==null&&resolved.checkpoint===resolved.segments.at(-1)!.scan.checkpoint;
  const segmentsToReplay=local?resolved.segments.slice(-1):resolved.segments;
  const spool=captureCodexSpool(session,directory,original,{
    openTurn:local&&resolved.openTurn,question:resolved.question,
    rows:codexLineageProjectionRows({segments:segmentsToReplay,checkpoint:resolved.checkpoint}),
  });
  if(resolved.previousTurn && !resolved.question)spool.notes.push(previousTurnNote);
  const artifacts=join(directory,'artifacts'),root=join(artifacts,'codex-lineage');mkdirSync(root,{recursive:true,mode:0o700});
  const segments:CodexLineageSegment[]=[];let redactions=0;
  for(const [index,source]of resolved.segments.entries()){
    const file=index===resolved.segments.length-1?null:source.physical+'.jsonl',target=file?join(root,file):spool.nativePath;
    const fd=openSync(target,'w',0o600),hash=createHash('sha256');let bytes=0;
    let end=source.scan.end;
    function* storedRows(){
      yield* jsonLines(prefix(source.path,source.scan.bytes));
      if(!file && resolved.question)
        for(const row of codexQuestionRows(resolved.question))yield {...row,ordinal:end++};
    }
    try{for(const row of storedRows()){
      if(row.type==='session_meta'&&object(row.payload)&&row.payload.history_base!=null){
        const parent=segments.at(-1);if(!parent)return fail('missing staged frozen ancestor');
        row.payload.history_base={...(row.payload.history_base as RecordValue),end_byte_offset:parent.bytes};
      }
      const clean=scrubCodexRecord(row);redactions+=clean.count;const line=JSON.stringify(clean.value)+'\n';
      bytes+=Buffer.byteLength(line);hash.update(line);writeAll(fd,line);
    }}finally{closeSync(fd);}
    segments.push({physical:source.physical,owner:source.owner,file,bytes,end,hash:hash.digest('hex')});
  }
  const descriptor:CodexLineageDescriptor={version:1,leaf:segments.at(-1)!.physical,checkpoint:resolved.checkpoint,segments};
  writeFileSync(join(root,'manifest.json'),JSON.stringify(descriptor)+'\n',{mode:0o600});
  const head=JSON.parse(readFileSync(spool.headerPath,'utf8'));
  head.agentGoCodexHome=resolved.home;head.agentGoCodexLineage=descriptor;
  writeFileSync(spool.headerPath,JSON.stringify(head),{mode:0o600});
  spool.artifactsPath=artifacts;spool.sourceDependencies=resolved.dependencies.filter(source=>!caller||source.path!==resolve(original));spool.preSanitizedRedactions=redactions;
  spool.notes.push('Captured the complete frozen Codex dependency closure. '+(resolved.checkpoint===null?'The portable view strictly replays the full inherited history.':'The portable view starts at the newest complete checkpoint in the frozen history.'));
  resolved.verify();return spool;
}

export function codexLineageDescriptor(header:RecordValue):CodexLineageDescriptor|undefined {
  const value=header.agentGoCodexLineage;if(value===undefined)return;
  if(!object(value)||Object.keys(value).sort().join(',')!=='checkpoint,leaf,segments,version'||value.version!==1||
    typeof value.leaf!=='string'||!validId.test(value.leaf)||!Array.isArray(value.segments)||value.segments.length<2||value.segments.length>maxDepth)return fail('invalid lineage descriptor');
  if(value.checkpoint!==null)integer(value.checkpoint,'checkpoint ordinal');const seen=new Set<string>();let total=0;
  for(const [index,segment]of value.segments.entries()){
    if(!object(segment)||Object.keys(segment).sort().join(',')!=='bytes,end,file,hash,owner,physical'||
      typeof segment.physical!=='string'||!validId.test(segment.physical)||seen.has(segment.physical)||
      typeof segment.owner!=='string'||!validId.test(segment.owner)||typeof segment.hash!=='string'||!/^[a-f0-9]{64}$/.test(segment.hash)||
      segment.file!==(index===value.segments.length-1?null:segment.physical+'.jsonl'))return fail('invalid lineage segment descriptor');
    seen.add(segment.physical);total+=integer(segment.bytes,'segment byte length');integer(segment.end,'segment end ordinal');
    if(!segment.bytes||!segment.end||total>maxBytes)return fail('invalid lineage segment bounds');
  }
  if((value.segments.at(-1) as RecordValue).physical!==value.leaf)return fail('lineage leaf mismatch');
  return value as unknown as CodexLineageDescriptor;
}
type ArchiveReader=Pick<Store,'json'|'objectPath'>;
function artifact(store:ArchiveReader,image:Image,name:string):Iterable<Uint8Array> {
  if(!image.artifacts)return fail('missing lineage artifacts');
  const tree=store.json<TreeNode>(image.artifacts),directory=tree.entries.find(entry=>entry.name==='codex-lineage');
  if(directory?.kind!=='tree'||!directory.id)return fail('missing lineage artifact directory');
  const entry=store.json<TreeNode>(directory.id).entries.find(entry=>entry.name===name);
  if(entry?.kind!=='file'||!entry.id)return fail('missing regular lineage dependency');
  const file=store.json<FileNode>(entry.id);
  return (function*(){for(const id of file.chunks)yield*verifiedObjectBuffers(store.objectPath(id),id);})();
}
export function codexNativeBytes(store:ArchiveReader,image:Image):Iterable<Uint8Array> {
  return (function*(){for(const id of image.native)yield*verifiedObjectBuffers(store.objectPath(id),id);})();
}
// An interrupted fork adds exactly two text records to the leaf. Validate
// their complete wire shape separately so strict replay can still prove the
// preceding checkpoint, including any pending call across a frozen boundary.
function* beforeQuestion(rows:Iterable<RecordValue>,end:number){
  const tail:RecordValue[]=[];
  for(const row of rows){
    if(Number(row.ordinal)<end-2)yield row;
    else tail.push(row);
  }
  const event=tail[1],payload=event?.payload;
  if(!object(payload) || typeof payload.message!=='string' || !payload.message.trim() || typeof event.timestamp!=='string')
    return fail('missing submitted text on interrupted fork');
  const expected=[...codexQuestionRows({timestamp:event.timestamp,text:payload.message})]
    .map((row,i)=>({...row,ordinal:end-2+i}));
  if(canonical(tail)!==canonical(expected))return fail('invalid interrupted fork question');
}

export function validateCodexLineageArchive(store:ArchiveReader,image:Image):CodexLineageDescriptor|undefined {
  const descriptor=codexLineageDescriptor(store.json<RecordValue>(image.view.header));if(!descriptor)return;
  if(image.harness!=='codex')return fail('lineage descriptor on another harness');
  const manifestChunks:Buffer[]=[];let manifestBytes=0;
  for(const part of artifact(store,image,'manifest.json')){manifestBytes+=part.length;if(manifestBytes>64*1024)return fail('oversized lineage manifest');manifestChunks.push(Buffer.from(part));}
  const manifest=JSON.parse(Buffer.concat(manifestChunks).toString('utf8'));
  if(canonical(manifest)!==canonical(descriptor))return fail('lineage manifest and header disagree');
  let previous:CodexLineageSegment|undefined,openTurn=false;
  const scans:Scan[]=[];
  const temporary=mkdtempSync(join(tmpdir(),'capsule-codex-lineage-admission-'));
  try{
    for(const segment of descriptor.segments){
      const chunks=()=>segment.file?artifact(store,image,segment.file):codexNativeBytes(store,image),result=scan(chunks());
      scans.push(result);
      if(result.bytes!==segment.bytes||result.end!==segment.end||result.hash!==segment.hash||
        String((result.header.payload as RecordValue).id).toLowerCase()!==segment.owner)return fail('lineage content disagrees with its descriptor');
      const base=historyBase((result.header.payload as RecordValue).history_base);
      if(previous?(!base||base.thread_id!==previous.physical||base.end_byte_offset!==previous.bytes||base.end_ordinal_exclusive!==previous.end):!!base)
        return fail('dangling or mismatched frozen dependency');
      if(segment.file){if(result.turnState!==undefined)openTurn=result.turnState;}
      else{
        if(checkpoint(scans)!==descriptor.checkpoint)return fail('lineage checkpoint mismatch');
        const input=join(temporary,'input.jsonl'),fd=openSync(input,'wx',0o600);
        try{for(const bytes of chunks())writeAll(fd,bytes);}finally{closeSync(fd);}
        const local=descriptor.checkpoint!==null&&descriptor.checkpoint===result.checkpoint;
        const replay=local?[segment]:descriptor.segments;
        const sources=replay.map(source=>{
          const rows=jsonLines(source.file?artifact(store,image,source.file):codexNativeBytes(store,image));
          return !source.file && image.notes.includes(unansweredNote)?beforeQuestion(rows,source.end):rows;
        });
        const spool=join(temporary,'spool');mkdirSync(spool);captureCodexSpool(input,spool,input,{openTurn:local?openTurn:false,
          rows:projectedRows(result.header,sources,descriptor.checkpoint)});
      }
      previous=segment;
    }
  }finally{rmSync(temporary,{recursive:true,force:true});}
  return descriptor;
}

// Dependency bytes were already scrubbed and their lengths are native pointers.
// Store those exact staged bytes rather than running a second text sanitizer.
export function storeCodexLineageArtifacts(store:Store,spool:CaptureSpool,otherArtifacts?:string):string {
  const descriptor=codexLineageDescriptor(JSON.parse(readFileSync(spool.headerPath,'utf8')))!;
  const names=[...descriptor.segments.flatMap(segment=>segment.file?[segment.file]:[]),'manifest.json'];
  const entries=names.map(name=>({name,kind:'file' as const,id:store.putJson({kind:'file',mode:0o600,chunks:[store.putFile(join(spool.artifactsPath!,'codex-lineage',name))]})}));
  const directory=store.putJson({kind:'tree',mode:0o700,entries});
  const other=otherArtifacts?store.json<TreeNode>(otherArtifacts).entries:[];
  return store.putJson({kind:'tree',mode:0o700,entries:[...other,{name:'codex-lineage',kind:'tree',id:directory}]});
}

// Recompute the entire pointer chain in parent-first order. Replacing text in
// individual artifact files would invalidate the next segment's byte cutoff.
export function rewriteCodexLineage(store:Store,image:Image,map:(row:RecordValue)=>RecordValue){
  const descriptor=validateCodexLineageArchive(store,image);
  if(!descriptor)return;
  const entries:TreeNode['entries']=[];
  const add=(name:string,chunks:string[])=>entries.push({name,kind:'file',id:store.putJson({kind:'file',mode:0o600,chunks})});
  let parentBytes=0,native:string[]=[];
  for(const segment of descriptor.segments){
    const source=segment.file?artifact(store,image,segment.file):codexNativeBytes(store,image);
    function* projected(){
      for(const original of jsonLines(source)){
        const row=map(original);
        if(row.type==='session_meta'&&object(row.payload)&&object(row.payload.history_base))
          row.payload.history_base.end_byte_offset=parentBytes;
        yield row;
      }
    }
    const hash=createHash('sha256');
    let bytes=0;
    const chunks=storeSessionRows(store,projected(),line=>{hash.update(line);bytes+=Buffer.byteLength(line);});
    segment.hash=hash.digest('hex');
    segment.bytes=parentBytes=bytes;
    if(segment.file)add(segment.file,chunks);
    else native=chunks;
  }
  add('manifest.json',[store.put(Buffer.from(JSON.stringify(descriptor)+'\n'))]);
  return {native,descriptor,directory:store.putJson({kind:'tree',mode:0o700,entries})};
}

export interface CodexRestoredDependency {source:string;relative:string}
export function restoreCodexLineage(store:Store,image:Image,root:string,sessionPath:string,sessionId:string,mappings:[string,string][],bindHeader?:(row:RecordValue)=>RecordValue,changes:string[]=[]):CodexRestoredDependency[] {
  const descriptor=validateCodexLineageArchive(store,image);if(!descriptor)return fail('missing native lineage descriptor');
  const physical=new Map(descriptor.segments.map(segment=>[segment.physical,segment.physical===descriptor.leaf?sessionId:codexId('lineage/'+sessionId+'/'+segment.physical)]));
  const owners=new Map<string,string>([[descriptor.segments.at(-1)!.owner,sessionId]]);
  for(const segment of descriptor.segments)if(!owners.has(segment.owner))owners.set(segment.owner,codexId('lineage-owner/'+sessionId+'/'+segment.owner));
  const dependencies:CodexRestoredDependency[]=[];let parentBytes=0;
  const idKeys=new Set(['thread_id','session_id','forked_from_id','parent_thread_id']);
  function rebind(value:Json):Json {
    if(Array.isArray(value))return value.map(rebind);
    if(!object(value))return value;
    return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,idKeys.has(key)&&typeof item==='string'&&owners.has(item.toLowerCase())?owners.get(item.toLowerCase())!:rebind(item)]));
  }
  for(const segment of descriptor.segments){
    const relative=join('archived_sessions','rollout-2000-01-01T00-00-00-'+owners.get(segment.owner)+'_'+physical.get(segment.physical)+'.jsonl');
    const target=segment.file?join(root,relative):sessionPath;mkdirSync(dirname(target),{recursive:true,mode:0o700});
    const fd=openSync(target,'wx',0o600);let length=0,first=true;
    try{for(const original of jsonLines(segment.file?artifact(store,image,segment.file):codexNativeBytes(store,image))){
      let row=rebind(relocate(original,mappings) as Json) as RecordValue;
      if(first){
        const p:RecordValue={...(row.payload as RecordValue),id:owners.get(segment.owner)!},base=historyBase((original.payload as RecordValue).history_base);
        if(base)p.history_base={...base,thread_id:physical.get(base.thread_id)!,end_byte_offset:parentBytes} as unknown as Json;
        row={...row,payload:p};if(!segment.file&&bindHeader)row=bindHeader(row);first=false;
      }
      const repaired=repairCodexReasoningRow(row,changes);if(!repaired)continue;
      const line=JSON.stringify(repaired)+'\n';writeAll(fd,line);length+=Buffer.byteLength(line);
    }}finally{closeSync(fd);}
    parentBytes=length;if(segment.file)dependencies.push({source:target,relative});
  }
  return dependencies;
}
