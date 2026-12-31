import {readdirSync} from 'node:fs';

// Explicit lists keep integration tests out of the unsandboxed unit suite.
// A PR group selects test files, never paths taken from a pull request.
export const units = [
  'native-replay', 'pi-roam-durable', 'claude-string-blob', 'source-only-tool-history',
  'session-format-docs', 'cli-ui',
];
export const portable = [
  'regression-corpus', 'chat-surface-matrix', 'ephemeral-workspace', 'caller-checkpoint',
];

const store = ['graph-seal', 'store-maintenance', 'sharing-store'];
const migration = ['indexed-migration', 'migration-paths'];
// Only the sandboxed POSIX group discovers this family. New browser and
// import fixtures stay with History. Windows and unit lists remain explicit.
const history = readdirSync(new URL('../test/', import.meta.url), {withFileTypes: true})
  .filter(entry => entry.isFile() && /^history-[a-z0-9-]+\.test\.ts$/.test(entry.name))
  .map(entry => entry.name.slice(0, -'.test.ts'.length)).sort();
const piHistory = ['pi-history', 'pi-roam-history'];
const platform = ['host-fs', 'windows-sessions', 'windows-launchers', 'windows-rebuild'];

export const posixGroups = {
  '--quality': [
    ...units, 'harness-adapters', 'readme', 'doc-essentials', 'public-docs',
    'release-workflow', 'pr-suites', 'ci-workflow', 'pr-plan',
  ],
  '--core': [
    ...store, 'core', 'stat-cache', 'cli-workflow', 'launch-entry', 'skill-refresh', 'agent-onboarding',
    'cli-feedback', 'static-hub', 'portable', 'cli-ssh',
  ],
  '--migration': [...migration, ...portable, 'migration-modes', 'session-format-smoke'],
  '--history': [...history, 'browser-delivery', 'pi-roam-plugin', ...piHistory],
  '--platform': [...platform, 'platform-paths'],
};

// Native Windows has no SRT corpus runner. Only run the synthetic Windows
// cases here. The history runner also exercises the packaged Node CLI.
export const windowsGroups = {
  '--quality': units,
  '--core': store,
  '--migration': migration,
  '--history': piHistory,
  '--platform': platform,
};

export const windowsIdentity = {
  cases: ['stream-files', 'session-stream', 'stat-cache'],
  pattern: 'same-size replacement|pathname replacement|source file identity checks|source observations are versioned',
};

export function testFiles(names: string[]) {
  return names.map(name => name + '.test.ts');
}
