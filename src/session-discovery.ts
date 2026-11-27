// Discover persisted, completed checkpoints without loading a host or executing its configuration.
import {
  closeSync, createReadStream, existsSync, fstatSync, openSync, opendirSync,
  readSync, realpathSync, statSync, type Dirent,
} from 'node:fs';
import {canonicalDirectory,worktreeRoots} from './worktree-roots.ts';
import {basename, sep} from 'node:path';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createZstdDecompress } from './zstd.ts';
import {ClaudeRateLimitBoundary,validateClaudeRow} from './claude-checkpoint.ts';
import {claudeProjectDirectory} from './claude-transcript.ts';
import {humanPreview} from './desktop-text.ts';
import { codexSubmittedUser, projectCodexItem, replacementItems, validateCodexRow } from './codex-rollout.ts';
import { assertStamp, MAX_SESSION_RECORD_BYTES, rowsFromFile, stamp, type SourceStamp } from './session-io.ts';
import type { Harness } from './types.ts';

export interface DiscoveredSession {
  harness: Harness;
  session: string;
  workspace: string;
  nativeCwd: string;
  completedAtMs: number;
  id: string;
  version?: string;
  firstMessage?: string;
  lastMessage?: string;
  skipped?: string;
  updatedAtMs?: number;
  association?: 'cwd' | 'worktree' | 'runtime_workspace_roots';
}

interface DiscoveryOptions {
  harness?: Harness;
  env?: NodeJS.ProcessEnv;
  home?: string;
  includeSkipped?: boolean;
  onUnattributed?: (harness:Harness)=>void;
}
const fingerprints = new WeakMap<DiscoveredSession, SourceStamp>();

export function assertSessionUnchanged(candidate: DiscoveredSession): void {
  const before = fingerprints.get(candidate);
  if (!before) throw new Error('Session was not selected by discovery');
  assertStamp(candidate.session, before);
}

export function resolveWorkspace(explicit?: string, cwd = process.cwd()): {workspace: string; ascended: boolean} {
  const start = realpathSync(resolve(cwd, explicit ?? '.'));
  if (!statSync(start).isDirectory()) throw new Error('Workspace must be a directory');
  if (explicit !== undefined) return { workspace: start, ascended: false };
  let nearest: string | undefined;
  for (let path = start; ; path = dirname(path)) {
    if (existsSync(join(path, '.git'))) return { workspace: path, ascended: path !== start };
    if (!nearest && ['AGENTS.md', 'CLAUDE.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod']
      .some(marker => existsSync(join(path, marker)))) nearest = path;
    if (path === dirname(path)) break;
  }
  return { workspace: nearest ?? start, ascended: !!nearest && nearest !== start };
}

function* entries(directory: string): Generator<Dirent> {
  let handle;
  try { handle = opendirSync(directory); }
  catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
    throw error;
  }
  try {
    let entry;
    while ((entry = handle.readSync()) !== null) yield entry;
  } finally { handle.closeSync(); }
}

// Pi and DSH project bucket names are lossy (and can encode a cwd symlink).
// The native header, never the bucket name, identifies the workspace.
function* bucketSessions(root: string, harness: 'pi' | 'dsh', includeSkipped=false): Generator<string> {
  for (const bucket of entries(root)) {
    if (!bucket.isDirectory() || !/^--.*--$/.test(bucket.name)) continue;
    const directory = join(root, bucket.name);
    for (const item of entries(directory)) {
      const path = join(directory, item.name);
      if (harness === 'pi' && item.isFile() && item.name.endsWith('.jsonl')) yield path;
      if (harness === 'dsh' && item.isDirectory()) {
        let current: string | undefined;
        let ambiguous = false;
        let newest: string|undefined;
        for (const file of entries(path)) {
          if (!file.isFile()) continue;
          const generation = /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.exec(file.name);
          if (!generation) continue;
          const version = Number(generation[1]);
          if(version>4)newest=file.name;
          if (version > 4 || (version === 4 && current !== undefined)) ambiguous = true;
          if (version === 4) current = file.name;
        }
        // Retained old generations are immutable predecessors. Never silently select one
        // when a newer unknown generation exists, or guess between mixed encodings.
        if (current && !ambiguous) yield join(path, current);
        else if(includeSkipped && ambiguous && (current||newest))yield join(path,(current??newest)!);
      }
    }
  }
}

function* codexSessions(path: string, depth = 0): Generator<string> {
  for (const item of entries(path)) {
    if (depth < 3 && item.isDirectory() && (depth === 0 ? /^\d{4}$/ : /^\d{2}$/).test(item.name))
      yield* codexSessions(join(path, item.name), depth + 1);
    if (depth === 3 && item.isFile() && /^rollout-.+\.jsonl$/.test(item.name)) yield join(path, item.name);
  }
}

function* claudeTranscripts(root: string): Generator<string> {
  for (const project of entries(root)) {
    if (!project.isDirectory()) continue;
    const directory = join(root, project.name);
    for (const file of entries(directory)) {
      if (file.isFile() && file.name.endsWith('.jsonl')) yield join(directory, file.name);
    }
  }
}

function homePath(value: string | undefined, home: string, fallback: string): string {
  const configured = value?.trim();
  if (!configured) return join(home, fallback);
  if (configured === '~') return home;
  return configured.startsWith('~/') ? join(home, configured.slice(2)) : resolve(configured);
}

export function nativeSessionFiles(harness: Harness, env: NodeJS.ProcessEnv, home: string, includeSkipped=false): Iterable<string> {
  if (harness === 'claude') return claudeTranscripts(join(homePath(env.CLAUDE_CONFIG_DIR,home,'.claude'),'projects'));
  if (harness === 'pi') return bucketSessions(join(homePath(env.PI_CODING_AGENT_DIR, home, '.pi/agent'), 'sessions'), 'pi');
  if (harness === 'dsh') {
    // Both released base and sdk-minimal compose the persistence backend with dshHomePath('sessions').
    return bucketSessions(join(homePath(env.DSH_HOME, home, '.dsh'), 'sessions'), 'dsh',includeSkipped);
  }
  return codexSessions(join(homePath(env.CODEX_HOME, home, '.codex'), 'sessions'));
}

// Some native decoders finish at the last complete frame and accept a torn next frame.
// Walk RFC 8878 frame and block headers independently, without reading compressed payloads.
function completeFrames(path: string): boolean {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const header = Buffer.alloc(5);
    let at = 0;
    const read = (count: number): boolean => {
      if (at + count > size || readSync(fd, header, 0, count, at) !== count) return false;
      at += count;
      return true;
    };
    while (at < size) {
      if (!read(5) || header.readUInt32LE() !== 0xfd2fb528) return false;
      const descriptor = header[4];
      if (descriptor & 0x08) return false;
      const single = (descriptor & 0x20) !== 0;
      const contentSize = [single ? 1 : 0, 2, 4, 8][descriptor >>> 6];
      at += (single ? 0 : 1) + [0, 1, 2, 4][descriptor & 3] + contentSize;
      let last: boolean;
      do {
        if (!read(3)) return false;
        const block = header.readUIntLE(0, 3);
        const type = (block >>> 1) & 3;
        const length = block >>> 3;
        if (type === 3 || length > 128 * 1024) return false;
        at += type === 1 ? 1 : length;
        last = (block & 1) !== 0;
      } while (!last);
      if (descriptor & 0x04) at += 4;
      if (at > size) return false;
    }
    return size > 0;
  } finally { closeSync(fd); }
}

async function* compressedRows(path: string): AsyncGenerator<any> {
  const stream = createReadStream(path).compose(createZstdDecompress());
  let parts: Buffer[] = [];
  let length = 0;
  try {
    for await (const chunk of stream) {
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
  } finally { stream.destroy(); }
}

// Read only the ancestry ending at Pi's physical leaf. A branch rewind can put
// the last conversational ancestor far behind unrelated turns. No history index is retained.
function* reversePiRows(path: string): Generator<any> {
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
      if (end === size && bytes[amount - 1] !== 10) throw new Error('Incomplete Pi session record');
      for (let right = amount; right > 0;) {
        const newline = bytes.lastIndexOf(10, right - 1);
        const part = bytes.subarray(newline + 1, right);
        length += part.length;
        if (length > MAX_SESSION_RECORD_BYTES) throw new Error('Session record exceeds bound');
        if (part.length) parts.push(part);
        if (newline < 0) break;
        const line = parts.length === 1 ? parts[0].toString('utf8') : Buffer.concat(parts.reverse(), length).toString('utf8');
        parts = []; length = 0; right = newline;
        if (line.trim()) yield JSON.parse(line);
      }
    }
    // Remaining first line is the session header, already admitted by discoverSession.
  } finally { closeSync(fd); }
}

function milliseconds(value: unknown): number | undefined {
  const time = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

function piCompletion(path: string, candidate:DiscoveredSession): number | undefined {
  let completed: number | undefined;
  let ancestor: string | undefined;
  for (const row of reversePiRows(path)) {
    if (!row || typeof row.id !== 'string') return;
    if (ancestor !== undefined && row.id !== ancestor) continue;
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
  return Array.from(value.slice(0,400).replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu,' ').trim()).slice(0,45).join('');
}
function human(row:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>,value:unknown) {
  const text=excerpt(humanPreview(value));
  if(text){row.firstMessage??=text;row.lastMessage=text;}
}

async function discoverSession(harness: Harness, session: string, workspace: string|undefined, roots:Set<string>, includeSkipped:boolean): Promise<DiscoveredSession | undefined> {
  const before = stamp(session);
  const updatedAtMs=Number(BigInt(before.mtimeNs)/1000000n);
  let entry:DiscoveredSession|undefined;
  function match(cwd:unknown,id:unknown,version:unknown,runtimeRoots:unknown=[]) {
    const native=canonicalDirectory(cwd);
    function related(path:string|undefined):boolean {
      if(!path)return false;
      if(workspace===undefined)return statSync(path).isDirectory();
      if(roots.has(path))return true;
      if(harness!=='codex'||![...roots].some(root=>path.startsWith(root+sep)))return false;
      // A nested independent checkout belongs to a different project.
      for(let cursor=path;!roots.has(cursor);cursor=dirname(cursor))
        if(existsSync(join(cursor,'.git')))return false;
      return true;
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
    assertStamp(session,before);entry.completedAtMs=completed;fingerprints.set(entry,before);return entry;
  }
  try{
    if (harness==='claude') {
      const quota=new ClaudeRateLimitBoundary();
      let closed=false,queued=false,time:number|undefined;
      for (const row of rowsFromFile(session)) {
        if(!entry && row.cwd && !match(row.cwd,row.sessionId,row.version))return;
        validateClaudeRow(row);quota.observe(row);
        if(entry && row.sessionId!==entry.id)throw new Error('mixed session IDs');
        if(row.type==='queue-operation')queued=row.operation==='enqueue';
        if(row.isSidechain || (row.type!=='user' && row.type!=='assistant'))continue;
        if(!entry || canonicalDirectory(row.cwd)!==entry.workspace)return;
        const msg=row.message as Record<string,unknown>;
        if(row.type==='user' && !row.isMeta)human(entry,msg.content);
        closed=(row.type==='assistant' && msg.stop_reason==='end_turn' && typeof row.requestRef==='string') || quota.accepted?.leaf===row.uuid;
        time=milliseconds(row.timestamp);
      }
      if(!entry)return;
      if(!session.endsWith('/'+claudeProjectDirectory(entry.nativeCwd)+'/'+entry.id+'.jsonl'))throw new Error('transcript path and session identity disagree');
      return finish(closed&&!queued?time:undefined);
    }
    const rows = session.endsWith('.zstd') ? compressedRows(session) : rowsFromFile(session);
    let completed: number | undefined;
    try {
      const first = (await rows.next()).value;
      const header = harness === 'codex' ? first?.payload : first;
      const candidate=match(header?.cwd,header?.id,harness==='codex'?header?.cli_version:'format '+header?.version,
        harness==='codex'?header?.runtime_workspace_roots:[]);
      if(!header || typeof header.cwd!=='string')throw new Error('missing session header or cwd');
      if(!candidate)return;
      if(!header.id)throw new Error('missing session ID');
      if (harness === 'codex') validateCodexRow(first, true);
      else if (first.type !== 'session' || first.version !== (harness === 'pi' ? 3 : 4))throw new Error('unsupported session format');
      if (harness === 'pi') completed = piCompletion(session,candidate);
      if (harness === 'dsh') {
        if(includeSkipped && [...entries(dirname(session))].filter(file=>file.isFile() && /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.test(file.name) && Number(file.name.split('.')[1].slice(1))>=4).length>1)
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
      }
      if (harness === 'codex') {
        let active = false,aborted=false;
        const pending = new Map<string,string>();
        const fallback:Pick<DiscoveredSession,'firstMessage'|'lastMessage'>={};
        for await (const row of rows) {
          const p = validateCodexRow(row, false);
          if (row.type === 'response_item') {
            projectCodexItem(p,pending,()=>{completed=undefined;});
            if(p.type==='message'&&p.role==='user')human(fallback,p.content);
          }
          if(row.type==='compacted'){
            pending.clear();
            for(const item of replacementItems(p))projectCodexItem(item,pending,()=>{});
          }
          if (row.type !== 'event_msg') continue;
          const user=codexSubmittedUser(p);
          if(user && (user.media || humanPreview(user.text))){completed=undefined;human(candidate,user.text);}
          if (p.type === 'task_started' || p.type === 'turn_started') {
            active = true; aborted=false; completed = undefined;
          }
          if (p.type === 'turn_aborted') { active = false; aborted=true; completed = undefined; }
          if (p.type === 'task_complete' || p.type === 'turn_complete') {
            if (!active || pending.size)throw new Error('unpaired turn completion or outstanding tool call');
            active = false; completed = milliseconds(row.timestamp);
          }
        }
        if(aborted)throw new Error('last turn was aborted');
        if(!candidate.firstMessage)Object.assign(candidate,fallback);
        if (active || pending.size)throw new Error('open turn or outstanding tool call');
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

export async function discoverSessions(workspace: string, options: DiscoveryOptions = {}): Promise<DiscoveredSession[]> {
  const env = options.env ?? process.env;
  const home = options.home ?? env.HOME ?? homedir();
  const root = realpathSync(workspace);
  const related=worktreeRoots(root);
  const result: DiscoveredSession[] = [];
  const harnesses: Harness[] = options.harness ? [options.harness] : ['pi', 'dsh', 'codex', 'claude'];
  for (const harness of harnesses) {
    for (const path of nativeSessionFiles(harness, env, home,!!options.includeSkipped)) {
      try {
        const candidate = await discoverSession(harness, path, root, related, !!options.includeSkipped);
        if (candidate) result.push(candidate);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (['EACCES', 'EPERM', 'EIO', 'EMFILE', 'ENFILE'].includes(code ?? '')) throw error;
        // Headers can be unreadable before a workspace is known. Expose only an anonymous count.
        options.onUnattributed?.(harness);
      }
    }
  }
  const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
  return result.sort((a, b) => Number(!!a.skipped)-Number(!!b.skipped) || b.completedAtMs - a.completedAtMs || compare(a.harness, b.harness) ||
    compare(a.id, b.id) || compare(a.session, b.session));
}

/** Read newest candidates first and stop decoding histories when the chat list is full. */
export async function recentSessions(exclude?:{harness:Harness;id:string},limit=12):Promise<DiscoveredSession[]> {
  const files:{harness:Harness;file:string;modified:number}[]=[];
  for(const harness of ['codex','claude','dsh','pi'] as const){
    try {
      for (const file of nativeSessionFiles(harness, process.env, process.env.HOME ?? homedir())) {
        const info = statSync(file, {throwIfNoEntry: false});
        if (info?.isFile()) files.push({harness, file, modified: info.mtimeMs});
      }
    } catch (error) {
      // Desktop access controls can hide one application's library. Keep the
      // conversations already found and continue to the other applications.
      if (!['EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error;
    }
  }
  files.sort((a,b)=>b.modified-a.modified || a.file.localeCompare(b.file));
  const result:DiscoveredSession[]=[];
  for(const {harness,file} of files){
    let session;
    try{ session=await discoverSession(harness,file,undefined,new Set(),true); }
    catch(error){
      if(['EIO','EMFILE','ENFILE'].includes((error as NodeJS.ErrnoException).code??''))throw error;
      continue; // A missing, malformed or unreadable file cannot be selected.
    }
    if(!session || session.skipped || harness===exclude?.harness && session.id===exclude.id)continue;
    result.push(session);
    if(result.length>=limit)break;
  }
  return result;
}

export function selectDiscovered(sessions: DiscoveredSession[], strictSingle = false): DiscoveredSession {
  sessions=sessions.filter(row=>!row.skipped);
  if (!sessions.length) throw new Error('No completed session for this workspace. Finish a turn or use --session and --harness.');
  if (strictSingle && sessions.length !== 1) throw new Error('Multiple completed sessions. Use --pick or specify --harness and --session.');
  return sessions[0];
}

export function pickDiscovered(rows:DiscoveredSession[],selector:string):DiscoveredSession {
  const matches=/^[1-9]\d*$/.test(selector)&&Number(selector)<=rows.length?[rows[Number(selector)-1]]:
    rows.filter(row=>selector && row.id.startsWith(selector));
  if(matches.length!==1)throw new Error(matches.length?'Ambiguous session ID prefix':'No session matches selection');
  if(matches[0].skipped)throw new Error('Session skipped: '+matches[0].skipped);
  return matches[0];
}

export function sessionList(rows:DiscoveredSession[]):string {
  if(!rows.length)return 'No associated sessions found for this project.';
  const age = (ms:number) => {
    const minutes=Math.max(0,Math.floor((Date.now()-ms)/60000));
    return minutes<1?'now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':Math.floor(minutes/1440)+'d ago';
  };
  return rows.map((row,i)=>[
    '['+(i+1)+'] '+row.harness+' '+(row.version??'unknown version')+'  '+age(row.updatedAtMs??row.completedAtMs)+'  '+row.id,
    '   '+(row.skipped?'skipped ('+row.skipped+')':'ready')+'  '+'['+row.association+': '+row.workspace+']',
    '   '+(row.firstMessage??'—')+(row.lastMessage&&row.lastMessage!==row.firstMessage?' → '+row.lastMessage:''),
  ].map(line=>line.replace(/[\p{Cc}\p{Cf}]/gu,' ')).join('\n')).join('\n');
}
