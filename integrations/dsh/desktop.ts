import {readFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {homedir} from 'node:os';
import {sessionFormatCatalog} from '@deepseek-ai/dsh-session-format-catalog';
import {SessionLogOffset,type SessionEvent,type SessionHeader} from '@deepseek-ai/dsh-session';
import {sessionTitle} from '../../src/desktop-text.ts';
import {rowsFromFile} from '../../src/session-io.ts';
import {watchDshImports,type DshReceipt} from '../../src/dsh-inbox.ts';
import type {Context} from '@deepseek-ai/cordis';

// Use the same cold-import sequence as upstream deepseek-chat-import. Native
// Persistence owns the codec, frame boundaries, lease and projection cache.
export async function registerDesktopSession(ctx:Context,job:string,id:string):Promise<DshReceipt>{
  const request=JSON.parse(readFileSync(join(job,'request.json'),'utf8'));
  if(request.version!==1||typeof request.cross!=='boolean'||!isAbsolute(request.workspace))throw new Error('Invalid Capsule import request');
  const cwd=realpathSync(request.workspace);
  const rows=rowsFromFile(join(job,'session.jsonl'));
  const first=rows.next().value;
  if(first?.type!=='session'||first.id!==id||first.version!==4||first.cwd!==cwd)throw new Error('Imported header does not match this workspace and session');
  const reader=sessionFormatCatalog.createRestore(first,{recovery:'strict',validation:'current'});
  for(const row of rows)reader.decodeRow(row);
  const artifact=reader.finish();
  const header=artifact.header as unknown as SessionHeader;
  const events=[...artifact.events] as unknown as SessionEvent[];
  const cut=SessionLogOffset(artifact.inheritedEventCount);
  let selection:{provider:string;model:string}|undefined;
  if(request.cross){
    const configured=ctx.get('agentDefaultModel')?.currentSelection();
    selection={provider:configured?.provider??'deepseek-official',model:configured?.model??'deepseek-flash'};
    if(!selection.provider||!selection.model)throw new Error('Select a valid Desktop provider and model');
    // Source replay envelopes carry provider-specific signatures. The receiver
    // cannot use them to resume a request on its own model route.
    for(const event of events){
      if(event.type==='assistant/message')events[event.seq]={...event,data:{...event.data,message:{...event.data.message,source:{kind:'model',...selection}}}};
    }
    const time=header.createdAt;
    const append=(type:string,data:unknown)=>events.push({type,seq:events.length,time,data} as SessionEvent);
    const turn=Number(events.findLast(event=>event.type==='turn/start')?.data.turn??0)+1;
    append('turn/start',{turn});append('step/start',{turn,step:1});
    append('request/header',{reason:'initial',header:{config:selection}});
    append('step/end',{turn,step:1});append('turn/end',{turn,reason:{kind:'completed'}});
    let title='';
    for(const event of events){
      if(event.type==='user/message' && event.data.source.kind==='user')title=sessionTitle(event.data.content);
      if(title)break;
    }
    append('session/title',{title:title||'Imported conversation',messageSeqs:[],source:{kind:'user'}});
  }
  // Re-run the physical codec before create(), which can make a session visible.
  // Session.create alone omits some cross-event lifecycle checks.
  const verifier=sessionFormatCatalog.createRestore(first,{recovery:'strict',validation:'current'});
  for(const event of events)verifier.decodeRow(sessionFormatCatalog.encodeCurrentEvent(event));
  verifier.finish();
  const workspace=await ctx.workspaceRegistry.create(cwd);
  const existing=await ctx.sessionPersistence.stat(header.id);
  if(existing){
    if(existing.header.cwd!==cwd)throw new Error('Existing session belongs to another workspace');
    const reader=await ctx.sessionPersistence.open(header.id,'read');
    try{
      const saved=await reader.read();
      if(saved.events.length<events.length||events.some((e,i)=>JSON.stringify(saved.events[i])!==JSON.stringify(e)))throw new Error('Incomplete previous import; its session was not registered');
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
  return {status:'registered',sessionId:id,workspace:cwd,...selection,submittedAt:request.submittedAt,registeredAt:Date.now(),
    session:location?.kind==='jsonl'?location.path:undefined};
}

export function installDesktopImports(ctx:Context){
  ctx.inject(['workspaceRegistry','sessionController'],child=>{
    const profile=child.get('profileContext');
    if(profile && profile.name!=='desktop')return;
    const home=profile?.home || process.env.DSH_HOME || join(homedir(),'.dsh');
    child.effect(()=>watchDshImports(home,(job,id)=>registerDesktopSession(child,job,id),message=>child.logger.warn(message)));
  });
}
