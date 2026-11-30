import {getHarnessAdapter} from './harnesses/registry.ts';
import type {Harness} from './harnesses/catalog.ts';
export {validateViewStream} from './harnesses/native-json.ts';

export function validateNativeStream(bytes:Iterable<Uint8Array>,harness:Harness,continuation=false) {
  getHarnessAdapter(harness).validateSegment(bytes,continuation);
}
