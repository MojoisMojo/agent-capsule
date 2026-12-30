import {opendirSync,type Dirent} from 'node:fs';
import {join} from 'node:path';

export function* entries(directory: string): Generator<Dirent> {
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
export function* bucketSessions(root: string, harness: 'pi' | 'dsh', includeSkipped=false, includeNoCwd=false): Generator<string> {
  for (const bucket of entries(root)) {
    if (!bucket.isDirectory() || !/^--.*--$/.test(bucket.name) && !(includeNoCwd && harness==='dsh' && bucket.name==='_no-cwd')) continue;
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

export const codexSessionFiles=(home:string)=>codexSessions(join(home,'sessions'));

function* codexSessions(path: string, depth = 0): Generator<string> {
  for (const item of entries(path)) {
    if (depth < 3 && item.isDirectory() && (depth === 0 ? /^\d{4}$/ : /^\d{2}$/).test(item.name))
      yield* codexSessions(join(path, item.name), depth + 1);
    if (depth === 3 && item.isFile() && /^rollout-.+\.jsonl(?:\.zstd?)?$/.test(item.name)) yield join(path, item.name);
  }
}

export const claudeSessionFiles=(home:string)=>claudeTranscripts(join(home,'projects'));

function* claudeTranscripts(root: string): Generator<string> {
  for (const project of entries(root)) {
    if (!project.isDirectory()) continue;
    const directory = join(root, project.name);
    for (const file of entries(directory)) {
      if (file.isFile() && file.name.endsWith('.jsonl')) yield join(directory, file.name);
    }
  }
}

