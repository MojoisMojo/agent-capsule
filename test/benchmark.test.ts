import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { verifyDataset, answerMatches, preservesConversation } from '../benchmark/run.ts';
import { selectCases } from '../benchmark/select.ts';
import { parseRecords, createBenchmarkScenario, evaluateComputation } from '../benchmark/runtime-scenario.ts';
import { convertSession } from '../src/migration/conversion/convert.ts';

const root = resolve(import.meta.dir, '..');
test('frozen benchmark selects reproducible 10 easiest and 10 hardest cases with intact original data', () => {
  expect(verifyDataset().cases).toBe(20);
  const cases = selectCases(readFileSync(resolve(root, 'benchmark/context-bench/source/filesystem_code.jsonl'), 'utf8'));
  expect(cases.filter(item => item.cohort === 'easiest')).toHaveLength(10);
  expect(cases.filter(item => item.cohort === 'hardest')).toHaveLength(10);
  expect(cases.filter(item => item.cohort === 'easiest' && item.difficulty === 'easy')).toHaveLength(6);
  expect(cases.filter(item => item.cohort === 'hardest').every(item => item.difficulty === 'hard')).toBe(true);
});

test('record parser retains owner links, person fields and numeric strings for actual file tools', async () => {
  expect(parseRecords('### Alice Smith (ID: pers-01)\nDOB: 1970-01-01 | Email: a@example.net | Phone: 123\n', 'people'))
    .toEqual([{ full_name: 'Alice Smith', person_id: 'pers-01', dob: '1970-01-01', email: 'a@example.net', phone: '123' }]);
  expect(parseRecords('### acct-01 (owner: pers-01)\nbalance: 150.25\n', 'bank_accounts'))
    .toEqual([{ owner_id: 'pers-01', balance: '150.25' }]);
  const scenario = createBenchmarkScenario({ id: 'fixture', input: 'Question: A?', firstFile: 'people.txt' }, root);
  await expect(scenario.execute({ op: 'read', file: '../secret.txt' })).rejects.toThrow();
  await expect(scenario.execute({ op: 'write', file: 'people.txt', text: 'change' })).rejects.toThrow();
  const data = resolve(root, 'benchmark/context-bench/files');
  const checkpoint = createBenchmarkScenario({ id: 'fixture', input: 'Question: A?', firstFile: 'people.txt' }, data, 'seed');
  const read = await checkpoint.execute({ op: 'read', file: resolve(data, 'people.txt') });
  expect(JSON.parse(read[0].text).table).toBe('people');
});

test('model computation is isolated from host process and enforces resource limits', async () => {
  expect(await evaluateComputation({ people: [{ full_name: 'Alice' }] }, 'records.people.map(row => row.full_name)')).toEqual(['Alice']);
  expect(await evaluateComputation({}, 'typeof process')).toBe('undefined');
  await expect(evaluateComputation({}, 'records.constructor.constructor("return process")()')).rejects.toThrow();
  await expect(evaluateComputation({}, '(() => { while (true) {} })()')).rejects.toThrow();
}, 10_000);

test('checkpoint forbids premature solving and cross-harness checks detect lost tool history', async () => {
  const scenario = createBenchmarkScenario({ id: 'fixture', input: 'Question: A?', firstFile: 'people.txt' }, root, 'seed');
  await expect(scenario.execute({ op: 'compute', script: '1' })).rejects.toThrow('Checkpoint');
  await expect(scenario.execute({ op: 'write', file: 'answer.txt', text: 'Alice' })).rejects.toThrow('Checkpoint');
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'Question?' }] },
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', function: { name: 'read', arguments: '{"file":"people.txt"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'Alice' }, { role: 'assistant', content: 'Checkpoint' }];
  expect(preservesConversation({ messages }, { messages: [{ role: 'system', content: 'Target' }, ...messages] })).toBe(true);
  expect(preservesConversation({ messages }, { messages: [messages[0], messages[3]] })).toBe(false);
});

test('task grading normalizes only presentation and retains answer distinctions', () => {
  expect(answerMatches(' $1,234.00.\n', '1234.00')).toBe(true);
  expect(answerMatches('Linda Robbins', 'Linda Roberts')).toBe(false);
  expect(answerMatches('Possibly Linda Robbins', 'Linda Robbins')).toBe(false);
});

test('Pi native reasoning replay metadata reaches the DSH adapter envelope without invented identity', () => {
  const converted = convertSession({ messages: [{ role: 'assistant', api: 'openai-completions', provider: 'fixture', model: 'fixture-model', stopReason: 'stop',
    content: [{ type: 'thinking', thinking: 'Recorded reasoning', thinkingSignature: 'reasoning_content' }, { type: 'text', text: 'Checkpoint' }] }] }, {}, 'dsh', '/work/project', 'session');
  const assistant = converted.native.trim().split('\n').map(line => JSON.parse(line)).find(row => row.type === 'assistant/message').data.message;
  expect(assistant.source.replayState.response).toEqual({ kind: 'pi-ai', version: 2, api: 'openai-completions', provider: 'fixture', model: 'fixture-model', stopReason: 'stop' });
  expect(assistant.source.replayState.blocks[0]).toEqual({ type: 'reasoning', thinkingSignature: 'reasoning_content' });
  expect(assistant.content[0]).toEqual({ type: 'reasoning', text: 'Recorded reasoning' });
});

test('Capsule primary and short script entrypoints expose the same CLI', () => {
  const run = (name: string) => execFileSync(process.execPath, ['run', name, '--help'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  expect(run('capsule')).toContain('Usage: cap <command> [options]');
  expect(run('capsule')).toBe(run('cap'));
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  expect(Object.keys(manifest.bin)).toEqual(['capsule', 'cap']);
  expect(manifest.scripts['agent-go']).toBeUndefined();
  expect(manifest.scripts.agenti).toBeUndefined();
});
