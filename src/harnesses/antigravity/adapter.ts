import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {jsonLines} from '../../session-io.ts';
import {antigravitySessionFiles,discoverAntigravity,captureAntigravity} from './source.ts';
import type {HarnessAdapter} from '../types.ts';
import type {RecordValue} from '../../types.ts';

export const antigravityAdapter:HarnessAdapter<'antigravity'>={
  id:'antigravity', dialect:harnessDialects.antigravity, visibleMessages:desktopMessages,
  files:antigravitySessionFiles,discover:discoverAntigravity,
  parse:({session,directory,leafId})=>captureAntigravity(session,directory,leafId),
  validateSegment(bytes){
    let previous:number|undefined;
    for(const row of jsonLines(bytes)){
      if(!row || !Number.isSafeInteger(row.step_index) || row.step_index<0 ||
        previous!==undefined && row.step_index!==previous+1 ||
        typeof row.created_at!=='string' || !Number.isFinite(Date.parse(row.created_at)) ||
        !['DONE','ERROR'].includes(row.status) || !(
          row.source==='USER_EXPLICIT' && row.type==='USER_INPUT' ||
          row.source==='MODEL' && ['PLANNER_RESPONSE','GENERIC'].includes(row.type) ||
          row.source==='SYSTEM' && ['SYSTEM_MESSAGE','ERROR_MESSAGE'].includes(row.type)
        ))throw new Error('Invalid Antigravity native transcript record');
      previous=row.step_index;
    }
    if(previous===undefined)throw new Error('Missing Antigravity native transcript record');
  },
  sourceId(first,header){
    const id=(header.capsuleAntigravity as RecordValue|undefined)?.id;
    if(typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || !Number.isSafeInteger(first.step_index))
      throw new Error('Invalid Antigravity transcript identity');
    return id;
  },
  caller:null,
  receiver:null,
};
