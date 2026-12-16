import {retainHostIO,hostCommandError} from '../host-io.ts';
import {ChatSelections} from '../../src/chat-pull.ts';
import {chatCommand,chatCommands} from '../chat-command.ts';
import type {RegisterDsh} from '../../src/desktop-restore.ts';
import {installDesktopImports} from './desktop.ts';
import {workflowHelp} from '../workflow.ts';
import {writeFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import { agentEvents, assembleContextFor, installModelSelection, type Agent } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands';
import { createSystemMessage, LlmError, type ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { KNOWN_SESSION_EVENT_TYPES, SessionLogOffset, type SessionEvent, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session';
import {renderPrompt} from '@deepseek-ai/dsh-system-prompt';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type {} from '@deepseek-ai/dsh-agent-preset-registry';
import type {} from '@deepseek-ai/dsh-tools';
import type {} from '@deepseek-ai/dsh-tool-todo/types';
// The build embeds this published MIT source entry and its relative dependencies.
// Projection follows DeepSeek Harness 39163dd, version 0.2.2-rc.3.
import { toPiContext } from '@deepseek-ai/dsh-llm-pi-ai/src/context.ts';
import type { load, RecordValue, Json } from '../../src/index.ts';
import type { CaptureRecords } from '../../src/image.ts';
import {recoveredRows} from './recovered-rows.ts';
import {boundedJson} from '../../src/session-io.ts';
import {dshUserDisposition,inspectDshEvent} from '../../src/dsh-admission.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {foldMigrationState} from '../../src/migration-state.ts';

export const name = 'agent-capsule';
export const inject = ['commands', 'sessions', 'sessionPersistence', 'agents', 'tools', 'systemPrompt', 'llm'];

const HELP = `Capsule — carry your working conversation to another workspace.
Core: /cap setup · /cap sessions · /cap images · /cap save <ref> [-o file] · /cap load <ref|file|url> · /cap export <ref> -o <file> · /cap share [filename] · /cap import <file.capsule> · /cap move --to <harness>
Transfer: /cap push <name> <target> · /cap pull <name> <source>
Inspect: /cap inspect|diff|distill|audit-share|fork · /cap plan · /cap status
/cap fork <new-ref> <new-directory>
${workflowHelp}
Aliases: /capsule, /cap, /go.
Legacy verbs still accepted: recent, pack, grab, eject, migrate, sync, commit, open.
Every command accepts --store <directory>. Relative paths use this session's workspace.
load/move accept --target-tools name,name and --no-tool-rewrite for dialect debugging.
save defaults to a reference named after this session; export writes a .capsule; load creates a new DSH session.
No model request is made by these commands.`;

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
  const snapshot = agent.session;
  // The SDK shares frozen event bodies and caches this readonly index until append.
  const events = snapshot.snapshotEvents();
  if (snapshot.header.version!==4) throw new Error('DSH capture requires native session format v4');
  const extensions:{nativeExtensions?:NativeExtension[]}={};
  for (const event of events) inspectDshEvent(event,KNOWN_SESSION_EVENT_TYPES,extensions);
  const sequence = snapshot.seq;
  const generation = snapshot.surface.contentGeneration;
  const verifySource = () => {
    signal.throwIfAborted();
    if (snapshot.seq!==sequence || snapshot.surface.contentGeneration!==generation) throw new Error('DSH session changed during capture');
  };
  assertEmptyInbox(events);
  const boundary = events.findLast(event => event.type === 'turn/start' || event.type === 'turn/end');
  if (boundary?.type === 'turn/start') throw new Error('Wait for the current turn to finish before saving');
  const request = snapshot.requestHeader();
  // A freshly registered import has a pending model but no local request yet.
  const selection = !request && boundary?.type === 'turn/end'
    ? events.findLast(event => event.type === 'model/selection') : undefined;
  const config = request?.config ?? (selection?.type === 'model/selection' ? selection.data : undefined);
  if (!config) throw new Error('Complete a conversation turn before saving its effective prompt');
  const options = {...config,tools:request?.tools};
  const notes: string[] = [];
  const replayNotes = new Set<string>();
  const supportsUpdates = snapshot.requestContext()?.systemPromptUpdate === 'in-history';
  const {messages:_messages,...header} = toPiContext({...options,messages:[]});
  for (const seq of snapshot.surface.nodes) {
    const message = snapshot.deriveEventMessage(events[seq]);
    if (!message) continue;
    if (message.role!=='system') break;
    const text = toPiContext({...options,system:undefined,messages:[message]}).systemPrompt;
    if (text) header.systemPrompt=[header.systemPrompt,text].filter(Boolean).join('\n\n');
    boundedJson(header,'Native DSH view header');
  }
  boundedJson(header,'Native DSH view header');
  const messages = function* (): Generator<Json> {
    verifySource();
    const pending = new Map<string,ReturnType<typeof snapshot.deriveEventMessage>>();
    let leading = true;
    const dummy = {role:'user' as const,content:[{type:'text' as const,text:''}],id:'agent-go-projection-prefix',source:{kind:'user' as const}};
    for (const seq of snapshot.surface.nodes) {
      const message = snapshot.deriveEventMessage(events[seq]);
      if (!message) continue;
      if (leading && message.role==='system') continue;
      leading=false;
      let prefix: any[]=[];
      if (message.role==='tool') {
        const call=pending.get(message.toolCallId);
        if (call) prefix=[call];
      } else if (message.role==='system') prefix=[dummy];
      const context=toPiContext({...options,messages:[...prefix,message]},undefined,
        reason=>replayNotes.add(reason),supportsUpdates);
      for (const item of context.messages.slice(prefix.length)){
        yield (item.role==='user' ? {...item,...dshUserDisposition(message)} : item) as unknown as Json;
      }
      if (message.role==='assistant') for (const block of message.content) {
        if (block.type==='tool-call') pending.set(block.id,message);
      }
      if (message.role==='tool') pending.delete(message.toolCallId);
    }
    notes.push(...replayNotes);
  };
  return {
    harness:'dsh',harnessVersion:'0.2.2-rc.3',...extensions,
    native:(function* () {
      yield {type:'session',...snapshot.header,delegationDepth:snapshot.header.delegationDepth??0} as unknown as Json;
      yield* events as unknown as Json[];
    })(),
    header:header as unknown as RecordValue,messages:messages(),
    model:JSON.parse(JSON.stringify(agent.model?.current()??config)) as RecordValue,notes,verifySource,
  };
}

type Recovery = ReturnType<typeof load>;

/** Bind a freshly imported history to a real target envelope without dispatch. */
async function prepareImportedCheckpoint(ctx:Context,agent:Agent,recovery:Recovery,signal:AbortSignal):Promise<void>{
  if(agent.session.requestHeader())return;
  const selection=agent.model.current();
  if(!selection)throw new Error('Select a target model before opening this imported conversation');
  // Since 0.3 the prompt service reads the agent's root registry directly.
  const toolSet=await ctx.tools.resolve?.({agent,modelSelection:selection,signal});
  try{
    const assembly=await ctx.systemPrompt.assemble({...assembleContextFor(agent,signal),modelSelection:selection,toolSet});
    const events=agent.session.snapshotEvents();
    const lastTurn=events.findLast(event=>event.type==='turn/start');
    const turn=(lastTurn?.type==='turn/start'?lastTurn.data.turn:0)+1;
    const proposed=await agentEvents(ctx,agent).waterfall('agent/request',{turn,step:1,signal},()=>Promise.resolve({...selection}));
    if(proposed.provider!==selection.provider||proposed.model!==selection.model||proposed.reasoningEffort!==selection.reasoningEffort){
      throw new Error('Target request preparation changed the selected model route');
    }
    let config=proposed;
    let defaults;
    try{
      const prepared=await ctx.llm.prepareCall(proposed,signal);
      config=prepared.config;defaults=prepared.adapterDefaults;
    }catch(error){if(!(error instanceof LlmError)||error.code!=='NO_ADAPTER')throw error;}
    signal.throwIfAborted();
    const rendered=renderPrompt(assembly);
    const systems=agent.session.surface.nodes.filter(seq=>agent.session.deriveEventMessage(events[seq])?.role==='system');
    const todos=foldMigrationState(()=>events as unknown as RecordValue[],'dsh').todos;
    agent.session.append('turn/start',{turn});
    agent.session.append('step/start',{turn,step:1});
    // DSH v4 omits empty defaults and tools. Its canonicalHeader helper
    // moved packages in 0.3, so avoid linking either version-specific export.
    agent.session.append('request/header',{reason:'initial',header:{
      config,
      ...(defaults?.reasoningEffort===true||defaults?.maxTokens===true?{adapterDefaults:defaults}:{}),
      ...(assembly.tools?.length?{tools:assembly.tools}:{}),
    }});
    if(!systems.length)agent.session.append('system/message',{turn,step:1,message:createSystemMessage(rendered)},{surfaceOp:'append'});
    else for(const [index,seq] of systems.entries()){
      agent.session.append('system/message',{turn,step:1,message:createSystemMessage(index===0?rendered:'')},
        {surfaceOp:{op:'replace',startSeq:seq,endSeq:seq},sourceEventSeqs:[seq]});
    }
    agent.session.append('step/end',{turn,step:1});
    if(todos!==null)agent.session.append('todo/write',{todos});
    agent.session.append('turn/end',{turn,reason:{kind:'completed'}});
    recovery.changes.push('Target DSH envelope initialized through public model preparation and prompt/tool assembly in a closed local checkpoint turn; no model dispatch occurred.');
    await writeFile(join(recovery.directory,'recovery.json'),JSON.stringify(recovery,null,2)+'\n',{mode:0o600});
  }finally{toolSet?.dispose();}
}

async function activate(ctx: Context, recovery: Recovery, signal: AbortSignal, receivingAgent?:Agent): Promise<string> {
  signal.throwIfAborted();
  const rows = recoveredRows(recovery.session);
  const { type, ...sourceHeader } = (await rows.next()).value as RecordValue;
  if (type !== 'session' || sourceHeader.version !== 4) throw new Error('Capsule needs a DSH v4 session image');
  // Agent creation takes the runtime's native event array. Parse one row at a time.
  const events:SessionEvent[]=[];
  for await(const event of rows)events.push(event);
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
  // The Agent factory validates/snapshots this seed before publishing. Repeating
  // Session.create here would allocate a second complete restored session.
  const presets = ctx.get('agentPresets');
  const selectedPreset = [...events].reverse().find(event => event.type === 'agent-preset/selected');
  const presetId = selectedPreset?.type === 'agent-preset/selected'
    ? selectedPreset.data.agentPreset : header.agentPreset;
  if (presetId && !presets) throw new Error(`Install the DSH preset ${presetId} before loading this image`);
  if (presets) await presets.resolve(presetId);
  const selection=recovery.handoff?receivingAgent?.model.current():undefined;
  const model = selection ?? recovery.model;
  const modelId = selection?.model ?? recovery.model.model ?? recovery.model.modelId;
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
      ...(typeof modelId === 'string' ? { model: modelId } : {}),
      ...(typeof model.reasoningEffort === 'string' ? { reasoningEffort: brandString<ReasoningEffortId>(model.reasoningEffort) } : {}),
    },
    signal,
    setup: async agentCtx => {
      installModelSelection(agentCtx);
      if (presets) await presets.mount(agentCtx, presetId);
    },
  });
  try {
    await handle.agent.runMaintenance(maintenanceSignal=>prepareImportedCheckpoint(ctx,handle.agent,recovery,maintenanceSignal));
    if (!await ctx.sessions.flush(handle.agent.session)) throw new Error('DSH persistence did not acknowledge the restored session');
  } catch (error) {
    await handle.dispose();
    throw error;
  }
  await writeFile(join(recovery.directory, 'agent-go-session.json'),
    `${JSON.stringify({ sessionId, workspace: recovery.workspace }, null, 2)}\n`, { mode: 0o600 });
  return `Open session ${sessionId} from DSH Sessions to continue.\nWorkspace ${recovery.workspace}\nRecovery ${recovery.session}${recovery.platform.notice ? '\n'+recovery.platform.notice : ''}`;
}

export async function execute(ctx: Context, invocation: CommandInvocation,selections=new ChatSelections(),registerDsh?:RegisterDsh): Promise<CommandResult> {
  const {agent,rawInput,signal}=invocation;
  try {
    signal.throwIfAborted();
    const text=await chatCommand(rawInput,{
      harness:'dsh',cwd:workspace(agent),id:String(agent.id),session:'dsh:'+agent.id,selections,help:HELP,registerDsh,
      activeTools:async()=>{
        if(!ctx.tools.resolve)return ctx.tools.getAll(agent).map(tool=>tool.name);
        const selection=agent.model.current();
        if(!selection)return ctx.tools.schemas(agent).filter(tool=>ctx.tools.executable(tool.name,agent)).map(tool=>tool.name);
        const resolved=await ctx.tools.resolve({agent,modelSelection:selection,signal});
        try{return ctx.tools.schemas(agent,resolved).map(tool=>tool.name);}
        finally{resolved.dispose();}
      },
      capture:run=>agent.runMaintenance(async()=>{
        const state=await capture(ctx,agent,signal);
        signal.throwIfAborted();
        return run(state);
      }),
      activate:async recovery=>({accepted:true,text:await activate(ctx,recovery,signal,agent)}),
    });
    return {kind:'success',text};
  }catch(error){
    return {kind:'error',text:hostCommandError(rawInput.trim().split(/\s+/)[0]||'command',error)};
  }
}

export function apply(ctx: Context): void {
  ctx.effect(retainHostIO);
  const registrar=installDesktopImports(ctx);
  const selections=new ChatSelections();
  for (const cmd of ['capsule', 'cap', 'go']) {
    ctx.commands.register({ name: cmd, description: 'Capsule: sessions | images | save | load | move | export | import | share',
      input: { hint: chatCommands.join(' | ') },
      handler: invocation => execute(ctx, invocation,selections,registrar()) });
  }
}
