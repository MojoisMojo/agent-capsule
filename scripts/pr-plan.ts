import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {posixGroups, testFiles, windowsGroups, windowsIdentity} from './test-suites.ts';

type Group = keyof typeof posixGroups extends `--${infer Name}` ? Name : never;
const all = Object.keys(posixGroups).map(mode => mode.slice(2) as Group);

// A trailing slash covers a subtree. Individual files bridge the old source
// layout until they move. Matching rules accumulate, including on renames.
const modules: {groups: Group[]; paths: string[]}[] = [
  {groups: ['history'], paths: [
    'src/history/', 'integrations/browser/', 'scripts/check-browser.mjs',
    'src/harnesses/qoder/cli/history.ts', 'src/harnesses/qoder/desktop/history.ts',
    'src/browser-host.ts', 'src/browser-receiver.ts',
  ]},
  {groups: ['migration'], paths: [
    'src/migration/', 'src/migration-paths.ts', 'src/migration-state.ts',
    'src/restore-receipt.ts', 'src/restore-history.ts', 'src/desktop-restore.ts',
    'src/convert.ts', 'src/convert-stream.ts', 'src/dialect-stream.ts',
  ]},
  // Only narrow known platform helpers. Filesystem, compression and other
  // shared utilities fall through to all groups in either source layout.
  {groups: ['platform'], paths: ['src/windows-rebuild.ts']},
  {groups: ['core'], paths: [
    'src/cli/', 'src/cli-confirm.ts', 'src/cli-error.ts', 'src/cli-help.ts',
    'src/cli-recent.ts', 'src/cli-render.ts', 'src/cli-update.ts',
    'src/cli-welcome.ts', 'src/cli-images.ts', 'src/cli-result.ts', 'src/cli-selection.ts',
    'src/cli-sessions.ts', 'src/cli-ui.ts',
    'src/convert-stream.ts', 'src/migration/conversion/stream.ts', 'src/desktop-restore.ts',
  ]},
  // Shared helpers have callers outside their own directory. Keep both
  // layouts covered while modules move.
  {groups: ['core', 'platform'], paths: [
    'src/host-command.ts', 'src/platform/command.ts', 'src/host-locations.ts', 'src/host-setup.ts',
  ]},
  {groups: ['migration', 'history', 'platform'], paths: [
    'src/sqlite-snapshot.ts', 'src/platform/sqlite-snapshot.ts',
  ]},
  {groups: ['core', 'migration', 'platform'], paths: ['src/portable-paths.ts']},
  {groups: ['core', 'migration'], paths: ['src/restore-source.ts', 'src/migration/restore/source.ts']},
  {groups: ['core', 'history', 'platform'], paths: [
    'src/cli-paths.ts', 'src/history/windows.ts', 'src/platform/shell.ts',
  ]},
  {groups: ['core', 'history'], paths: [
    'src/history/collect.ts', 'src/cli-progress.ts',
    'src/cli-recall.ts', 'src/cli-recall-progress.ts', 'src/recall-worker.ts',
    'skills/', 'integrations/claude/skills/', 'integrations/antigravity/skills/',
    'src/skill-setup.ts', 'src/skill-recipe.ts',
  ]},
  {groups: ['core', 'history', 'migration'], paths: [
    'src/cli-args.ts', 'src/cli/args.ts',
    'src/transport/', 'src/binary-frames.ts', 'src/image-transfer.ts', 'src/remotes.ts',
    'src/static-hub.ts', 'src/ssh.ts', 'src/ssh-bootstrap.ts', 'src/ssh-login.ts',
    'src/ssh-remote.ts', 'src/ssh-runtime.ts', 'src/http-listener.ts', 'integrations/pi-roam/',
  ]},
  ...all.map(group => {
    const mode = `--${group}` as const;
    const files = [...posixGroups[mode], ...windowsGroups[mode]];
    if (group === 'platform') files.push(...windowsIdentity.cases);
    return {groups: [group], paths: testFiles(files).map(name => 'test/' + name)};
  }),
];

function document(path: string) {
  return /^(?:README(?:\.en|\.zh-CN)?|INSTALL|CONTRIBUTING|SECURITY)\.md$/.test(path)
    || /^integrations\/[a-z0-9-]+\/README(?:\.zh-CN)?\.md$/.test(path)
    || (path.startsWith('docs/') && path.endsWith('.md') && !path.startsWith('docs/session-formats/'));
}

export function plan(paths: string[]) {
  if (!paths.length) return all;
  const selected = new Set<Group>();
  for (const path of paths) {
    if (document(path)) continue;
    const matches = modules.filter(rule => rule.paths.some(p => p.endsWith('/') ? path.startsWith(p) : path === p));
    if (!matches.length) return all; // Shared sources, CI, tooling and unclassified changes.
    selected.add('quality');
    for (const rule of matches) for (const group of rule.groups) selected.add(group);
  }
  return selected.size ? all.filter(group => selected.has(group)) : ['docs'];
}

export function planFromGit(base: string, cwd = process.cwd(), pullRequest = false) {
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024,
  });
  try {
    // GitHub checks out a synthetic merge. Never narrow a run on a stale base.
    const start = git('rev-parse', '--verify', '--end-of-options', base + '^{commit}').trim();
    if (pullRequest && (start !== base || git('rev-parse', 'HEAD^1').trim() !== base)) return all;
    const from = pullRequest ? start : git('merge-base', start, 'HEAD').trim();
    const diff = git('diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', from, 'HEAD', '--');
    return plan(diff.split('\0').filter(Boolean));
  } catch {
    console.warn('Could not resolve the changed files. Running every PR group.');
    return all;
  }
}

if (import.meta.main) {
  const {GITHUB_EVENT_NAME, PR_BASE_SHA, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY} = process.env;
  const groups = process.argv[2] ? planFromGit(process.argv[2])
    : GITHUB_EVENT_NAME === 'pull_request' && PR_BASE_SHA ? planFromGit(PR_BASE_SHA, process.cwd(), true) : all;
  const json = JSON.stringify(groups);
  console.log(json);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, 'groups=' + json + '\n');
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, 'Selected checks: ' + groups.join(', ') + '\n');
}
