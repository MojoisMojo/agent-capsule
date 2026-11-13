import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Capture, Harness } from './types.ts';

export function captureSession(harness: Harness, runtime: string, session: string, leafId?: string): Capture {
  const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
  const root = resolve(runtime);
  const output = execFileSync(process.execPath, ['--no-install', '--tsconfig-override', join(root, 'tsconfig.json'), worker, root, harness, resolve(session), ...leafId ? [leafId] : []], {
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60_000,
    env: { ...process.env, BUN_CONFIG_NO_CLEAR_TERMINAL: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(output) as Capture;
}
