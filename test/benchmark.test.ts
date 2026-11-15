import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { verifyDataset, answerMatches } from '../benchmark/run.ts';
import { selectCases } from '../benchmark/select.ts';
import { parseRecords, createBenchmarkScenario } from '../benchmark/runtime-scenario.ts';

const root = resolve(import.meta.dir, '..');
test('frozen benchmark selects reproducible 10 easiest and 10 hardest cases with intact original data', () => {
  expect(verifyDataset().cases).toBe(20);
  const cases = selectCases(readFileSync(resolve(root, 'benchmark/context-bench/source/filesystem_code.jsonl'), 'utf8'));
  expect(cases.filter(item => item.cohort === 'easiest')).toHaveLength(10);
  expect(cases.filter(item => item.cohort === 'hardest')).toHaveLength(10);
  expect(cases.filter(item => item.cohort === 'easiest' && item.difficulty === 'easy')).toHaveLength(6);
  expect(cases.filter(item => item.cohort === 'hardest').every(item => item.difficulty === 'hard')).toBe(true);
});

test('record parser retains owner links, person fields and numeric strings for actual file tools', () => {
  expect(parseRecords('### Alice Smith (ID: pers-01)\nDOB: 1970-01-01 | Email: a@example.net | Phone: 123\n', 'people'))
    .toEqual([{ full_name: 'Alice Smith', person_id: 'pers-01', dob: '1970-01-01', email: 'a@example.net', phone: '123' }]);
  expect(parseRecords('### acct-01 (owner: pers-01)\nbalance: 150.25\n', 'bank_accounts'))
    .toEqual([{ owner_id: 'pers-01', balance: '150.25' }]);
  const scenario = createBenchmarkScenario({ id: 'fixture', input: 'Question: A?', firstFile: 'people.txt' }, root);
  expect(() => scenario.execute({ op: 'read', file: '../secret.txt' })).toThrow();
  expect(() => scenario.execute({ op: 'write', file: 'people.txt', text: 'change' })).toThrow();
});

test('task grading normalizes only presentation and retains answer distinctions', () => {
  expect(answerMatches(' $1,234.00.\n', '1234.00')).toBe(true);
  expect(answerMatches('Linda Robbins', 'Linda Roberts')).toBe(false);
  expect(answerMatches('Possibly Linda Robbins', 'Linda Robbins')).toBe(false);
});

test('Agent Go normal and compatibility script entrypoints expose the same CLI', () => {
  const run = (name: string) => execFileSync(process.execPath, ['run', name, '--help'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  expect(run('agent-go')).toContain('Agent Go — deterministic agent migration');
  expect(run('agent-go')).toBe(run('agenti'));
});
