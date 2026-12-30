// Both Pi capture paths use the pinned host's projection functions.
import {writeFileSync} from 'node:fs';
import {recordExtension, type NativeExtension} from './harness-compatibility.ts';
import {boundedJson} from './session-io.ts';
import type {CaptureSpool,ProjectionDisposition} from './sessions/spool.ts';

// The indexed reader also checks off-branch record types: publishing a native
// plane must not silently retain an unknown context-changing barrier.
const entryTypes=new Set(['message','thinking_level_change','model_change','usage','compaction','branch_summary',
  'custom','custom_message','context_edit','label','session_info']);
const assistantFields=new Set(['role','content','api','provider','model','responseModel','responseId','providerThinkingLevel',
  'thinkingLevel','diagnostics','usage','stopReason','deferred','errorMessage','rawStopReason','endTurn','timestamp','durationMs']);

const usageFields=new Set(['type','id','parentId','timestamp','kind','provider','model','usage','note']);

export function inspectPiEntry(entry:Record<string,any>, extensions:{nativeExtensions?:NativeExtension[]}) {
  if (!entryTypes.has(entry.type)) throw new Error('Unsupported Pi session entry type: '+String(entry.type));
  if (entry.type==='usage' && Object.keys(entry).some(key=>!usageFields.has(key))) recordExtension(extensions,'telemetry-event');
  if (entry.type!=='message') return;
  const msg=entry.message;
  if (msg?.role==='assistant') {
    if (Object.keys(msg).some(key=>!assistantFields.has(key))) recordExtension(extensions,'message-metadata');
    if (Array.isArray(msg.content) && msg.content.some((part:any)=>part?.type==='toolCall' &&
        (typeof part.id!=='string' || !part.id))) throw new Error('Pi tool call lacks a pairing id');
  }
  if (msg?.role==='toolResult' && (typeof msg.toolCallId!=='string' || !msg.toolCallId)) {
    throw new Error('Pi tool result lacks a pairing id');
  }
}

export interface PiProjection {
  harnessVersion:string;
  projectContextEntry(entry:any, edit?:any):any[];
  convertToLlm(messages:any[]):any[];
  getCurrentSystemMessage(messages:any[]):any;
  getSystemMessageText(message:any):string;
}

// Keep UI disposition alongside the unmodified provider projection. Hidden
// extension messages and semantic compaction summaries have different roles
// when another harness reconstructs the user's conversation.
export function piUserDisposition(source:{role:string;display?:boolean;customType?:string}) {
  if (source.role==='compactionSummary' || source.role==='branchSummary' ||
      (source.role==='custom' && source.customType==='capsule.compaction-summary')) return {capsuleCompactionContext:true};
  if (source.role==='custom' && !source.display) return {capsuleHostContext:true};
  return {};
}

export class PiView {
  private system:any;
  private lastConversation:any;
  private model:Record<string,unknown>={};
  private thinkingLevel='off';

  constructor(private readonly api:PiProjection, private readonly emit:(message:any,disposition?:ProjectionDisposition)=>void) {}

  // On compacted trees, model selection includes ancestors preceding firstKeptEntryId.
  observe(entry:any) {
    if (entry.type==='thinking_level_change') this.thinkingLevel=entry.thinkingLevel;
    else if (entry.type==='model_change') this.model={provider:entry.provider,modelId:entry.modelId};
    else if (entry.type==='message' && entry.message.role==='assistant')
      this.model={provider:entry.message.provider,modelId:entry.message.model};
  }

  project(entry:any, edit?:any) {
    for (const original of this.api.projectContextEntry(entry,edit)) {
      if (['user','assistant','toolResult'].includes(original.role)) this.lastConversation=original;
      // convertToLlm maps or drops a single message at a time at the pinned revision.
      for (const message of this.api.convertToLlm([original])) {
        if (message.role==='system') {
          this.system=this.api.getCurrentSystemMessage(this.system ? [this.system,message] : [message]);
          if (this.system) boundedJson(this.system,'Current system state');
        }
        this.emit(message,message.role==='user'?piUserDisposition(original):undefined);
      }
    }
  }

  finish(spool:CaptureSpool,unanswered=false) {
    const last=this.lastConversation;
    if (unanswered && last?.role!=='user')throw new Error('Missing selected Pi question');
    if (last && !unanswered && (last.role!=='assistant' || last.content.some((block:any)=>block.type==='toolCall')))
      throw new Error('Pi session is between turn checkpoints, retry after the turn completes');
    const header={effectiveSystem:this.system ? this.api.getSystemMessageText(this.system) : ''};
    writeFileSync(spool.headerPath,boundedJson(header,'View header'),{flag:'wx',mode:0o600});
    writeFileSync(spool.modelPath,boundedJson({...this.model,thinkingLevel:this.thinkingLevel},'Model state'),{flag:'wx',mode:0o600});
    spool.harnessVersion=this.api.harnessVersion;
    spool.notes.push('Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.');
  }
}
