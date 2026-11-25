import {resumeCommand} from './cli-paths.ts';
import {withStoreActivity} from './store-activity.ts';
import {spawn} from 'node:child_process';
import {isIP} from 'node:net';
import {isAbsolute, join} from 'node:path';
import type {Readable, Writable} from 'node:stream';
import {countField, FrameReader, hashField, readObject, type WriteBytes, writeFrame, writeObject} from './binary-frames.ts';
import {assertDistributionRef, hasVerified, incomingGraph, incomingStore, publishIncoming, validateDistributionGraph} from './distribution.ts';
import {load, type LoadOptions} from './image.ts';
import {Store} from './store.ts';
import type {Harness} from './types.ts';

const PROTOCOL = 'agent-go/ssh/1';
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
  if (options.target !== undefined && options.target !== 'pi' && options.target !== 'dsh' && options.target !== 'codex') throw new Error('Unknown target harness');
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
  const ids = [...validateDistributionGraph(source, image)];
  await writeFrame(write, {op:'image', image, count:ids.length});
  let transferredObjects = 0, transferredBytes = 0;
  for (let start = 0; start < ids.length; start += BATCH) {
    const batch = ids.slice(start, start + BATCH);
    await writeFrame(write, {op:'offer', ids:batch});
    const need = hashList((await reader.frame('need')).ids, batch.length);
    const allowed = new Set(batch);
    for (const id of need) {
      if (!allowed.delete(id)) throw new Error('Peer requested an unoffered object');
      transferredBytes += await writeObject(write, source, id);
      transferredObjects++;
    }
    await reader.frame('received');
  }
  await writeFrame(write, {op:'commit'});
  const done = await reader.frame('published');
  if (done.image !== image || done.reachableObjects !== ids.length || done.transferredBytes !== transferredBytes || done.transferredObjects !== transferredObjects) {
    throw new Error('Remote publication receipt does not match the transfer');
  }
  return {image, reachableObjects:ids.length, transferredObjects, transferredBytes, ...(done.restored ? {restored:done.restored as TransferResult['restored']} : {})};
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
  while (offered.size < count) {
    const ids = hashList((await reader.frame('offer')).ids, Math.min(BATCH, count - offered.size));
    if (!ids.length) throw new Error('Empty SSH object offer');
    const need: string[] = [];
    for (const id of ids) {
      if (offered.has(id)) throw new Error('Duplicate SSH object offer');
      offered.add(id);
      if (!hasVerified(target, id) && !hasVerified(stage, id)) need.push(id);
    }
    await writeFrame(write, {op:'need', ids:need});
    for (const id of need) {
      const object = await reader.frame('object');
      if (hashField(object.id) !== id) throw new Error('Unexpected object in SSH stream');
      const size = countField(object.size);
      await readObject(reader, stage, id, size);
      transferredBytes += size;
      transferredObjects++;
    }
    await writeFrame(write, {op:'received'});
  }
  await reader.frame('commit');
  const graph = incomingGraph(target, image);
  if (graph.size !== offered.size || [...graph].some(id => !offered.has(id))) throw new Error('SSH inventory differs from the image graph');
  const published = publishIncoming(target, image, options.ref, expected);
  const result: TransferResult = {...published, transferredObjects, transferredBytes};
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
    if (hello.protocol !== PROTOCOL) throw new Error('Unsupported SSH transport version');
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
  const override = process.env.AGENT_GO_SSH_REMOTE_BIN;
  // OpenSSH sends its remote command through the login shell. Only the trusted
  // binary name appears here. No store, ref, or output path is interpolated.
  if (override) pathField(override);
  const executable = override ? "'" + override.replaceAll("'", "'\\''") + "'" : 'agent-go';
  const args = ['-T', ...(endpoint.port ? ['-p', endpoint.port] : []), ...(endpoint.user ? ['-l', endpoint.user] : []),
    '--', endpoint.host, 'exec ' + executable + ' transport-stdio'];
  const child = spawn('ssh', args, {stdio:['pipe','pipe','pipe']});
  let diagnostic = '';
  child.stderr.setEncoding('utf8').on('data', text => { diagnostic = (diagnostic + text).slice(-4096); });
  const closed = new Promise<number|null>(resolve => {
    child.on('error', error => { diagnostic = error.message; });
    child.once('close', resolve);
  });
  const reader = new FrameReader(child.stdout);
  const write = streamWriter(child.stdin);
  try {
    const hello = {op:'hello', protocol:PROTOCOL, direction, store:endpoint.store};
    await writeFrame(write, direction === 'push' ? {...hello, options} : {...hello, selector});
    const result = direction === 'push' ? await sendGraph(store, selector, reader, write) : await receiveGraph(store, options, reader, write);
    child.stdin.end();
    if (await closed !== 0) throw new Error('SSH transport exited unsuccessfully');
    return result;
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
