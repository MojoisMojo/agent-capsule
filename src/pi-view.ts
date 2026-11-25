// Both Pi capture paths use the pinned host's projection functions.
import {writeFileSync} from 'node:fs';
import {boundedJson} from './session-io.ts';
import type {CaptureSpool} from './session-spool.ts';

export interface PiProjection {
  harnessVersion:string;
  projectContextEntry(entry:any, edit?:any):any[];
  convertToLlm(messages:any[]):any[];
  getCurrentSystemMessage(messages:any[]):any;
  getSystemMessageText(message:any):string;
}

export class PiView {
  private system:any;
  private lastConversation:any;
  private model:Record<string,unknown>={};
  private thinkingLevel='off';

  constructor(private readonly api:PiProjection, private readonly emit:(message:any)=>void) {}

  // On compacted trees, model selection includes ancestors preceding firstKeptEntryId.
  observe(entry:any) {
    if (entry.type==='thinking_level_change') this.thinkingLevel=entry.thinkingLevel;
    else if (entry.type==='model_change') this.model={provider:entry.provider,modelId:entry.modelId};
    else if (entry.type==='message' && entry.message.role==='assistant')
      this.model={provider:entry.message.provider,modelId:entry.message.model};
  }

  project(entry:any, edit?:any) {
    const projected=this.api.projectContextEntry(entry,edit);
    for (const message of projected)
      if (['user','assistant','toolResult'].includes(message.role)) this.lastConversation=message;
    for (const message of this.api.convertToLlm(projected)) {
      if (message.role==='system') {
        this.system=this.api.getCurrentSystemMessage(this.system ? [this.system,message] : [message]);
        if (this.system) boundedJson(this.system,'Current system state');
      }
      this.emit(message);
    }
  }

  finish(spool:CaptureSpool) {
    const last=this.lastConversation;
    if (last && (last.role!=='assistant' || last.content.some((block:any)=>block.type==='toolCall')))
      throw new Error('Pi session is between turn checkpoints, retry after the turn completes');
    const header={effectiveSystem:this.system ? this.api.getSystemMessageText(this.system) : ''};
    writeFileSync(spool.headerPath,boundedJson(header,'View header'),{flag:'wx',mode:0o600});
    writeFileSync(spool.modelPath,boundedJson({...this.model,thinkingLevel:this.thinkingLevel},'Model state'),{flag:'wx',mode:0o600});
    spool.harnessVersion=this.api.harnessVersion;
    spool.notes.push('Captured persisted branch leaf; runtime-only prompt overrides require an explicit view.');
  }
}
