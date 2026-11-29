import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

test('installed Pi picks the displayed conversation, switches project, and shares by audited file and URL', () => {
  const runtime = process.env.AGENT_GO_PI_RUNTIME;
  const tmp = process.env.AGENT_GO_TEST_TMP;
  if (!runtime || !tmp) throw new Error('Use the srt test suite and pinned Pi runtime.');
  const root = realpathSync(mkdtempSync(join(tmp, 'pi-chat-')));
  const home = join(root, 'home');
  mkdirSync(home);
  try {
    const args = [join(import.meta.dir, 'pi-install-runner.ts'), runtime, resolve(import.meta.dir, '..'), root, 'chat-pull'];
    const result = spawnSync(process.execPath, args, {
      env: { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex'), CLAUDE_CONFIG_DIR: join(home, '.claude'),
        DSH_HOME: join(home, '.dsh'), CAPSULE_HOME: join(home, '.capsule'), CAPSULE_STORE: join(root, 'images'), PI_OFFLINE: '1' },
      encoding: 'utf8', timeout: 65000,
    });
    expect(result.status, result.stderr + ' ' + result.stdout).toBe(0);
    const timing=result.stdout.split('\n').find(line=>line.startsWith('{"exportMs":'));
    expect(timing).toBeDefined();
    console.log('Installed Pi export heartbeat',timing);
    expect(JSON.parse(result.stdout.trim().split('\n').at(-1)!)).toEqual({ stableRecentSelection: true,
      nativeToolContinuation: true, archiveAudit: true, localAndHttpAttach: true, rejectedRiskyExport: true, migrationRequests: 0 });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 70000);
