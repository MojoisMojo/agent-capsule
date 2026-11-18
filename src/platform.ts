import type {Harness, HostPlatform, RecordValue} from './types.ts';

export function platformTransition(source?: HostPlatform) {
  const target: HostPlatform = {os:process.platform, arch:process.arch};
  const changed = !!source && (target.os !== source.os || target.arch !== source.arch);
  const notice = changed
    ? `[Agent Go host change] This workspace moved from ${source.os}/${source.arch} to ${target.os}/${target.arch}. Commands run with the receiving host's executables, environment and permissions.`
    : undefined;
  return {source:source??null, target, changed, ...(notice?{notice}:{})};
}

/** Append host context after the selected native branch without altering signed history. */
export function* appendPlatformNotice(rows: Iterable<RecordValue>, notice: string, harness: Harness, image: string, model: RecordValue): Generator<RecordValue> {
  let leaf: string|null = null;
  let seq = 0, turn = 0;
  let todos: RecordValue['todos'] | undefined;
  for (const row of rows) {
    yield row;
    if (harness === 'pi' && row.type !== 'session' && typeof row.id === 'string') leaf = row.id;
    if (harness === 'dsh') {
      if (typeof row.seq === 'number') seq = row.seq + 1;
      const data = row.data as RecordValue|undefined;
      if (row.type === 'turn/start') { turn = Number(data?.turn); todos = undefined; }
      if (row.type === 'todo/write') todos = data?.todos;
    }
  }
  const id = 'agent-go-host-' + image.slice(0,32);
  const content = [{type:'text',text:notice}];
  const provider = model.provider ?? 'agent-go', modelId = model.modelId ?? model.model ?? 'migration';
  if (harness === 'pi') {
    const cost = {input:0,output:0,cacheRead:0,cacheWrite:0,total:0};
    yield {type:'message', id, parentId:leaf, timestamp:'2000-01-01T00:00:00.000Z',
      message:{role:'assistant',content, api:'openai-completions',provider,model:modelId,stopReason:'stop',timestamp:0,
        usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost}}};
  } else if(harness==='codex') {
    yield {timestamp:'2000-01-01T00:00:00.000Z',type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:notice}]}};
  } else {
    turn++;
    const step = 1;
    const event = (type: string, data: RecordValue): RecordValue => ({type,data,seq:seq++,time:0});
    yield event('turn/start',{turn});
    yield event('step/start',{turn,step});
    yield {...event('assistant/message',{turn,step,stream:[],message:{id,role:'assistant',content,source:{kind:'model',provider,model:modelId}}}),surfaceOp:'append'};
    yield event('step/end',{turn,step});
    if (todos !== undefined) yield event('todo/write',{todos});
    yield event('turn/end',{turn,reason:{kind:'completed'}});
  }
}
