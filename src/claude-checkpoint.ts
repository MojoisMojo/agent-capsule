import {closeSync,openSync,writeFileSync} from 'node:fs';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {DatabaseSync} from './sqlite.ts';
import {assertStamp,MAX_SESSION_RECORD_BYTES,rowsFromFile,stamp,writeAll,writeJsonRows} from './session-io.ts';
import {claudeProjectDirectory,rewriteClaudeArchive} from './claude-transcript.ts';
import {versionTier} from './harness-compatibility.ts';
import type {CaptureSpool} from './session-spool.ts';
import type {RecordValue,Json} from './types.ts';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const auxiliary = new Set(['queue-operation','atis-latch','cost-state','mode','tools-used','last-prompt','custom-title',
  'api-request-blob','api-request-shape','api-request']);
function record(value:unknown): value is RecordValue {
  return !!value && typeof value==='object' && !Array.isArray(value);
}
function fail(reason:string): never {throw new Error('Invalid or unsupported Claude checkpoint: '+reason);}

export function validateClaudeRow(row:unknown): asserts row is RecordValue {
  if (!record(row) || typeof row.type !== 'string' || typeof row.sessionId !== 'string' || !uuid.test(row.sessionId))
    fail('session envelope');
  if (auxiliary.has(row.type)) return;
  const compact=row.type==='system' && row.subtype==='compact_boundary';
  if (compact && (row.parentUuid!==null || typeof row.logicalParentUuid!=='string' || !uuid.test(row.logicalParentUuid) ||
      !record(row.compactMetadata) || !['manual','auto'].includes(String(row.compactMetadata.trigger)))) {
    fail('invalid compaction boundary');
  }
  if (!compact && !['user','assistant','attachment'].includes(row.type)) fail('unrecognized history boundary '+row.type);
  if (typeof row.uuid !== 'string' || !uuid.test(row.uuid) || (row.parentUuid !== null && (typeof row.parentUuid !== 'string' || !uuid.test(row.parentUuid))) ||
      typeof row.cwd !== 'string' || !isAbsolute(row.cwd) || typeof row.version !== 'string' || versionTier('claude',row.version)==='unsupported')
    fail('message identity, workspace or producer version');
  if (!compact && row.type !== 'attachment' && (!record(row.message) || row.message.role !== row.type)) fail('message role');
}

// A quota rejection has no assistant completion. Only the pinned native
// terminal marker following one fresh, tool-free user turn is eligible.
// The failed request archive supplies the still-unanswered user intent.
export class ClaudeRateLimitBoundary {
  private phase: 'idle'|'completed'|'user' = 'idle';
  private parent?: string;
  private text?: string;
  private archive?: string;
  private previousText?: string;
  accepted?: {leaf:string;requestId:string;userText:string;previousText:string};

  observe(row:RecordValue):void {
    if (row.isSidechain) return;
    if (row.type==='api-request' && this.phase==='user') {
      if (this.archive || typeof row.id!=='string' || !record(row.thread) || row.thread.type!=='none') this.phase='idle';
      else this.archive=row.id;
      return;
    }
    if (!['assistant','user','attachment'].includes(String(row.type))) return;
    this.accepted=undefined;
    if (row.parentUuid!==this.parent) this.phase='idle';
    this.parent=String(row.uuid);
    if (row.type==='attachment') return;
    const msg=row.message;
    if (!record(msg)) {this.phase='idle';return;}
    if (row.type==='user' && this.phase==='completed' && typeof msg.content==='string' && msg.content.length) {
      this.phase='user';this.text=msg.content;this.archive=undefined;return;
    }
    if (row.type==='assistant' && this.phase==='user' && this.text && this.archive && this.previousText &&
        row.isApiErrorMessage===true && row.apiErrorStatus===429 && row.error==='rate_limit' &&
        row.apiErrorType==='rate_limit_error' && row.failedResponseHadNoToolCall===true &&
        !row.requestRef && msg.stop_reason==='stop_sequence' &&
        Array.isArray(msg.content) && msg.content.every(block=>record(block)&&block.type==='text')) {
      this.accepted={leaf:this.parent,requestId:this.archive,userText:this.text,previousText:this.previousText};
    }
    this.phase=row.type==='assistant' && !row.isApiErrorMessage && msg.stop_reason==='end_turn' &&
      typeof row.requestRef==='string' ? 'completed' : 'idle';
    const blocks=Array.isArray(msg.content)?msg.content:[];
    const finalBlock=blocks.at(-1);
    this.previousText=this.phase==='completed' && record(finalBlock) && finalBlock.type==='text' && typeof finalBlock.text==='string' ? finalBlock.text : undefined;
    this.text=undefined;this.archive=undefined;
  }
}

export function projectClaudeMessage(wire:RecordValue, pending:Map<string,string>, emit:(r:RecordValue)=>void) {
  const role=wire.role;
  if (role!=='user' && role!=='assistant') fail('wire role');
  const parts=typeof wire.content==='string' ? [{type:'text',text:wire.content}] : wire.content;
  if (!Array.isArray(parts)) fail('message content');
  let content:RecordValue[]=[];
  function flush() {
    if (!content.length) return;
    emit({role:role as string,content,timestamp:0,...(role==='assistant' ? {stopReason:content.some(b=>b.type==='toolCall')?'toolUse':'stop'}:{})});
    content=[];
  }
  for (const item of parts) {
    const block:Json=item;
    if (!record(block)) fail('message block');
    if (block.type==='text' && typeof block.text==='string') content.push({type:'text',text:block.text});
    else if (role==='assistant' && block.type==='thinking' && typeof block.thinking==='string')
      content.push({type:'thinking',thinking:block.thinking,...(typeof block.signature==='string'?{thinkingSignature:block.signature}:{})});
    else if (role==='assistant' && block.type==='redacted_thinking' && typeof block.data==='string')
      content.push({type:'thinking',thinking:'',redacted:true,thinkingSignature:block.data});
    else if (role==='assistant' && block.type==='tool_use' && typeof block.name==='string' && typeof block.id==='string' && block.id && record(block.input)) {
      if (pending.has(block.id)) fail('duplicate open tool id');
      pending.set(block.id,block.name);
      content.push({type:'toolCall',id:block.id,name:block.name,arguments:block.input});
    } else if (role==='user' && block.type==='tool_result' && typeof block.tool_use_id==='string') {
      const name=pending.get(block.tool_use_id);
      if (!name) fail('orphan tool result');
      flush();
      pending.delete(block.tool_use_id);
      const result=typeof block.content==='string' ? [{type:'text',text:block.content}] : block.content ?? [];
      if (!Array.isArray(result)) fail('tool result content');
      emit({role:'toolResult',toolCallId:block.tool_use_id,toolName:name,content:result,isError:block.is_error===true,timestamp:0});
    } else fail('unrecognized '+role+' block '+String(block.type));
  }
  flush();
}

export function captureClaudeSpool(session:string,directory:string,leafId?:string,originalSession=session):CaptureSpool {
  const sourceStamp=stamp(session);
  const nativePath=join(directory,'native.jsonl'), messagesPath=join(directory,'messages.jsonl');
  const headerPath=join(directory,'header.json'), modelPath=join(directory,'model.json');
  const db=new DatabaseSync(join(directory,'branches.sqlite'));
  try {
    db.exec('CREATE TABLE nodes(id TEXT PRIMARY KEY,parent TEXT,side INTEGER,row TEXT NOT NULL); BEGIN');
    const exists=db.prepare('SELECT side FROM nodes WHERE id=?');
    const insert=db.prepare('INSERT INTO nodes VALUES(?,?,?,?)');
    const quota=new ClaudeRateLimitBoundary();
    let compactRoot:string|undefined;
    let sessionId:string|undefined, last:string|undefined, queued=false;
    for (const row of rowsFromFile(session)) {
      validateClaudeRow(row);
      quota.observe(row);
      sessionId ??= String(row.sessionId);
      if (sessionId!==row.sessionId) fail('mixed session identities');
      if (row.type==='queue-operation') queued=row.operation==='enqueue';
      if (row.uuid===undefined || auxiliary.has(String(row.type))) continue;
      if (compactRoot && !row.isSidechain) {
        if (row.type!=='user' || row.isCompactSummary!==true || row.parentUuid!==compactRoot) fail('compaction summary does not continue the new root');
        compactRoot=undefined;
      }
      if (row.type==='system' && row.subtype==='compact_boundary' && !row.isSidechain) {
        if (exists.get(String(row.logicalParentUuid))?.side!==0) fail('unresolved compaction logical parent');
        compactRoot=String(row.uuid);last=undefined;
      }
      if (row.parentUuid!==null && !exists.get(String(row.parentUuid))) fail('unresolved parent');
      insert.run(String(row.uuid),row.parentUuid as string|null,row.isSidechain===true?1:0,JSON.stringify(row));
      if (!row.isSidechain && (row.type==='assistant' || row.type==='user')) last=String(row.uuid);
    }
    const leaf=leafId??last;
    if (leafId && leafId!==last) fail('selecting a non-current Claude leaf requires a native branch fork');
    const selected=leaf && db.prepare('SELECT row FROM nodes WHERE id=? AND side=0').get(leaf);
    if (!selected || (queued && !leafId)) fail('no closed main branch');
    const finalRow=JSON.parse(String(selected.row)) as RecordValue, final=finalRow.message;
    const denied=quota.accepted?.leaf===leaf ? quota.accepted : undefined;
    if (finalRow.type!=='assistant' || !record(final) || (!denied && (final.stop_reason!=='end_turn' ||
        typeof finalRow.requestRef!=='string'))) fail('complete the assistant turn before capture');
    // Walk the actual ancestry, including attachments, and reject a main leaf
    // referencing a sidechain. Request archives identify the exact visible prefix.
    const ancestry=db.prepare(`WITH RECURSIVE a(id,parent,side) AS
      (SELECT id,parent,side FROM nodes WHERE id=? UNION ALL
       SELECT n.id,n.parent,n.side FROM nodes n JOIN a ON a.parent=n.id)
      SELECT sum(side) AS side FROM a`).get(leaf!);
    if (Number(ancestry?.side)!==0) fail('sidechain in main branch');
    let observed=false;
    const fd=openSync(messagesPath,'wx',0o600);
    try {
      writeJsonRows(nativePath,rewriteClaudeArchive(rowsFromFile(session),r=>r,{
        requestId:denied?.requestId??String(finalRow.requestRef),accept(shape,params,messages) {
          const pending=new Map<string,string>();
          const emit=(r:RecordValue)=>writeAll(fd,JSON.stringify(r)+'\n');
          if (observed || !Array.isArray(shape.system) || !Array.isArray(shape.tools)) fail('request shape');
          let tail:RecordValue|undefined, previous:RecordValue|undefined;
          for (const item of messages) {projectClaudeMessage(item,pending,emit);previous=tail;tail=item;}
          if (denied && (previous?.role!=='assistant' || !Array.isArray(previous.content) ||
              !previous.content.some(block=>record(block)&&block.type==='text'&&block.text===denied.previousText) ||
              tail?.role!=='user' || !Array.isArray(tail.content) ||
              !tail.content.some(block=>record(block)&&block.type==='text'&&block.text===denied.userText))) {
            fail('429 request archive does not contain the unanswered user turn');
          }
          // The last HTTP response can itself have multiple assistant rows.
          const response=db.prepare(`WITH RECURSIVE a(id,parent,row,depth) AS (
            SELECT id,parent,row,0 FROM nodes WHERE id=? UNION ALL
            SELECT n.id,n.parent,n.row,a.depth+1 FROM nodes n JOIN a ON n.id=a.parent)
            SELECT row FROM a WHERE json_extract(row,'$.requestRef')=?
            AND json_extract(row,'$.message.id')=? ORDER BY depth DESC`);
          if (!denied) for (const part of response.iterate(leaf!,String(finalRow.requestRef),String(final.id)))
            projectClaudeMessage(JSON.parse(String(part.row)).message,pending,emit);
          if (pending.size) fail('unclosed tool use');
          const system=shape.system.map(b=>record(b)&&typeof b.text==='string'?b.text:fail('system block'));
          const bucket=dirname(originalSession), projects=dirname(bucket);
          const config=basename(projects)==='projects' && basename(bucket)===claudeProjectDirectory(String(finalRow.cwd)) ? dirname(projects) : undefined;
          const header={systemPrompt:system.join('\n'),tools:shape.tools,agentGoClaude:{sessionId,sourceLeaf:leaf,
            cwd:finalRow.cwd,config},agentGoToolDialect:{version:1,harness:'claude',provenance:'native-request',
            builtins:shape.tools.filter(record).map(t=>t.name).filter(n=>typeof n==='string' && !n.startsWith('mcp__')),
            custom:shape.tools.filter(record).map(t=>t.name).filter(n=>typeof n==='string' && n.startsWith('mcp__'))}};
          writeFileSync(headerPath,JSON.stringify(header),{mode:0o600});
          writeFileSync(modelPath,JSON.stringify({provider:'anthropic',model:params.model}),{mode:0o600});
          observed=true;
        },
      }));
    } finally {closeSync(fd);}
    if (!observed) fail('selected assistant request unavailable');
    assertStamp(session,sourceStamp);
    return {version:1,harness:'claude',harnessVersion:String(finalRow.version),directory,nativePath,messagesPath,
      headerPath,modelPath,notes:denied?['Claude Code received HTTP 429 before running a tool in the new turn. The last verified request retains the unanswered user message.']:[],sourceStamp,...(leafId?{leafId}:{}),
      memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'disk-backed',
        metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  } finally {db.close();}
}
