import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {validateVersionedLog} from '../native-json.ts';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {bucketSessions} from '../session-files.ts';
import {inspectNativeLog} from '../native-discovery.ts';
import {captureWorkerSpool} from '../worker-spool.ts';
import {encodeId,projectKey} from '../layout.ts';
import {projectDsh} from './project.ts';
import {assertDshJsonlCurrent} from './storage.ts';
import type {HarnessAdapter} from '../types.ts';

export const dshAdapter:HarnessAdapter<'dsh'>={
  id:'dsh', dialect:harnessDialects.dsh, visibleMessages:desktopMessages,
  captureFiles:'single-log',admission:'segment',
  files:(home,includeSkipped)=>bucketSessions(join(home,'sessions'),'dsh',includeSkipped),
  discover:(...args)=>inspectNativeLog('dsh',...args),
  assertSourceCurrent:assertDshJsonlCurrent,
  parse:({session,directory,leafId,runtime})=>captureWorkerSpool('dsh',session,directory,leafId,runtime),
  validateSegment:(bytes,continuation)=>validateVersionedLog(bytes,4,continuation),
  sourceId(first){if(!first.id)throw new Error('Image has no native session header');return String(first.id);},
  caller:null,
  receiver:{
    newId:()=>'session-'+randomUUID(),useId:id=>id,project:projectDsh,
    sessionPath:({cwd,sessionId})=>join('state',projectKey(cwd),encodeId(sessionId),'session.v4.jsonl'),
    desktop:{kind:'plugin'},
  },
};
