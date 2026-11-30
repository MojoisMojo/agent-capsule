import {writeCallerPrefix,type CallerCapture} from './caller-checkpoint.ts';
import {captureClaudeSpool} from './claude-checkpoint.ts';
import {captureLinearPi} from './pi-linear-spool.ts';
import {captureCodexSpool} from './codex-rollout.ts';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Capture, Harness } from './types.ts';
import type { CaptureSpool } from './session-spool.ts';
import { rowsFromFile } from './session-io.ts';

export function captureSessionSpool(harness: Harness, runtime: string | undefined, session: string, leafId?: string,caller?:CallerCapture): CaptureSpool {
  const directory = mkdtempSync(join(tmpdir(), 'agent-go-capture-'));
  try {
    const original=resolve(session);
    if(caller && harness!=='codex' && harness!=='claude')throw new Error('Unsupported active caller');
    const input=caller?writeCallerPrefix(harness as 'codex'|'claude',original,directory,caller):original;
    if (harness === 'claude') return captureClaudeSpool(input, directory, leafId,original);
    if (harness === 'codex') {
      if (leafId) throw new Error('Codex rollouts have a linear history and do not accept --leaf');
      return captureCodexSpool(input, directory,original);
    }
    if (harness==='pi' && !runtime && !leafId && !session.endsWith('.zstd')) {
      const spool=captureLinearPi(resolve(session),directory);
      if (spool) return spool;
    }
    // A checkout override uses the upstream TypeScript module resolver for debugging.
    // Ordinary installs run the release worker with the same runtime as the CLI.
    const root = runtime && resolve(runtime);
    const worker = fileURLToPath(new URL('../lib/capture-worker.js', import.meta.url));
    const debug = root ? ['--no-install', '--tsconfig-override', join(root, 'tsconfig.json')] : [];
    const executable = root && !process.versions.bun ? 'bun' : process.execPath;
    const output = execFileSync(
      executable,
      [
        ...debug,
        worker,
        root || '',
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
export function captureSession(harness: Harness, runtime: string | undefined, session: string, leafId?: string): Capture {
  const spool = captureSessionSpool(harness, runtime, session, leafId);
  try {
    return {
      harness,
      harnessVersion: spool.harnessVersion,
      ...(spool.nativeExtensions ? {nativeExtensions:spool.nativeExtensions} : {}),
      native: readFileSync(spool.nativePath, 'utf8'),
      context: {
        ...JSON.parse(readFileSync(spool.headerPath, 'utf8')),
        messages: [...rowsFromFile(spool.messagesPath)],
      },
      ...(spool.messagePositionsPath?{messagePositions:[...rowsFromFile(spool.messagePositionsPath)]}:{}),
      model: JSON.parse(readFileSync(spool.modelPath, 'utf8')),
      notes: spool.notes,
      ...(leafId ? { leafId } : {}),
    };
  } finally {
    rmSync(spool.directory, { recursive: true, force: true });
  }
}
