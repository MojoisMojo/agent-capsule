import {t3Provider} from '../../harnesses/t3code/target.ts';
import {codexShellResults} from '../../harnesses/codex/shell-trace.ts';
import {codexBuiltinName} from '../../harnesses/codex/builtins.ts';
import {createHash} from 'node:crypto';
import {defaultBuiltinTools, translateBuiltinCall, translateBuiltinResult, type BuiltinCallMapping} from '../../tool-dialects.ts';
import type {Harness, Json, RecordValue} from '../../types.ts';
import type {MigrationState} from '../../migration-state.ts';
import {declarationIsNative} from '../../tool-provenance.ts';
import {relocateBuiltinPaths,type ToolPathBindings} from '../tools/paths.ts';
import {codexArtifactMedia} from '../../harnesses/codex/artifact-media.ts';
import {MAX_SESSION_RECORD_BYTES} from '../../session-io.ts';

export interface ToolHandoff {
  version: 1;
  sourceHarness: Harness;
  targetHarness: Harness;
  workspace: string;
  platformNotice?: string;
  sourceModel?:string;
  rewriteBuiltins: boolean;
  availableTargetTools: string[];
  toolMap: {source: string; target: string[]; category: string}[];
  state?: MigrationState;
  notice?: string;
  unavailableMedia?: {type:string;sha256:string;archive:string;reason?:string}[];
  readableMedia?: {type:string;mimeType:string;sha256:string;archive:string}[];
}

export interface ConversionOptions extends ToolPathBindings {
  desktopImportTime?:string;
  /** Read-only preflight of the replayable source view, before conversion. */
  codexImportedContextOnly?:boolean;
  sourceHarness?: Harness;
  rewriteBuiltins?: boolean;
  availableTargetTools?: readonly string[];
  sourceBuiltinTools?: readonly string[];
  sourceCustomTools?: readonly string[];
  sourceToolProvenance?: string;
  state?: MigrationState;
  handoff?: ToolHandoff;
  sourceArchive?: string;
  artifactRoot?:string;
}

export function targetBuiltinTools(harness: Harness, declared?: readonly string[]): string[] {
  if (declared) {
    if (declared.some(name => !name || /\s/.test(name)) || new Set(declared).size !== declared.length) {
      throw new Error('Target tool names must be unique nonempty identifiers');
    }
    return [...declared];
  }
  return [...defaultBuiltinTools(harness)];
}

function contentBlocks(value: Json): RecordValue[] {
  return typeof value === 'string' ? [{type:'text',text:value}] : value as RecordValue[];
}

function auditId(value: string): string {
  return value.length <= 128 ? value : createHash('sha256').update(value).digest('hex');
}

function archivedName(name:string){
  return /^[a-zA-Z0-9_-]{1,64}$/.test(name)?name:'archived_tool';
}

/** Translate one message body at a time and retain only unresolved tool calls. */
export function* rewriteToolMessages(messages: Iterable<RecordValue>, source: Harness, target: Harness,
  cwd: string, changes: string[], options: ConversionOptions): Generator<RecordValue> {
  if(target==='t3code')target=t3Provider(source);
  const pending = new Map<string,{mapping: BuiltinCallMapping; ids: string[]; validationError?:string}>();
  const targetNames = targetBuiltinTools(target,options.availableTargetTools);
  const sourceNames = options.sourceBuiltinTools && options.sourceToolProvenance!=='schema-inferred'
    ? new Set(options.sourceBuiltinTools) : undefined;
  const customNames = new Set(options.sourceCustomTools??[]);
  const seen = new Set<string>();
  const audit = (id: string, messages: string[]) => {
    for (const message of messages) changes.push(`Tool ${source}->${target} ${auditId(id)} ${message}`);
  };
  for (const original of messages) {
    let unavailableMedia = false;
    let projectedMedia=false,mediaBytes=0;
    const sourceContent = Array.isArray(original.content) ? original.content.map(block=>{
      if (!block || typeof block!=='object' || Array.isArray(block)) return block;
      const type = String(block.type);
      const accepted = type==='text' || (original.role==='assistant' && ['thinking','toolCall'].includes(type));
      if (accepted) return block;
      const artifact=source==='antigravity'&&target==='codex'&&options.artifactRoot
        ?codexArtifactMedia(block,original.role,options.artifactRoot):undefined;
      if(artifact?.image){
        mediaBytes+=artifact.image.data.length;
        if(mediaBytes<=MAX_SESSION_RECORD_BYTES/2){
          projectedMedia=true;
          if(options.handoff)(options.handoff.readableMedia??=[]).push({type,mimeType:artifact.image.mimeType,sha256:artifact.sha256!,archive:artifact.archive});
          if(artifact.image.mimeType!==block.mimeType)changes.push(`Image encoding normalized to ${artifact.image.mimeType}; original media metadata retained in the source archive.`);
          return artifact.image;
        }
        artifact.reason='Images in this message exceed the supported inline size';
      }
      unavailableMedia = true;
      const hash = createHash('sha256').update(JSON.stringify(block)).digest('hex');
      const archive = artifact?.archive??options.sourceArchive??'the original source native capture';
      options.handoff?.unavailableMedia?.push({type,sha256:hash,archive,...(artifact?.reason?{reason:artifact.reason}:{})});
      changes.push(`Unsupported ${source} content block ${type} retained in ${archive}, SHA-256 ${hash}; target-native reloading required.`);
      return {type:'text',text:`[Imported ${source} ${type} content requires target-native reloading. Retained in ${archive}. ${artifact?.reason?artifact.reason+'. ':''}SHA-256 ${hash}.]`};
    }) : original.content;
    const message: RecordValue = unavailableMedia||projectedMedia ? {...original,content:sourceContent,
      ...(unavailableMedia&&original.role==='toolResult'?{isError:true}:{})} : original;
    if (message.role === 'system') {
      if (!sourceNames && Array.isArray(message.toolsAdded)) for (const declaration of message.toolsAdded) {
        if (!declaration || typeof declaration!=='object' || Array.isArray(declaration) || typeof declaration.name!=='string') continue;
        if (declarationIsNative(source,declaration)) customNames.delete(declaration.name);
        else customNames.add(declaration.name);
      }
      if (message.toolsAdded !== undefined || message.toolsRemoved !== undefined) {
        const {toolsAdded: _added, toolsRemoved: _removed, ...rest} = message;
        changes.push('Historical source tool declarations omitted from the target loadout; target registry supplies executable schemas.');
        yield rest;
      } else yield message;
      continue;
    }
    if (message.role === 'assistant') {
      const content: RecordValue[] = [];
      for (const block of contentBlocks(message.content)) {
        if (block.type !== 'toolCall') {content.push(block);continue;}
        const rawName = String(block.name);
        const builtin = source==='codex' && !customNames.has(rawName) ? codexBuiltinName(rawName) : undefined;
        const name = builtin ?? rawName;
        const id = String(block.id);
        if (pending.has(id)) throw new Error('Historical tool call IDs must be unique while unresolved');
        let mapping: BuiltinCallMapping;
        let validationError: string | undefined;
        // A syntax error is a corrupt record. A schema error can be a legitimate
        // failed historical invocation, whose paired result determines admission.
        const args = typeof block.arguments === 'string' ? JSON.parse(block.arguments) : block.arguments;
        try {
          if (((sourceNames && !builtin && !sourceNames.has(name)) || customNames.has(name))
            && !/delete|destroy|erase|wipe|sudo|deploy|permission/i.test(name)) {
            if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be a JSON object');
            if (source==='antigravity'||(source==='codex'||target==='codex'||source==='claude'||target==='claude')&&!targetNames.includes(name)) {
              mapping={source,target,sourceName:name,operation:'source-only',category:'unmappable',calls:[],
                audit:['Source registration is unavailable on this receiver.'],result:{kind:'passthrough'}};
            } else mapping = {source,target,sourceName:name,operation:'custom',category:'custom',
              calls:[{name:name,args:args as RecordValue}],audit:['Explicit custom tool provenance retained.'],result:{kind:'passthrough'}};
          } else {
            const paths = args && typeof args==='object'&&!Array.isArray(args)
              ? relocateBuiltinPaths(source,name,args as RecordValue,cwd,options):undefined;
            if(paths?.unavailable)mapping={source,target,sourceName:name,operation:'source-path-binding',category:'unmappable',calls:[],
              audit:[...paths.audit,paths.unavailable],visibleText:paths.unavailable,result:{kind:'passthrough'}};
            else {
              mapping = translateBuiltinCall(source,target,name,paths?.args??args,{...options,cwd,availableTargetTools:targetNames});
              if(paths?.audit.length)mapping.audit.push(...paths.audit);
            }
          }
        } catch (error) {
          validationError = error instanceof Error ? error.message : String(error);
          mapping = {source,target,sourceName:String(block.name),operation:'failed-source-call',category:'unmappable',calls:[],
            audit:['Historical source argument validation failed; paired error result is required.'],
            visibleText:`Historical ${source} tool ${block.name} had invalid arguments and is retained with its paired source error.`,result:{kind:'passthrough'}};
        }
        const ids = mapping.calls.map((_call,index) => mapping.calls.length === 1 ? id : `${id}:agent-go:${index}`);
        pending.set(id,{mapping,ids,validationError});
        audit(id,mapping.audit);
        const mapKey = JSON.stringify([mapping.sourceName,mapping.calls.map(call=>call.name),mapping.category]);
        if (!seen.has(mapKey)) {
          options.handoff?.toolMap.push({source:mapping.sourceName,target:mapping.calls.map(call=>call.name),category:mapping.category});
          seen.add(mapKey);
        }
        if (!mapping.calls.length) {
          // Keep source-only actions in the native tool lane. This historical
          // record does not register a receiver tool. Arguments and results can
          // contain the only copy of context fetched from another conversation.
          content.push({type:'toolCall',id,name:archivedName(mapping.sourceName),arguments:args});
          continue;
        }
        for (const [index,call] of mapping.calls.entries()) {
          const translated: RecordValue = {...block,id:ids[index],name:call.name,arguments:call.args};
          if (mapping.category !== 'custom') {
            delete translated.thoughtSignature;
            delete translated.namespace;
          }
          content.push(translated);
        }
      }
      yield {...message,content,...(!content.some(block=>block.type==='toolCall')&&message.stopReason==='toolUse'?{stopReason:'stop'}:{})};
      continue;
    }
    if (message.role === 'toolResult') {
      const id = String(message.toolCallId);
      const call = pending.get(id);
      if (!call) throw new Error('Tool result has no matching historical call');
      pending.delete(id);
      if (call.validationError && original.isError !== true) throw new Error(`Invalid successful historical tool call ${auditId(id)} ${call.validationError}`);
      const translated = translateBuiltinResult(call.mapping,contentBlocks(message.content),message.isError === true,
        {details:message.details,meta:message.meta});
      audit(id,translated.audit);
      if (!call.ids.length) {
        yield {...message,toolName:archivedName(call.mapping.sourceName)};
      } else if(call.mapping.result.kind==='codex-desktop-shell'||call.mapping.result.kind==='codex-desktop-stdout'){
        const results=codexShellResults(contentBlocks(message.content),call.ids.length,message.isError===true,
          call.mapping.result.kind==='codex-desktop-stdout');
        for(const [index,result] of results.entries())yield {...message,toolCallId:call.ids[index],details:result.details,
          toolName:call.mapping.calls[index].name,content:[{type:'text',text:result.text}],isError:result.error};
      } else for (const [index,targetId] of call.ids.entries()) {
        yield {...message,toolCallId:targetId,toolName:call.mapping.calls[index].name,content:translated.content,
          ...(translated.isError===undefined?{}:{isError:translated.isError})};
      }
      continue;
    }
    yield message;
  }
  if (pending.size) throw new Error('Historical tool calls remain unresolved');
}

export function handoffNotice(handoff: ToolHandoff): string {
  const mappings = handoff.toolMap.filter(item=>item.category!=='custom').map(item=>
    `${item.source} -> ${item.target.length?item.target.join(', '):'historical record only'}`);
  const unavailable = handoff.toolMap.filter(item=>item.category==='unmappable'||item.category==='stateful').map(item=>item.source);
  const custom = handoff.toolMap.filter(item=>item.category==='custom').map(item=>item.source);
  const text = [
    '[Capsule environment handoff]',
    `Session moved from ${handoff.sourceHarness} to ${handoff.targetHarness}.`,
    ...(handoff.sourceModel ? ['Historical source model: '+handoff.sourceModel+'. DSH uses the receiving Desktop model selection.'] : []),
    ...(handoff.platformNotice ? [handoff.platformNotice] : []),
    `Workspace: ${handoff.workspace}.`,
    `Use the receiving host’s tools: ${handoff.availableTargetTools.join(', ')}.`,
    ...(!handoff.rewriteBuiltins ? ['Historical tool rewriting disabled.'] : []),
    ...(mappings.length ? ['Tool dialect mapping',...mappings] : []),
    ...(unavailable.length ? [`Source-host tools unavailable here are ${unavailable.join(', ')}. Their historical activity remains in the tool history.`] : []),
    ...(custom.length ? [`Custom tool history ${custom.join(', ')} retains its source contract. Target registrations and the current schemas determine executable availability.`] : []),
    'Read the current file before matching an edit.',
  ];
  if (handoff.state?.todos !== null && handoff.state?.todos !== undefined) {
    text.push('Source checkpoint task progress',JSON.stringify(handoff.state.todos),
      'This checkpoint list preserves the recorded statuses. Continue the pending work using the target host tools.');
  }
  if (handoff.unavailableMedia?.length) {
    text.push('Some source media payloads require target-native reloading. See unavailableMedia for their archive locations and SHA-256 references.');
  }
  if(handoff.readableMedia?.length)text.push('Supported images are embedded in the target model input. Their files remain archived separately; see readableMedia.');
  handoff.notice = text.join('\n');
  return handoff.notice;
}
