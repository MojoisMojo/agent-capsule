import { planTree } from './tree.ts';

function treeSummary(tree: ReturnType<typeof planTree>) {
  return {root: tree.root, files: tree.files.length, selectedBytes: tree.selectedBytes,
    excludedPaths: tree.excluded.length, largeFiles: tree.largeFiles};
}

export interface PlanOptions {
  workspace: string;
  resources?: string;
  largeFileBytes?: number;
}

/** Inspect the file selection using metadata, before any image objects exist. */
export function planWorkspace(options: PlanOptions) {
  const largeFileBytes = options.largeFileBytes ?? 64 * 1024 * 1024;
  if (!Number.isSafeInteger(largeFileBytes) || largeFileBytes < 1) throw new Error('largeFileBytes must be a positive safe integer');
  const workspace = planTree(options.workspace, largeFileBytes, 'workspace');
  const resources = options.resources ? planTree(options.resources, largeFileBytes, 'resources') : undefined;
  return {
    version: 1, operation: 'workspace-preflight', payloadContentReads: 0, objectWrites: 0,
    selectionInputs: 'Filesystem metadata and Git index/ignore rules',
    largeFileBytes,
    byteScope: 'Selected workspace/resource logical file bytes; Git metadata and native session objects are captured separately',
    captureFileIO: 'Capture and restore currently buffer each complete selected file. Review large files before saving.',
    excludedDirectoryContents: 'Not traversed; omitted subtree sizes are unmeasured',
    summary: {workspace: treeSummary(workspace), ...(resources ? {resources: treeSummary(resources)} : {})},
    workspace,
    ...(resources ? {resources} : {}),
  };
}
