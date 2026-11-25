import type { Harness } from './types.ts';
import type { SourceStamp } from './session-io.ts';

export interface CaptureSpool {
  version: 1;
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('./harness-compatibility.ts').NativeExtension[];
  directory: string;
  nativePath: string;
  messagesPath: string;
  headerPath: string;
  modelPath: string;
  notes: string[];
  leafId?: string;
  sourceStamp: SourceStamp;
  memory: {
    payload: 'bounded-records';
    recordLimitBytes: number;
    index: 'disk-backed' | 'bounded-linear';
    metadata: 'surface positions, validator coordinates and v1 object identifiers' | 'bounded Pi ancestry identifiers';
  };
}
