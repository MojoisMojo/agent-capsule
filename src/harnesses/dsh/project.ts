import type {ProjectionInput} from '../types.ts';
import {identity,blocks} from '../projection-utils.ts';
import type {Json,RecordValue} from '../../types.ts';
// DSH's llm-pi-ai v2 replay envelope, derived from upstream replay.ts (MIT, DeepSeek 2026).
// Its adapter validates the envelope and the provider applies its own model/prefix replay rules.
function piReplayState(message: RecordValue, source: RecordValue): RecordValue | undefined {
  if (typeof message.api !== 'string' || !message.api || typeof source.provider !== 'string' || typeof source.model !== 'string') return undefined;
  const response: RecordValue = {
    kind: 'pi-ai', version: 2, api: message.api, provider: source.provider, model: source.model,
    stopReason: message.stopReason ?? (blocks(message.content).some(block => block.type === 'toolCall') ? 'toolUse' : 'stop'),
  };
  for (const field of ['responseModel', 'responseId', 'providerThinkingLevel']) {
    if (typeof message[field] === 'string') response[field] = message[field];
  }
  const replayBlocks = blocks(message.content).map(block => {
    const replay: RecordValue = { type: block.type === 'thinking' ? 'reasoning' : block.type === 'toolCall' ? 'tool-call' : block.type };
    for (const field of ['textSignature', 'thinkingSignature', 'thoughtSignature', 'namespace']) {
      if (typeof block[field] === 'string') replay[field] = block[field];
    }
    if (typeof block.redacted === 'boolean') replay.redacted = block.redacted;
    return replay;
  });
  return { response, blocks: replayBlocks };
}


export function* projectDsh({messages,model,cwd,sessionId,changes,options,crossHarness}:ProjectionInput):Generator<RecordValue> {
  const stamp=options.desktopImportTime ?? '2000-01-01T00:00:00.000Z';
  yield { type: 'session', version: 4, id: sessionId, createdAt: options.desktopImportTime ? Date.parse(stamp) : 0, cwd, isSeeded: false, delegationDepth: 0 };
  let seq = 0;
  const event = (type: string, data: RecordValue, surface = false) => {
    return { type, seq: seq++, time: options.desktopImportTime ? Date.parse(stamp) : 0, data, ...(surface ? { surfaceOp: 'append' } : {}) };
  };
  let turn = 1;
  let sawAssistant = false;
  yield event('turn/start', { turn });
  let step = 1;
  let stepOpen = false;
  const pendingCalls = new Set<Json>();
  function* closeStep(): Generator<RecordValue> {
    yield event('step/end', { turn, step });
    step++;
    stepOpen = false;
  };
  let index = 0;
  let foreignUpdates = 0;
  for (const message of messages) {
    // A system/message is a DSH-owned full prompt snapshot. Mid-dialogue
    // developer instructions from another harness are not revisions of that
    // prompt. Keep them in the source archive and reserve one head slot for
    // DSH to reconcile when its own model, tools or environment change.
    if (crossHarness && index > 0 && message.role === 'system') {
      foreignUpdates++;
      continue;
    }
    if (message.role === 'user' && message.capsuleCompactionContext!==true && sawAssistant) {
      if (pendingCalls.size) throw new Error('User input interrupted an unresolved historical tool call');
      if (stepOpen) yield* closeStep();
      yield event('turn/end', {turn, reason:{kind:'completed'}});
      turn++;
      step=1;
      sawAssistant=false;
      yield event('turn/start', {turn});
    }
    if (!stepOpen) {
      yield event('step/start', { turn, step });
      stepOpen = true;
    }
    if (index === 0 && crossHarness && message.role !== 'system') {
      // DSH installs its current prompt by replacing the first system surface
      // node. Without an initial slot it appends after the imported dialogue.
      yield event('system/message', {turn, step, message: {
        id: identity([sessionId, 'target-system']), role: 'system', source: {kind: 'system-prompt'}, content: [],
      }}, true);
    }
    const id = identity([sessionId, index++]);
    let content = blocks(message.content);
    if (message.role === 'system') {
      const sections = message.sections as RecordValue | undefined;
      if (sections) content = [...content, ...Object.values(sections).filter((value): value is string => typeof value === 'string').map(text => ({ type: 'text', text }))];
      // Tool declarations are kept in the image; the target registry supplies executable tools.
      if (content.length || index===1) yield event('system/message', { turn, step, message: { id, role: 'system', source: { kind: 'system-prompt' }, content } }, true);
    } else if (message.role === 'user') {
      yield event('user/message', { id, role: 'user', source: { kind: message.capsuleCompactionContext===true?'capsule.compaction-summary':'user' }, content }, true);
    } else if (message.role === 'assistant') {
      sawAssistant=true;
      const source: RecordValue = {
        kind: 'model', provider: message.provider ?? model.provider ?? 'import',
        model: message.model ?? model.modelId ?? model.model ?? 'import',
      };
      const replayState = piReplayState(message, source);
      if (replayState) source.replayState = replayState;
      content = content.map((block): RecordValue => {
        if (block.type === 'text') return { type: 'text', text: block.text };
        if (block.type === 'thinking') return { type: 'reasoning', text: block.thinking };
        if (block.type === 'toolCall') return { type: 'tool-call', id: block.id, name: block.name, arguments: JSON.stringify(block.arguments) };
        throw new Error(`Unsupported assistant block ${block.type}`);
      });
      yield event('assistant/message', { turn, step, stream: [], message: { id, role: 'assistant', source, content } }, true);
      for (const block of content.filter(block => block.type === 'tool-call')) {
        pendingCalls.add(block.id);
        yield event('tool/call', { turn, step, callId: block.id, name: block.name, arguments: block.arguments });
      }
      if (pendingCalls.size === 0) yield* closeStep();
    } else if (message.role === 'toolResult') {
      if (!pendingCalls.delete(message.toolCallId)) throw new Error('Tool result has no matching historical call');
      yield event('tool/result', { turn, step, message: { id, role: 'tool', source: { kind: 'tool', callId: message.toolCallId }, toolCallId: message.toolCallId, isError: message.isError, content } }, true);
      if (pendingCalls.size === 0) yield* closeStep();
    } else throw new Error(`Unsupported message role ${message.role}`);
  }
  if (foreignUpdates) changes.push(`Retained ${foreignUpdates} source prompt updates in the source archive. DSH owns the receiving prompt history.`);
  if (pendingCalls.size) throw new Error('Historical tool calls remain unresolved');
  if (stepOpen) yield* closeStep();
  if (options.state?.todos !== null && options.state?.todos !== undefined) {
    yield event('todo/write',{todos:options.state.todos as unknown as Json});
    changes.push('Current checkpoint todo state restored as a native DSH todo/write event.');
  }
  yield event('turn/end', { turn, reason: { kind: 'completed' } });
  changes.push('Pi tool-call argument objects encoded as DSH JSON strings.',
    'Thinking text retained as reasoning blocks; available Pi native metadata projected into the DSH pi-ai v2 replay envelope for target-adapter validation.');
  return;
}
