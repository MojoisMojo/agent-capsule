import {submittedText} from './desktop-text.ts';
import {receiptStatus} from './process-status.ts';
import {previousTurnNote,unansweredNote} from './migration/capture/boundary.ts';
import {stripVTControlCharacters} from 'node:util';
import {closeSync,mkdtempSync,openSync,rmSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {DatabaseSync} from './sqlite.ts';
import {assertStamp,MAX_SESSION_RECORD_BYTES,rowsFromFile,stamp,writeAll,writeJsonRows} from './session-io.ts';
import {claudeProjectDirectory,rewriteClaudeArchive} from './claude-transcript.ts';
import {pathSyntax,withinArchive} from './migration/paths.ts';
import {PeripheralEventLog,peripheralMetadata,versionTier} from './harness-compatibility.ts';
import type {CaptureSpool} from './sessions/spool.ts';
import type {RecordValue,Json} from './types.ts';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const auxiliary = new Set(['queue-operation','atis-latch','cost-state','mode','tools-used','last-prompt','custom-title',
  'api-request-blob','api-request-shape','api-request']);
function record(value:unknown): value is RecordValue {
  return !!value && typeof value==='object' && !Array.isArray(value);
}
function fail(reason:string): never {throw new Error('Invalid or unsupported Claude checkpoint: '+reason);}

function only(row:RecordValue,keys:string[]) {
  return Object.keys(row).every(key=>keys.includes(key));
}
function identity(value:unknown):value is string {
  return typeof value==='string' && uuid.test(value);
}

// File undo records are scoped to a transcript, without a sessionId. Keep
// them in the source archive, never as a message or receiver undo operation.
function fileHistory(row:RecordValue):boolean {
  if(!identity(row.messageId))return false;
  if(row.type==='file-history-snapshot'){
    const s=row.snapshot;
    return only(row,['type','messageId','snapshot','isSnapshotUpdate']) && typeof row.isSnapshotUpdate==='boolean'
      && record(s) && s.messageId===row.messageId && typeof s.timestamp==='string'
      && (s.hasUntrackedChanges===undefined||typeof s.hasUntrackedChanges==='boolean')
      && record(s.trackedFileBackups) && only(s,['messageId','timestamp','trackedFileBackups','hasUntrackedChanges']);
  }
  return row.type==='file-history-delta' && only(row,['type','messageId','snapshotMessageId','trackingPath','backup','timestamp'])
    && identity(row.snapshotMessageId) && typeof row.trackingPath==='string' && typeof row.timestamp==='string'
    && record(row.backup) && only(row.backup,['backupFileName','version','backupTime','realParentDir'])
    && typeof row.backup.version==='number' && typeof row.backup.backupTime==='string';
}

const uiFields=new Map([['permission-mode','permissionMode'],['ai-title','aiTitle'],
  ['agent-setting','agentSetting'],['agent-name','agentName']]);
const systemFields=['type','subtype','sessionId','uuid','parentUuid','cwd','version','timestamp','isSidechain',
  'userType','entrypoint','isMeta','gitBranch','sessionKind','slug'];

export function claudePeripheralKind(row:RecordValue):string|undefined {
  if(fileHistory(row))return String(row.type);
  const field=uiFields.get(String(row.type));
  if(field)return typeof row[field]==='string' && only(row,['type','sessionId',field]) ? String(row.type) : undefined;
  if(row.type==='system' && identity(row.uuid)){
    if(row.subtype==='turn_duration' && typeof row.durationMs==='number' &&
      only(row,[...systemFields,'durationMs','messageCount','pendingBackgroundAgentCount']))return row.subtype;
    if(typeof row.content==='string'){
      if((row.subtype==='away_summary'||row.subtype==='informational') &&
        only(row,[...systemFields,'content','level']))return row.subtype;
      if(row.subtype==='local_command' && only(row,[...systemFields,'content','level','commandRun']) &&
        (row.commandRun===undefined || record(row.commandRun) && only(row.commandRun,['command','args']) &&
        typeof row.commandRun.command==='string' && typeof row.commandRun.args==='string'))return row.subtype;
    }
  }
  // Claude 2.1.341 and 2.1.352 record standalone route classifications without
  // request bodies or ancestry. Admit only the observed field/enum pairs;
  // additions that could carry conversation or history still fail closed.
  if(row.type==='api-request-route'){
    const known=row.provider==='unrecorded' && row.credential==='unrecorded' ||
      row.provider==='customEndpoint' && (row.credential==='token' || row.credential==='key');
    return known && Object.keys(row).every(key=>['type','sessionId','provider','credential'].includes(key))
      ? row.type : undefined;
  }
  if(auxiliary.has(String(row.type)) || ['user','assistant','attachment'].includes(String(row.type)))return;
  const kind=row.type==='system'?row.subtype:row.type;
  if(row.cwd!==undefined && (typeof row.cwd!=='string' || !pathSyntax(row.cwd).isAbsolute(row.cwd)))return;
  // Unknown rows can be independent notifications or transparent ancestry
  // nodes. Parent/UUID pairs of the latter are validated just like messages.
  const {type,subtype,uuid,parentUuid,sessionId,cwd,...fields}=row;
  if(typeof kind==='string' && peripheralMetadata(kind,{...fields,subtype}))return kind;
}

export function validateClaudeRow(row:unknown): asserts row is RecordValue {
  if (!record(row) || typeof row.type !== 'string')fail('session envelope');
  if(fileHistory(row))return;
  if(!identity(row.sessionId))fail('session envelope');
  if(row.type==='continued-in'){
    if(!identity(row.continuedInSessionId) || row.continuedInSessionId===row.sessionId ||
       typeof row.timestamp!=='string' || !only(row,['type','sessionId','timestamp','continuedInSessionId']))fail('invalid continuation');
    return;
  }
  if (auxiliary.has(row.type)) return;
  const peripheral=claudePeripheralKind(row);
  if(peripheral && row.uuid===undefined && row.parentUuid===undefined)return;
  const compact=row.type==='system' && row.subtype==='compact_boundary';
  if (compact && (row.parentUuid!==null || typeof row.logicalParentUuid!=='string' || !uuid.test(row.logicalParentUuid) ||
      !record(row.compactMetadata) || !['manual','auto'].includes(String(row.compactMetadata.trigger)))) {
    fail('invalid compaction boundary');
  }
  if (!compact && !peripheral && !['user','assistant','attachment'].includes(row.type)) fail('unrecognized history boundary '+row.type);
  if (typeof row.uuid !== 'string' || !uuid.test(row.uuid) || (row.parentUuid !== null && (typeof row.parentUuid !== 'string' || !uuid.test(row.parentUuid))) ||
      typeof row.cwd !== 'string' || !pathSyntax(row.cwd).isAbsolute(row.cwd) || typeof row.version !== 'string' || versionTier('claude',row.version)==='unsupported')
    fail('message identity, workspace or producer version');
  if (!compact && !peripheral && row.type !== 'attachment' && (!record(row.message) || row.message.role !== row.type)) fail('message role');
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

  archiveDeclared=false;

  closed(row:RecordValue):boolean {
    if(row.type!=='assistant' || !record(row.message))return false;
    if(this.accepted && this.accepted.leaf===row.uuid)return true;
    return !row.isApiErrorMessage && row.message.stop_reason==='end_turn' &&
      (typeof row.requestRef==='string' || !this.archiveDeclared);
  }

  observe(row:RecordValue):void {
    if (row.isSidechain) return;
    if(row.requestRef!==undefined || ['api-request','api-request-blob','api-request-shape'].includes(String(row.type)))
      this.archiveDeclared=true;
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
    if (row.type==='user' && row.isMeta!==true && row.isCompactSummary!==true && this.phase==='completed' && typeof msg.content==='string' && msg.content.length) {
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

// Discovery and capture must agree on the project, pending input and last
// conversational row. A local slash command is a linked three-row exchange.
export class ClaudeTranscript {
  readonly quota=new ClaudeRateLimitBoundary();
  sessionId?:string;
  cwd?:string;
  continuedIn?:string;
  queued=false;
  private rows=0;
  private closed?:{row:RecordValue;rows:number;archiveDeclared:boolean};
  private following=false;
  private prompt?:RecordValue;
  promptPosition?:number;
  private stopped=false;
  private ambiguous=false;
  get question():RecordValue|undefined{
    if(!this.prompt || this.ambiguous || this.local || this.continuedIn || this.closed && !this.stopped)return;
    return {...this.prompt,parentUuid:this.closed?.row.uuid??null};
  }
  private tail?:RecordValue;
  private parent?:string;
  private local?:{prompt:string;step:'command'|'output'};

  get last(){return this.local?undefined:this.tail;}
  get previousTurn(){
    if(this.local||this.continuedIn||!this.closed)return;
    if(this.following || this.queued && this.last===this.closed.row)return this.closed;
  }

  observe(row:RecordValue){
    validateClaudeRow(row);
    this.rows++;
    if(row.sessionId!==undefined){
      this.sessionId??=String(row.sessionId);
      if(row.sessionId!==this.sessionId)fail('mixed session identities');
    }
    if(row.type==='continued-in'){
      if(this.continuedIn)fail('ambiguous continuation');
      this.continuedIn=String(row.continuedInSessionId);
    }
    if(row.type==='queue-operation')this.queued=row.operation==='enqueue';
    if(row.isSidechain || !identity(row.uuid) || auxiliary.has(String(row.type))){
      this.quota.observe(row);
      return;
    }
    if(this.continuedIn)fail('history after continuation');
    this.cwd??=String(row.cwd);
    if(!withinArchive(this.cwd,String(row.cwd)))fail('message outside the original project');
    const linked=row.parentUuid===this.parent;
    const root=this.parent===undefined && row.parentUuid===null;
    this.parent=row.uuid;
    // A branch switch, compaction or API rejection cannot authorize a
    // different branch's answer. The 429 exception keeps its own verifier.
    if(!linked || row.subtype==='compact_boundary' || row.isApiErrorMessage || row.rowSource==='local'){
      this.closed=undefined;
      this.following=false;
      this.prompt=undefined;
      if(!root || row.isApiErrorMessage || row.rowSource==='local' || row.subtype==='compact_boundary')this.ambiguous=true;
    }
    if(row.type==='user' && record(row.message)){
      const content=row.message.content;
      const tool=Array.isArray(content) && content.some(block=>record(block) && block.type==='tool_result');
      const text=tool?'':submittedText(content);
      // Claude can append the interruption notice as a user-role row.
      if(/^\[Request interrupted by user(?: for tool use)?\]$/.test(text)){
        this.stopped=true;
      }else if(!tool && visibility(row)==='human' && row.rowSource!=='local' && row.rowSource!=='harness' && !row.capsuleCompactionContext){
        this.stopped=false;
        const {type,version,sessionId,cwd,timestamp,uuid}=row;
        this.promptPosition=this.rows;
        this.prompt=text?{type,version,sessionId,cwd,timestamp,uuid,isSidechain:false,message:{role:'user',content:text}}:undefined;
      }
    }
    if(row.type==='user' && record(row.message) && typeof row.message.content==='string' && linked && this.tail?.type==='assistant'){
      const text=row.message.content;
      if(!this.local && row.rowSource==='harness' && row.isMeta===true && identity(row.promptId) &&
        /^<local-command-caveat>[\s\S]*<\/local-command-caveat>$/.test(text)){
        this.local={prompt:row.promptId,step:'command'};
        return;
      }
      if(this.local && row.rowSource==='local' && row.promptId===this.local.prompt){
        if(this.local.step==='command' && /^<command-name>[^<]+<\/command-name>\s*<command-message>[\s\S]*<\/command-message>\s*<command-args>[\s\S]*<\/command-args>$/.test(text)){
          this.local.step='output';
          return;
        }
        if(this.local.step==='output' && /^<local-command-stdout>[\s\S]*<\/local-command-stdout>$/.test(text)){
          this.local=undefined;
          return;
        }
      }
    }
    this.quota.observe(row);
    if(row.type==='user'||row.type==='assistant'){
      this.local=undefined;
      this.tail=row;
      if(this.quota.closed(row)){
        this.prompt=undefined;
        this.ambiguous=!!row.isApiErrorMessage;
        this.stopped=false;
        this.closed=row.isApiErrorMessage?undefined:{row,rows:this.rows,archiveDeclared:this.quota.archiveDeclared};
        this.following=false;
      }else if(row.type==='user' && !row.isMeta && !row.isCompactSummary && this.closed){
        this.following=true;
      }else if(row.type==='assistant' && record(row.message) && row.message.stop_reason!=null && row.message.stop_reason!=='tool_use'){
        if(['aborted','interrupted','canceled','cancelled','max_tokens'].includes(String(row.message.stop_reason))){
          this.stopped=true;
        }else{
          this.prompt=this.closed=undefined;
          this.ambiguous=true;
          this.following=false;
        }
      }
    }else if(!linked || row.subtype==='compact_boundary')this.tail=undefined;
  }
}

export function projectClaudeMessage(wire:RecordValue, pending:Map<string,string>, emit:(r:RecordValue)=>void,receipt?:Json) {
  const role=wire.role;
  if(role==='system'){
    // Claude Code 2.1.352 records the effort setting as a separate empty
    // system message. Keep it in the verified archive, outside the chat view.
    const config=wire.output_config;
    if(Array.isArray(wire.content) && wire.content.length===0 &&
      Object.keys(wire).length===3 && record(config) && Object.keys(config).length===1 &&
      typeof config.effort==='string' && ['low','medium','high','xhigh','max'].includes(config.effort))return;
    const parts=typeof wire.content==='string' ? [{type:'text',text:wire.content}] : wire.content;
    if(Object.keys(wire).some(key=>!['role','content'].includes(key)) || !Array.isArray(parts) ||
      parts.some(block=>!record(block) || block.type!=='text' || typeof block.text!=='string' ||
        Object.keys(block).some(key=>!['type','text'].includes(key))))fail('system wire context must contain only text');
    emit({role:'system',content:parts,timestamp:0});
    return;
  }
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
      const processStatus=name==='Bash'?receiptStatus(receipt,block.tool_use_id):undefined;
      emit({role:'toolResult',toolCallId:block.tool_use_id,toolName:name,content:result,isError:block.is_error===true,timestamp:0,
        ...(processStatus?{details:{processStatus}}:{})});
    } else fail('unrecognized '+role+' block '+String(block.type));
  }
  flush();
}

// Claude's request archive can flatten adjacent transcript rows into one user
// message. isMeta belongs to the transcript row and is absent from the HTTP
// body. Keep a sparse coordinate mask beside the unmodified prompt view.
// Titles are peripheral records, outside the selected message ancestry.
export function claudeThreadTitle(rows:Iterable<RecordValue>,sessionId:string):string|undefined {
  let custom:string|undefined,generated:string|undefined;
  for(const row of rows){
    if(row.sessionId!==sessionId || row.isSidechain)continue;
    const value=row.type==='custom-title'?row.customTitle:row.type==='ai-title'?row.aiTitle:undefined;
    if(typeof value!=='string')continue;
    const title=stripVTControlCharacters(value).replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu,' ').trim();
    if(row.type==='custom-title')custom=title;
    else if(title)generated=title;
  }
  return custom||generated;
}

type ClaudeCoordinates = {terminalTextBlocks:number[][];hiddenTextBlocks:number[][];summaryTextBlocks:number[][]};
const emptyCoordinates=():ClaudeCoordinates=>({terminalTextBlocks:[],hiddenTextBlocks:[],summaryTextBlocks:[]});
type Visibility='terminal'|'summary'|'hidden'|'human';

function visibility(row:RecordValue):Visibility {
  if(row.isCompactSummary===true || (row.isMeta===true && row.capsuleCompactionContext===true))return 'summary';
  if(row.rowSource==='local' && record(row.message)){
    const text=row.message.content;
    if(typeof text==='string' && /^<bash-(input|stdout|stderr)>/.test(text))return 'terminal';
    if(typeof text==='string' && /^<(command-name|local-command-stdout|local-command-stderr)>/.test(text))return 'hidden';
  }
  return row.isMeta===true?'hidden':'human';
}
type ClaudePath = () => Iterable<RecordValue>;

function claudePath(db:DatabaseSync,leaf:string,usersOnly=true):ClaudePath {
  const ancestry=`WITH RECURSIVE a(seq,parent,row) AS (
    SELECT rowid,parent,row FROM nodes WHERE id=? AND side=0 UNION ALL
    SELECT n.rowid,n.parent,n.row FROM nodes n JOIN a ON n.id=a.parent
    WHERE n.side=0 AND n.rowid<a.seq)`;
  if(!db.prepare(ancestry+' SELECT 1 AS rooted FROM a WHERE parent IS NULL').get(leaf))
    fail('incomplete or out-of-order selected display ancestry');
  const filter=usersOnly ? " WHERE json_extract(row,'$.type')='user'" : "";
  const path=db.prepare(ancestry+" SELECT row FROM a"+filter+" ORDER BY seq");
  return function*(){for(const record of path.iterate(leaf))yield JSON.parse(String(record.row));};
}

function* textBlocks(content:Json):Generator<[number,string]> {
  if(typeof content==='string'){yield [0,content];return;}
  if(!Array.isArray(content))return;
  for(const [index,block] of content.entries())
    if(record(block) && block.type==='text' && typeof block.text==='string')yield [index,block.text];
}

function textCoordinates(path:ClaudePath,messages:ClaudePath):ClaudeCoordinates {
  // Claude's request serializer can append a line break to each merged block.
  const key=(text:string)=>createHash('sha256').update(text.replace(/\r?\n$/,'')).digest('hex');
  const candidates=new Map<string,{history:Visibility[];positions:[number,number][]}>();
  for(const row of path())if(visibility(row)!=='human' && record(row.message))
    for(const [,text] of textBlocks(row.message.content))candidates.set(key(text),{history:[],positions:[]});
  if(!candidates.size)return emptyCoordinates();
  for(const row of path())if(record(row.message))
    for(const [,text] of textBlocks(row.message.content))candidates.get(key(text))?.history.push(visibility(row));
  let index=0;
  for(const message of messages()){
    if(message.role==='user')
      for(const [block,text] of textBlocks(message.content))candidates.get(key(text))?.positions.push([index,block]);
    index++;
  }
  const terminal=new Map<number,number[]>(),hidden=new Map<number,number[]>(),summary=new Map<number,number[]>();
  for(const {history,positions} of candidates.values()){
    // A provider may omit entries. An exact occurrence count aligns duplicate
    // text in branch order; otherwise preserve any possible human utterance.
    const aligned=history.length===positions.length;
    if(!aligned && history.some(kind=>kind!==history[0]))continue;
    for(const [i,[row,block]] of positions.entries()){
      const kind=history[aligned?i:0];
      if(kind==='human')continue;
      const table=kind==='terminal'?terminal:kind==='summary'?summary:hidden;
      const fields=table.get(row)??[];
      fields.push(block);
      table.set(row,fields);
    }
  }
  const pack=(map:Map<number,number[]>)=>[...map].sort((a,b)=>a[0]-b[0])
    .map(([row,blocks])=>[row,...blocks.sort((a,b)=>a-b)]);
  return {terminalTextBlocks:pack(terminal),hiddenTextBlocks:pack(hidden),summaryTextBlocks:pack(summary)};
}

// Legacy images already preserve the native transcript. Rebuild the disclosure
// coordinates once from the selected branch, including from a linked worktree.
function legacyHiddenBlocks(native:ClaudePath,messages:ClaudePath,sourceLeaf?:string):ClaudeCoordinates {
  const directory=mkdtempSync(join(tmpdir(),'capsule-claude-display-'));
  let db:DatabaseSync|undefined;
  try{
    db=new DatabaseSync(join(directory,'branches.sqlite'));
    db.exec('CREATE TABLE nodes(id TEXT PRIMARY KEY,parent TEXT,side INTEGER,row TEXT); BEGIN');
    const put=db.prepare('INSERT INTO nodes VALUES(?,?,0,?)');
    let leaf='',hasMeta=false;
    for(const row of native()){
      if(row.isSidechain || typeof row.uuid!=='string' || !(typeof row.parentUuid==='string'||row.parentUuid===null))continue;
      // Only the ancestry links and the text fields used for attribution are needed.
      const isUser=row.type==='user'&&record(row.message);
      if(isUser && visibility(row)!=='human')hasMeta=true;
      const body= isUser ? {type:'user',rowSource:row.rowSource,isMeta:row.isMeta,isCompactSummary:row.isCompactSummary,capsuleCompactionContext:row.capsuleCompactionContext,message:{content:typeof (row.message as RecordValue).content==='string'?(row.message as RecordValue).content:[...textBlocks((row.message as RecordValue).content)]
        .map(([,text])=>({type:'text',text}))}} : {type:row.type};
      put.run(row.uuid,row.parentUuid,JSON.stringify(body));
      if(row.type==='user'||row.type==='assistant')leaf=row.uuid;
    }
    return hasMeta?textCoordinates(claudePath(db,sourceLeaf??leaf),messages):emptyCoordinates();
  }finally{try{db?.close();}finally{rmSync(directory,{recursive:true,force:true});}}
}

export function claudeVisibility(native:ClaudePath,messages:ClaudePath,header:RecordValue):(rows:Iterable<RecordValue>)=>Generator<RecordValue> {
  const meta=header.agentGoClaude;
  const known=record(meta) && meta.terminalTextBlocks!==undefined && meta.hiddenTextBlocks!==undefined ? meta :
    legacyHiddenBlocks(native,messages,record(meta)&&typeof meta.sourceLeaf==='string'?meta.sourceLeaf:undefined);
  const mask=new Map<number,Map<number,Visibility>>();
  function mark(rows:Json,kind:Visibility){
    if(!Array.isArray(rows))fail('invalid Claude display coordinates');
    for(const entry of rows){
      if(!Array.isArray(entry)||entry.length<2||entry.some(n=>typeof n!=='number'||!Number.isSafeInteger(n)||n<0))fail('invalid Claude display coordinates');
      const [row,...blocks]=entry as number[],fields=mask.get(row)??new Map<number,Visibility>();
      for(const index of blocks){
        if(fields.has(index))fail('overlapping Claude display coordinates');
        fields.set(index,kind);
      }
      mask.set(row,fields);
    }
  }
  mark(known.terminalTextBlocks,'terminal');
  mark(known.hiddenTextBlocks,'hidden');
  mark(known.summaryTextBlocks??[],'summary');
  return function*(source){
    let index=0;
    for(const row of source){
      const fields=mask.get(index++);
      if(!fields){yield row;continue;}
      const parts=typeof row.content==='string'?[{type:'text',text:row.content}]:row.content;
      if(row.role!=='user'||!Array.isArray(parts))fail('Claude display coordinates require a user message');
      for(const block of fields.keys())if(!record(parts[block]) || (parts[block] as RecordValue).type!=='text')fail('Claude display coordinates require a text block');
      let content:Json[]=[],kind:Visibility='human';
      function* flush(){
        if(content.length)yield {...row,content,...(kind==='summary'?{capsuleCompactionContext:true}:{})};
        content=[];
      }
      for(const [block,part] of parts.entries()){
        const mode=fields.get(block);
        const next=mode==='terminal'?'human':mode??'human';
        if(next==='hidden')continue;
        if(next!==kind){yield* flush();kind=next;}
        content.push(mode==='terminal' && record(part) && typeof part.text==='string'
          ? {...part,text:stripVTControlCharacters(part.text)} : part);
      }
      yield* flush();
    }
  };
}

// Reconstruct only recorded blocks on the selected branch when the producer
// supplied no HTTP archive at all. A partial archive must take the digest path.
function projectTranscriptOnly(path:ClaudePath,emit:(row:RecordValue)=>void) {
  const pending=new Map<string,string>();
  let hasUser=false,assistantId:Json|undefined;
  for(const row of path()){
    if(row.type==='attachment')fail('transcript-only checkpoint has an attachment without a request archive');
    if(row.type!=='user' && row.type!=='assistant')continue;
    const message=row.message;
    if(!record(message) || row.isApiErrorMessage)fail('transcript-only history contains an incomplete response');
    if(row.type==='user'){
      if(pending.size && !(Array.isArray(message.content) && message.content.every(block=>record(block) && block.type==='tool_result')))
        fail('transcript-only history interrupts an open tool call');
      hasUser=true;
    }else {
      if(!hasUser)fail('transcript-only history starts without a user turn');
      if(pending.size && (!assistantId || message.id!==assistantId))fail('transcript-only history has an unanswered tool call');
      assistantId=message.id;
    }
    projectClaudeMessage(message,pending,emit,row.agentGoImport===1?row.capsuleProcessStatus:undefined);
  }
  if(pending.size)fail('unclosed tool use');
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
    const transcript=new ClaudeTranscript();
    let compactRoot:string|undefined,hasMeta=false;
    let structuralProducer:string|undefined;
    const peripheral=new PeripheralEventLog();
    for (const row of rowsFromFile(session)) {
      transcript.observe(row);
      const sideband=claudePeripheralKind(row);
      if(sideband)peripheral.record(sideband);
      if(typeof row.version==='string' && versionTier('claude',row.version)==='compatible-structural')structuralProducer??=row.version;
      if (row.type==='user' && !row.isSidechain && visibility(row)!=='human')hasMeta=true;
      if (row.uuid===undefined || auxiliary.has(String(row.type))) continue;
      if (compactRoot && !row.isSidechain) {
        if (row.type!=='user' || row.isCompactSummary!==true || row.parentUuid!==compactRoot) fail('compaction summary does not continue the new root');
        compactRoot=undefined;
      }
      if (row.type==='system' && row.subtype==='compact_boundary' && !row.isSidechain) {
        if (exists.get(String(row.logicalParentUuid))?.side!==0) fail('unresolved compaction logical parent');
        compactRoot=String(row.uuid);
      }
      if (row.parentUuid!==null && !exists.get(String(row.parentUuid))) fail('unresolved parent');
      insert.run(String(row.uuid),row.parentUuid as string|null,row.isSidechain===true?1:0,JSON.stringify(row));
    }
    const {quota,queued,sessionId,cwd,continuedIn}=transcript;
    if(continuedIn)fail('session continued in '+continuedIn);
    const previous=leafId?undefined:transcript.previousTurn;
    const question:RecordValue|undefined=leafId || session!==originalSession?undefined:transcript.question;
    const firstQuestion=!!question && !previous;
    function* archivedRows(){
      if(firstQuestion){yield question;return;}
      let count=0;
      for(const row of rowsFromFile(session)){
        yield row;
        if(previous && ++count===previous.rows)break;
      }
      if(question)yield question;
    }
    const last=(previous?.row??question??transcript.last)?.uuid as string|undefined;
    const leaf=leafId??last;
    if (leafId && leafId!==last) fail('selecting a non-current Claude leaf requires a native branch fork');
    const selected=leaf && db.prepare('SELECT row FROM nodes WHERE id=? AND side=0').get(leaf);
    if (!selected || (queued && !leafId && !previous && !question)) fail('no closed main branch');
    const finalRow=JSON.parse(String(selected.row)) as RecordValue, final=finalRow.message;
    const denied=quota.accepted?.leaf===leaf ? quota.accepted : undefined;
    if (!record(final) || !previous && !question && !quota.closed(finalRow))fail('complete the assistant turn before capture');
    const transcriptOnly=firstQuestion || !(previous?.archiveDeclared??quota.archiveDeclared);
    // Walk the actual ancestry, including attachments, and reject a main leaf
    // referencing a sidechain. Request archives identify the exact visible prefix.
    const ancestry=db.prepare(`WITH RECURSIVE a(id,parent,side) AS
      (SELECT id,parent,side FROM nodes WHERE id=? UNION ALL
       SELECT n.id,n.parent,n.side FROM nodes n JOIN a ON a.parent=n.id)
      SELECT sum(side) AS side FROM a`).get(leaf!);
    if (Number(ancestry?.side)!==0) fail('sidechain in main branch');
    let observed=false,model:Json|undefined;
    let prompt:string[]=[];
    let declaredTools:Json[]=[];
    const fd=openSync(messagesPath,'wx',0o600);
    try {
      if(firstQuestion){
        writeJsonRows(nativePath,archivedRows());
        observed=true;
      }else if(transcriptOnly){
        projectTranscriptOnly(claudePath(db,leaf!,false),row=>writeAll(fd,JSON.stringify(row)+'\n'));
        writeJsonRows(nativePath,rewriteClaudeArchive(archivedRows(),r=>r));
        model=final.model;
        observed=true;
      }else writeJsonRows(nativePath,rewriteClaudeArchive(archivedRows(),r=>r,{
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
          prompt=shape.system.map(b=>record(b)&&typeof b.text==='string'?b.text:fail('system block'));
          declaredTools=shape.tools;
          model=params.model;
          observed=true;
        },
      }));
      if(question)projectClaudeMessage(question.message as RecordValue,new Map(),row=>writeAll(fd,JSON.stringify(row)+'\n'));
    } finally {closeSync(fd);}
    if (!observed) fail('selected assistant request unavailable');
    const bucket=dirname(originalSession),projects=dirname(bucket);
    const config=basename(projects)==='projects' && basename(bucket)===claudeProjectDirectory(String(cwd)) ? dirname(projects) : undefined;
    const coordinates=hasMeta && !firstQuestion?textCoordinates(claudePath(db,leaf!),()=>rowsFromFile(messagesPath)):emptyCoordinates();
    const header={systemPrompt:prompt.join('\n'),tools:declaredTools,agentGoClaude:{sessionId,sourceLeaf:question?.uuid??leaf,
      cwd,config,...(transcriptOnly?{viewSource:'transcript-only'}:{}),
      ...(structuralProducer && structuralProducer!==finalRow.version?{structuralProducer}:{}),...coordinates},
      ...(!transcriptOnly?{agentGoToolDialect:{version:1,harness:'claude',provenance:'native-request',
        builtins:declaredTools.filter(record).map(t=>t.name).filter(n=>typeof n==='string' && !n.startsWith('mcp__')),
        custom:declaredTools.filter(record).map(t=>t.name).filter(n=>typeof n==='string' && n.startsWith('mcp__'))}}:{})};
    writeFileSync(headerPath,JSON.stringify(header),{mode:0o600});
    writeFileSync(modelPath,JSON.stringify({provider:'anthropic',model}),{mode:0o600});
    assertStamp(session,sourceStamp);
    return {version:1,harness:'claude',harnessVersion:String(finalRow.version),directory,nativePath,messagesPath,
      ...(peripheral.present?{nativeExtensions:['ignorable-event']}:{}),
      headerPath,modelPath,notes:[...(question?[unansweredNote]:previous?[previousTurnNote]:[]),...peripheral.notes(),...(transcriptOnly && !firstQuestion?['Reconstructed the closed Claude transcript from its recorded branch. No HTTP request archive was recorded. The original provider request, system prompt and active tool registry cannot be verified.']:[]),...(denied?['Claude Code received HTTP 429 before running a tool in the new turn. The last verified request retains the unanswered user message.']:[])],sourceStamp,...(leafId?{leafId}:{}),
      memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'disk-backed',
        metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  } finally {db.close();}
}
