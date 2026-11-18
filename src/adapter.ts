import {captureCodexSpool} from './codex-rollout.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Capture, Harness } from './types.ts';
import type { CaptureSpool } from './session-spool.ts';
import { rowsFromFile } from './session-io.ts';

export function captureSessionSpool(harness: Harness, runtime: string, session: string, leafId?: string): CaptureSpool {
  const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));

  const directory = mkdtempSync(join(tmpdir(), 'agent-go-capture-'));
  try {
    if (harness === 'codex') {
      if (leafId) throw new Error('Codex rollouts have a linear history and do not accept --leaf');
      return captureCodexSpool(resolve(session), directory);
    }
    const root = resolve(runtime);
    const output = execFileSync(
      process.execPath,
      [
        '--no-install',
        '--tsconfig-override',
        join(root, 'tsconfig.json'),
        worker,
        root,
        harness,
        resolve(session),
        directory,
        ...(leafId ? [leafId] : []),
      ],
      {
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
        timeout: 300000,
        env: { ...process.env, BUN_CONFIG_NO_CLEAR_TERMINAL: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return JSON.parse(output) as CaptureSpool;
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}
// Compatibility API for callers that explicitly request an in-memory Capture.
// CLI save uses captureSessionSpool and never materializes this representation.
export function captureSession(harness: Harness, runtime: string, session: string, leafId?: string): Capture {
  const spool = captureSessionSpool(harness, runtime, session, leafId);
  try {
    return {
      harness,
      harnessVersion: spool.harnessVersion,
      native: readFileSync(spool.nativePath, 'utf8'),
      context: {
        ...JSON.parse(readFileSync(spool.headerPath, 'utf8')),
        messages: [...rowsFromFile(spool.messagesPath)],
      },
      model: JSON.parse(readFileSync(spool.modelPath, 'utf8')),
      notes: spool.notes,
      ...(leafId ? { leafId } : {}),
    };
  } finally {
    rmSync(spool.directory, { recursive: true, force: true });
  }
}
