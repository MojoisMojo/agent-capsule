import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('installed launcher uses a supported Bun alongside an obsolete system Node', () => {
  const bin = mkdtempSync(join(process.env.AGENT_GO_TEST_TMP ?? tmpdir(), 'launcher-path-'));
  try {
    const entry = join(import.meta.dir, '../lib/cli.js');
    // Exit distinctly if the launcher tries to run JavaScript with this Node.
    writeFileSync(join(bin, 'node'), '#!/bin/sh\n[ "$1" = "--version" ] || exit 98\necho v12.22.0\n', {mode:0o755});
    const run = () => spawnSync(entry, ['--help'], {env:{...process.env, PATH:bin}, encoding:'utf8'});
    expect(run().status).toBe(127);
    symlinkSync(process.execPath, join(bin, 'bun'));
    const supported = run();
    expect(supported.status).toBe(0);
    expect(supported.stdout).toContain('Usage: cap <command>');
    expect(supported.stdout).toContain('cap save');
  } finally {
    rmSync(bin, {recursive:true, force:true});
  }
});
