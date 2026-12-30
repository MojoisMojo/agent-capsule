import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {CaptureSpool} from '../sessions/spool.ts';

export function captureWorkerSpool(harness:'pi'|'dsh',session:string,directory:string,leafId?:string,runtime?:string):CaptureSpool {
  // A checkout override uses the upstream TypeScript module resolver for debugging.
  // Ordinary installs run the release worker with the same runtime as the CLI.
  const root = runtime && resolve(runtime);
  const worker = fileURLToPath(new URL(import.meta.url.endsWith('.ts')?'../../lib/capture-worker.js':'../lib/capture-worker.js', import.meta.url));
  const debug = root ? ['--no-install', '--tsconfig-override', join(root, 'tsconfig.json')] : [];
  const executable = root && !process.versions.bun ? 'bun' : process.execPath;
  const output = execFileSync(
    executable,
    [...debug, worker, root || '', harness, resolve(session), directory, ...(leafId ? [leafId] : [])],
    {
      encoding: 'utf8',
      maxBuffer: 1024 * 1024,
      timeout: 300000,
      env: { ...process.env, BUN_CONFIG_NO_CLEAR_TERMINAL: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  return JSON.parse(output) as CaptureSpool;
}
