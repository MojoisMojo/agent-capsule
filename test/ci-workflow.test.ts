import {expect, test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, sep} from 'node:path';
import {parse} from 'yaml';
import {scripts} from '../package.json';
import {failedTestFiles} from '../scripts/test-diagnostics.ts';

const workflow = parse(readFileSync(join(import.meta.dir, '../.github/workflows/ci.yml'), 'utf8'));
const {plan, check, windows, exchange, gate} = workflow.jobs;
const steps: {id?: string; run?: string; uses?: string; if?: string; with?: Record<string, string>}[] = check.steps;
const groups = ['quality', 'core', 'migration', 'history', 'platform'];

const selected = (group: string) => "contains(fromJSON(needs.plan.outputs.groups), '" + group + "')";

test('sandbox failure annotations identify the selected test file without printing logs or test data', () => {
  const files = ['readme.test.ts', 'release-workflow.test.ts', 'public-docs.test.ts'];
  const output = [
    'private-fixture/test/readme.test.ts:', '(pass) example',
    'private-fixture/test/release-workflow.test.ts:', 'error: private-fixture',
    '    at example (private-fixture/test/release-workflow.test.ts:145:19)', '(fail) private-fixture',
    'private-fixture/test/unselected.test.ts:', '(fail) private-fixture',
    'private-fixture/test/public-docs.test.ts:', '(fail) private-fixture', '  ^ this test timed out after 5000ms.',
    'private-fixture/test/readme.test.ts:', '(pass) example', '2 tests failed:', '(fail) private-fixture',
  ].join('\n');
  expect(failedTestFiles(files, output)).toEqual(['release-workflow.test.ts:145', 'public-docs.test.ts']);
  expect(failedTestFiles(files, 'private-fixture\n(fail) private-fixture')).toEqual([]);
});

test('the Linux sandbox probe retries only with the system bubblewrap on a restricted hosted runner', () => {
  expect(check['runs-on']).toContain("inputs.native && 'macos-latest' || 'ubuntu-24.04'");
  const probe = steps.find(step => step.id === 'sandbox')!;
  expect(probe.if).toBe("runner.os == 'Linux'");
  expect(steps.indexOf(probe)).toBeLessThan(steps.findIndex(step => step.id === 'build'));
  const bwrap = join(sep, 'usr', 'bin', 'bwrap');
  const denial = 'bwrap: setting up uid map: Permission denied';
  const nested = 'apply-seccomp: unshare(CLONE_NEWUSER): Operation not permitted';
  const command = '--no-env-file run test:sandbox --local-network -- bun --version';
  function run(error = '', options: {runner?: string; restricted?: string; binary?: string; retry?: string; parser?: string; mapping?: string} = {}) {
    const dir = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'probe-'));
    try {
      // Run the workflow itself. The fake parser records the policy without loading it.
      const result = spawnSync('bash', ['-eo', 'pipefail', '-c', `
        bun() {
          echo "$*" >> calls
          local problem="$PROBE_ERROR"
          if [[ -e profile ]]; then problem="$RETRY_ERROR"; fi
          if [[ -n "$problem" ]]; then echo "$problem private-fixture" >&2; return 1; fi
        }
        sysctl() { echo "$RESTRICTED"; }
        realpath() { echo "$SYSTEM_BWRAP"; }
        bwrap() {
          [[ "$*" == '--unshare-user --ro-bind / / -- true' ]] || exit 2
          if [[ -n "$MAPPING_ERROR" ]]; then echo "$MAPPING_ERROR" >&2; return 1; fi
        }
        sudo() {
          [[ "$*" == 'apparmor_parser --add --skip-cache' ]] || exit 2
          cat > profile
          return "$PARSER"
        }
        ${probe.run}
      `], {cwd: dir, encoding: 'utf8', env: {
        PATH: process.env.PATH, RUNNER_ENVIRONMENT: options.runner ?? 'github-hosted',
        PROBE_ERROR: error, RESTRICTED: options.restricted ?? '1', RETRY_ERROR: options.retry ?? '',
        SYSTEM_BWRAP: options.binary ?? bwrap, PARSER: options.parser ?? '0', MAPPING_ERROR: options.mapping ?? '',
      }});
      const read = (name: string) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim() : '';
      return {...result, calls: read('calls'), profile: read('profile')};
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  }
  expect(run()).toMatchObject({status: 0, calls: command, profile: ''});
  for (const failure of [run(denial, {runner: 'self-hosted'}), run(denial, {restricted: '0'}),
    run(denial, {binary: 'untrusted/bwrap'}), run('missing executable'),
    run('apply-seccomp: write uid_map: No space left on device'),
    run('bwrap: loopback: Failed RTM_NEWLINK: No such device'),
    run('bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted', {mapping: 'bwrap: out of memory'}),
    run('bwrap: Creating new namespace failed: nesting depth exceeded (ENOSPC)'),
    run('bwrap: bind mount failed: Permission denied')]) {
    expect(failure).toMatchObject({status: 1, calls: command, profile: ''});
    expect(failure.stderr).toContain('::error::');
    expect(failure.stderr).not.toContain('private-fixture');
  }
  expect(run('bwrap: creating private-fixture: Read-only file system').stderr).toContain('bwrap mount read-only');
  expect(run('bwrap: setup: No such file or directory').stderr).toContain('bwrap path missing');
  expect(run('bwrap: other: Permission denied').stderr).toContain('other bwrap permission failure');
  expect(run(denial, {parser: '1'})).toMatchObject({status: 1, calls: command});
  for (const error of [denial, 'bwrap: No permissions to create a new namespace', nested,
    'bwrap: setting up gid map: Permission denied',
    'bwrap: No permissions to create new namespace, likely because the kernel does not allow non-privileged user namespaces.',
    'bwrap: loopback: Failed RTM_NEWADDR: Operation not permitted',
    'bwrap: loopback: Failed RTM_NEWLINK: Permission denied',
    'bwrap: loopback: Failed RTM_NEWADDR: Success']) {
    const repaired = run(error, {mapping: denial});
    expect(repaired.status, repaired.stderr).toBe(0);
    expect(repaired.calls).toBe(command + '\n' + command);
    expect(repaired.profile).toContain('profile capsule-ci-bwrap "' + bwrap + '" flags=(unconfined)');
    expect(repaired.profile).toContain('userns,');
  }
  const retry = run(denial, {retry: nested});
  expect(retry.status).toBe(1);
  expect(retry.stdout).toContain('bwrap user namespace denied');
  expect(retry.stdout).not.toContain('private-fixture');
  expect(retry.stderr).toContain('::error::');
  expect(retry.stderr).toContain('apply-seccomp');
  expect(retry.stderr).not.toContain('private-fixture');
});

test('the plan uses the PR base and can check docs before any install or build', () => {
  expect(plan.steps[0].with).toMatchObject({'fetch-depth': 2, 'persist-credentials': false});
  expect(plan.steps.filter((step: {run?: string}) => step.run)).toEqual([
    expect.objectContaining({
      id: 'plan', run: 'bun --no-env-file scripts/pr-plan.ts',
      env: {PR_BASE_SHA: '${{ github.event.pull_request.base.sha }}'},
    }),
    expect.objectContaining({
      id: 'docs', run: 'bun --no-env-file run check:docs',
      if: "contains(fromJSON(steps.plan.outputs.groups), 'docs')",
    }),
  ]);
  expect(plan.outputs).toEqual({groups: '${{ steps.plan.outputs.groups }}', docs: '${{ steps.docs.outcome }}'});
  for (const job of [check, windows]) {
    expect(job.needs).toBe('plan');
    expect(job.if).toBe(selected('quality'));
    for (const id of groups.slice(1)) {
      const step = job.steps.find((item: {id?: string}) => item.id === id);
      expect(step.if).toContain(selected(id));
      expect(step.run).toBe('bun run test:' + id);
    }
  }
  expect(workflow.jobs['windows-rebuild'].if).toBe(selected('platform'));
  expect(exchange.if).toBe(selected('migration'));
});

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
    id: 'history26', if: "runner.os == 'Linux' && " + selected('history'), run: 'bun run test:history',
  }));
  expect(check.outputs.extra).toBe('${{ inputs.native && steps.native.outcome || steps.history26.outcome }}');
});

test('Windows still checks both Node versions on both images and exchanges archives in both directions', () => {
  expect(windows.strategy.matrix).toEqual({os: ['windows-2022', 'windows-2025'], node: ['22.13.0', '24']});
  const commands = windows.steps.map((step: {run?: string}) => step.run);
  expect(commands).toContain('bun run check:quality');
  for (const job of [check, windows]) {
    const send = job.steps.find((s: {run?: string}) => s.run?.endsWith('send outgoing'));
    const upload = job.steps.find((s: {uses?: string}) => s.uses?.startsWith('actions/upload-artifact'));
    expect(send.if).toBe(selected('migration'));
    expect(upload.if).toContain(selected('migration'));
  }
  expect(commands).toContain('./scripts/windows-smoke.ps1');
  expect(exchange.needs).toEqual(['plan', 'check', 'windows']);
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
function runGate(overrides: Record<string, unknown> = {}, results: Record<string, unknown> = {}, event = 'pull_request') {
  const outputs = {...Object.fromEntries([...groups, 'extra'].map(key => [key, 'success'])), ...results};
  const jobs = {
    plan: {result: 'success', outputs: {groups: JSON.stringify(groups), docs: 'skipped'}},
    check: {result: 'success', outputs}, windows: {result: 'success'},
    'windows-rebuild': {result: 'success'}, exchange: {result: 'success'}, ...overrides,
  };
  const cwd = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'gate-'));
  try {
    const summary = join(cwd, 'summary');
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', gate.steps[0].run], {
      cwd, encoding: 'utf8',
      env: {PATH: process.env.PATH, GITHUB_EVENT_NAME: event, JOBS: JSON.stringify(jobs), EXTRA: 'Node 26 History', GITHUB_STEP_SUMMARY: summary},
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

const skipped = {result: 'skipped'};
const docsOnly = {
  plan: {result: 'success', outputs: {groups: '["docs"]', docs: 'success'}},
  check: skipped, windows: skipped, 'windows-rebuild': skipped, exchange: skipped,
};

test('docs-only PRs need proof of the lightweight checks and an explicit skip for every heavy job', () => {
  expect(runGate(docsOnly).status).toBe(0);
  for (const job of gate.needs) {
    for (const result of [undefined, {result: 'cancelled'}, {result: 'failure'}]) {
      expect(runGate({...docsOnly, [job]: result}).status).toBe(1);
    }
  }
  for (const docs of ['skipped', 'failure', 'cancelled', undefined]) {
    const plan = {result: 'success', outputs: {groups: '["docs"]', docs}};
    expect(runGate({...docsOnly, plan}).status).toBe(1);
  }
  for (const event of ['push', 'workflow_dispatch']) {
    expect(runGate(docsOnly, {}, event).status).toBe(1);
    expect(runGate({}, {}, event).status).toBe(0);
  }
});

test('every union of groups accepts only its planned skips, including Node 26 and cross-host jobs', () => {
  for (let mask = 0; mask < 16; mask++) {
    const selection = groups.filter((_, i) => !i || (mask & (1 << (i - 1))));
    const status = (name: string) => selection.includes(name) ? 'success' : 'skipped';
    const jobs = {
      plan: {result: 'success', outputs: {groups: JSON.stringify(selection), docs: 'skipped'}},
      'windows-rebuild': {result: status('platform')}, exchange: {result: status('migration')},
    };
    const results = {...Object.fromEntries(groups.map(name => [name, status(name)])), extra: status('history')};
    const gate = runGate(jobs, results);
    expect(gate.status, gate.stderr).toBe(0);
    expect(runGate(jobs, {...results, quality: 'skipped'}).status).toBe(1);
  }
});

test('missing or malformed plans never authorize skipping checks', () => {
  for (const groups of [undefined, '', '{', '[]', '["history"]', '["docs","quality"]',
    '["quality","other"]', '["quality","quality"]']) {
    const plan = {result: 'success', outputs: {groups, docs: 'success'}};
    expect(runGate({...docsOnly, plan}).status).toBe(1);
  }
});
