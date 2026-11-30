import {getHarnessAdapter} from './harnesses/registry.ts';
import type {CallerCapture} from './caller-checkpoint.ts';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Capture, Harness } from './types.ts';
import type { CaptureSpool } from './session-spool.ts';
import { rowsFromFile } from './session-io.ts';

export function captureSessionSpool(harness: Harness, runtime: string | undefined, session: string, leafId?: string,caller?:CallerCapture): CaptureSpool {
  const adapter=getHarnessAdapter(harness);
  if(caller && !adapter.caller)throw new Error('Unsupported active caller in '+adapter.id);
  const directory=mkdtempSync(join(tmpdir(),'agent-go-capture-'));
  try {
    const original=resolve(session);
    const input=caller ? adapter.caller!.checkpoint(original,directory,caller) : original;
    return adapter.parse({session:input,directory,original,leafId,runtime});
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
