import type {ProjectionInput} from '../types.ts';
import {identity,blocks} from '../projection-utils.ts';
import type {Json,RecordValue} from '../../types.ts';
import {sessionTitle} from '../../desktop-text.ts';
import {MIGRATION_STATE_TYPE} from '../../migration-state.ts';
const emptyUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };

export function* projectPi({messages,model,cwd,sessionId,changes,options,crossHarness}:ProjectionInput):Generator<RecordValue> {
  const stamp=options.desktopImportTime ?? '2000-01-01T00:00:00.000Z';
    yield { type: 'session', version: 3, id: sessionId, timestamp: stamp, cwd };
    let parentId: string | null = null;
    let index = 0, name='';
    for (const message of messages) {
      const content = blocks(message.content);
      const next: RecordValue = { ...message, content, timestamp: message.timestamp ?? 0 };
      if (message.role === 'assistant') {
        Object.assign(next, { usage: message.usage ?? emptyUsage, stopReason: message.stopReason ?? 'stop', api: message.api ?? 'openai-completions', provider: message.provider ?? model.provider ?? 'import', model: message.model ?? model.modelId ?? model.model ?? 'import' });
      }
      const id = identity([sessionId, index++]);
      const summary=message.role==='user' && message.capsuleCompactionContext===true;
      if(summary) yield {type:'custom_message',id,parentId,timestamp:stamp,customType:'capsule.compaction-summary',display:false,content};
      else yield { type: 'message', id, parentId, timestamp: stamp, message: next };
      parentId = id;
      if(crossHarness && !summary && !name && message.role==='user' && (name=sessionTitle(message.content))){
        const infoId=identity([sessionId,'name']);
        yield {type:'session_info',id:infoId,parentId,timestamp:stamp,name};
        parentId=infoId;
      }
    }
    if (options.state?.todos !== null && options.state?.todos !== undefined) {
      yield {type:'custom',id:identity([sessionId,MIGRATION_STATE_TYPE]),parentId,timestamp:stamp,
        customType:MIGRATION_STATE_TYPE,data:options.state as unknown as RecordValue};
      changes.push('Current checkpoint todo state retained in a Pi custom entry and environment handoff.');
    }
}
