import {PeripheralEventLog} from '../../harness-compatibility.ts';
// Reader for the full Desktop text mirror reported by the project owner.
// The binary trajectory is host-owned; the mirror is not an import format.
import {closeSync,existsSync,lstatSync,openSync,opendirSync,readFileSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {desktopMessages,humanPreview,sessionTitle} from '../../desktop-text.ts';
import type {DiscoveredSession} from '../../session-discovery.ts';
import {assertStamp,fileBuffers,jsonLines,MAX_SESSION_RECORD_BYTES,stamp,writeAll} from '../../session-io.ts';
import {openMessageOutput,type CaptureSpool} from '../../session-spool.ts';
import type {RecordValue} from '../../types.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';
import {antigravityHumanBody,isResultType,peripheralSystemStep,orderedAntigravitySteps} from './steps.ts';
import {AntigravityCalls} from './tool-calls.ts';
import {conversationArtifacts,externalOutputReference,matchesInlineOutput} from './artifacts.ts';
import {assertAntigravityCaptureState,conversationIdPattern,readSummary,recheckAntigravitySummary} from './index-db.ts';

const mirror=['.system_generated','logs','transcript_full.jsonl'];
export const antigravityMirrorVersion='desktop-transcript-full/1';

function nativePath(session:string) {
  const path=resolve(session),conversation=dirname(dirname(dirname(path)));
  const id=basename(conversation),brain=dirname(conversation),root=dirname(brain);
  if(basename(brain)!=='brain'||!conversationIdPattern.test(id)||relative(conversation,path)!==join(...mirror))
    throw new Error('Choose brain/<conversation UUID>/.system_generated/logs/transcript_full.jsonl');
  if(realpathSync(path)!==join(realpathSync(root),'brain',id,...mirror)||!lstatSync(path).isFile())
    throw new Error('Antigravity transcript must be a regular file inside the native conversation directory');
  return {path,conversation,id,root};
}

export function antigravitySessionId(session:string){return nativePath(session).id;}

export function* antigravitySessionFiles(home:string,_includeSkipped:boolean):Generator<string>{
  const brain=join(home,'brain');
  if(!existsSync(brain)||!lstatSync(brain).isDirectory())return;
  const dir=opendirSync(brain);
  try{
    for(let entry=dir.readSync();entry;entry=dir.readSync()){
      if(!entry.isDirectory()||!conversationIdPattern.test(entry.name))continue;
      const path=join(brain,entry.name,...mirror);
      if(existsSync(path))yield path;
      else if(_includeSkipped){
        const compact=join(dirname(path),'transcript.jsonl');
        if(existsSync(compact)&&realpathSync(compact)===join(realpathSync(home),'brain',entry.name,...mirror.slice(0,-1),'transcript.jsonl'))yield compact;
        else{
          // A chunk is a discovery witness, never a complete capture source.
          for(const name of ['transcript_full','transcript']){
            const chunks=join(dirname(path),'chunks',name);
            if(!lstatSync(chunks,{throwIfNoEntry:false})?.isDirectory() || realpathSync(chunks)!==join(realpathSync(home),'brain',entry.name,...mirror.slice(0,-1),'chunks',name))continue;
            let first:string|undefined;
            const entries=opendirSync(chunks);
            try{
              for(let chunk=entries.readSync();chunk;chunk=entries.readSync()){
                if(chunk.isFile()&&/^(0|[1-9]\d*)\.jsonl$/.test(chunk.name)&&
                  (first===undefined||Number(chunk.name.slice(0,-6))<Number(first.slice(0,-6))))first=chunk.name;
              }
            }finally{entries.closeSync();}
            if(first){yield join(chunks,first);break;}
          }
        }
      }
    }
  }finally{dir.closeSync();}
}

function object(value:unknown):value is RecordValue{
  return !!value && typeof value==='object'&&!Array.isArray(value);
}
function stringField(row:RecordValue,key:string){
  const text=row[key];
  if(typeof text!=='string')throw new Error('Antigravity step needs a text '+key+' field');
  return text;
}

interface MirrorState {
  count:number;
  lastIndex:number;
  completedAtMs:number;
  human:boolean;
  final:boolean;
  model?:string;
}
interface ScanOptions {
  preview?:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>;
  emit?:(row:RecordValue)=>void;
  copyTo?:number;
  peripheral?:PeripheralEventLog;
}
function recordHumanPreview(row:RecordValue,preview:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>):boolean{
  if(row.type!=='USER_INPUT'||row.source!=='USER_EXPLICIT'||typeof row.content!=='string')return false;
  const spoken=humanPreview(antigravityHumanBody(row.content));
  if(!spoken)return false;
  const title=sessionTitle(spoken);
  preview.firstMessage??=title;preview.lastMessage=title;
  return true;
}
function previewFirstHuman(path:string,preview:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>){
  try{
    let seen=0;
    for(const row of jsonLines(fileBuffers(path))){
      if(++seen>64)break;
      if(object(row)&&recordHumanPreview(row,preview))return;
    }
  }catch{}
}
function mediaBlocks(row:RecordValue,artifacts:ReturnType<typeof conversationArtifacts>):RecordValue[]{
  if(row.media===undefined)return [];
  if(!Array.isArray(row.media))throw new Error('Antigravity step has malformed media metadata');
  const blocks:RecordValue[]=[];
  for(const item of row.media){
    if(!object(item) || typeof item.mime_type!=='string' || !item.mime_type.trim() || typeof item.uri!=='string' || !item.uri)
      throw new Error('Antigravity step has malformed media reference');
    const mimeType=item.mime_type.trim();
    const artifact=artifacts.resolveMedia(item.uri);
    blocks.push({type:mimeType.startsWith('image/')?'image':'media',mimeType,artifact});
  }
  return blocks;
}
function scan(path:string,count:number,artifacts:ReturnType<typeof conversationArtifacts>,sidecarRoot:string,tools:AntigravityCalls,{preview,emit,copyTo,peripheral}:ScanOptions){
  const state:MirrorState={count:0,lastIndex:-1,completedAtMs:0,human:false,final:false};
  function* bytes(){
    for(const b of fileBuffers(path)){if(copyTo!==undefined)writeAll(copyTo,b);yield b;}
  }
  for(const row of orderedAntigravitySteps(jsonLines(bytes()))){
    if(!object(row) || !Number.isSafeInteger(row.step_index) || Number(row.step_index)<0 ||
       state.count && Number(row.step_index)!==state.lastIndex+1 ||
       typeof row.created_at!=='string' || !Number.isFinite(Date.parse(row.created_at)))
      throw new Error('Antigravity transcript contains a malformed, duplicate or missing step');
    state.count++;
    state.lastIndex=Number(row.step_index);
    // Extract the human preview before step-level capture guards so a blocked step 0 still stays searchable.
    if(preview)recordHumanPreview(row,preview);
    const status=tools.terminal(row).status;
    if(row.truncated_fields!==undefined && (!Array.isArray(row.truncated_fields)||row.truncated_fields.length) || row.has_subtrajectory===true)
      throw new Error('Antigravity step references truncated data or a child trajectory');
    const timestamp=Date.parse(row.created_at);
    if(row.source==='SYSTEM'){
      if(row.media!==undefined && (!Array.isArray(row.media)||row.media.length))
        throw new Error('Antigravity system step references unsupported media');
      if(row.type==='CHECKPOINT')throw new Error('Antigravity checkpoint needs a native compaction boundary');
      if(row.type!=='SYSTEM_MESSAGE' && row.type!=='ERROR_MESSAGE'){
        if(!peripheralSystemStep(row))throw new Error('Unrecognized Antigravity system step');
        peripheral?.record(String(row.type));
      }
      continue;
    }
    if(row.type==='USER_INPUT' && row.source==='USER_EXPLICIT'){
      if(tools.size)throw new Error('Unpaired Antigravity tool call before a user turn');
      const media=mediaBlocks(row,artifacts);
      const text=antigravityHumanBody(stringField(row,'content'));
      const spoken=humanPreview(text);
      if(spoken || media.length){
        const content:RecordValue[]=[...(spoken?[{type:'text',text}]:[]),...media];
        state.final=false;state.human=true;
        for(const message of desktopMessages([{role:'user',content,timestamp}]))emit?.(message);
      }
      continue;
    }
    if(row.type==='PLANNER_RESPONSE' && row.source==='MODEL'){
      if(!state.human)throw new Error('Antigravity model response precedes the human request');
      if(row.model!==undefined)state.model=stringField(row,'model');
      const content:RecordValue[]=[];
      const body=row.content===undefined?'':stringField(row,'content');
      if(body.trim())content.push({type:'text',text:body});
      const media=mediaBlocks(row,artifacts);
      content.push(...media);
      const calls=tools.start(row);
      for(const {id,name,args} of calls)content.push({type:'toolCall',id,name,arguments:args});
      if(content.length)for(const message of desktopMessages([{role:'assistant',content,timestamp,stopReason:calls.length?'toolUse':'stop'}]))emit?.(message);
      state.final=!calls.length && (!!body.trim() || !!media.length) && row.status==='DONE';
      if(state.final)state.completedAtMs=timestamp;
      continue;
    }
    if(isResultType(row.type)&&row.source==='MODEL'){
      const call=tools.finish({...row,status});
      const media=mediaBlocks(row,artifacts);
      let output=typeof row.content==='string'?row.content:status==='ERROR'?stringField(row,'error'):media.length?'':stringField(row,'content');
      const reference=externalOutputReference(output);
      const external=artifacts.outputs.get(state.lastIndex);
      if(reference!==undefined){
        artifacts.resolveOutput(reference,state.lastIndex);
      }
      if(external){
        // The recorded step and its named file must agree before replacing a
        // preview. A sibling file alone does not identify a promised result.
        const full=join(sidecarRoot,external);
        if(reference===undefined){
          if(row.type!=='GENERIC' || !matchesInlineOutput(full,output))
            throw new Error('Antigravity result does not identify its external output file');
        }else if(emit){
          if(statSync(full).size>MAX_SESSION_RECORD_BYTES/2)throw new Error('Antigravity output exceeds the projected message record bound');
          output=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(full));
          if(Buffer.byteLength(JSON.stringify(output))>MAX_SESSION_RECORD_BYTES-1024)throw new Error('Antigravity output exceeds the projected message record bound');
        }
      }
      const content:RecordValue[]=[...(output||!media.length?[{type:'text',text:output}]:[]),...media];
      emit?.({role:'toolResult',toolName:call.name,toolCallId:call.id,timestamp,
        isError:status==='ERROR',content});
      state.final=false;continue;
    }
    throw new Error('Unrecognized Antigravity transcript step');
  }
  if(state.count!==count)throw new Error('Antigravity full transcript and indexed step count disagree');
  if(!state.final || tools.size || !state.human)throw new Error('Antigravity conversation has no complete terminal model reply');
  return state;
}

export async function discoverAntigravity(session:string,workspace:string|undefined,roots:Set<string>,includeSkipped:boolean):Promise<DiscoveredSession|undefined>{
  const chunk=/^(0|[1-9]\d*)\.jsonl$/.test(basename(session))&&['transcript_full','transcript'].includes(basename(dirname(session)))&&basename(dirname(dirname(session)))==='chunks';
  const compact=basename(session)==='transcript.jsonl';
  const {id,root,conversation}=compact||chunk?(()=>{
    const logs=chunk?dirname(dirname(dirname(session))):dirname(session);
    const conversation=dirname(dirname(logs)),brain=dirname(conversation);
    const suffix=chunk?['chunks',basename(dirname(session)),basename(session)]:['transcript.jsonl'];
    if(basename(brain)!=='brain'||!conversationIdPattern.test(basename(conversation))||
       !lstatSync(session).isFile()||realpathSync(session)!==join(realpathSync(dirname(brain)),'brain',basename(conversation),...mirror.slice(0,-1),...suffix))
      throw new Error('Invalid partial Antigravity transcript path');
    return {id:basename(conversation),root:dirname(brain),conversation};
  })():nativePath(session);
  const indexed=readSummary(root,id),project=canonicalDirectory(indexed.workspace);
  if(!project || !statSync(project).isDirectory() || workspace && !roots.has(project))return;
  const before=stamp(session);
  const candidate:DiscoveredSession={harness:'antigravity',id,session,workspace:project,nativeCwd:indexed.workspace,
    ...(indexed.title?{title:indexed.title}:{}),
    updatedAtMs:Number(BigInt(before.mtimeNs)/1000000n),completedAtMs:0,version:antigravityMirrorVersion,
    association:workspace && workspace!==project?'worktree':'cwd'};
  if(indexed.parent_conversation_id || indexed.nesting_depth)candidate.kind='subagent';
  const tools=new AntigravityCalls(root,id);
  try{
    if(chunk){
      throw new Error('Only Antigravity transcript chunks exist; a full transcript is required for complete migration');
    }
    if(compact)throw new Error('Only the compact Antigravity transcript exists; a full transcript is required');
    assertAntigravityCaptureState(indexed,false);
    const artifacts=conversationArtifacts(conversation);
    const state=scan(session,indexed.count,artifacts,conversation,tools,{preview:candidate});
    artifacts.verify();
    assertStamp(session,before);
    recheckAntigravitySummary(root,id,indexed);
    const files=tools.verify();
    if(files)Object.defineProperty(candidate,Symbol.for('agent-capsule/session-dependencies/v1'),{value:files});
    candidate.completedAtMs=state.completedAtMs;
    return candidate;
  }catch(error){
    if(includeSkipped){
      if(!candidate.firstMessage)previewFirstHuman(session,candidate);
      if(chunk&&!candidate.firstMessage&&indexed.count>0)candidate.title??='Antigravity conversation (chunk-only)';
      return {...candidate,skipped:(error as Error).message};
    }
  }
  finally{tools.close();}
}

export function captureAntigravity(session:string,directory:string,leafId?:string,checkpoint?:{path:string;count:number}):CaptureSpool{
  if(leafId)throw new Error('Antigravity text mirror does not declare an alternate leaf');
  const {id,root,conversation}=nativePath(session), indexed=readSummary(root,id);
  assertAntigravityCaptureState(indexed,!!checkpoint);
  const input=checkpoint?.path??session;
  if(checkpoint && (!Number.isSafeInteger(checkpoint.count) || checkpoint.count<1 || checkpoint.count>indexed.count ||
    !lstatSync(input).isFile() || dirname(realpathSync(input))!==realpathSync(directory)))
    throw new Error('Antigravity caller checkpoint must be a verified private prefix of its indexed source');
  const sourceStamp=stamp(input);
  const staged=join(directory,'artifacts');
  const artifacts=conversationArtifacts(conversation,staged,checkpoint?.count);
  const spool:CaptureSpool={version:1,harness:'antigravity',harnessVersion:antigravityMirrorVersion,directory,sourceStamp,...(artifacts.files?{artifactsPath:staged}:{}),
    nativePath:join(directory,'native.jsonl'),messagesPath:join(directory,'messages.jsonl'),headerPath:join(directory,'header.json'),
    modelPath:join(directory,'model.json'),notes:['Captured the complete Desktop transcript mirror. The host retains its binary trajectory and provider-specific reasoning state.'],
    memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'bounded-linear',metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  const sink=openMessageOutput(spool),fd=openSync(spool.nativePath,'wx',0o600);
  const tools=new AntigravityCalls(root,id);
  try{
    const peripheral=new PeripheralEventLog();
    const state=scan(input,checkpoint?.count??indexed.count,artifacts,staged,tools,{emit:row=>sink.emit(row),copyTo:fd,peripheral});
    if(peripheral.present){spool.nativeExtensions=['ignorable-event'];spool.notes.push(...peripheral.notes());}
    artifacts.verify();
    assertStamp(input,sourceStamp);
    recheckAntigravitySummary(root,id,indexed,checkpoint?.count);
    tools.verify();
    writeFileSync(spool.headerPath,JSON.stringify({systemPrompt:'',capsuleAntigravity:{id,workspace:indexed.workspace}}),{mode:0o600,flag:'wx'});
    writeFileSync(spool.modelPath,JSON.stringify(state.model?{modelId:state.model}:{}),{mode:0o600,flag:'wx'});
  }finally{tools.close();closeSync(fd);sink.close();}
  return spool;
}
