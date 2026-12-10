import {readFileSync,rmSync} from 'node:fs';
import {homedir} from 'node:os';
import {captureSessionSpool} from './adapter.ts';
import {unsignedHandoff} from './claude-import.ts';
import {codexLineageDescriptor} from './codex-lineage.ts';
import {rewriteToolMessages,targetBuiltinTools,type ToolHandoff} from './dialect-stream.ts';
import {requireReceiver} from './harnesses/catalog.ts';
import {getHarnessAdapter} from './harnesses/registry.ts';
import {assertSessionUnchanged,type DiscoveredSession} from './session-discovery.ts';
import {assertStamp,rowsFromFile,stamp} from './session-io.ts';
import {applyMessagePositions} from './session-spool.ts';
import type {Harness,RecordValue} from './types.ts';

export interface MigrationInspection {
  source:Harness;
  target:Harness;
  counts:{
    /** Current effective source projection, including hidden host context. */
    messages:number;
    toolCalls:number;
    toolResults:number;
    readableReasoning:number;
    /** Unreadable or redacted blocks in the effective projection. */
    opaqueReasoning:number;
    unsupportedMedia:number;
    hostContextMessages:number;
    /** Selected native log/closure records; excludes archives from earlier hops. */
    rawArchiveRows:number|null;
  };
  differences:{code:string;count:number;text:string}[];
}
export interface MigrationSummaryOptions {
  header?:RecordValue;
  cwd?:string;
  home?:string;
  rawArchiveRows?:number|null;
}
const object=(value:unknown):value is RecordValue=>!!value&&typeof value==='object'&&!Array.isArray(value);
const previewFailure=()=>new Error('Migration preview could not determine a safe conversion. Choose a stable checkpoint or another client.');

/** Consume the existing conversion rules without executing or registering tools. */
export function summarizeMigrationRows(rows:Iterable<RecordValue>,source:Harness,target:Harness,options:MigrationSummaryOptions={}):MigrationInspection {
  requireReceiver(target);
  const result:MigrationInspection={source,target,counts:{messages:0,toolCalls:0,toolResults:0,readableReasoning:0,opaqueReasoning:0,
    unsupportedMedia:0,hostContextMessages:0,rawArchiveRows:options.rawArchiveRows??null},differences:[]};
  if(result.counts.rawArchiveRows!==null&&(!Number.isSafeInteger(result.counts.rawArchiveRows)||result.counts.rawArchiveRows<0))throw previewFailure();
  const cross=source!==target;
  function* counted(){
    for(const row of rows){
      result.counts.messages++;
      if(row.role==='toolResult')result.counts.toolResults++;
      if(row.capsuleHostContext===true)result.counts.hostContextMessages++;
      if(row.role==='assistant'&&Array.isArray(row.content))for(const block of row.content){
        if(!object(block))continue;
        if(block.type==='toolCall')result.counts.toolCalls++;
        if(block.type==='thinking'){
          if(block.redacted||typeof block.thinking!=='string'||!block.thinking.trim())result.counts.opaqueReasoning++;
          else result.counts.readableReasoning++;
        }
      }
      if(cross&&row.capsuleHostContext===true)continue;
      // Conversion helpers may rewrite envelopes; the pure summary never edits callers' rows.
      yield cross?structuredClone(row):row;
    }
  }
  if(!cross){try{for(const _row of counted()){}}catch{throw previewFailure();}return result;}
  const changes:string[]=[];
  const handoff:ToolHandoff={version:1,sourceHarness:source,targetHarness:target,workspace:options.cwd??'/',rewriteBuiltins:true,
    availableTargetTools:targetBuiltinTools(target),toolMap:[],unavailableMedia:[]};
  try{
    const input=source==='claude'||target==='claude'?unsignedHandoff(counted(),changes,target!=='claude'):counted();
    const visible=getHarnessAdapter(source).visibleMessages(input);
    const provenance=object(options.header?.agentGoToolDialect)?options.header.agentGoToolDialect:undefined;
    const strings=(value:unknown)=>Array.isArray(value)?value.filter((item):item is string=>typeof item==='string'):undefined;
    const converted=rewriteToolMessages(visible,source,target,options.cwd??'/',changes,{handoff,sourceArchive:'the source native archive',
      sourceCwd:options.cwd,sourceHome:options.home,pathMappings:options.cwd?[[options.cwd,options.cwd]]:undefined,
      sourceBuiltinTools:strings(provenance?.builtins),sourceCustomTools:strings(provenance?.custom),
      sourceToolProvenance:typeof provenance?.provenance==='string'?provenance.provenance:undefined});
    for(const _row of converted)changes.length=0;
  }catch{throw previewFailure();}
  result.counts.unsupportedMedia=handoff.unavailableMedia?.length??0;
  const add=(code:string,count:number,text:string)=>{if(count)result.differences.push({code,count,text});};
  add('host-context-rebuilt',result.counts.hostContextMessages,'Source host context is not imported as user messages; the receiver rebuilds its environment.');
  if(target==='claude')add('reasoning-as-text',result.counts.readableReasoning,'Readable reasoning is kept as labeled text. Provider-bound signatures stay in the source archive and are not reused.');
  else if(source==='claude')add('reasoning-without-signatures',result.counts.readableReasoning,'Readable reasoning is kept in supported reasoning blocks. Provider-bound signatures stay in the source archive and are not reused.');
  add('opaque-reasoning-archive',result.counts.opaqueReasoning,'Unreadable reasoning is retained only in the source native archive; the receiver does not decrypt it or fabricate signatures.');
  add('media-placeholder',result.counts.unsupportedMedia,'Unsupported media or non-text blocks become placeholders. Original blocks stay in the source archive and need reloading in the receiver.');
  add('tools-history-only',handoff.toolMap.filter(item=>!item.target.length).length,'These source tool kinds retain historical calls and results; they are not automatically registered as executable receiver tools.');
  return result;
}

/** Preview a discovered source. Writes are confined to the capture spool, which is always removed. */
export function inspectSessionMigration(row:DiscoveredSession,target:Harness):MigrationInspection {
  requireReceiver(target);
  if(row.skipped)throw previewFailure();
  let spool:ReturnType<typeof captureSessionSpool>|undefined;
  try{
    assertSessionUnchanged(row);
    const before=stamp(row.session);
    spool=captureSessionSpool(row.harness,undefined,row.session);
    assertStamp(row.session,before);
    const header=JSON.parse(readFileSync(spool.headerPath,'utf8')) as RecordValue;
    let rawArchiveRows:number|null=null;
    if(row.harness!=='antigravity'){
      const lineage=codexLineageDescriptor(header);
      if(lineage)rawArchiveRows=lineage.segments.at(-1)!.end;
      else{rawArchiveRows=0;for(const _row of rowsFromFile(spool.nativePath))rawArchiveRows++;}
    }
    const rows=spool.messagePositionsPath?applyMessagePositions(rowsFromFile(spool.messagesPath),rowsFromFile(spool.messagePositionsPath)):rowsFromFile(spool.messagesPath);
    const result=summarizeMigrationRows(rows as Iterable<RecordValue>,row.harness,target,{header,cwd:row.workspace,home:homedir(),rawArchiveRows});
    assertStamp(row.session,before);
    for(const source of spool.sourceDependencies??[])assertStamp(source.path,source.stamp);
    assertSessionUnchanged(row);
    return result;
  }catch{throw previewFailure();}
  finally{if(spool)rmSync(spool.directory,{recursive:true,force:true});}
}
