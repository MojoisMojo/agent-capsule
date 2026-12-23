import {sameSessionDirectory} from '../../worktree-roots.ts';
import {antigravityCaller} from './caller.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {conversationIdPattern} from './index-db.ts';
import {isResultType,peripheralSystemStep,orderedAntigravitySteps,staleGenericStep} from './steps.ts';
import {jsonLines} from '../../session-io.ts';
import {antigravitySessionFiles,discoverAntigravity,captureAntigravity} from './source.ts';
import type {HarnessAdapter} from '../types.ts';
import type {RecordValue} from '../../types.ts';

export const antigravityAdapter:HarnessAdapter<'antigravity'>={
  id:'antigravity', dialect:harnessDialects.antigravity, visibleMessages:desktopMessages,
  captureFiles:'sidecars',admission:'stream',
  nativeHeader(header,workspace){
    const native=header.capsuleAntigravity;
    if(!native || typeof native!=='object' || Array.isArray(native) || typeof native.workspace!=='string' || !sameSessionDirectory(native.workspace,workspace))
      throw new Error('Antigravity transcript workspace must match the captured workspace');
    return {capsuleAntigravity:native};
  },
  files:antigravitySessionFiles,discover:discoverAntigravity,
  parse:({original,directory,leafId,checkpoint})=>captureAntigravity(original,directory,leafId,checkpoint),
  validateSegment(bytes){
    let previous:number|undefined;
    for(const row of orderedAntigravitySteps(jsonLines(bytes))){
      if(!row || !Number.isSafeInteger(row.step_index) || row.step_index<0 ||
        previous!==undefined && row.step_index!==previous+1 ||
        typeof row.created_at!=='string' || !Number.isFinite(Date.parse(row.created_at)) ||
        // The source capture verifies stale labels against the local DB. The
        // immutable native archive retains the original mirror bytes offline.
        (row.status!=='DONE' && row.status!=='ERROR' && !staleGenericStep(row)) || !(
          row.source==='USER_EXPLICIT' && row.type==='USER_INPUT' ||
          row.source==='MODEL' && (row.type==='PLANNER_RESPONSE'||isResultType(row.type)) ||
          row.source==='SYSTEM' && (row.type==='SYSTEM_MESSAGE'||row.type==='ERROR_MESSAGE'||peripheralSystemStep(row))
        ))throw new Error('Invalid Antigravity native transcript record');
      previous=row.step_index;
    }
    if(previous===undefined)throw new Error('Missing Antigravity native transcript record');
  },
  sourceId(first,header){
    const id=(header.capsuleAntigravity as RecordValue|undefined)?.id;
    if(typeof id!=='string'||!conversationIdPattern.test(id) || !Number.isSafeInteger(first.step_index))
      throw new Error('Invalid Antigravity transcript identity');
    return id;
  },
  caller:antigravityCaller,
  receiver:null,
};
