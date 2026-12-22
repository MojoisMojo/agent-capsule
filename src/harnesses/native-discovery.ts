import {completeFrames} from '../zstd-frames.ts';
// Discover persisted, completed checkpoints without loading a host or executing its configuration.
import {
  closeSync, createReadStream, existsSync, fstatSync, openSync,
  lstatSync, readSync, statSync,
} from 'node:fs';
import {canonicalDirectory} from '../worktree-roots.ts';
import {basename,dirname,join} from 'node:path';
import { createZstdDecompress } from '../zstd.ts';
import {ClaudeTranscript} from '../claude-checkpoint.ts';
import {claudeProjectDirectory} from '../claude-transcript.ts';
import {canonical} from '../store.ts';
import {scrubJson} from '../paths.ts';
import {humanPreview} from '../desktop-text.ts';
import {graphemes,singleLine} from '../display-text.ts';
import { CodexTurnCheckpoint, codexProjectionRows, codexSubmittedUser, projectCodexItem, replacementItems, validateCodexRow, type CodexPending } from '../codex-rollout.ts';
import {codexLineageProjectionRows,resolveCodexLineage} from '../codex-lineage.ts';
import { assertStamp, MAX_SESSION_RECORD_BYTES, rowsFromFile, stamp } from '../session-io.ts';

import {entries} from './session-files.ts';
import type {IndexedSession} from './types.ts';
import {sqliteRows} from './dsh/sqlite.ts';
import {assertDshJsonlCurrent} from './dsh/storage.ts';
import type {DiscoveredSession} from '../session-discovery.ts';
import type {ReceiverHarness} from './catalog.ts';

async function* compressedRows(path: string): AsyncGenerator<any> {
  // A foreign project stops at the header. Closing a composed stream there
  // can emit a late AbortError on the decoder after the consumer has left.
  const input = createReadStream(path);
  const stream = createZstdDecompress();
  input.on('error',error=>stream.destroy(error));
  input.pipe(stream);
  let parts: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of stream.iterator({destroyOnReturn:false})) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (let start = 0; start < bytes.length;) {
        const end = bytes.indexOf(10, start);
        const part = bytes.subarray(start, end < 0 ? bytes.length : end);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES) throw new Error('Session record exceeds bound');
        if (part.length) parts.push(part);
        if (end < 0) break;
        const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts, length).toString('utf8');
        parts = []; length = 0; start = end + 1;
        if (line.trim()) yield JSON.parse(line);
      }
    }
    if (length) throw new Error('Incomplete compressed session record');
  } finally { input.destroy(); stream.destroy(); }
}

// Read only the ancestry ending at Pi's physical leaf. A branch rewind can put
// the last conversational ancestor far behind unrelated turns. No history index is retained.
function* reverseNativeRows(path: string, tolerant = false): Generator<any> {
  const fd = openSync(path, 'r');
  try {
    let position = fstatSync(fd).size;
    const size = position;
    let parts: Buffer[] = [];
    let length = 0;
    while (position > 0) {
      const amount = Math.min(64 * 1024, position);
      const bytes = Buffer.allocUnsafe(amount);
      const end = position;
      position -= amount;
      if (readSync(fd, bytes, 0, amount, position) !== amount) throw new Error('Session changed during discovery');
      if (!tolerant && end === size && bytes[amount - 1] !== 10) throw new Error('Incomplete Pi session record');
      for (let right = amount; right > 0;) {
        const newline = bytes.lastIndexOf(10, right - 1);
        const part = bytes.subarray(newline + 1, right);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES) throw new Error('Session record exceeds bound');
        if (part.length) parts.push(part);
        if (newline < 0) break;
        const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts.reverse(), length).toString('utf8');
        parts = []; length = 0; right = newline;
        if (line.trim()) {
          let row;
          try { row = JSON.parse(line); } catch (error) { if (!tolerant) throw error; continue; }
          yield row;
        }
      }
    }
    // Pi's remaining first line is its already admitted header. The title index
    // also has a useful first row and may have a partially written final row.
    if (tolerant && length) {
      const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts.reverse(), length).toString('utf8');
      try { yield JSON.parse(line); } catch {}
    }
  } finally { closeSync(fd); }
}

function codexTitle(session: string, id: string): string | undefined {
  for (let cursor = dirname(session); dirname(cursor) !== cursor; cursor = dirname(cursor)) {
    if (!['sessions', 'archived_sessions'].includes(basename(cursor))) continue;
    const index = join(dirname(cursor), 'session_index.jsonl');
    if (!existsSync(index)) return;
    try {
      for (const row of reverseNativeRows(index, true)) {
        if (row?.id === id && typeof row.thread_name === 'string' && row.thread_name.trim() &&
          (row.updated_at === undefined || milliseconds(row.updated_at) !== undefined)) return row.thread_name.trim();
      }
    } catch {} // Optional display metadata must not make a valid rollout disappear.
    return;
  }
}

function milliseconds(value: unknown): number | undefined {
  const time = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

function piCompletion(path: string, candidate:DiscoveredSession): number | undefined {
  let completed: number | undefined;
  let ancestor: string | undefined;
  for (const row of reverseNativeRows(path)) {
    if (!row || typeof row.id !== 'string') return;
    if (ancestor !== undefined && row.id !== ancestor) continue;
    if(row.type==='custom_message' && row.customType==='capsule.compaction-summary')candidate.hasCompactionContext=true;
    if(row.type==='message' && row.message?.role==='user'){
      const title:{firstMessage?:string;lastMessage?:string}={};human(title,row.message.content);
      if(title.firstMessage){candidate.lastMessage??=title.firstMessage;candidate.firstMessage=title.firstMessage;}
    }
    if (completed === undefined && row.type === 'message') {
      const message = row.message;
      if (message?.role === 'assistant') {
        if (message.stopReason !== 'stop' || !Array.isArray(message.content) ||
          message.content.some((item: any) => item.type === 'toolCall')) return;
        completed = milliseconds(row.timestamp ?? message.timestamp);
        if (completed === undefined) return;
      }
      if (message?.role === 'user' || message?.role === 'toolResult') return;
    }
    if (row.parentId === null) return completed;
    if (typeof row.parentId !== 'string') return;
    ancestor = row.parentId;
  }
}

function excerpt(value:unknown):string {
  if(typeof value!=='string')return '';
  const text=singleLine(value.slice(0,400)).replace(/\p{Z}+/gu,' ').trim();
  // Keep the existing 45-code-point bound, rounding down to a whole grapheme.
  if(text.length<=45)return text;
  let remaining=45;
  for(const {index,segment} of graphemes.segment(text)){
    remaining-=Array.from(segment).length;
    if(remaining<0)return text.slice(0,index);
  }
  return text;
}
function human(row:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>,value:unknown) {
  const text=excerpt(humanPreview(value));
  if(text){row.firstMessage??=text;row.lastMessage=text;}
}

// Claude writes the continuation with its own copy of the conversation.
// Suppress the predecessor only when a sibling actually carries that history.
function verifyContinuation(session:string,source:ClaudeTranscript){
  const seen=new Set([source.sessionId]);
  let next=source.continuedIn;
  function* history(file:string){
    for(const row of rowsFromFile(file)){
      if(row.isSidechain || (row.type!=='user' && row.type!=='assistant'))continue;
      // An interrupted streaming response is not copied into the successor.
      if(row.type==='assistant' && row.message?.stop_reason===null)continue;
      yield canonical([row.uuid,row.type,row.message.content]);
    }
  }
  while(next){
    if(seen.has(next))throw new Error('cyclic Claude continuation');
    seen.add(next);
    const file=join(dirname(session),next+'.jsonl');
    if(!lstatSync(file,{throwIfNoEntry:false})?.isFile())throw new Error('missing Claude continuation '+next);
    const successor=new ClaudeTranscript();
    for(const row of rowsFromFile(file))successor.observe(row);
    if(successor.sessionId!==next || successor.cwd!==source.cwd)
      throw new Error('Claude continuation does not match the original conversation');
    const copy=history(file);
    let matched=false;
    try{
      for(const expected of history(session)){
        if(copy.next().value!==expected)throw new Error('Claude continuation has a different history');
        matched=true;
      }
    }finally{copy.return(undefined);}
    if(!matched)throw new Error('Claude continuation has no shared history');
    session=file;
    next=successor.continuedIn;
  }
}

export async function inspectNativeLog(harness: ReceiverHarness, session: string, workspace: string|undefined, roots:Set<string>, includeSkipped:boolean,indexed?:IndexedSession): Promise<DiscoveredSession | undefined> {
  const before = indexed?undefined:stamp(session);
  const updatedAtMs=indexed?.modified??Number(BigInt(before!.mtimeNs)/1000000n);
  let entry:DiscoveredSession|undefined;
  function match(cwd:unknown,id:unknown,version:unknown,runtimeRoots:unknown=[]) {
    const native=canonicalDirectory(cwd);
    function related(path:string|undefined):boolean {
      if(!path)return false;
      if(workspace===undefined)return statSync(path).isDirectory();
      return roots.has(path);
    }
    const declared=Array.isArray(runtimeRoots)?runtimeRoots.map(canonicalDirectory).filter(related):[];
    const chosen=related(native)?native:workspace && declared.includes(workspace)?workspace:declared[0];
    if(!chosen)return;
    entry={harness,session,id:typeof id==='string'?id:basename(session),workspace:chosen,nativeCwd:typeof cwd==='string'?cwd:chosen,
      completedAtMs:0,updatedAtMs,version:typeof version==='string'||typeof version==='number'?String(version):undefined,
      association:chosen!==native?'runtime_workspace_roots':chosen===workspace?'cwd':'worktree'};
    return entry;
  }
  function finish(completed:number|undefined) {
    if(!entry)return;
    if(completed===undefined)throw new Error('open turn or no completed checkpoint');
    if(before)assertStamp(session,before);
    entry.completedAtMs=completed;return entry;
  }
  try{
    if (harness==='claude') {
      const transcript=new ClaudeTranscript();
      let title:string|undefined,customTitle:string|undefined;
      let invalid:Error|undefined;
      for (const row of rowsFromFile(session)) {
        if(!entry && !row.isSidechain && row.uuid && row.cwd && !match(row.cwd,row.sessionId,row.version))return;
        try{
          transcript.observe(row);
          // A delimiter split across strings cannot safely be redacted. Check
          // suspect records with the same per-field sanitizer used by save.
          if(!invalid && JSON.stringify(row).toLowerCase().includes('-----begin '))scrubJson(row);
        }catch(error){
          if(!includeSkipped)throw error;
          invalid??=error as Error;
        }
        if(row.type==='ai-title')title=excerpt(row.aiTitle);
        if(row.type==='custom-title')customTitle=excerpt(row.customTitle);
        if(!entry || row.isSidechain)continue;
        if(customTitle||title)entry.title=customTitle||title;
        if(row.type==='user' && (row.isCompactSummary===true || row.capsuleCompactionContext===true))entry.hasCompactionContext=true;
        const localCommand=row.rowSource==='local' && typeof row.message?.content==='string' &&
          /^<(?:command-name|local-command-stdout|bash-input|bash-stdout)>/.test(row.message.content);
        if(row.type==='user' && !row.isMeta && !row.isCompactSummary && !localCommand)human(entry,row.message?.content);
      }
      if(!entry)return;
      if(basename(dirname(session))!==claudeProjectDirectory(entry.nativeCwd) || basename(session)!==entry.id+'.jsonl')
        throw new Error('transcript path and session identity disagree');
      if(invalid)throw invalid;
      if(transcript.continuedIn){verifyContinuation(session,transcript);return;}
      const {last,quota,queued}=transcript;
      return finish(last && quota.closed(last) && !queued?milliseconds(last.timestamp):undefined);
    }
    let covered = false;
    const rows = indexed?sqliteRows(session,indexed.record):harness === 'codex'
      ? (function*(){for(const item of codexProjectionRows(session)){covered=item.covered;yield item.row;}})()
      : session.endsWith('.zstd') ? compressedRows(session) : rowsFromFile(session);
    let completed: number | undefined;
    let lineage: ReturnType<typeof resolveCodexLineage> | undefined;
    try {
      const first = (await rows.next()).value;
      const header = harness === 'codex' ? first?.payload : first;
      const candidate=match(header?.cwd,header?.id,harness==='codex'?header?.cli_version:'format '+header?.version,
        harness==='codex'?header?.runtime_workspace_roots:[]);
      if(!header || typeof header.cwd!=='string')throw new Error('missing session header or cwd');
      if(!candidate)return;
      if(!header.id)throw new Error('missing session ID');
      if(harness==='dsh' && Number(header.delegationDepth)>0) candidate.kind='subagent';
      if(harness==='codex'){
        const source=header.source as {subagent?:{thread_spawn?:unknown;other?:string}}|undefined;
        if(header.thread_source==='subagent' || source?.subagent?.thread_spawn) candidate.kind='subagent';
        else if(header.thread_source==='guardian_review' || source?.subagent?.other==='guardian') candidate.kind='sidebar';
      }
      if (harness === 'codex') {
        candidate.title=codexTitle(session,candidate.id);
        if(header.history_base!=null){
          lineage=resolveCodexLineage(session);
          Object.defineProperty(candidate,Symbol.for('agent-capsule/session-dependencies/v1'),{value:lineage.dependencies});
        }
        validateCodexRow(first, true,!!lineage);
      }
      else if (first.type !== 'session' || first.version !== (harness === 'pi' ? 3 : 4))throw new Error('unsupported session format');
      if (harness === 'pi') completed = piCompletion(session,candidate);
      if (harness === 'dsh') {
        if(!indexed && includeSkipped && [...entries(dirname(session))].filter(file=>file.isFile() && /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.test(file.name) && Number(file.name.split('.')[1].slice(1))>=4).length>1)
          throw new Error('ambiguous or newer DSH session generation');
        let active: number | undefined;
        for await (const row of rows) {
          if(row.type==='user/message' && row.data?.source?.kind==='user')human(candidate,row.data.content);
          if (row.type === 'turn/start') {
            if (active !== undefined || !Number.isInteger(row.data?.turn)) throw new Error('invalid turn start');
            active = row.data.turn;
            completed = undefined;
          }
          if (row.type === 'turn/end') {
            if (active === undefined || row.data?.turn !== active) throw new Error('unpaired turn end');
            active = undefined;
            completed = row.data?.reason?.kind === 'completed' ? milliseconds(row.time) : undefined;
          }
        }
        if(!indexed)assertDshJsonlCurrent(session,candidate.id);
      }
      if (harness === 'codex') {
        const local=lineage&&lineage.checkpoint!==null&&lineage.checkpoint===lineage.segments.at(-1)!.scan.checkpoint;
        const checkpoint=new CodexTurnCheckpoint(local?lineage!.openTurn:false);
        const pending:CodexPending = new Map();
        const fallback:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>={};
        const continuation=lineage&&!local?(function*(){let first=true;for(const item of codexLineageProjectionRows(lineage!)){
          if(first){first=false;continue;}covered=item.covered;yield item.row;
        }})():rows;
        for await (const row of continuation) {
          const p = validateCodexRow(row, false);
          checkpoint.observe(row,p);
          if (row.type === 'response_item') {
            projectCodexItem(p,pending,()=>{if(!covered)checkpoint.response();},covered);
            if(p.type==='message' && p.role==='user' && p.capsuleCompactionContext!==true)human(fallback,p.content);
            if(p.type==='message' && p.role==='user' && p.capsuleCompactionContext===true)candidate.hasCompactionContext=true;
          }
          if(row.type==='compacted' && !covered){
            pending.clear();
            for(const item of replacementItems(p))projectCodexItem(item,pending,()=>{});
          }
          if (row.type !== 'event_msg') continue;
          const user=codexSubmittedUser(p);
          if(user && (user.media || humanPreview(user.text)))human(candidate,user.text);
          checkpoint.event(p,row.timestamp,pending);
        }
        if(!candidate.firstMessage)Object.assign(candidate,fallback);
        completed=checkpoint.finish(pending);
        lineage?.verify();
      }
    } finally { await rows.return(undefined); }
    if (session.endsWith('.zstd') && !completeFrames(session))throw new Error('incomplete compressed frame');
    return finish(completed);
  }catch(error){
    if(!includeSkipped||!entry)throw error;
    if(['EACCES','EPERM','EIO','EMFILE','ENFILE'].includes((error as NodeJS.ErrnoException).code??''))throw error;
    // JSON.parse diagnostics in recent runtimes may quote private transcript text.
    entry.skipped=error instanceof SyntaxError?'malformed JSON record':error instanceof Error?error.message:'invalid checkpoint';
    return entry;
  }
}

