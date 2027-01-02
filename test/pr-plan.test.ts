import {expect, test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {plan, planFromGit} from '../scripts/pr-plan.ts';
import {posixGroups} from '../scripts/test-suites.ts';

const full = ['quality', 'core', 'migration', 'history', 'platform'];

test('documentation alone is lightweight, while contracts and shared changes run all groups', () => {
  expect(plan(['README.zh-CN.md', 'docs/notes/进度.md', 'INSTALL.md', 'integrations/dsh/README.md'])).toEqual(['docs']);
  for (const file of ['.github/workflows/ci.yml', 'scripts/pr-plan.ts', 'bun.lock', 'src/store.ts',
    'src/history-old/file.ts', 'new/file.md', 'docs/session-formats/pi.md', 'docs/script.ts']) {
    expect(plan(['README.md', file]), file).toEqual(full);
  }
  expect(plan([])).toEqual(full);
});

test('affected suites accumulate across source modules, tests and layout changes', () => {
  expect(plan(['src/history/read.ts', 'README.md'])).toEqual(['quality', 'history']);
  expect(plan(['src/cli-help.ts', 'src/cli/help.ts'])).toEqual(['quality', 'core']);
  expect(plan(['src/cli-ui.ts', 'src/cli/ui.ts'])).toEqual(['quality', 'core']);
  expect(plan(['src/migration/paths.ts', 'src/migration-paths.ts'])).toEqual(['quality', 'migration']);
  expect(plan(['src/windows-rebuild.ts'])).toEqual(['quality', 'platform']);
  expect(plan(['src/migration/paths.ts', 'integrations/browser/auto.js', 'src/history/web.ts']))
    .toEqual(['quality', 'migration', 'history']);
  expect(plan(['skills/codex/SKILL.md'])).toEqual(['quality', 'core', 'history']);
  for (const name of ['remotes', 'static-hub', 'image-transfer', 'binary-frames']) {
    expect(plan(['src/' + name + '.ts', 'src/transport/' + name + '.ts']))
      .toEqual(['quality', 'core', 'migration', 'history']);
  }
  for (const [group, tests] of Object.entries(posixGroups)) {
    for (const name of tests) expect(plan(['test/' + name + '.test.ts']), name).toContain(group.slice(2));
  }
  expect(plan(['test/stat-cache.test.ts'])).toEqual(['quality', 'core', 'platform']);
  expect(posixGroups['--history']).toEqual(expect.arrayContaining([
    'history-browser', 'history-browser-compat', 'history-safari', 'history-ssh',
    'history-agentsview', 'history-takeout', 'browser-delivery', 'pi-roam-plugin',
  ]));
  const browser = ['test/history-ssh.test.ts', 'scripts/check-browser.mjs', 'integrations/browser/auto.js'];
  expect(plan(browser)).toEqual(['quality', 'history']);
});

test('CLI argument changes exercise History exports and Migration archive exchange', () => {
  for (const file of ['src/cli-args.ts', 'src/cli/args.ts']) {
    expect(plan([file]), file).toEqual(['quality', 'core', 'migration', 'history']);
  }
});

test('Core covers interactive recall through the packaged CLI', () => {
  for (const file of ['src/cli-recall.ts', 'src/cli-recall-progress.ts']) {
    expect(plan([file]), file).toEqual(['quality', 'core', 'history']);
  }
  expect(plan(['src/recall-worker.ts'])).toEqual(['quality', 'history']);
});

test('Core covers same-harness restoration through the CLI', () => {
  for (const file of ['src/restore-source.ts', 'src/migration/restore/source.ts']) {
    expect(plan([file]), file).toEqual(['quality', 'core', 'migration']);
  }
});

test('shared platform utilities keep indirect callers such as Core symlink restoration covered', () => {
  for (const file of ['host-fs', 'platform/fs', 'platform', 'platform/compression/zstd', 'platform/new-helper']) {
    expect(plan(['src/' + file + '.ts']), file).toEqual(full);
  }
});

test('platform helpers also select the suites that exercise them through the CLI', () => {
  for (const file of ['host-setup', 'host-command', 'host-locations', 'platform/command']) {
    expect(plan(['src/' + file + '.ts']), file).toEqual(['quality', 'core', 'platform']);
  }
  // Both indexed migration and History (also repeated on Node 26) read snapshots.
  for (const file of ['sqlite-snapshot', 'platform/sqlite-snapshot']) {
    expect(plan(['src/' + file + '.ts']), file).toEqual(['quality', 'migration', 'history', 'platform']);
  }
});

test('changing a source directly imported by a PR test selects its group', async () => {
  const scanner = new Bun.Transpiler({loader: 'ts'});
  for (const [mode, tests] of Object.entries(posixGroups)) {
    for (const name of tests) {
      const source = await Bun.file(join(import.meta.dir, name + '.test.ts')).text();
      for (const {path} of scanner.scanImports(source)) {
        if (!path.startsWith('../src/')) continue;
        expect(plan([path.slice(3)]), name + ' imports ' + path).toContain(mode.slice(2));
      }
    }
  }
});

test('git diff includes the old name, deleted files and literal newlines, and rejects a stale PR base', () => {
  const cwd = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'pr-plan-'));
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=CI', '-c', 'user.email=ci@example.invalid',
    ...args], {cwd, encoding: 'utf8'}).trim();
  try {
    git('init', '-q');
    writeFileSync(join(cwd, 'README.md'), 'readme');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    writeFileSync(join(cwd, 'README.md'), 'new');
    git('commit', '-qam', 'docs');
    expect(planFromGit(base, cwd, true)).toEqual(['docs']);
    expect(planFromGit('does-not-exist', cwd)).toEqual(full);
    mkdirSync(join(cwd, 'src'));
    writeFileSync(join(cwd, 'src/migration-paths.ts'), 'move');
    writeFileSync(join(cwd, 'src/cli-help.ts'), 'delete');
    git('add', '.');
    git('commit', '-qm', 'before rename');
    const before = git('rev-parse', 'HEAD');
    git('rm', '-q', 'src/cli-help.ts');
    mkdirSync(join(cwd, 'docs'));
    renameSync(join(cwd, 'src/migration-paths.ts'), join(cwd, 'docs', process.platform === 'win32' ? 'new name.md' : 'new\nname.md'));
    git('add', '.');
    git('commit', '-qm', 'move and remove');
    expect(planFromGit(before, cwd, true)).toEqual(['quality', 'core', 'migration']);
    expect(planFromGit('HEAD~1', cwd)).toEqual(['quality', 'core', 'migration']);
    expect(planFromGit(base, cwd, true)).toEqual(full);
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
});
