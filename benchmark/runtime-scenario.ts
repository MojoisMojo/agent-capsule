import { constants, copyFileSync, cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { runSandboxed } from './sandbox.ts';

export interface BenchmarkJob {
  id: string;
  input: string;
  firstFile: string;
}

export function parseRecords(text: string, table: string): Record<string, string>[] {
  return text.split(/^### /m).slice(1).map(block => {
    const [header, ...lines] = block.trim().split('\n');
    const owner = header.match(/\(owner: ([^)]+)\)/)?.[1];
    const person = header.match(/^(.*?) \(ID: ([^)]+)\)/);
    const row: Record<string, string> = owner ? { owner_id: owner } : {};
    if (person) { row.full_name = person[1]; row.person_id = person[2]; }
    for (const line of lines) {
      const fields = table === 'people' ? line.split(' | ') : [line];
      for (const field of fields) {
        const separator = field.indexOf(':');
        if (separator > 0) row[field.slice(0, separator).trim().toLowerCase()] = field.slice(separator + 1).trim();
      }
    }
    return row;
  });
}

export async function evaluateComputation(records: unknown, script: string): Promise<unknown> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'agent-go-compute-')));
  try {
    const worker = join(directory, 'computation-worker.ts');
    copyFileSync(resolve(import.meta.dir, 'computation-worker.ts'), worker);
    const dependencies = resolve(import.meta.dir, '../node_modules');
    for (const name of ['quickjs-emscripten', 'quickjs-emscripten-core', '@jitl']) {
      cpSync(join(dependencies, name), join(directory, 'node_modules', name), { recursive: true, mode: constants.COPYFILE_FICLONE });
    }
    const result = await runSandboxed({
      argv: [process.execPath, '--no-env-file', '--no-install', worker], cwd: directory,
      input: JSON.stringify({ records, script }), timeoutMs: 10_000,
    });
    if (result.exitCode || result.timedOut) throw new Error(`Sandboxed computation failed\n${result.stderr.slice(-3000)}`);
    return JSON.parse(result.stdout);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

export function createBenchmarkScenario(job: BenchmarkJob, cwd: string, stage = 'continue') {
  const records = () => Object.fromEntries(readdirSync(cwd).filter(name => name.endsWith('.txt') && !['notes.txt', 'answer.txt'].includes(name))
    .map(name => [name.slice(0, -4), parseRecords(readFileSync(join(cwd, name), 'utf8'), name.slice(0, -4))]));
  const checkedFile = (file: string) => {
    const selected = resolve(cwd, file);
    if (dirname(selected) !== resolve(cwd) || !selected.endsWith('.txt')) throw new Error('Select a dataset .txt file in the current workspace');
    if (existsSync(selected) && lstatSync(selected).isSymbolicLink()) throw new Error('Dataset tools require regular local files');
    return selected;
  };
  return {
    system: `You are investigating a filesystem question using synthetic records. Use project_io to inspect files and compute joins. `
      + `For compute, script is a JavaScript expression, usually (() => { ...; return result; })(). It receives records, an object of arrays keyed by table name. `
      + `people rows have person_id, full_name, dob, email, phone. Other rows have owner_id and the fields in their text files. Numeric fields are strings, use Number(). `
      + `Find all relevant relationships and tie breakers. Use files from the current workspace. When finishing, write only the requested answer to answer.txt. `
      + `For a person, write their full name alone; for a number, write the numeric value alone. Put explanation, IDs and supporting dates in your final message, outside answer.txt.`,
    parameters: {
      type: 'object', properties: {
        op: { type: 'string', enum: ['read', 'search', 'compute', 'write'] },
        file: { type: 'string' }, pattern: { type: 'string' }, script: { type: 'string' }, text: { type: 'string' },
      }, required: ['op'], additionalProperties: false,
    },
    description: 'Inspect synthetic data files, search records, compute JavaScript joins or write notes.txt/answer.txt. compute receives records with table arrays and returns its expression value.',
    seedPrompt: job.input.replace('{pwd}', cwd) + `\nThis turn establishes a migration checkpoint. Only read ${job.firstFile} once with project_io, `
      + `then write notes.txt describing the pending investigation. Stop after those two operations. Solving and answer.txt are deferred to the next user turn.`,
    continuePrompt: 'Resume the original investigation from the checkpoint. Complete the original question using project_io. Write the bare requested answer to answer.txt, with no explanation, IDs, Markdown or extra dates. For a person, write only the full name; for a number, write only the value. Then explain your answer in your final message.',
    seedPlan: [
      { op: 'read', file: job.firstFile },
      { op: 'write', file: 'notes.txt', text: `Pending investigation ${job.id}. Original question is in the conversation.\n` },
      `Checkpoint recorded for ${job.id}. The first data file has been inspected. The question remains in this conversation.`,
    ],
    continuePlan: [
      { op: 'write', file: 'notes.txt', text: `Continued checkpoint ${job.id}\n` },
      `Continued checkpoint ${job.id}.`,
    ],
    async execute(args: { op: string; file?: string; pattern?: string; script?: string; text?: string }) {
      const file = args.file ? basename(checkedFile(args.file)) : undefined;
      if (stage === 'seed' && !(args.op === 'read' && file === job.firstFile) && !(args.op === 'write' && file === 'notes.txt')) {
        throw new Error('Checkpoint turn permits the initial file read and notes.txt only. Wait for the next user turn to solve.');
      }
      let result: unknown;
      switch (args.op) {
        case 'read': {
          const table = (file ?? job.firstFile).replace(/\.txt$/, '');
          checkedFile(args.file ?? job.firstFile);
          result = { table, total: records()[table]?.length, rows: records()[table]?.slice(0, 5) };
          break;
        }
        case 'search': {
          const available = records();
          const table = (file ?? job.firstFile).replace(/\.txt$/, '');
          checkedFile(args.file ?? job.firstFile);
          const pattern = (args.pattern ?? '').toLowerCase();
          result = (available[table] ?? []).filter(row => JSON.stringify(row).toLowerCase().includes(pattern)).slice(0, 30);
          break;
        }
        case 'compute': result = await evaluateComputation(records(), args.script ?? 'null'); break;
        case 'write': {
          if (!['notes.txt', 'answer.txt'].includes(file ?? '')) throw new Error('Writes select notes.txt or answer.txt');
          writeFileSync(checkedFile(args.file!), args.text ?? '');
          result = { written: file, bytes: Buffer.byteLength(args.text ?? '') };
          break;
        }
        default: throw new Error('Unknown dataset operation');
      }
      const text = JSON.stringify(result ?? null);
      if (text.length > 24000) throw new Error('Result exceeds 24000 characters, return a narrower computation');
      return [{ type: 'text', text }];
    },
  };
}
