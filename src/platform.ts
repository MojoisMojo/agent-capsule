import {createHash} from 'node:crypto';
import type {MigrationTodo} from './migration-state.ts';
import type {Harness, HostPlatform, RecordValue} from './types.ts';

export function platformTransition(source?: HostPlatform) {
  const target: HostPlatform = {os:process.platform, arch:process.arch};
  const changed = !!source && (target.os !== source.os || target.arch !== source.arch);
  const notice = changed
    ? `[Capsule host change] This workspace moved from ${source.os}/${source.arch} to ${target.os}/${target.arch}. Commands run with the receiving host's executables, environment and permissions.`
    : undefined;
  return {source:source??null, target, changed, ...(notice?{notice}:{})};
}

/** Delivery metadata belongs to the receiving host's context lane. Never manufacture an assistant reply. */
export function* appendPlatformNotice(rows: Iterable<RecordValue>, notice: string|undefined, harness: Harness,
  image: string, todos?: MigrationTodo[]|null): Generator<RecordValue> {
  const checklist=todos?.length ? 'Current checkpoint tasks: '+JSON.stringify(todos) : undefined;
  if (!notice && !checklist) { yield* rows; return; }
  const text=[notice,checklist].filter(Boolean).join('\n');
  const content=[{type:'text',text}];
  const digest=createHash('sha256').update(image).update('\0').update(text).digest('hex');
  const id='capsule-context-'+digest.slice(0,32);
  let leaf:string|null=null, lastClaude:RecordValue|undefined;
  let seq=0, turn=0, time=0, taskState:RecordValue['todos']|undefined;
  for(const row of rows) {
    yield row;
    if(harness==='pi' && row.type!=='session' && typeof row.id==='string') leaf=row.id;
    if(harness==='claude' && !row.isSidechain && typeof row.uuid==='string') lastClaude=row;
    if(harness==='dsh') {
      if(typeof row.seq==='number') seq=row.seq+1;
      if(typeof row.time==='number') time=row.time;
      const data=row.data as RecordValue|undefined;
      if(row.type==='turn/start'){turn=Number(data!.turn);taskState=undefined;}
      if(row.type==='todo/write') taskState=data?.todos;
    }
  }
  const timestamp='2000-01-01T00:00:00.000Z';
  if(harness==='pi') {
    yield {type:'custom_message',id,parentId:leaf,timestamp,customType:'capsule:checkpoint',display:false,content};
  } else if(harness==='codex') {
    if(notice) yield {timestamp,type:'response_item',payload:{type:'message',role:'developer',content:[{type:'input_text',text:notice}]}};
    // Task descriptions are source data with user-level authority. A context
    // response item without a user_message event stays out of the chat lane.
    if(checklist) yield {timestamp,type:'response_item',payload:{type:'message',role:'user',
      content:[{type:'input_text',text:'<environment_context>\n'+checklist+'\n</environment_context>'}]}};
  } else if(harness==='claude') {
    if(!lastClaude)throw new Error('Cannot add receiver context to a Claude transcript without a main branch');
    const uuid=[digest.slice(0,8),digest.slice(8,12),'8'+digest.slice(13,16),'a'+digest.slice(17,20),digest.slice(20,32)].join('-');
    yield {type:'user',uuid,parentUuid:lastClaude.uuid,sessionId:lastClaude.sessionId,cwd:lastClaude.cwd,version:lastClaude.version,
      timestamp,isSidechain:false,isMeta:true,userType:'external',message:{role:'user',content}};
  } else {
    turn++;
    const step=1;
    const event=(type:string,data:RecordValue):RecordValue=>({type,data,seq:seq++,time});
    yield event('turn/start',{turn});
    yield event('step/start',{turn,step});
    yield {...event('user/message',{id,role:'user',source:{kind:'plugin:capsule',form:'notice',summary:'Imported checkpoint context'},content}),surfaceOp:'append'};
    yield event('step/end',{turn,step});
    // DSH resets its task state on turn/start. Retain the last real snapshot.
    if(taskState!==undefined)yield event('todo/write',{todos:taskState});
    yield event('turn/end',{turn,reason:{kind:'completed'}});
  }
}
