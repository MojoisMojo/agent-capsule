import {resumeCommand} from './cli-paths.ts';
import {withStoreActivity} from './store-activity.ts';
import {spawn} from 'node:child_process';
import {isIP} from 'node:net';
import {isAbsolute, join} from 'node:path';
import type {Readable, Writable} from 'node:stream';
import {countField, FrameReader, hashField, readObject, type WriteBytes, writeFrame, writeObject} from './binary-frames.ts';
import {assertDistributionRef, hasVerified, hasVerifiedGraph, incomingStore, publishIncoming, verifiedGraph} from './distribution.ts';
import {load, type LoadOptions} from './image.ts';
import {Store} from './store.ts';
import type {Harness} from './types.ts';

const PROTOCOL = 'capsule/ssh/1';
const LEGACY_PROTOCOL = 'agent-go/ssh/1';
const PROTOCOLS = new Set([PROTOCOL, LEGACY_PROTOCOL]);
const BATCH = 1024;

export interface SSHOptions {
  ref?: string;
  expected?: string | null;
  into?: string;
  target?: Harness;
  loadOptions?: LoadOptions;
}
interface TransferResult {
  image: string;
  protocol: string;
  transferredBytes: number;
  transferredObjects: number;
  reachableObjects: number;
  restored?: {image:string; harness:Harness; workspace:string; session:string; sessionId:string; resources?:string; resume?:string; recovery:string};
}

function pathField(value: unknown): string {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\x00-\x1f\x7f]/.test(value)) throw new Error('SSH transport requires an absolute path');
  return value;
}

function parseEndpoint(uri: string) {
  const endpoint = new URL(uri);
  if (!uri.startsWith('ssh://') || endpoint.protocol !== 'ssh:' || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error('Expected ssh://[user@]host[:port]/absolute/store');
  }
  const hostname = endpoint.hostname;
  const literal = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1,-1) : '';
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(hostname) && isIP(literal) !== 6) throw new Error('Invalid SSH host');
  const user = decodeURIComponent(endpoint.username);
  if (user && !/^[a-z0-9_][a-z0-9._-]*$/i.test(user)) throw new Error('Invalid SSH user');
  if (endpoint.port && Number(endpoint.port) < 1) throw new Error('Invalid SSH port');
  return {host:literal || hostname, user, port:endpoint.port, store:pathField(decodeURIComponent(endpoint.pathname))};
}

function validateOptions(raw: unknown): SSHOptions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid SSH transfer options');
  const options = raw as SSHOptions;
  if (options.ref !== undefined) assertDistributionRef(options.ref);
  if (options.expected !== undefined) {
    if (!options.ref) throw new Error('Expected version requires a target ref');
    if (options.expected !== null) hashField(options.expected);
  }
  if (options.into !== undefined) pathField(options.into);
  if (options.target !== undefined && options.target !== 'pi' && options.target !== 'dsh' && options.target !== 'codex' && options.target !== 'claude') throw new Error('Unknown target harness');
  if (options.loadOptions !== undefined) {
    const arg = options.loadOptions;
    if (!arg || typeof arg !== 'object' || Array.isArray(arg)
      || (arg.rewriteBuiltins !== undefined && typeof arg.rewriteBuiltins !== 'boolean')
      || (arg.availableTargetTools !== undefined && (!Array.isArray(arg.availableTargetTools) || !arg.availableTargetTools.every(s => typeof s === 'string')))) {
      throw new Error('Invalid remote load options');
    }
  }
  return options;
}

function hashList(value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length > limit) throw new Error('Invalid SSH object list');
  return value.map(hashField);
}

async function sendGraph(source: Store, imageOrRef: string, reader: FrameReader, write: WriteBytes): Promise<TransferResult> {
  return withStoreActivity(source.root,()=> sendGraphActive(source,imageOrRef,reader,write));
}

async function sendGraphActive(source: Store, imageOrRef: string, reader: FrameReader, write: WriteBytes): Promise<TransferResult> {
  const image = source.resolve(imageOrRef);
  const graph = verifiedGraph(source,image);
  await writeFrame(write, {op:'image', image, count:graph.size, delta:1, protocol:PROTOCOL});
  let transferredObjects = 0, transferredBytes = 0;

  const offer = async (batch: string[]) => {
    await writeFrame(write, {op:'offer', ids:batch});
    const response = await reader.frame('need');
    const need = hashList(response.ids, batch.length);
    const allowed = new Set(batch);
    for (const id of need) {
      if (!allowed.delete(id)) throw new Error('Peer requested an unoffered object');
      transferredBytes += await writeObject(write, source, id);
      transferredObjects++;
    }
    await reader.frame('received');
    return response;
  };
  // The first offer is valid on every v1 peer. An older receiver simply
  // answers "need"; it never waits for a negotiation reply it cannot parse.
  const first = await offer([image]);
  let base: string | undefined;
  if (first.delta === 1) {
    const suggested = first.base == null ? undefined : hashField(first.base);
    if (suggested && hasVerifiedGraph(source,suggested)) base = suggested;
    await writeFrame(write, {op:'plan',base:base ?? null});
  }
  let batch: string[] = [];
  for (const id of graph.ids(base)) {
    if (id === image) continue;
    batch.push(id);
    if (batch.length === BATCH) { await offer(batch); batch = []; }
  }
  if (batch.length) await offer(batch);
  await writeFrame(write, {op:'commit'});
  const done = await reader.frame('published');
  if (done.image !== image || done.reachableObjects !== graph.size || done.transferredBytes !== transferredBytes || done.transferredObjects !== transferredObjects) {
    throw new Error('Remote publication receipt does not match the transfer');
  }
  return {image, protocol:done.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, reachableObjects:graph.size, transferredObjects, transferredBytes, ...(done.restored ? {restored:done.restored as TransferResult['restored']} : {})};
}

async function receiveGraph(target: Store, options: SSHOptions, reader: FrameReader, write: WriteBytes): Promise<TransferResult> {
  return withStoreActivity(target.root,()=> receiveGraphActive(target,options,reader,write));
}

async function receiveGraphActive(target: Store, options: SSHOptions, reader: FrameReader, write: WriteBytes): Promise<TransferResult> {
  const expected = options.expected !== undefined ? options.expected : options.ref ? target.readRef(options.ref) : undefined;
  const imageFrame = await reader.frame('image');
  const image = hashField(imageFrame.image);
  const count = countField(imageFrame.count);
  const stage = incomingStore(target, image);
  const offered = new Set<string>();
  let transferredObjects = 0, transferredBytes = 0;
  if (!count) throw new Error('SSH image inventory must include its root');
  const delta = imageFrame.delta === 1;
  let confirmedBase: string | undefined;
  let base: string | undefined;
  for (;;) {
    const frame = await reader.frame();
    if (frame.op === 'commit') break;
    if (frame.op !== 'offer') throw new Error('Expected an SSH offer or commit frame');
    const ids = hashList(frame.ids,Math.min(BATCH,count-offered.size));
    if (!ids.length) throw new Error('Empty SSH object offer');
    const first = delta && offered.size === 0;
    if (first && (ids.length !== 1 || ids[0] !== image)) throw new Error('Expected image root in the first SSH offer');
    const need: string[] = [];
    for (const id of ids) {
      if (offered.has(id)) throw new Error('Duplicate SSH object offer');
      offered.add(id);
      if (!hasVerified(target, id) && !hasVerified(stage, id)) need.push(id);
    }
    if (first) {
      const candidate = options.ref ? target.readRef(options.ref) : undefined;
      confirmedBase = hasVerifiedGraph(target,image) ? image :
        candidate && hasVerifiedGraph(target,candidate) ? candidate : undefined;
    }
    await writeFrame(write, {op:'need', ids:need, ...(first ? {delta:1,base:confirmedBase ?? null} : {})});
    for (const id of need) {
      const object = await reader.frame('object');
      if (hashField(object.id) !== id) throw new Error('Unexpected object in SSH stream');
      const size = countField(object.size);
      await readObject(reader, stage, id, size);
      transferredBytes += size;
      transferredObjects++;
    }
    await writeFrame(write, {op:'received'});
    if (first) {
      const plan = await reader.frame('plan');
      if (plan.base !== null) {
        base = hashField(plan.base);
        if (base !== confirmedBase) throw new Error('SSH base was not confirmed by the receiver');
      }
    }
  }
  if (!offered.has(image)) throw new Error('SSH inventory is missing its image root');
  // The root probe is not part of the delta if the confirmed base already owns it.
  if (base && verifiedGraph(target,base).has(image)) offered.delete(image);
  const published = publishIncoming(target, image, options.ref, expected, {base,offered,count});
  const result: TransferResult = {...published, protocol:imageFrame.protocol === PROTOCOL ? PROTOCOL : LEGACY_PROTOCOL, transferredObjects, transferredBytes};
  if (options.into) {
    const recovery = load(target, image, options.into, options.target, options.loadOptions);
    const {workspace, session, sessionId, harness, resources} = recovery;
    result.restored = {image, workspace, session, sessionId, harness, resources, resume:resumeCommand(recovery,image,target.root), recovery:join(options.into, 'recovery.json')};
  }
  await writeFrame(write, {op:'published', ...result});
  return result;
}

function streamWriter(stream: Writable): WriteBytes {
  // The callback reports EPIPE to the awaiting caller. Node emits 'error' separately.
  stream.on('error', () => {});
  return bytes => new Promise<void>((resolve, reject) => {
    stream.write(bytes, error => error ? reject(error) : resolve());
  });
}

/** The peer has the privileges of the authenticated SSH login. All paths travel as data. */
export async function serveSSHStdio(input: Readable = process.stdin, output: Writable = process.stdout) {
  const reader = new FrameReader(input);
  const write = streamWriter(output);
  try {
    const hello = await reader.frame('hello');
    if (typeof hello.protocol !== 'string' || !PROTOCOLS.has(hello.protocol)) throw new Error('Unsupported SSH transport version');
    const store = new Store(pathField(hello.store));
    if (hello.direction === 'push') {
      await receiveGraph(store, validateOptions(hello.options), reader, write);
    } else if (hello.direction === 'pull' && typeof hello.selector === 'string') {
      await sendGraph(store, hello.selector, reader, write);
    } else throw new Error('Invalid SSH operation');
  } catch (error) {
    try { await writeFrame(write, {op:'error', message:String(error instanceof Error ? error.message : error).slice(0,4096)}); }
    catch { /* The caller may already have disconnected. */ }
    throw error;
  } finally { input.pause(); }
}

async function transferSSH(direction: 'push'|'pull', store: Store, uri: string, selector: string, options: SSHOptions) {
  const endpoint = parseEndpoint(uri);
  validateOptions(options);
  const override = process.env.CAPSULE_SSH_REMOTE_BIN ?? process.env.AGENT_GO_SSH_REMOTE_BIN;
  // OpenSSH sends its remote command through the login shell. Only the trusted
  // binary name appears here. No store, ref, or output path is interpolated.
  if (override) pathField(override);
  const remoteCommand = override
    ? "exec '" + override.replaceAll("'", "'\\''") + "' transport-stdio"
    : 'if command -v capsule >/dev/null 2>&1; then exec capsule transport-stdio; else exec agent-go transport-stdio; fi';
  const args = ['-T', ...(endpoint.port ? ['-p', endpoint.port] : []), ...(endpoint.user ? ['-l', endpoint.user] : []),
    '--', endpoint.host, remoteCommand];
  const child = spawn('ssh', args, {stdio:['pipe','pipe','pipe']});
  let diagnostic = '';
  child.stderr.setEncoding('utf8').on('data', text => { diagnostic = (diagnostic + text).slice(-4096); });
  const closed = new Promise<number|null>(resolve => {
    child.on('error', error => { diagnostic = error.message; });
    child.once('close', resolve);
  });
  const reader = new FrameReader(child.stdout);
  const send = streamWriter(child.stdin);
  let written = 0;
  const write: WriteBytes = async bytes => { await send(bytes); written += bytes.length; };
  try {
    // A v1-only peer validates hello before sending any frames. Negotiate the
    // preferred spelling on image/published without another SSH round trip.
    const hello = {op:'hello', protocol:LEGACY_PROTOCOL, direction, store:endpoint.store};
    await writeFrame(write, direction === 'push' ? {...hello, options} : {...hello, selector});
    const result = direction === 'push' ? await sendGraph(store, selector, reader, write) : await receiveGraph(store, options, reader, write);
    child.stdin.end();
    await reader.end();
    if (await closed !== 0) throw new Error('SSH transport exited unsuccessfully');
    return {...result,wire:{sentBytes:written,receivedBytes:reader.receivedBytes,
      controlBytes:written+reader.receivedBytes-result.transferredBytes}};
  } catch (error) {
    child.stdin.destroy();
    child.stdout.destroy();
    child.kill();
    await closed;
    throw new Error([error instanceof Error ? error.message : String(error), diagnostic.trim()].filter(Boolean).join(': '));
  }
}

export function syncSSH(source: Store, uri: string, imageOrRef: string, options: SSHOptions = {}) {
  return transferSSH('push', source, uri, imageOrRef, options);
}

export function pullSSH(target: Store, uri: string, imageOrRef: string, options: SSHOptions = {}) {
  return transferSSH('pull', target, uri, imageOrRef, options);
}

/** Native /go commands have access to the source roster only; the remote host owns its roster. */
export async function nativeSSHTransfer(store: Store, image: string, endpoint: string, into?: string, target?: Harness, loadOptions?: LoadOptions) {
  if (!endpoint.startsWith('ssh://')) throw new Error('Use an ssh:// endpoint or a local store directory');
  const ref = /^[a-f0-9]{64}$/.test(image) ? undefined : image;
  const receipt = await syncSSH(store,endpoint,image,{ref,into,target,loadOptions});
  const transfer = `Synced ${receipt.image}\nTransferred ${receipt.transferredObjects} objects (${receipt.transferredBytes} bytes)`;
  return receipt.restored ? `${transfer}\nTarget ${receipt.restored.harness}\nRemote workspace ${receipt.restored.workspace}\nRemote session ${receipt.restored.session}${receipt.restored.resume?'\n'+receipt.restored.resume:''}` : transfer;
}
