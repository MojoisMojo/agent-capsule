import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {rewriteClaudeArchive} from './claude-transcript.ts';
import {storeCapturedRows} from './native-objects.ts';
import {scrubCodexRecord, scrubJson} from './paths.ts';
import {progress} from './progress.ts';
import type {Store} from './store.ts';
import {ToolProvenanceCollector} from './tool-provenance.ts';
import type {Harness, Image, Json, RecordValue} from './types.ts';
import {canonicalDirectory, worktreeRoots} from './worktree-roots.ts';

export interface CaptureRecords {
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  native: Iterable<Json>;
  header: RecordValue;
  messages: Iterable<Json>;
  model: RecordValue;
  notes: string[];
  leafId?: string;
  verifySource?: () => void;
}

// One harness at one capture point. A projection can select from the
// snapshot without loading the workspace or interpreting cross-host history.
export type SessionSnapshot = Pick<Image, 'harness' | 'native' | 'view' | 'leafId'>;

export interface SessionPlane extends SessionSnapshot {
  harnessVersion: string;
  nativeExtensions?: Image['nativeExtensions'];
  notes: string[];
  workspaceReferences?: {turn: number; path: string}[];
  artifacts?: string;
  artifactExclusions?: string[];
  redactions: number;
}

export function writeSessionPlane(
  store: Pick<Store, 'put' | 'putFile'>,
  capture: CaptureRecords,
  options: {workspace: string; workspaceAlias?: string},
): SessionPlane {
  const cwd = resolve(options.workspace), alias = options.workspaceAlias;
  let redactions = 0;
  function scrub(value:Json):Json {
    const result=(capture.harness==='codex'?scrubCodexRecord:scrubJson)(value);
    redactions+=result.count;
    return result.value;
  }
  let relatedDesktopRoots: string[] = [];
  function* sanitizedRows(): Generator<Json> {
    if (capture.harness === 'claude') {
      yield* rewriteClaudeArchive(capture.native as Iterable<RecordValue>, r => scrub(r) as RecordValue);
      return;
    }
    let first = true;
    for (const original of capture.native) {
      const row = scrub(original);
      if (first && capture.harness === 'codex' && row && typeof row === 'object' && !Array.isArray(row) && row.type === 'session_meta') {
        const declared = (row.payload as RecordValue).runtime_workspace_roots;
        if (Array.isArray(declared) && declared.length) {
          const roots = worktreeRoots(cwd);
          relatedDesktopRoots = declared.filter((path): path is string =>
            typeof path === 'string' && path !== cwd && roots.has(canonicalDirectory(path) ?? ''));
        }
      }
      first = false;
      yield row;
    }
  }
  const native = storeCapturedRows(store, sanitizedRows());
  const sourceEnvironment = capture.header.agentGoEnvironment;
  const environment: RecordValue = sourceEnvironment && typeof sourceEnvironment === 'object' && !Array.isArray(sourceEnvironment)
    ? {...sourceEnvironment} : {version:1, home:process.env.HOME||homedir()};
  // Only a locally verified path may become a relocation root, including with an explicit prompt view.
  delete environment.relatedDesktopRoots;
  if(relatedDesktopRoots.length)environment.relatedDesktopRoots=relatedDesktopRoots;
  delete environment.workspaceAlias;
  if (alias !== undefined && alias !== cwd) environment.workspaceAlias = alias;
  const cleanHeader = scrubJson({...capture.header,agentGoEnvironment:environment});
  redactions += cleanHeader.count;
  const cleanModel = scrubJson(capture.model);
  redactions += cleanModel.count;
  // Prompt sections and tool-schema properties have meaningful insertion order.
  const putView = (value: Json) => store.put(Buffer.from(JSON.stringify(value)));
  const viewMessages: string[] = [];
  const hiddenUserRows:number[]=[];
  const summaryRows:number[]=[];
  const provenance = new ToolProvenanceCollector(capture.harness,cleanHeader.value as RecordValue);
  for (const message of capture.messages) {
    let input=message;
    if(input && typeof input==='object' && !Array.isArray(input) && input.role==='user' &&
      (input.capsuleHostContext===true || input.capsuleCompactionContext===true)){
      (input.capsuleCompactionContext===true ? summaryRows : hiddenUserRows).push(viewMessages.length);
      const {capsuleHostContext,capsuleCompactionContext,...wire}=input;
      input=wire;
    }
    const clean = scrub(input);
    provenance.visit(clean);
    viewMessages.push(putView(clean));
    progress('messages',viewMessages.length);
  }
  const header = cleanHeader.value as RecordValue;
  const dialect = provenance.finish(header.agentGoToolDialect);
  if (dialect !== undefined) header.agentGoToolDialect = dialect;
  return {harness:capture.harness,harnessVersion:capture.harnessVersion,notes:capture.notes,leafId:capture.leafId,
    ...(capture.nativeExtensions ? {nativeExtensions:capture.nativeExtensions} : {}),
    native,view:{header:putView(cleanHeader.value),messages:viewMessages,...(hiddenUserRows.length ? {hiddenUserRows} : {}),
      ...(summaryRows.length ? {summaryRows} : {}),model:putView(cleanModel.value)},redactions};
}
