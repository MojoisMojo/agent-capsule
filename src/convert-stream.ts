import {desktopMessages,sessionTitle} from './desktop-text.ts';
import {claudeFromView,unsignedHandoff} from './claude-import.ts';
import {groupCodexCalls} from './codex-calls.ts';
import {codexFromView} from './codex-rollout.ts';
import { createHash } from 'node:crypto';
import { canonical } from './store.ts';
import type { Harness, Json, RecordValue } from './types.ts';
import {handoffNotice, rewriteToolMessages, targetBuiltinTools, type ConversionOptions, type ToolHandoff} from './dialect-stream.ts';
import {MIGRATION_STATE_TYPE} from './migration-state.ts';

const emptyUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const identity = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex').slice(0, 32);
const blocks = (value: Json): RecordValue[] => typeof value === 'string' ? [{ type: 'text', text: value }] : value as RecordValue[];

function* messagesOf(context: RecordValue, messages: Iterable<RecordValue>, target: Harness): Generator<RecordValue> {
  if (target === 'dsh' && typeof context.effectiveSystem === 'string') {
    yield {role:'system', content:context.effectiveSystem};
    for (const message of messages) if (message.role !== 'system') yield message;
    return;
  }
  if (context.systemPrompt || context.tools) yield { role: 'system', content: context.systemPrompt ?? '', toolsAdded: context.tools ?? [], timestamp: 0 };
  yield* messages;
}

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

export function* convertSessionRows(context: RecordValue, sourceMessages: Iterable<RecordValue>, model: RecordValue, target: Harness, cwd: string, sessionId: string, changes: string[], options: ConversionOptions = {}): Generator<RecordValue> {
  const crossHarness = options.sourceHarness !== undefined && options.sourceHarness !== target;
  const handoff: ToolHandoff | undefined = crossHarness ? options.handoff ?? {
    version:1,sourceHarness:options.sourceHarness!,targetHarness:target,workspace:cwd,
    rewriteBuiltins:options.rewriteBuiltins!==false,availableTargetTools:targetBuiltinTools(target,options.availableTargetTools),
    toolMap:[],unavailableMedia:[],...(options.state?{state:options.state}:{}),
  } : undefined;
  const rewriting = crossHarness && options.rewriteBuiltins !== false;
  const unsigned=crossHarness && (target==='claude'||options.sourceHarness==='claude') ? unsignedHandoff(sourceMessages,changes,target!=='claude') : sourceMessages;
  const visible=crossHarness?desktopMessages(unsigned):unsigned;
  const projected = options.sourceHarness==='codex'?groupCodexCalls(visible):visible;
  const input = rewriting ? rewriteToolMessages(projected,options.sourceHarness!,target,cwd,changes,{...options,handoff}) : projected;
  // A source-only call in a parallel group can become a readable assistant note.
  // Keep it inside the group until every retained target call has its result.
  const sequenced=rewriting&&options.sourceHarness==='codex'?groupCodexCalls(input):input;
  const header = rewriting ? {...context,tools:undefined} as unknown as RecordValue : context;
  const messages = (function* (): Generator<RecordValue> {
    yield* messagesOf(header,sequenced,target);
    if (handoff) {
      // Keep deployment and dialect diagnostics in recovery.json. The target
      // host advertises its current tools when it builds the next request.
      handoffNotice(handoff);
      changes.push(`Environment handoff recorded ${handoff.sourceHarness}->${handoff.targetHarness} in ${cwd}.`);
      if (!handoff.rewriteBuiltins) changes.push('Built-in tool dialect rewriting explicitly disabled for debugging.');
    }
  })();
  changes.push('Effective history imported from source projection.', 'Target harness will assemble its current prompt and executable tool loadout.');
  if (target === 'dsh' && typeof context.effectiveSystem === 'string') changes.push('Source prompt section updates folded into their current effective system text.');
  const stamp = options.desktopImportTime ?? '2000-01-01T00:00:00.000Z';
  if (target==='claude') {yield* claudeFromView(messages,cwd,sessionId,changes);return;}
  if (target === 'codex') { yield* codexFromView(messages,cwd,sessionId,changes,options.desktopImportTime); return; }
  if (target === 'pi') {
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
    return;
  }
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
