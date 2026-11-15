import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Store, canonical } from './store.ts';
import { captureSession } from './adapter.ts';
import { convertSession } from './convert.ts';
import { inside, relocate, scrubJson } from './paths.ts';
import { restoreTree, snapshotGit, snapshotTree } from './tree.ts';
import type { Capture, Harness, Image, Json, RecordValue } from './types.ts';

export interface SaveOptions {
  harness: Harness;
  runtime: string;
  session: string;
  workspace: string;
  resources?: string;
  ref?: string;
  parent?: string;
  view?: string;
  leaf?: string;
}

export function save(store: Store, options: SaveOptions): { image: string; report: Image['redactions']; notes: string[] } {
  const workspace = resolve(options.workspace);
  if (inside(workspace, store.root)) throw new Error('Image store must be outside captured workspace');
  if (options.resources && inside(resolve(options.resources), store.root)) throw new Error('Store must be outside resources');
  const before = readFileSync(options.session);
  const capture = captureSession(options.harness, options.runtime, options.session, options.leaf);
  if (options.view) capture.context = JSON.parse(readFileSync(options.view, 'utf8')) as RecordValue;
  return saveCapture(store, capture, options, before);
}

export function saveCapture(store: Store, capture: Capture, options: Pick<SaveOptions, 'session' | 'workspace' | 'resources' | 'ref' | 'parent'>, sourceBytes?: Buffer) {
  const cwd = resolve(options.workspace);
  const expected = options.ref ? store.readRef(options.ref) : undefined;
  if (inside(cwd, store.root)) throw new Error('Image store must be outside captured workspace');
  if (options.resources && inside(resolve(options.resources), store.root)) throw new Error('Store must be outside resources');
  const report = { count: 0, excluded: [] as string[] };
  const records = capture.native.trimEnd().split('\n').map(line => {
    const sanitized = scrubJson(JSON.parse(line) as Json);
    report.count += sanitized.count;
    return JSON.stringify(sanitized.value);
  });
  const native: string[] = [];
  for (let index = 0; index < records.length; index += 64) native.push(store.put(Buffer.from(`${records.slice(index, index + 64).join('\n')}\n`)));
  const cleanContext = scrubJson(capture.context);
  report.count += cleanContext.count;
  const cleanModel = scrubJson(capture.model);
  report.count += cleanModel.count;
  const context = cleanContext.value as RecordValue;
  if (!Array.isArray(context.messages)) throw new Error('Capture view must contain a messages array');
  const { messages, ...head } = context;
  // Source prompt sections and tool-schema properties have meaningful insertion order.
  const putView = (value: Json) => store.put(Buffer.from(JSON.stringify(value)));
  const workspaceId = snapshotTree(store, cwd, report);
  const resourcesId = options.resources ? snapshotTree(store, resolve(options.resources), report, 'resources') : undefined;
  const git = snapshotGit(store, cwd, report);
  if (sourceBytes && !readFileSync(options.session).equals(sourceBytes)) throw new Error('Session changed during capture, retry after flush');
  const image: Image = {
    kind: 'image', version: 1, harness: capture.harness, harnessVersion: capture.harnessVersion, cwd,
    ...(options.resources ? { resourceRoot: resolve(options.resources), resources: resourcesId } : {}),
    workspace: workspaceId, native,
    ...(git ? { git } : {}),
    view: { header: putView(head), messages: (messages as Json[]).map(message => putView(message)), model: putView(cleanModel.value) },
    ...(options.parent ? { parent: store.resolve(options.parent) } : expected ? { parent: expected } : {}),
    redactions: report, notes: capture.notes,
    ...(capture.leafId ? { leafId: capture.leafId } : {}),
  };
  if (image.parent) store.reachable(image.parent);
  let id = store.putJson(image);
  if (expected) {
    const previous = store.image(expected);
    const contentOnly = (value: Image) => canonical({ ...value, parent: undefined, branch: undefined });
    if (contentOnly(previous) === contentOnly(image)) id = expected;
  }
  store.reachable(id);
  if (options.ref) store.publish(options.ref, id, expected);
  return { image: id, report, notes: image.notes };
}

export function fork(store: Store, imageOrRef: string, ref?: string) {
  const expected = ref ? store.readRef(ref) : undefined;
  const parent = store.resolve(imageOrRef);
  store.reachable(parent);
  const image = store.image(parent);
  const branch = randomUUID();
  const id = store.putJson({ ...image, parent, branch });
  if (ref) store.publish(ref, id, expected);
  return { image: id, branch, parent };
}

function projectKey(cwd: string): string {
  let readable = '';
  let separatorRun = false;
  for (let index = 0; index < cwd.length; index++) {
    const char = cwd[index];
    if (char === '/' || char === '\\' || char === ':') {
      if (!separatorRun) readable += '-';
      separatorRun = true;
    } else {
      readable += char !== '~' && /^[A-Za-z0-9._-]$/.test(char) ? char : `~${cwd.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0')}`;
      separatorRun = false;
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`;
}

function encodeId(id: string): string {
  if (!id) throw new Error('Empty native session identity');
  if (id === '.' || id === '..') return id.split('').map(() => '~002E').join('');
  let encoded = '';
  for (let index = 0; index < id.length; index++) {
    const char = id[index];
    encoded += char !== '~' && /^[A-Za-z0-9._-]$/.test(char)
      ? char : `~${id.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return encoded;
}

export function load(store: Store, imageOrRef: string, destination: string, target?: Harness) {
  const id = store.resolve(imageOrRef);
  store.reachable(id);
  const image = store.image(id);
  const into = resolve(destination);
  if (existsSync(into)) throw new Error('Destination already exists');
  const harness = target ?? image.harness;
  if (!['pi', 'dsh'].includes(harness)) throw new Error('Unknown target harness');
  const cwd = join(into, 'workspace');
  const resourceRoot = image.resourceRoot === image.cwd ? cwd : join(into, 'resources');
  const mappings: [string, string][] = [[image.cwd, cwd]];
  if (image.resourceRoot && image.resourceRoot !== image.cwd) mappings.push([image.resourceRoot, resourceRoot]);
  const context = relocate({ ...store.json<RecordValue>(image.view.header), messages: image.view.messages.map(message => store.json<Json>(message)) }, mappings) as RecordValue;
  const model = store.json<RecordValue>(image.view.model);
  const changes: string[] = [];
  let native = Buffer.concat(image.native.map(chunk => store.get(chunk))).toString('utf8');
  let rows = native.trimEnd().split('\n').map(line => relocate(JSON.parse(line) as Json, mappings) as RecordValue);
  const nativeId = String(rows[0].id);
  const sessionId = image.branch ?? nativeId;
  if (harness !== image.harness) {
    const converted = convertSession(context, model, harness, cwd, sessionId);
    native = converted.native;
    changes.push(...converted.changes);
  } else {
    rows[0].id = sessionId;
    if (image.harness === 'pi' && image.leafId) {
      if (!rows.slice(1).some(row => row.id === image.leafId)) throw new Error('Image leaf does not exist in native history');
      rows.push({ type: 'custom', id: `agenti-leaf-${id.slice(0, 24)}`, parentId: image.leafId,
        timestamp: '2000-01-01T00:00:00.000Z', customType: 'agenti/selected-leaf', data: { leafId: image.leafId } });
    }
    native = `${rows.map(row => JSON.stringify(row)).join('\n')}\n`;
  }
  const sessionRelative = harness === 'pi' ? join('state', `${encodeId(sessionId)}.jsonl`)
    : join('state', projectKey(cwd), encodeId(sessionId), 'session.v4.jsonl');
  const sessionPath = join(into, sessionRelative);
  const recovery = { image: id, harness, workspace: cwd, resources: image.resources ? resourceRoot : undefined,
    session: sessionPath, sessionId, model, mappings, changes, redactions: image.redactions, notes: image.notes };
  mkdirSync(dirname(into), { recursive: true });
  const staging = join(dirname(into), `.agenti-${randomUUID()}`);
  mkdirSync(staging, { mode: 0o700 });
  try {
    restoreTree(store, image.workspace, join(staging, 'workspace'));
    if (image.git) restoreTree(store, image.git, join(staging, 'workspace/.git'), mappings);
    if (image.resources && image.resourceRoot !== image.cwd) restoreTree(store, image.resources, join(staging, 'resources'), mappings);
    const stagedSession = join(staging, sessionRelative);
    mkdirSync(dirname(stagedSession), { recursive: true });
    writeFileSync(stagedSession, native, { mode: 0o600, flag: 'wx' });
    writeFileSync(join(staging, 'view.json'), `${JSON.stringify(context, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    writeFileSync(join(staging, 'recovery.json'), `${JSON.stringify(recovery, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    if (existsSync(into)) throw new Error('Destination appeared during restore');
    renameSync(staging, into);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  return recovery;
}
