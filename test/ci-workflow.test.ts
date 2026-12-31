import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parse} from 'yaml';
import {scripts} from '../package.json';

const workflow = parse(readFileSync(join(import.meta.dir, '../.github/workflows/ci.yml'), 'utf8'));
const {check, windows, exchange, gate} = workflow.jobs;
const steps: {id?: string; run?: string; uses?: string; if?: string; with?: Record<string, string>}[] = check.steps;
const groups = ['quality', 'core', 'migration', 'history', 'platform'];

test('PR and manual checks use the local groups after a single build', () => {
  expect(workflow.on.pull_request).toBeNull();
  expect(workflow.on.workflow_dispatch.inputs.native.default).toBe(false);
  expect(workflow.on.push.branches).toEqual(['main', 'dev']);
  expect(workflow.permissions).toEqual({contents: 'read'});
  const build = steps.findIndex(step => step.id === 'build');
  expect(build).toBeGreaterThanOrEqual(0);
  expect(steps.filter(step => step.run === 'bun run build')).toHaveLength(1);
  const commands = groups.map(id => {
    const index = steps.findIndex(step => step.id === id);
    expect(index).toBeGreaterThan(build);
    expect(check.outputs[id]).toBe('${{ steps.' + id + '.outcome }}');
    return steps[index].run!.split('\n')[0];
  });
  expect(commands.join(' && ')).toBe(scripts['check:pr']);
  expect(steps.find(step => step.id === 'native')?.run).toContain('bun run test:corpus');
  const node26 = steps.findIndex(step => step.with?.['node-version'] === '26');
  expect(node26).toBeGreaterThan(build);
  expect(steps.slice(node26 + 1)).toContainEqual(expect.objectContaining({
    id: 'history26', if: "runner.os == 'Linux'", run: 'bun run test:history',
  }));
  expect(check.outputs.extra).toBe('${{ inputs.native && steps.native.outcome || steps.history26.outcome }}');
});

test('Windows still checks both Node versions on both images and exchanges archives in both directions', () => {
  expect(windows.strategy.matrix).toEqual({os: ['windows-2022', 'windows-2025'], node: ['22.13.0', '24']});
  const commands = windows.steps.map((step: {run?: string}) => step.run);
  expect(commands).toContain('bun run check:pr');
  expect(commands).toContain('./scripts/windows-smoke.ps1');
  expect(exchange.needs).toEqual(['check', 'windows']);
  expect(exchange.strategy.matrix.include.map((entry: {source: string}) => entry.source)).toEqual(['posix', 'win32']);
});

test('PR Gate runs after every job with no checkout or token permissions', () => {
  expect(gate.name).toBe('PR Gate');
  expect(gate.if).toBe('always()');
  expect(gate.needs.toSorted()).toEqual(Object.keys(workflow.jobs).filter(key => key !== 'gate').sort());
  expect(gate.permissions).toEqual({});
  expect(gate.steps).toHaveLength(1);
  expect(gate.steps[0].uses).toBeUndefined();
  expect(gate.steps[0].env.JOBS).toBe('${{ toJSON(needs) }}');
});

// Execute the exact inline gate against synthetic GitHub job outputs.
function runGate(overrides: Record<string, unknown> = {}, results: Record<string, unknown> = {}) {
  const outputs = {...Object.fromEntries([...groups, 'extra'].map(key => [key, 'success'])), ...results};
  const jobs = {
    plan: {result: 'success'}, check: {result: 'success', outputs}, windows: {result: 'success'},
    'windows-rebuild': {result: 'success'}, exchange: {result: 'success'}, ...overrides,
  };
  const cwd = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'gate-'));
  try {
    const summary = join(cwd, 'summary');
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', gate.steps[0].run], {
      cwd, encoding: 'utf8',
      env: {PATH: process.env.PATH, JOBS: JSON.stringify(jobs), EXTRA: 'Node 26 History', GITHUB_STEP_SUMMARY: summary},
    });
    return {status: result.status, stderr: result.stderr, summary: readFileSync(summary, 'utf8')};
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
}

test('PR Gate passes a complete run and rejects failed, cancelled, skipped or absent jobs', () => {
  const ok = runGate();
  expect(ok.status, ok.stderr).toBe(0);
  expect(ok.summary).toContain('| History | success |');
  for (const job of gate.needs) {
    for (const state of ['failure', 'cancelled', 'skipped', undefined]) {
      const result = runGate({[job]: state && {result: state}});
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('::error::');
      expect(result.summary).toContain('| ' + (state ?? 'missing') + ' |');
    }
  }
});

test('a successful parent job cannot hide an unreported or skipped suite', () => {
  for (const id of [...groups, 'extra']) {
    expect(runGate({}, {[id]: undefined}).status).toBe(1);
  }
  for (const outcome of ['failure', 'cancelled', 'skipped']) {
    const result = runGate({}, {migration: outcome});
    expect(result.status).toBe(1);
    expect(result.summary).toContain('| Migration | ' + outcome + ' |');
  }
});
