import {recordExtension,type NativeExtension} from '../../harness-compatibility.ts';

const settlementFields=new Set(['turn','step','stream','message','usage','interrupted']);

// DSH Chat's input-message definition treats only source.kind=user as human.
// A compaction checkpoint is rendered separately and carries the surviving
// conversation summary. Keep that content when projecting the active surface.
export function dshUserDisposition(message:{role:string;source?:{kind:string}}) {
  const kind=message.source?.kind;
  if (message.role==='user') {
    if (kind==='user') return {};
    if (kind==='compact-checkpoint' || kind==='capsule.compaction-summary') return {capsuleCompactionContext:true};
  }
  return {capsuleHostContext:true};
}

// The v4 codec permits unknown event types only outside the active surface.
export function inspectDshEvent(event:Record<string,any>, known:ReadonlySet<string>, extensions:{nativeExtensions?:NativeExtension[]}) {
  if (!known.has(event.type)) {
    if (event.ignorable!==true) throw new Error('DSH format v4 contains unknown event type '+event.type);
    if (event.surfaceOp!==undefined || event.sourceEventSeqs!==undefined) throw new Error('Unknown DSH event changes the conversation surface');
    recordExtension(extensions,'ignorable-event');
  }
  if (event.type==='assistant/message' && record(event.data) && Object.keys(event.data).some(key=>!settlementFields.has(key)))
    recordExtension(extensions,'message-metadata');
}

// Record-local checks in Session.assertCurrentLlmShape at DSH 39163dd30f703a79079e2d2446545cff3c453738.
// Message/surface admission uses its public adoptSessionEvent. These remaining
// seed-only checks are private upstream and are reproduced against that pin.
// Source is MIT, DeepSeek 2026, packages/core/session/src/index.ts.

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function assertDshRestorationFields(event: { type: string; seq: number; data: unknown }): void {
  if (!Number.isSafeInteger(event.seq) || event.seq < 0 || Object.is(event.seq, -0))
    throw new Error('DSH event has invalid sequence');
  const data = record(event.data) ? event.data : undefined;
  if (event.type === 'request/header') {
    const header = record(data?.header) ? data.header : undefined;
    const config = record(header?.config) ? header.config : undefined;
    if (typeof config?.provider !== 'string' || !config.provider || typeof config.model !== 'string' || !config.model) {
      throw new Error(`DSH request/header at ${event.seq} lacks provider/model`);
    }
    if (
      config.reasoningEffort !== undefined &&
      (typeof config.reasoningEffort !== 'string' || !config.reasoningEffort)
    ) {
      throw new Error(`DSH request/header at ${event.seq} has invalid reasoningEffort`);
    }
    const defaults = header?.adapterDefaults;
    if (
      defaults !== undefined &&
      (!record(defaults) ||
        Object.keys(defaults).some((key) => key !== 'reasoningEffort' && key !== 'maxTokens') ||
        Object.values(defaults).some((value) => value !== true) ||
        (defaults.reasoningEffort === true && config.reasoningEffort === undefined) ||
        (defaults.maxTokens === true && config.maxTokens === undefined))
    ) {
      throw new Error(`DSH request/header at ${event.seq} has invalid adapterDefaults`);
    }
    const reason = data?.reason;
    if (reason !== 'initial' && reason !== 'resume' && reason !== 'change' && reason !== 'series') {
      throw new Error(`DSH request/header at ${event.seq} has invalid reason`);
    }
    if (data?.startsSeries !== undefined && data.startsSeries !== true) {
      throw new Error(`DSH request/header at ${event.seq} has invalid startsSeries`);
    }
  }
  if (event.type === 'assistant/message' || event.type === 'assistant/attempt') {
    const valid = (value: unknown) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && !Object.is(value, -0);
    if (!valid(data?.turn) || !valid(data?.step) || !Array.isArray(data?.stream)) {
      throw new Error(`DSH ${event.type} at ${event.seq} has invalid settlement fields`);
    }
  }
}

// The last inherited end-seed marker separates a fork from all its ancestors.
// A seeded log can itself contain earlier markers. The boundary is a log offset.
export function dshInheritedCount(seeded:unknown,events:Iterable<{type?:unknown;seq?:unknown;data?:unknown}>){
  if(!seeded)return 0;
  let cut:number|undefined;
  for(const event of events){
    if(event.type==='session/end-seed' && record(event.data) && event.data.inherited===true && typeof event.seq==='number')
      cut=event.seq;
  }
  if(cut===undefined)throw new Error('Seeded image is missing its inherited history marker');
  return cut;
}

export function rebindDshOwner(event:{type?:unknown;seq?:unknown;data?:unknown},cut:number,source:string,target:string){
  if(typeof event.seq!=='number'||event.seq<cut||!record(event.data)||event.data.sessionId!==source)return;
  // Older delivery formats retain their original coordinates. Other session
  // references (e.g. subagent identities and tool inputs) are not ownership.
  if(event.type==='feedback/message-put'||event.type==='feedback/message-delete'||
    event.type==='session-log-deepseek/delivery-accepted' && event.data.sessionFormatVersion===4)
    event.data.sessionId=target;
}
