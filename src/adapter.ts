import {getHarnessAdapter} from './harnesses/registry.ts';
import type {CallerCapture} from './sessions/caller/checkpoint.ts';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Capture, Harness } from './types.ts';
import type { CaptureSpool } from './sessions/spool.ts';
import { assertStamp, rowsFromFile } from './session-io.ts';
import {inheritRestoredHistory} from './restore-history.ts';

export function captureSessionSpool(harness: Harness, runtime: string | undefined, session: string, leafId?: string,caller?:CallerCapture,record?:import('./harnesses/types.ts').SessionRecord): CaptureSpool {
  const adapter=getHarnessAdapter(harness);
  if(caller && !adapter.caller)throw new Error('Unsupported active caller in '+adapter.id);
  const directory=mkdtempSync(join(tmpdir(),'agent-go-capture-'));
  try {
    const original=resolve(session);
    if(record){
      if(record.harness!==harness || !adapter.assertRecord || caller)throw new Error('Invalid indexed session');
      adapter.assertRecord(original,record);
    }else adapter.assertSourceCurrent?.(original);
    const input=caller ? adapter.caller!.checkpoint(original,directory,caller) : original;
    const checkpoint=typeof input==='string'?undefined:input;
    const selected=typeof input==='string'?input:input.path;
    if(checkpoint)assertStamp(original,checkpoint.sourceStamp);
    const spool=adapter.parse({session:selected,directory,original,leafId,runtime,checkpoint,record});
    inheritRestoredHistory(spool,original);
    for(const source of spool.sourceDependencies??[])assertStamp(source.path,source.stamp);
    if(checkpoint)assertStamp(original,checkpoint.sourceStamp);
    return spool;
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
    if(spool.artifactsPath)throw new Error('Use the streaming save API to capture session artifact files');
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
