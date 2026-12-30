import {t3Provider} from '../../harnesses/t3code/target.ts';
import {unsignedHandoff} from '../../harnesses/claude/import.ts';
import {groupCodexCalls} from '../../harnesses/codex/calls.ts';
import {getHarnessAdapter,getReceiver} from '../../harnesses/registry.ts';
import type { Harness, RecordValue } from '../../types.ts';
import {handoffNotice, rewriteToolMessages, targetBuiltinTools, type ConversionOptions, type ToolHandoff} from './dialect.ts';

function* messagesOf(context: RecordValue, messages: Iterable<RecordValue>, target: Harness): Generator<RecordValue> {
  if (target === 'dsh' && typeof context.effectiveSystem === 'string') {
    yield {role:'system', content:context.effectiveSystem};
    for (const message of messages) if (message.role !== 'system') yield message;
    return;
  }
  if (context.systemPrompt || context.tools) yield { role: 'system', content: context.systemPrompt ?? '', toolsAdded: context.tools ?? [], timestamp: 0 };
  yield* messages;
}

export function* convertSessionRows(context: RecordValue, sourceMessages: Iterable<RecordValue>, model: RecordValue, target: Harness, cwd: string, sessionId: string, changes: string[], options: ConversionOptions = {}): Generator<RecordValue> {
  if(target==='t3code')target=t3Provider(options.sourceHarness);
  const receiver=getReceiver(target);
  const crossHarness = options.sourceHarness !== undefined && options.sourceHarness !== target;
  const handoff: ToolHandoff | undefined = crossHarness ? options.handoff ?? {
    version:1,sourceHarness:options.sourceHarness!,targetHarness:target,workspace:cwd,
    rewriteBuiltins:options.rewriteBuiltins!==false,availableTargetTools:targetBuiltinTools(target,options.availableTargetTools),
    toolMap:[],unavailableMedia:[],...(options.state?{state:options.state}:{}),
  } : undefined;
  const rewriting = crossHarness && options.rewriteBuiltins !== false;
  const unsigned=crossHarness && (target==='claude'||options.sourceHarness==='claude') ? unsignedHandoff(sourceMessages,changes,target!=='claude') : sourceMessages;
  const visible=crossHarness?getHarnessAdapter(options.sourceHarness!).visibleMessages(unsigned):unsigned;
  if(target==='pi-roam'){
    yield* receiver.project({messages:visible,model,cwd,sessionId,changes,options,crossHarness});
    return;
  }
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
  yield* receiver.project({messages,model,cwd,sessionId,changes,options,crossHarness});
}
