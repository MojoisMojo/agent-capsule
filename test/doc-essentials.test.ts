import {expect, test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

// Keep the public entry points usable without installing or executing the CLI.
// Check commands and destinations so that contributors can freely edit prose.
function requireText(file: string, markers: string[]) {
  const text = readFileSync(resolve(import.meta.dir, '..', file), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  for (const marker of markers) expect(text.includes(marker), file + ' needs ' + marker).toBe(true);
}

for (const suffix of ['', '.zh-CN']) {
  test('README' + suffix + ' keeps both install channels, quick start and annual review', () => {
    const guide = 'docs/USAGE' + suffix + '.md';
    requireText('README' + suffix + '.md', [
      'agentcapsule/agent-capsule/dev/INSTALL.md', 'agent-capsule@latest', '@next', 'cap setup',
      'cap doctor', 'cap sessions', 'cap move', 'agentcapsule/recap', 'capsule-recap', guide,
    ]);
    requireText(guide, ['cap recall --local', 'cap history --session', 'cap.cmd']);
  });
}

test('installation, platform and private reporting instructions remain available', () => {
  requireText('INSTALL.md', [
    'node --version', '22.13', 'agent-capsule@latest', 'agent-capsule@next',
    'cap setup', 'cap doctor', 'cap.cmd', 'cap history --status',
  ]);
  requireText('SECURITY.md', ['agentcapsule/agent-capsule/security/advisories/new']);
});
