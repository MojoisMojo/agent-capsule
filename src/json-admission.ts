import {isHarness,type Harness} from './harnesses/catalog.ts';
import type {NativeAdmission} from './harnesses/types.ts';
import {validateT3Stream} from './harnesses/t3code/format.ts';
import {validateRoam} from './harnesses/pi-roam/archive.ts';
import {validateVersionedLog} from './harnesses/native-json.ts';
import {validateAntigravitySteps} from './harnesses/antigravity/steps.ts';
import {inspectCodexReceiverCheckpoint} from './codex-rollout.ts';
import {validateClaudeRow} from './claude-checkpoint.ts';
import {jsonLines} from './session-io.ts';
export {validateViewStream} from './harnesses/native-json.ts';

// The object store and the full adapters share the same format checks.
// Reading an archive needs no session discovery, receiver or live host.
const formats:Record<Harness,NativeAdmission>={
  pi:{admission:'segment',validateSegment:(bytes,continuation)=>validateVersionedLog(bytes,3,continuation)},
  dsh:{admission:'segment',validateSegment:(bytes,continuation)=>validateVersionedLog(bytes,4,continuation)},
  codex:{
    admission:'stream',
    validateSegment(bytes,continuation){
      inspectCodexReceiverCheckpoint(jsonLines(bytes),continuation);
    },
  },
  claude:{
    admission:'segment',
    validateSegment(bytes){
      let count=0;
      for(const row of jsonLines(bytes)){validateClaudeRow(row);count++;}
      if(!count)throw new Error('Empty Claude native segment');
    },
  },
  t3code:{admission:'stream',validateSegment:bytes=>validateT3Stream(bytes)},
  'pi-roam':{admission:'stream',validateSegment:validateRoam},
  antigravity:{admission:'stream',validateSegment:bytes=>validateAntigravitySteps(jsonLines(bytes))},
};

export function nativeAdmission(harness:Harness):NativeAdmission {
  if(!isHarness(harness))throw new Error('Unknown source harness');
  return formats[harness];
}

export function validateNativeStream(bytes:Iterable<Uint8Array>,harness:Harness,continuation=false) {
  nativeAdmission(harness).validateSegment(bytes,continuation);
}
