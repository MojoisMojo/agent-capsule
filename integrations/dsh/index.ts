import {requireReceiver,restorableHarnesses} from '../../src/harnesses/catalog.ts';
import {retainHostIO,hostIO,hostRequest,saveInHostWorker,skippedLinks,hostCommandError} from '../host-io.ts';
import {ChatSelections,grabText} from '../../src/chat-pull.ts';
import type {RegisterDsh} from '../../src/desktop-restore.ts';
import {installDesktopImports} from './desktop.ts';
import {restoreDestination,resumeCommand,storeDirectory} from '../../src/cli-paths.ts';
import {workflowFlags,workflowHelp,workflowSettings} from '../workflow.ts';
import { existsSync } from 'node:fs';
import {writeFile} from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { Context } from '@deepseek-ai/cordis';
import { agentEvents, assembleContextFor, installModelSelection, type Agent } from '@deepseek-ai/dsh-agent';
import { brandString } from '@deepseek-ai/dsh-brand';
import type { CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands';
import { createSystemMessage, LlmError, type ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { KNOWN_SESSION_EVENT_TYPES, canonicalHeader, SessionLogOffset, type SessionEvent, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session';
import {renderPrompt} from '@deepseek-ai/dsh-system-prompt';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type {} from '@deepseek-ai/dsh-agent-preset-registry';
import type {} from '@deepseek-ai/dsh-tools';
// The build embeds this published MIT source entry and its relative dependencies.
// Projection follows DeepSeek Harness 39163dd, version 0.2.2-rc.3.
import { toPiContext } from '@deepseek-ai/dsh-llm-pi-ai/src/context.ts';
import { Store, type load, type Harness, type RecordValue, type Json } from '../../src/index.ts';
import type { CaptureRecords } from '../../src/image.ts';
import {recoveredRows} from './recovered-rows.ts';
import {boundedJson} from '../../src/session-io.ts';
import {dshUserDisposition,inspectDshEvent} from '../../src/dsh-admission.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {foldMigrationState} from '../../src/migration-state.ts';

export const name = 'agent-capsule';
export const inject = ['commands', 'sessions', 'sessionPersistence', 'agents', 'tools', 'systemPrompt', 'llm'];

const HELP = `Capsule — carry your working conversation to another workspace.
Core: /cap setup · /cap sessions · /cap images · /cap save <ref> [-o file] · /cap load <ref|file|url> · /cap export <ref> [file] · /cap import <file.capsule> · /cap move --to <harness>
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
  if (!request) throw new Error('Complete a conversation turn before saving its effective prompt');
  const options = {...request.config,tools:request.tools};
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
    model:JSON.parse(JSON.stringify(agent.model.current()??request.config)) as RecordValue,notes,verifySource,
  };
}

type Recovery = ReturnType<typeof load>;

/** Bind a freshly imported history to a real target envelope without dispatch. */
async function prepareImportedCheckpoint(ctx:Context,agent:Agent,recovery:Recovery,signal:AbortSignal):Promise<void>{
  if(agent.session.requestHeader())return;
  const selection=agent.model.current();
  if(!selection)throw new Error('Select a target model before opening this imported conversation');
  const toolSet=await ctx.tools.resolve({agent,modelSelection:selection,signal});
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
    agent.session.append('request/header',{reason:'initial',header:canonicalHeader({config,...(defaults?{adapterDefaults:defaults}:{}),tools:assembly.tools})});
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
  }finally{toolSet.dispose();}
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
  const model = selection?{...recovery.model,provider:selection.provider,model:selection.model,reasoningEffort:selection.reasoningEffort}:recovery.model;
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
      ...(typeof (model.model??model.modelId) === 'string' ? { model: (model.model??model.modelId) as string } : {}),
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
  let operation='command';
  try {
    const { positionals, values } = parseArgs({ args: words(invocation.rawInput), allowPositionals: true,
      options: { ...workflowFlags, store: { type: 'string' }, resources: { type: 'string' }, target: { type: 'string' }, to: { type: 'string' }, 'estimate-cas':{type:'boolean'},
        'target-tools':{type:'string'},'no-tool-rewrite':{type:'boolean'} } });
    if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names');
    const selectedTargetOption = values.to ?? values.target;
    if(selectedTargetOption!==undefined)requireReceiver(selectedTargetOption);
    const [rawCommand = 'sessions', ...args] = positionals;
    operation=rawCommand;
    const aliases:Record<string,string>={pack:'save',open:'load',eject:'migrate',sessions:'recent',commit:'save',
      images:'status',mv:'migrate',move:'migrate'};
    const command = aliases[rawCommand] ?? rawCommand;
    const agent = invocation.agent;
    const cwd = workspace(agent);
    const path = (value: string) => value === '~' ? homedir()
      : resolve(cwd, value.startsWith('~/') ? join(homedir(), value.slice(2)) : value);
    const store = new Store(storeDirectory(values.store ? path(values.store) : undefined,cwd));
    const id=String(agent.id);
    if(command==='recent' && !args.length)return {kind:'success',text:await selections.recent('dsh',id,hostIO.recent)};
    if(command==='setup' && !args.length){
      return {kind:'success',text:await hostRequest('setup',[])};
    }
    if(['grab','pull-workspace','import'].includes(command) && args.length===1){
      const received=await hostIO.grab(store.root,args[0],'dsh',cwd,{selected:selections.select(id,args[0]),currentId:id,registerDsh});
      return {kind:'success',text:grabText(received)};
    }
    if(command==='import' && args.length>=1 && args.length<=2){
      const imported=await hostRequest('import',[store.root,path(args[0]),args[1]]);
      return {kind:'success',text:`Imported ${args[0]}\nImage ${imported.image.slice(0,12)}${args[1]?'\nRef '+args[1]:''}`};
    }
    if(command==='push'||command==='pull'){
      if(args.length!==2)throw new Error(HELP);
      const transferred=await hostRequest(command as 'push'|'pull',[store.root,args[0],args[1]]);
      return {kind:'success',text:`${command==='push'?'Pushed':'Pulled'} ${args[0]}\nImage ${transferred.image}\n${args[1]}`};
    }
    if(command==='export' && args.length<=2){
      let existing:string|undefined;
      try{existing=args[0]?store.readRef(args[0])??undefined:undefined;}catch{}
      if(existing)return {kind:'success',text:await hostRequest('export',[store.root,existing,cwd,args[1]])};
      if(args.length>1)throw new Error('Usage: /cap export <name> [filename]');
      const saved=await agent.runMaintenance(async()=>saveInHostWorker(store,await capture(ctx,agent,invocation.signal),
        {session:'dsh:'+id,workspace:cwd,workspaceMode:'skeleton',includeEphemeral:!!values['include-ephemeral'],strictSymlinks:!!values['strict-symlinks']}));
      return {kind:'success',text:await hostRequest('export',[store.root,saved.image,cwd,args[0]])+skippedLinks(saved.report.skippedExternalSymlinks)};
    }
    if(command==='load' && args.length===1 &&
      (/^(?:[1-9]\d*|https?:\/\/)/.test(args[0]) || /\.(?:capsule|agb)$/i.test(args[0]) || existsSync(path(args[0])))){
      const received=await hostIO.grab(store.root,args[0],'dsh',cwd,{selected:selections.select(id,args[0]),currentId:id,registerDsh});
      return {kind:'success',text:grabText(received)};
    }
    const counts: Record<string, [number, number]> = { help: [0, 0], plan: [0, 0], status: [0, 0], save: [0, 1], load: [values.attach?1:2, values.attach?1:2], distill:[2,2], inspect:[1,1], diff:[2,2], 'audit-share':[1,1], store:[1,1], fork: [2, 2], sync: [2, 2], migrate: selectedTargetOption && args.length <= 1 ? [0,1] : [3,3] };
    const count = counts[command];
    if (!count || args.length < count[0] || args.length > count[1]) throw new Error(HELP);
    if (values.resources && !['save', 'fork', 'plan'].includes(command)) throw new Error('--resources is available with save, fork and plan');
    if (selectedTargetOption && command !== 'migrate') throw new Error('--to/--target is available with move and migrate');
    if (values['estimate-cas'] && command !== 'plan') throw new Error('--estimate-cas is available with plan');
    if ((values['target-tools'] || values['no-tool-rewrite']) && !['load','migrate'].includes(command)) {
      throw new Error('--target-tools and --no-tool-rewrite apply to load and move');
    }
    const loadOptions = async (selected: Harness) => {
      const requested = values['target-tools']?.split(',').map(name=>name.trim());
      let available: string[] | undefined;
      if (selected==='dsh') {
        const selection = agent.model.current();
        if (selection) {
          const resolved = await ctx.tools.resolve({agent,modelSelection:selection,signal:invocation.signal});
          try {available=ctx.tools.schemas(agent,resolved).map(tool=>tool.name);}
          finally {resolved.dispose();}
        } else available=ctx.tools.schemas(agent).filter(tool=>ctx.tools.executable(tool.name,agent)).map(tool=>tool.name);
        if (requested?.some(name=>!available!.includes(name))) throw new Error('Target tool names must be active in this DSH host');
      }
      return {rewriteBuiltins:!values['no-tool-rewrite'],availableTargetTools:requested??available};
    };
    const settings=workflowSettings(command,values,path);
    const workflow=['inspect','diff','audit-share','distill','store'].includes(command)
      ? await hostRequest('workflow',[store.root,command,args,values,settings.save,cwd]) : undefined;
    if(workflow!==undefined)return {kind:'success',text:workflow};
    if (command === 'help') return { kind: 'success', text: HELP };
    if (command === 'plan') {
      const plan = await hostRequest('plan',[{includeEphemeral:settings.save.includeEphemeral,strictSymlinks:settings.save.strictSymlinks,workspace: cwd, store:store.root,statCache:settings.save.statCache, estimateCAS:!!values['estimate-cas'], ...(values.resources ? {resources: path(values.resources)} : {})}]);
      return {kind: 'success', text: `Capsule file preflight\n${JSON.stringify(plan.summary, null, 2)}\n${JSON.stringify(plan.estimatedAdditionalCAS, null, 2)}\n${plan.captureFileIO}`};
    }
    if (command === 'status') return { kind: 'success', text: `Capsule ready\nSession ${agent.id}\nWorkspace ${cwd}\nImages ${store.root}\nAgent ${agent.status}` };
    invocation.signal.throwIfAborted();
    const captureAndMigrate = command === 'migrate' && selectedTargetOption && !args.length;
    const ejectHere = async (image:string, target:Harness):Promise<CommandResult> => {
      const direct=target==='dsh'?registerDsh:undefined;
      const recovery=await hostRequest('eject',[store.root,image,target,cwd,await loadOptions(target),!!direct],{registerDsh:direct});
      return {kind:'success',text:resumeCommand(recovery,recovery.image,store.root)};
    };
    if(rawCommand==='eject' && selectedTargetOption && args.length===1)return await ejectHere(args[0],selectedTargetOption as Harness);
    if (command === 'save' || command === 'fork' || captureAndMigrate) {
      if (command === 'fork' && store.readRef(args[0])) throw new Error('Choose a new reference name for this fork');
      if (command === 'fork' && existsSync(path(args[1]))) throw new Error('Choose a new destination directory for this fork');
      const saved = await agent.runMaintenance(async () => {
        const captured = await capture(ctx, agent, invocation.signal);
        invocation.signal.throwIfAborted();
        return saveInHostWorker(store, captured, { session: `dsh:${agent.id}`, workspace: cwd,...settings.save,
          ...(rawCommand==='eject'?{workspaceMode:'none' as const,localHandoff:true,statCache:false}:{}),
          ...(values.resources ? { resources: path(values.resources) } : {}),
          ...(command === 'save' ? { ref: args[0] ?? String(agent.id) } : {}) });
      });
      if (captureAndMigrate) {
        const selected = selectedTargetOption as Harness;
        if(rawCommand==='eject')return await ejectHere(saved.image,selected);
        const recovery = await hostRequest('load',[store.root,saved.image,restoreDestination(saved.image),selected,await loadOptions(selected)]);
        const text = selected === 'dsh' ? await activate(ctx,recovery,invocation.signal,agent) : resumeCommand(recovery,recovery.image,store.root);
        return {kind:'success',text};
      }
      if (command === 'save') return { kind: 'success', text: `Saved image ${saved.image}\nReference ${args[0] ?? agent.id}\nImages ${store.root}\nRedacted ${saved.report.count} values${skippedLinks(saved.report.skippedExternalSymlinks)}` };
      const branch = await hostRequest('fork',[store.root,saved.image,args[0]]);
      const recovery = await hostRequest('load',[store.root,branch.image,path(args[1]),'dsh',await loadOptions('dsh')]);
      return { kind: 'success', text: await activate(ctx, recovery, invocation.signal,agent) };
    }
    if ((command === 'sync' || command === 'migrate') && args[1]?.includes('://')) {
      const selected = selectedTargetOption ?? 'dsh';
      requireReceiver(selected);
      const text = await hostRequest('ssh',[store.root,args[0],args[1],args[2],selected,
        {rewriteBuiltins:!values['no-tool-rewrite'],availableTargetTools:values['target-tools']?.split(',')}]);
      return {kind:'success', text};
    }
    if (command === 'sync') {
      const result = await hostRequest('sync',[store.root,path(args[1]),args[0],args[0].length===64?undefined:args[0]]);
      return { kind: 'success', text: `Synced ${result.image}\nTransferred ${result.transferredObjects} objects (${result.transferredBytes} bytes)` };
    }
    let source = store;
    let image = args[0];
    let destination = args[1];
    let target: Harness = 'dsh';
    if (command === 'migrate') {
      target = (selectedTargetOption as Harness | undefined) ?? 'dsh';
      if (args.length === 1) destination = restoreDestination(image);
      else {
        source = new Store(path(args[1]));
        image = (await hostRequest('sync',[store.root,source.root,image])).image;
        destination = args[2];
      }
    }
    // Every activation owns a new branch and cannot collide with its live source.
    if(!settings.attach)image = (await hostRequest('fork',[source.root,image])).image;
    let text='';
    await hostRequest('load',[source.root,image,settings.destination??path(destination),target,{
      ...await loadOptions(target),attach:settings.attach,onConflict:settings.onConflict},true],{
      activate:async recovery=>{
        text = target==='dsh' ? await activate(ctx,recovery,invocation.signal,agent) : resumeCommand(recovery,recovery.image,source.root);
        return true;
      },
    });
    return {kind:'success',text};

  } catch (error) {
    return { kind: 'error', text:hostCommandError(operation,error) };
  }
}

export function apply(ctx: Context): void {
  ctx.effect(retainHostIO);
  const registrar=installDesktopImports(ctx);
  const selections=new ChatSelections();
  for (const cmd of ['capsule', 'cap', 'go']) {
    ctx.commands.register({ name: cmd, description: 'Capsule sessions: recent | grab | export | eject | setup',
      input: { hint: 'recent | grab | export | eject | setup | plan | pack | save | distill | open | load | fork | sync | migrate | inspect | diff | audit-share | store gc | status | help' },
      handler: invocation => execute(ctx, invocation,selections,registrar()) });
  }
}
