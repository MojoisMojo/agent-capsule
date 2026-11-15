import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

export const revision = '21dc940c4e30ecb145d4db4f3db16d14c806b069';
export const datasetPath = 'letta-leaderboard/filesystem-agent/datasets/filesystem_code.jsonl';
export interface SourceCase {
  input: string;
  ground_truth: string;
  agent_args: { extra: { difficulty: 'easy' | 'medium' | 'hard'; required_files: string[]; question_type: string } };
  extra_vars: { cwd: string };
}
export interface BenchmarkCase {
  id: string;
  cohort: 'easiest' | 'hardest';
  sourceLine: number;
  difficulty: SourceCase['agent_args']['extra']['difficulty'];
  requiredFiles: string[];
  questionType: string;
  input: string;
  groundTruth: string;
}
export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

export function selectCases(text: string): BenchmarkCase[] {
  const difficulty = { easy: 0, medium: 1, hard: 2 };
  const rows = text.trim().split('\n').map(line => JSON.parse(line) as SourceCase);
  const sorted = rows.map((row, index) => ({ row, sourceLine: index + 1 }))
    .sort((a, b) => difficulty[a.row.agent_args.extra.difficulty] - difficulty[b.row.agent_args.extra.difficulty]
      || a.row.agent_args.extra.required_files.length - b.row.agent_args.extra.required_files.length
      || a.sourceLine - b.sourceLine);
  const selected = [
    ...sorted.slice(0, 10).map(value => ({ ...value, cohort: 'easiest' as const })),
    ...sorted.slice(-10).reverse().map(value => ({ ...value, cohort: 'hardest' as const })),
  ];
  return selected.map(({ row, sourceLine, cohort }) => ({
    id: `letta-fs-${String(sourceLine).padStart(3, '0')}`, cohort, sourceLine,
    difficulty: row.agent_args.extra.difficulty, requiredFiles: row.agent_args.extra.required_files,
    questionType: row.agent_args.extra.question_type, input: row.input, groundTruth: row.ground_truth,
  }));
}

if (import.meta.main) {
  const upstream = process.argv[2];
  if (!upstream) throw new Error('Usage: bun benchmark/select.ts /path/to/letta-evals');
  const root = resolve(import.meta.dir, 'context-bench');
  const source = join(root, 'source');
  const files = join(root, 'files');
  mkdirSync(source, { recursive: true });
  mkdirSync(files, { recursive: true });
  const original = execFileSync('git', ['-C', resolve(upstream), 'show', `${revision}:${datasetPath}`]);
  writeFileSync(join(source, 'filesystem_code.jsonl'), original);
  const inputs: Record<string, string> = {};
  const names = ['people', 'pets', 'vehicles', 'credit_cards', 'bank_accounts', 'addresses', 'employments', 'internet_accounts', 'insurance_policies', 'medical_records'];
  for (const name of names) {
    const relative = `letta-leaderboard/filesystem-agent/files/${name}.txt`;
    const bytes = execFileSync('git', ['-C', resolve(upstream), 'show', `${revision}:${relative}`]);
    writeFileSync(join(files, `${name}.txt`), bytes);
    inputs[`${name}.txt`] = sha256(bytes);
  }
  const license = execFileSync('git', ['-C', resolve(upstream), 'show', `${revision}:LICENSE`]);
  writeFileSync(join(root, 'LICENSE'), license);
  const cases = selectCases(original.toString('utf8'));
  writeFileSync(join(root, 'cases.json'), JSON.stringify(cases, null, 2) + '\n');
  writeFileSync(join(root, 'provenance.json'), JSON.stringify({
    source: 'https://github.com/letta-ai/letta-evals', revision, datasetPath,
    datasetSha256: sha256(original), sourceCaseCount: 100, selectionVersion: 1,
    ranking: 'difficulty easy < medium < hard, then required_files count, then 1-based source line; first 10 and last 10 in that total order',
    cohortCounts: { easiest: 10, hardest: 10 },
    easiestLabels: { easy: 6, medium: 4 }, hardestLabels: { hard: 10 },
    files: inputs, licenseSha256: sha256(license),
  }, null, 2) + '\n');
  console.log(JSON.stringify({ cases: cases.length, sourceHash: sha256(original) }));
}
