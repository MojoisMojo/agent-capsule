import {closeSync,mkdirSync,openSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {sessionFormatCatalog} from '@deepseek-ai/dsh-session-format-catalog';
import type {SessionFormatJsonObject,SessionFormatJsonValue} from '@deepseek-ai/dsh-session-format';
import type {ModelMessageSource} from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-api-session-controller';
import {SessionLogOffset,type SessionEvent,type SessionHeader} from '@deepseek-ai/dsh-session';
import type {DshDirectRequest,RegisterDsh} from '../../src/desktop-restore.ts';
import {sessionTitle} from '../../src/desktop-text.ts';
import {setImmediate as yieldToDesktop} from 'node:timers/promises';
import {recoveredRows} from './recovered-rows.ts';
import {dshImportWriterPath,dshProfile,watchDshImports,type DshReceipt,type DshProfile} from '../../src/dsh-inbox.ts';
import type {Context} from '@deepseek-ai/cordis';

// Serialize inbox scans, native registration, receipt publication and removal
// across DSH profiles with a lock visible to every profile process.
async function withFileLock<T>(path:string,operation:()=>Promise<T>,options:{waitMs?:number;signal?:AbortSignal}={}):Promise<T>{
  const waitMs=options.waitMs??30000,start=Date.now();
  for(;;){
    if(options.signal?.aborted)throw new Error('DSH import lock aborted');
    try{closeSync(openSync(path,'wx',0o600));break;}
    catch(error){
      if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;
      if(Date.now()-start>=waitMs)throw new Error('Timed out waiting for the DSH import writer lock');
      await delay(25,undefined,{signal:options.signal});
    }
  }
  try{return await operation();}finally{rmSync(path,{force:true});}
}

// Large histories still use the native strict validator. Yield between bounded
// batches so persistence and chat can share the Desktop event loop.
async function* eventBatches<T>(events:readonly T[]){
  let deadline=performance.now()+6;
  for(let start=0;start<events.length;start+=64){
    yield events.slice(start,start+64);
    if(performance.now()>=deadline){await yieldToDesktop();deadline=performance.now()+6;}
  }
}

function eventObject(value:SessionFormatJsonValue):value is SessionFormatJsonObject{
  return value!==null && typeof value==='object' && !Array.isArray(value);
}

// Use the same cold-import sequence as upstream deepseek-chat-import. Native
// Persistence owns the codec, frame boundaries, lease and projection cache.
export async function registerDesktopSession(ctx:Context,job:string,id:string):Promise<DshReceipt>{
  const request=JSON.parse(readFileSync(join(job,'request.json'),'utf8'));
  const owner=profileOwner(ctx);
  if(request.version!==1||typeof request.cross!=='boolean'||typeof request.workspace!=='string'||!isAbsolute(request.workspace))throw new Error('Invalid Capsule import request');
  if((request.profile??'desktop')!==owner.profile||request.home!==undefined&&realpathSync(request.home)!==owner.home)
    throw new Error('Capsule import belongs to another DSH profile or home');
  return registerDesktopTranscript(ctx,{...request,sessionId:id,session:join(job,'session.jsonl')});
}

// Share one registration path between the inbox consumer and its live chat command.
async function registerDesktopTranscript(ctx:Context,request:DshDirectRequest):Promise<DshReceipt>{
  const owner=profileOwner(ctx);
  const requested=(request as DshDirectRequest & {profile?:DshProfile}).profile;
  if(requested!==undefined&&dshProfile(requested)!==owner.profile)throw new Error('Capsule import targets another DSH profile');
  const id=request.sessionId, cwd=realpathSync(request.workspace);
  const rows=recoveredRows(request.session);
  const first=(await rows.next()).value;
  if(first?.type!=='session'||first.id!==id||first.version!==4||first.cwd!==cwd){
    await rows.return(undefined);
    throw new Error('Imported header does not match this workspace and session');
  }
  const reader=sessionFormatCatalog.createRestore(first,{recovery:'strict',validation:'current'});
  for await(const row of rows)reader.decodeRow(row);
  const artifact=reader.finish();
  // Edit the codec's JSON records. Native SessionEvent also admits values
  // that the durable format cannot encode, such as undefined.
  const records=[...artifact.events];
  let selection:{provider:string;model:string}|undefined;
  if(request.cross){
    const configured=ctx.get('agentDefaultModel')?.currentSelection();
    selection={provider:configured?.provider??'deepseek-official',model:configured?.model??'deepseek-flash'};
    if(!selection.provider||!selection.model)throw new Error('Select a valid Desktop provider and model');
    // Source replay envelopes carry provider-specific signatures. The receiver
    // cannot use them to resume a request on its own model route.
    let title='';
    for await(const batch of eventBatches(records))for(const event of batch){
      const {data}=event;
      if(!title && event.type==='user/message' && eventObject(data) && eventObject(data.source) && data.source.kind==='user')
        title=sessionTitle(data.content);
      if(event.type==='assistant/message'){
        if(!eventObject(data)||!eventObject(data.message))throw new Error('Invalid imported assistant message');
        const source={kind:'model',...selection} satisfies ModelMessageSource;
        records[event.seq]={...event,data:{...data,message:{...data.message,source}}};
      }
    }
    const time=artifact.header.createdAt;
    // The native scanner admits request/header inside an open turn. Bind the
    // receiver's selection to the last real turn, without fabricating a user
    // exchange. Only the closing marker changes sequence number.
    const end=records.pop();
    if(end?.type!=='turn/end')throw new Error('Imported conversation must end at a completed turn');
    const route={reason:'initial',header:{config:selection}} satisfies SessionEvent<'request/header'>['data'];
    const label={title:title||'Imported conversation',messageSeqs:[],source:{kind:'user'}} satisfies SessionEvent<'session/title'>['data'];
    records.push({type:'request/header',seq:records.length,time,data:route});
    records.push({...end,seq:records.length});
    records.push({type:'session/title',seq:records.length,time,data:label});
  }
  // Re-run the physical codec before create(), which can make a session visible.
  // Session.create alone omits some cross-event lifecycle checks.
  const verifier=sessionFormatCatalog.createRestore(first,{recovery:'strict',validation:'current'});
  for await(const batch of eventBatches(records))for(const event of batch)verifier.decodeRow(sessionFormatCatalog.encodeCurrentEvent(event));
  // Current validation runs DSH's Session.fromRestore before persistence.
  const verified=verifier.finish();
  const header=verified.header as unknown as SessionHeader;
  const events=verified.events as unknown as readonly SessionEvent[];
  const cut=SessionLogOffset(verified.inheritedEventCount);
  const workspace=await ctx.workspaceRegistry.create(cwd);
  const existing=await ctx.sessionPersistence.stat(header.id);
  if(existing){
    if(existing.header.cwd!==cwd)throw new Error('Existing session belongs to another workspace');
    const reader=await ctx.sessionPersistence.open(header.id,'read');
    try{
      const saved=await reader.read();
      const incomplete='Incomplete previous import; its session was not registered';
      if(saved.events.length<events.length)throw new Error(incomplete);
      for await(const batch of eventBatches(events))for(const event of batch){
        if(JSON.stringify(saved.events[event.seq])!==JSON.stringify(event))throw new Error(incomplete);
      }
    }finally{await reader.close();}
  }else{
    const writer=await ctx.sessionPersistence.create(header,{inheritedEventCount:cut});
    try{await writer.append(events);await writer.flush();}finally{await writer.close();}
  }
  ctx.get('sessionProjectionCache')?.coldSnapshot(header,cut,events);
  await workspace.attachSession(header.id);
  if(!workspace.sessionIds.includes(header.id))throw new Error('Workspace did not acknowledge the imported session');
  // The sidebar intersects workspace membership with its own session list.
  // A cold persistence write never emits the live agent's session/created.
  const {items}=await ctx.sessionController.list({},new AbortController().signal);
  const summary=items.find(item=>item.sessionId===header.id);
  if(!summary)throw new Error('Desktop session list did not acknowledge the import');
  ctx.emit('api-session/added',summary);
  const location=(await ctx.sessionPersistence.stat(header.id))?.location;
  return {status:'registered',sessionId:id,workspace:cwd,profile:owner.profile,...selection,submittedAt:request.submittedAt,registeredAt:Date.now(),
    session:location?.kind==='jsonl'?location.path:undefined};
}

function profileOwner(ctx:Context):{profile:DshProfile;home:string}{
  const context=ctx.get('profileContext');
  if(!context||typeof context.home!=='string')throw new Error('Capsule DSH imports require an owning profile context');
  return {profile:dshProfile(context.name),home:realpathSync(context.home)};
}
export function installDesktopImports(ctx:Context){
  let register:RegisterDsh|undefined;
  ctx.inject(['workspaceRegistry','sessionController','sessionPersistence'],child=>{
    const profile=child.get('profileContext');
    if(!profile||!['desktop','web'].includes(profile.name))return;
    const owner=profileOwner(child),home=owner.home;
    child.effect(()=>{
      mkdirSync(join(home,'capsule-imports'),{recursive:true,mode:0o700});
      const cancellation=new AbortController();
      const exclusive=<T>(operation:()=>Promise<T>)=>withFileLock(dshImportWriterPath(home),operation,{waitMs:30000,signal:cancellation.signal});
      // The official lock covers rescan, native registration, receipt and removal,
      // so separate profile consumers never race the shared default registry.
      const stop=watchDshImports(home,(job,id)=>registerDesktopSession(child,job,id),message=>child.logger.warn(message),owner.profile,exclusive);
      const direct:RegisterDsh=request=>exclusive(()=>registerDesktopTranscript(child,request));
      register=direct;
      return ()=>{if(register===direct)register=undefined;cancellation.abort();stop();};
    });
  });
  return ()=>register;
}
