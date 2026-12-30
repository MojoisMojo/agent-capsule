import {logPluginCommand} from '../../src/run-log.ts';
import {retainHostIO,hostCommandError} from '../host-io.ts';
import {ChatSelections} from '../../src/chat-pull.ts';
import {chatCommand,chatCommandDescription,chatHelp,chatPrimaryCommands} from '../chat-command.ts';
import {capsuleSkill,dshPluginHint} from '../plugin-skill.ts';
import type {} from '@deepseek-ai/dsh-skill';
import type {RegisterDsh} from '../../src/desktop-restore.ts';
import {installDesktopImports} from './desktop.ts';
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
import {dshInheritedCount,dshUserDisposition,inspectDshEvent} from '../../src/harnesses/dsh/admission.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {foldMigrationState} from '../../src/migration-state.ts';

export const name = 'agent-capsule';
export const inject = ['commands', 'sessions', 'sessionPersistence', 'agents', 'tools', 'systemPrompt', 'llm'];

const HELP = chatHelp('dsh');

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
  const hasTurn = snapshot.surface.nodes.some(seq => {
    const message = snapshot.deriveEventMessage(events[seq]);
    return !!message && message.role !== 'system';
  });
  if (!config || !hasTurn) throw new Error('EMPTY_SESSION: No completed conversation turn in this chat yet.');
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
  const inheritedEventCount = SessionLogOffset(dshInheritedCount(header.isSeeded,events));
  const presets = ctx.get('agentPresets');
  const selectedPreset = [...events].reverse().find(event => event.type === 'agent-preset/selected');
  const presetId = selectedPreset?.type === 'agent-preset/selected'
    ? selectedPreset.data.agentPreset : header.agentPreset;
  if (presetId && !presets) throw new Error(`Install the DSH preset ${presetId} before loading this image`);
  if (presets) await presets.resolve(presetId);
  const selection=recovery.handoff?receivingAgent?.model.current():undefined;
  const model = selection ?? recovery.model;
  const modelId = selection?.model ?? recovery.model.model ?? recovery.model.modelId;
  // The agent factory validates the seed. Calling Session.create here would allocate it twice.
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

// Keep only the receipt for this live agent. A pending inbox message would
// start a separate task or obstruct subsequent saves.
const historyReceipts=new WeakMap<Agent,string>();
export async function execute(ctx: Context, invocation: CommandInvocation,selections=new ChatSelections(),registerDsh?:RegisterDsh): Promise<CommandResult> {
  const {agent,rawInput,signal}=invocation;
  try {
    const text=await logPluginCommand('dsh',rawInput,async()=>{
      signal.throwIfAborted();
      return chatCommand(rawInput,{
        harness:'dsh',cwd:workspace(agent),id:String(agent.id),session:'dsh:'+agent.id,selections,help:HELP,registerDsh,
        historyNotice:notice=>historyReceipts.set(agent,notice),
        activeTools:async()=>{
          // DSH 0.3 exposes the registry directly instead of resolving a tool set.
          if(!ctx.tools.resolve && 'getAll' in ctx.tools && typeof ctx.tools.getAll==='function')
            return ctx.tools.getAll(agent).map((tool:{name:string})=>tool.name);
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
    });
    return {kind:'success',text};
  }catch(error){
    return {kind:'error',text:hostCommandError(rawInput.trim().split(/\s+/)[0]||'command',error)};
  }
}

export function apply(ctx: Context): void {
  ctx.effect(retainHostIO);
  // The commands must also load in minimal hosts without the skills service.
  ctx.inject(['skills'],child=>{
    child.skills.register?.(capsuleSkill());
  });
  ctx.systemPrompt.context?.({
    name:'capsule:guide',order:899,interpolate:false,
    // DSH can provide the registry without enabling the model's skill tool.
    text:context=>ctx.get('skills')?.register && ctx.tools.get?.('skill',context.agent)?'':dshPluginHint,
  });
  ctx.systemPrompt.context?.({
    name:'capsule:history',order:900,interpolate:false,
    text:context=>context.agent?historyReceipts.get(context.agent)??'':'',
  });
  const registrar=installDesktopImports(ctx);
  const selections=new ChatSelections();
  for (const cmd of ['capsule', 'cap']) {
    ctx.commands.register({ name: cmd, description: chatCommandDescription,
      input: { hint: chatPrimaryCommands.join(' | ') },
      handler: invocation => execute(ctx, invocation,selections,registrar()) });
  }
}
