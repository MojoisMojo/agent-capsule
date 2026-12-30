import {nativeAdmission} from '../../json-admission.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {randomUUID} from 'node:crypto';
import {basename,join} from 'node:path';
import {captureCodexSpool,codexFromView,codexId,codexSessionPath,validateCodexRow} from '../../codex-rollout.ts';
import {inspectCallerTail,writeCallerPrefix} from '../../sessions/caller/checkpoint.ts';
import {codexSessions} from '../session-files.ts';
import {inspectNativeLog} from '../native-discovery.ts';
import {resolveCodexLineage,captureCodexLineageSpool,codexHasHistoryBase,codexLineageDescriptor} from '../../codex-lineage.ts';
import type {HarnessAdapter} from '../types.ts';
import type {RecordValue} from '../../types.ts';

export const codexAdapter:HarnessAdapter<'codex'>={
  id:'codex', dialect:harnessDialects.codex, visibleMessages:desktopMessages,
  captureFiles:'single-log',
  ...nativeAdmission('codex'),
  files:home=>codexSessions(join(home,'sessions')),
  discover:(...args)=>inspectNativeLog('codex',...args),
  parse({session,directory,leafId,original,checkpoint}){
    if(leafId)throw new Error('Codex rollouts have a linear history and do not accept --leaf');
    if(codexHasHistoryBase(session))return captureCodexLineageSpool(session,directory,original,checkpoint?.lineage);
    return captureCodexSpool(session,directory,original);
  },
  sourceId:(first,header)=>String(validateCodexRow(first,true,!!codexLineageDescriptor(header)).id),
  nativeHeader(header):RecordValue{
    return codexLineageDescriptor(header)?{agentGoCodexLineage:header.agentGoCodexLineage,agentGoCodexHome:header.agentGoCodexHome,agentGoToolDialect:header.agentGoToolDialect}:{};
  },
  caller:{
    nativeId:env=>env.CODEX_THREAD_ID?.trim(),
    fileId:path=>/-([0-9a-f-]{36})(?:_[0-9a-f-]{36})?\.jsonl$/i.exec(basename(path))?.[1],
    header(row){
      const head=row.payload;
      if(row.type!=='session_meta'||!head||Array.isArray(head)||typeof head!=='object'||typeof head.cwd!=='string')throw new Error('Caller session identity changed');
      return {id:head.id,cwd:head.cwd,roots:head.runtime_workspace_roots};
    },
    inspect:(...args)=>inspectCallerTail('codex',...args),
    checkpoint(session,directory,caller){
      if(!codexHasHistoryBase(session))return writeCallerPrefix('codex',session,directory,caller);
      const lineage=resolveCodexLineage(session);
      const path=writeCallerPrefix('codex',session,directory,caller,lineage);
      return {path,lineage,count:lineage.segments.length,sourceStamp:lineage.dependencies[0].stamp};
    },
  },
  receiver:{
    *replay({rows,sourceId,sessionId}){
      let first=true;
      for(const row of rows()){
        if(first){
          const metadata=row.payload as RecordValue;
          if(metadata.id!==sessionId)metadata.forked_from_id=String(metadata.id);
          metadata.id=sessionId;
          if(metadata.session_id===sourceId)metadata.session_id=sessionId;
          first=false;
        }
        yield row;
      }
    },
    newId:randomUUID,useId:codexId,
    project:({messages,cwd,sessionId,changes,options})=>codexFromView(messages,cwd,sessionId,changes,options.desktopImportTime,options.codexImportedContextOnly),
    sessionPath:({sessionId,timestamp})=>codexSessionPath(sessionId,timestamp),
    desktop:{kind:'file',path:({sessionId,timestamp})=>codexSessionPath(sessionId,timestamp).slice('state/codex/'.length)},
  },
};
