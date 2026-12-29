import {expect, test} from 'bun:test';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {scripts} from '../package.json';
import {portable, posixGroups, testFiles, units, windowsGroups, windowsIdentity} from '../scripts/test-suites.ts';

test('each PR group has a local command and check:pr runs all five after static checks', () => {
  const commands = Object.keys(posixGroups).map(mode => {
    const name = mode === '--quality' ? 'check:quality' : 'test:' + mode.slice(2);
    expect(scripts[name as keyof typeof scripts]).toEndWith('bun scripts/test.ts ' + mode);
    return 'bun run ' + name;
  });
  expect(scripts['check:quality']).toStartWith('bun run check:static && ');
  expect(scripts['check:pr']).toBe(commands.join(' && '));
});

test('PR tests exist and run once per host, with Windows stream checks scoped to identity changes', () => {
  for (const groups of [Object.values(posixGroups), [...Object.values(windowsGroups), windowsIdentity.cases]]) {
    const files = testFiles(groups.flat());
    expect(new Set(files).size).toBe(files.length);
    for (const file of files) expect(existsSync(join(import.meta.dir, file)), file).toBe(true);
  }
  expect(windowsIdentity.cases).toEqual(['stream-files', 'session-stream', 'stat-cache']);
  expect(windowsIdentity.pattern).toContain('source file identity checks');
});

test('the portable corpus, storage integrity checks and History regressions stay in regular PRs', () => {
  expect(posixGroups['--quality']).toContain('harness-adapters');
  expect(windowsGroups['--quality']).toEqual(units);
  for (const groups of [posixGroups, windowsGroups]) {
    expect(groups['--quality']).toContain('pi-roam-durable');
    expect(groups['--history']).toEqual(expect.arrayContaining(['pi-history', 'pi-roam-history']));
    expect(groups['--core']).toEqual(expect.arrayContaining(['graph-seal', 'store-maintenance', 'sharing-store']));
    expect(groups['--migration']).toEqual(expect.arrayContaining(['indexed-migration', 'migration-paths']));
    expect(groups['--platform']).toEqual(expect.arrayContaining(['windows-sessions', 'windows-rebuild']));
  }
  expect(portable).toContain('chat-surface-matrix');
  expect(posixGroups['--migration']).toEqual(expect.arrayContaining(portable));
  expect(posixGroups['--history']).toEqual(expect.arrayContaining([
    'history-collect', 'history-search', 'history-read', 'history-transfer', 'history-office',
  ]));
});
