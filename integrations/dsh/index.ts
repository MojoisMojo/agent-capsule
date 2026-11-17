import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Context } from '@deepseek-ai/cordis';
import { installModelSelection, type Agent } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands';
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { Session, SessionLogOffset, type SessionEvent, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type {} from '@deepseek-ai/dsh-agent-preset-registry';
// The build embeds this published MIT source entry and its relative dependencies.
// Projection follows DeepSeek Harness 39163dd, version 0.2.2-rc.3.
import { toPiContext } from '@deepseek-ai/dsh-llm-pi-ai/src/context.ts';
import { Store, fork, load, planWorkspace, saveCaptureRecords, sync, type Harness, type RecordValue, type Json } from '../../src/index.ts';
import type { CaptureRecords } from '../../src/image.ts';
import { rowsFromFile } from '../../src/session-io.ts';

export const name = 'agent-go';
export const inject = ['commands', 'sessions', 'sessionPersistence', 'agents'];

const HELP = `Agent Go — carry your working conversation to another workspace.
/go plan [--resources directory] [--estimate-cas]
/go save [ref] [--resources directory]
/go load <ref-or-image> <new-directory>
/go fork <new-ref> <new-directory>
/go sync <ref-or-image> <target-store>
/go migrate <ref-or-image> <target-store> <new-directory> [--target pi|dsh]
/go status
Every command accepts --store <directory>. Relative paths use this session's workspace.
Save defaults to a reference named after this session. Load and fork create a DSH session in Sessions.
No model request is made by these commands.`;

function words(input: string): string[] {
  const result: string[] = [];
  let word = '';
  let quote = '';
  let started = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '\\' && quote !== "'") {
      if (++index >= input.length) throw new Error('A trailing escape needs a character');
      word += input[index];
      started = true;
    } else if (quote) {
      if (character === quote) quote = '';
      else word += character;
    } else if (character === '"' || character === "'") {
      quote = character;
      started = true;
    } else if (/\s/.test(character)) {
      if (started) result.push(word);
      word = '';
      started = false;
    } else {
      word += character;
      started = true;
    }
  }
  if (quote) throw new Error('Close the quoted argument');
  if (started) result.push(word);
  return result;
}

function workspace(agent: Agent): string {
  const cwd = agent.session.header.cwd;
  if (!cwd || !isAbsolute(cwd)) throw new Error('This session needs an absolute workspace directory');
  return cwd;
}

function assertEmptyInbox(events: readonly SessionEvent[]): void {
  const pending = { 'next-turn': [] as unknown[], 'next-step': [] as unknown[] };
  for (const event of events) {
    if (event.type !== 'agent/inbox/spliced') continue;
    const { target, start, removedCount = 0, inserted } = event.data;
    pending[target].splice(start, removedCount, ...inserted);
  }
  if (pending['next-turn'].length || pending['next-step'].length) {
    throw new Error('Finish or cancel queued input before saving or loading this session');
  }
}

async function capture(ctx: Context, agent: Agent, signal: AbortSignal): Promise<CaptureRecords> {
  signal.throwIfAborted();
  if (agent.inbox.nextTurn.length || agent.inbox.nextStep.length) {
    throw new Error('Finish or cancel queued input before saving this session');
  }
  if (!await ctx.sessions.flush(agent.session)) throw new Error('Configure DSH session persistence before saving');
  const handle = await ctx.sessionPersistence.open(agent.id, 'read', { signal });
  try {
    const { events } = await handle.read(0, undefined, { signal });
    assertEmptyInbox(events);
    const boundary = events.findLast(event => event.type === 'turn/start' || event.type === 'turn/end');
    if (boundary?.type === 'turn/start') throw new Error('Wait for the current turn to finish before saving');
    const snapshot = Session.create(handle.id, events, handle.header, handle.inheritedEventCount, ctx.sessions.messageProjections);
    const request = snapshot.requestHeader();
    if (!request) throw new Error('Complete a conversation turn before saving its effective prompt');
    const notes: string[] = [];
    const context = toPiContext({
      ...request.config,
      messages: snapshot.deriveMessages(),
      tools: request.tools,
      toolHistory: snapshot.toolHistory(),
    }, undefined, reason => notes.push(reason), snapshot.requestContext()?.systemPromptUpdate === 'in-history');
    return {
      harness: 'dsh', harnessVersion: '0.2.2-rc.3',
      native: (function* () {
        yield {type:'session',...handle.header,delegationDepth:handle.header.delegationDepth??0} as unknown as Json;
        yield* events as unknown as Json[];
      })(),
      header: Object.fromEntries(Object.entries(context).filter(([key])=>key!=='messages')) as unknown as RecordValue,
      messages: context.messages as unknown as Json[],
      model: JSON.parse(JSON.stringify(agent.model.current() ?? request.config)) as RecordValue,
      notes,
    };
  } finally { await handle.close(); }
}

type Recovery = ReturnType<typeof load>;

async function activate(ctx: Context, recovery: Recovery, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const rows = rowsFromFile(recovery.session)[Symbol.iterator]();
  const { type, ...sourceHeader } = rows.next().value as RecordValue;
  if (type !== 'session' || sourceHeader.version !== 4) throw new Error('Agent Go needs a DSH v4 session image');
  // Agent creation takes the runtime's native event array. Parse one row at a time.
  const events = Array.from({[Symbol.iterator]:()=>rows}) as unknown as SessionEvent[];
  assertEmptyInbox(events);
  const boundary = events.findLast(event => event.type === 'turn/start' || event.type === 'turn/end');
  if (boundary?.type === 'turn/start') throw new Error('The image has an unfinished turn');
  // A new identity allows opening the same image repeatedly while its source is live.
  const sessionId = brandString<SessionId>(recovery.sessionId);
  const header = { ...sourceHeader, id: sessionId, cwd: recovery.workspace } as SessionHeader;
  const inherited = header.isSeeded
    ? events.findLast(event => event.type === 'session/end-seed' && event.data.inherited === true)?.seq
    : 0;
  if (inherited === undefined) throw new Error('Seeded image is missing its inherited history marker');
  const inheritedEventCount = SessionLogOffset(inherited);
  // Validate imported native vocabulary before publishing an Agent.
  Session.create(sessionId, events, header, inheritedEventCount, ctx.sessions.messageProjections);
  const presets = ctx.get('agentPresets');
  const selectedPreset = [...events].reverse().find(event => event.type === 'agent-preset/selected');
  const presetId = selectedPreset?.type === 'agent-preset/selected'
    ? selectedPreset.data.agentPreset : header.agentPreset;
  if (presetId && !presets) throw new Error(`Install the DSH preset ${presetId} before loading this image`);
  if (presets) await presets.resolve(presetId);
  const model = recovery.model;
  const handle = await ctx.agents.create({
    sessionId, seed: events, inheritedEventCount,
    meta: {
      cwd: recovery.workspace, isSeeded: header.isSeeded,
      ...(header.parentSession ? { parentSession: header.parentSession } : {}),
      ...(header.origin ? { origin: header.origin } : {}),
      ...(header.delegationDepth !== undefined ? { delegationDepth: header.delegationDepth } : {}),
      ...(presetId ? { agentPreset: presetId } : {}),
    },
    agentOptions: {
      ...(typeof model.provider === 'string' ? { provider: model.provider } : {}),
      ...(typeof model.model === 'string' ? { model: model.model } : {}),
      ...(typeof model.reasoningEffort === 'string' ? { reasoningEffort: brandString<ReasoningEffortId>(model.reasoningEffort) } : {}),
    },
    signal,
    setup: async agentCtx => {
      installModelSelection(agentCtx);
      if (presets) await presets.mount(agentCtx, presetId);
    },
  });
  try {
    if (!await ctx.sessions.flush(handle.agent.session)) throw new Error('DSH persistence did not acknowledge the restored session');
  } catch (error) {
    await handle.dispose();
    throw error;
  }
  writeFileSync(join(dirname(recovery.workspace), 'agent-go-session.json'),
    `${JSON.stringify({ sessionId, workspace: recovery.workspace }, null, 2)}\n`, { mode: 0o600 });
  return `Open session ${sessionId} from DSH Sessions to continue.\nWorkspace ${recovery.workspace}\nRecovery ${recovery.session}`;
}

export async function execute(ctx: Context, invocation: CommandInvocation): Promise<CommandResult> {
  try {
    const { positionals, values } = parseArgs({ args: words(invocation.rawInput), allowPositionals: true,
      options: { store: { type: 'string' }, resources: { type: 'string' }, target: { type: 'string' }, 'estimate-cas':{type:'boolean'} } });
    const [command = 'help', ...args] = positionals;
    const agent = invocation.agent;
    const cwd = workspace(agent);
    const path = (value: string) => value === '~' ? homedir()
      : resolve(cwd, value.startsWith('~/') ? join(homedir(), value.slice(2)) : value);
    const store = new Store(path(values.store ?? process.env.AGENT_GO_STORE ?? join(homedir(), '.agent-go', 'store')));
    const counts: Record<string, [number, number]> = { help: [0, 0], plan: [0, 0], status: [0, 0], save: [0, 1], load: [2, 2], fork: [2, 2], sync: [2, 2], migrate: [3, 3] };
    const count = counts[command];
    if (!count || args.length < count[0] || args.length > count[1]) throw new Error(HELP);
    if (values.resources && !['save', 'fork', 'plan'].includes(command)) throw new Error('--resources is available with save, fork and plan');
    if (values.target && command !== 'migrate') throw new Error('--target is available with migrate');
    if (values['estimate-cas'] && command !== 'plan') throw new Error('--estimate-cas is available with plan');
    if (command === 'help') return { kind: 'success', text: HELP };
    if (command === 'plan') {
      const plan = planWorkspace({workspace: cwd, store:store.root, estimateCAS:!!values['estimate-cas'], ...(values.resources ? {resources: path(values.resources)} : {})});
      return {kind: 'success', text: `Agent Go file preflight\n${JSON.stringify(plan.summary, null, 2)}\n${JSON.stringify(plan.estimatedAdditionalCAS, null, 2)}\n${plan.captureFileIO}`};
    }
    if (command === 'status') return { kind: 'success', text: `Agent Go ready\nSession ${agent.id}\nWorkspace ${cwd}\nStore ${store.root}\nAgent ${agent.status}` };
    invocation.signal.throwIfAborted();
    if (command === 'save' || command === 'fork') {
      if (command === 'fork' && store.readRef(args[0])) throw new Error('Choose a new reference name for this fork');
      if (command === 'fork' && existsSync(path(args[1]))) throw new Error('Choose a new destination directory for this fork');
      const saved = await agent.runMaintenance(async () => {
        const captured = await capture(ctx, agent, invocation.signal);
        invocation.signal.throwIfAborted();
        return saveCaptureRecords(store, captured, { session: `dsh:${agent.id}`, workspace: cwd,
          ...(values.resources ? { resources: path(values.resources) } : {}),
          ...(command === 'save' ? { ref: args[0] ?? String(agent.id) } : {}) });
      });
      if (command === 'save') return { kind: 'success', text: `Saved ${saved.image}\nReference ${args[0] ?? agent.id}\nStore ${store.root}\nRedacted ${saved.report.count} values` };
      const branch = fork(store, saved.image);
      store.publish(args[0], branch.image, null);
      const recovery = load(store, branch.image, path(args[1]), 'dsh');
      return { kind: 'success', text: await activate(ctx, recovery, invocation.signal) };
    }
    if (command === 'sync') {
      const result = sync(store, new Store(path(args[1])), args[0], args[0].length === 64 ? undefined : args[0]);
      return { kind: 'success', text: `Synced ${result.image}\nTransferred ${result.transferredObjects} objects (${result.transferredBytes} bytes)` };
    }
    let source = store;
    let image = args[0];
    let destination = args[1];
    let target: Harness = 'dsh';
    if (command === 'migrate') {
      if (values.target && values.target !== 'pi' && values.target !== 'dsh') throw new Error('--target must be pi or dsh');
      target = (values.target as Harness | undefined) ?? 'dsh';
      source = new Store(path(args[1]));
      image = sync(store, source, image).image;
      destination = args[2];
    }
    // Every activation owns a new branch and cannot collide with its live source.
    image = fork(source, image).image;
    const recovery = load(source, image, path(destination), target);
    const text = target === 'dsh' ? await activate(ctx, recovery, invocation.signal)
      : `Ready for Pi\nWorkspace ${recovery.workspace}\nSession ${recovery.session}\nUse Pi's /go load with image ${image} from store ${source.root}.`;
    return { kind: 'success', text };
  } catch (error) {
    return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
  }
}

export function apply(ctx: Context): void {
  ctx.commands.register({ name: 'go', description: 'Save, open, fork and carry an Agent Go conversation',
    input: { hint: 'plan | save | load | fork | sync | migrate | status | help' },
    handler: invocation => execute(ctx, invocation) });
}
