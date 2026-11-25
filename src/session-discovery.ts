// Discover persisted, completed checkpoints without loading a host or executing its configuration.
import {
  closeSync, createReadStream, existsSync, fstatSync, openSync, opendirSync,
  readSync, realpathSync, statSync, type Dirent,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { createZstdDecompress } from './zstd.ts';
import {ClaudeRateLimitBoundary,validateClaudeRow} from './claude-checkpoint.ts';
import {claudeProjectDirectory} from './claude-transcript.ts';
import { validateCodexRow } from './codex-rollout.ts';
import { assertStamp, MAX_SESSION_RECORD_BYTES, rowsFromFile, stamp, type SourceStamp } from './session-io.ts';
import type { Harness } from './types.ts';

export interface DiscoveredSession {
  harness: Harness;
  session: string;
  workspace: string;
  nativeCwd: string;
  completedAtMs: number;
  id: string;
}

interface DiscoveryOptions {
  harness?: Harness;
  env?: NodeJS.ProcessEnv;
  home?: string;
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
function* bucketSessions(root: string, harness: 'pi' | 'dsh'): Generator<string> {
  for (const bucket of entries(root)) {
    if (!bucket.isDirectory() || !/^--.*--$/.test(bucket.name)) continue;
    const directory = join(root, bucket.name);
    for (const item of entries(directory)) {
      const path = join(directory, item.name);
      if (harness === 'pi' && item.isFile() && item.name.endsWith('.jsonl')) yield path;
      if (harness === 'dsh' && item.isDirectory()) {
        let current: string | undefined;
        let ambiguous = false;
        for (const file of entries(path)) {
          if (!file.isFile()) continue;
          const generation = /^session\.v(\d+)\.jsonl(?:\.zstd)?$/.exec(file.name);
          if (!generation) continue;
          const version = Number(generation[1]);
          if (version > 4 || (version === 4 && current !== undefined)) ambiguous = true;
          if (version === 4) current = file.name;
        }
        // Retained old generations are immutable predecessors. Never silently select one
        // when a newer unknown generation exists, or guess between mixed encodings.
        if (current && !ambiguous) yield join(path, current);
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

export function nativeSessionFiles(harness: Harness, env: NodeJS.ProcessEnv, home: string): Iterable<string> {
  if (harness === 'claude') return claudeTranscripts(join(homePath(env.CLAUDE_CONFIG_DIR,home,'.claude'),'projects'));
  if (harness === 'pi') return bucketSessions(join(homePath(env.PI_CODING_AGENT_DIR, home, '.pi/agent'), 'sessions'), 'pi');
  if (harness === 'dsh') {
    // Both released base and sdk-minimal compose the persistence backend with dshHomePath('sessions').
    return bucketSessions(join(homePath(env.DSH_HOME, home, '.dsh'), 'sessions'), 'dsh');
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

function piCompletion(path: string): number | undefined {
  let completed: number | undefined;
  let ancestor: string | undefined;
  for (const row of reversePiRows(path)) {
    if (!row || typeof row.id !== 'string') return;
    if (ancestor !== undefined && row.id !== ancestor) continue;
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

async function discoverSession(harness: Harness, session: string, workspace: string): Promise<DiscoveredSession | undefined> {
  const before = stamp(session);
  if (harness==='claude') {
    // Bucket names can collide after punctuation folding. Confirm the row's cwd as well.
    if (!session.endsWith('.jsonl')) return;
    const quota=new ClaudeRateLimitBoundary();
    let closed=false, queued=false, id:string|undefined, cwd:string|undefined, time:number|undefined;
    for (const row of rowsFromFile(session)) {
      validateClaudeRow(row);
      quota.observe(row);
      id ??= String(row.sessionId);
      if (row.sessionId!==id) return;
      if (row.type==='queue-operation') queued=row.operation==='enqueue';
      if (row.isSidechain || (row.type!=='user' && row.type!=='assistant')) continue;
      cwd=String(row.cwd);
      if (realpathSync(cwd)!==workspace) return;
      const msg=row.message as Record<string,unknown>;
      closed=(row.type==='assistant' && msg.stop_reason==='end_turn' && typeof row.requestRef==='string') || quota.accepted?.leaf===row.uuid;
      time=milliseconds(row.timestamp);
    }
    if (!cwd || !id || !closed || queued || time===undefined || !session.endsWith('/'+claudeProjectDirectory(cwd)+'/'+id+'.jsonl')) return;
    assertStamp(session,before);
    const result={harness,session,workspace,nativeCwd:cwd,completedAtMs:time,id};
    fingerprints.set(result,before);
    return result;
  }
  const rows = session.endsWith('.zstd') ? compressedRows(session) : rowsFromFile(session);
  let completed: number | undefined;
  let nativeCwd: string | undefined;
  let id: string | undefined;
  try {
    const first = (await rows.next()).value;
    const header = harness === 'codex' ? first?.payload : first;
    if (!header || typeof header.cwd !== 'string' || !isAbsolute(header.cwd) ||
        realpathSync(header.cwd) !== workspace || typeof header.id !== 'string' || !header.id) return;
    id = header.id;
    nativeCwd = header.cwd;
    if (harness === 'codex') validateCodexRow(first, true);
    else if (first.type !== 'session' || first.version !== (harness === 'pi' ? 3 : 4)) return;

    if (harness === 'pi') completed = piCompletion(session);
    if (harness === 'dsh') {
      let active: number | undefined;
      for await (const row of rows) {
        if (row.type === 'turn/start') {
          if (active !== undefined || !Number.isInteger(row.data?.turn)) return;
          active = row.data.turn;
          completed = undefined;
        }
        if (row.type === 'turn/end') {
          if (active === undefined || row.data?.turn !== active) return;
          active = undefined;
          completed = row.data?.reason?.kind === 'completed' ? milliseconds(row.time) : undefined;
        }
      }
    }
    if (harness === 'codex') {
      let active = false;
      const pending = new Set<string>();
      for await (const row of rows) {
        const p = validateCodexRow(row, false);
        if (row.type === 'response_item') {
          completed = undefined;
          if (p.type === 'function_call' || p.type === 'custom_tool_call') {
            if (typeof p.call_id !== 'string' || pending.has(p.call_id)) return;
            pending.add(p.call_id);
          }
          if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
            if (typeof p.call_id !== 'string' || !pending.delete(p.call_id)) return;
          }
        }
        if (row.type === 'turn_context') completed = undefined;
        if (row.type !== 'event_msg') continue;
        if (p.type === 'user_message') completed = undefined;
        if (p.type === 'task_started' || p.type === 'turn_started') {
          active = true; completed = undefined;
        }
        if (p.type === 'turn_aborted') { active = false; completed = undefined; }
        if (p.type === 'task_complete' || p.type === 'turn_complete') {
          if (!active || pending.size) return;
          active = false; completed = milliseconds(row.timestamp);
        }
      }
      if (active || pending.size) return;
    }
  } finally { await rows.return(undefined); }
  if (completed === undefined || id === undefined || nativeCwd === undefined) return;
  if (session.endsWith('.zstd') && !completeFrames(session)) return;
  assertStamp(session, before);
  const result = { harness, session, workspace, nativeCwd, completedAtMs: completed, id };
  fingerprints.set(result, before);
  return result;
}

export async function discoverSessions(workspace: string, options: DiscoveryOptions = {}): Promise<DiscoveredSession[]> {
  const env = options.env ?? process.env;
  const home = options.home ?? env.HOME ?? homedir();
  const root = realpathSync(workspace);
  const result: DiscoveredSession[] = [];
  const harnesses: Harness[] = options.harness ? [options.harness] : ['pi', 'dsh', 'codex', 'claude'];
  for (const harness of harnesses) {
    for (const path of nativeSessionFiles(harness, env, home)) {
      try {
        const candidate = await discoverSession(harness, path, root);
        if (candidate) result.push(candidate);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (['EACCES', 'EPERM', 'EIO', 'EMFILE', 'ENFILE'].includes(code ?? '')) throw error;
        // Torn, unsupported, vanished and concurrently modified logs are ineligible.
      }
    }
  }
  const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;
  return result.sort((a, b) => b.completedAtMs - a.completedAtMs || compare(a.harness, b.harness) ||
    compare(a.id, b.id) || compare(a.session, b.session));
}

export function selectDiscovered(sessions: DiscoveredSession[], strictSingle = false): DiscoveredSession {
  if (!sessions.length) throw new Error('No completed session for this workspace. Finish a turn or use --session and --harness.');
  if (strictSingle && sessions.length !== 1) throw new Error('Multiple completed sessions. Use --pick or specify --harness and --session.');
  return sessions[0];
}
