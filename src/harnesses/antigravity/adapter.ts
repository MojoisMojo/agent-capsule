import {nativeAdmission} from '../../json-admission.ts';
import {sameSessionDirectory} from '../../worktree-roots.ts';
import {antigravityCaller} from './caller.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {conversationIdPattern} from './index-db.ts';
import {antigravitySessionFiles} from './files.ts';
import {discoverAntigravity,captureAntigravity} from './source.ts';
import type {HarnessAdapter} from '../types.ts';
import type {RecordValue} from '../../types.ts';

export const antigravityAdapter:HarnessAdapter<'antigravity'>={
  id:'antigravity', dialect:harnessDialects.antigravity, visibleMessages:desktopMessages,
  captureFiles:'sidecars',
  ...nativeAdmission('antigravity'),
  nativeHeader(header,workspace){
    const native=header.capsuleAntigravity;
    if(!native || typeof native!=='object' || Array.isArray(native) || typeof native.workspace!=='string' || !sameSessionDirectory(native.workspace,workspace))
      throw new Error('Antigravity transcript workspace must match the captured workspace');
    return {capsuleAntigravity:native};
  },
  files:antigravitySessionFiles,discover:discoverAntigravity,
  parse:({original,directory,leafId,checkpoint})=>captureAntigravity(original,directory,leafId,checkpoint),
  sourceId(first,header){
    const id=(header.capsuleAntigravity as RecordValue|undefined)?.id;
    if(typeof id!=='string'||!conversationIdPattern.test(id) || !Number.isSafeInteger(first.step_index))
      throw new Error('Invalid Antigravity transcript identity');
    return id;
  },
  caller:antigravityCaller,
  receiver:null,
};
