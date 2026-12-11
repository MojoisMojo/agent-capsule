import {requireReceiver,restorableHarnesses,type ReceiverHarness} from '../../src/harnesses/catalog.ts';
import {retainHostIO,hostIO,hostRequest,saveInHostWorker,skippedLinks,hostCommandError} from '../host-io.ts';
import {ChatSelections,grabText} from '../../src/chat-pull.ts';
import {restoreDestination,resumeCommand,storeDirectory} from '../../src/cli-paths.ts';
import {parseArgs} from 'node:util';
import {workflowFlags,workflowHelp,workflowSettings} from '../workflow.ts';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { convertToLlm, VERSION, type ExtensionAPI, type ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import { Store } from '../../src/index.ts';
import type { CaptureRecords } from '../../src/image.ts';
import type { Json, RecordValue } from '../../src/types.ts';
import {piUserDisposition,inspectPiEntry} from '../../src/pi-view.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {assertStamp,stamp} from '../../src/session-io.ts';

const help = [
  'Core: /cap setup · /cap sessions · /cap images · /cap save <name> [-o file] · /cap load <name|file|url> · /cap export <name> [file] · /cap import <file.capsule> · /cap move --to <harness>',
  'Transfer: /cap push <name> <http-url|ssh://host|path> · /cap pull <name> <http-url|ssh://host|path>',
  'Inspect: /cap inspect|diff|distill|audit-share|fork · /cap plan · /cap status',
  `/cap move --to ${restorableHarnesses.join('|')} · /cap fork <name> <new-directory>`,
  workflowHelp,
  'Aliases: /capsule, /cap, /go.',
  'Legacy verbs still accepted: recent, pack, grab, eject, migrate, sync, commit, open.',
  'Use --store <directory> with any command. Quote paths containing spaces.',
  'load/move accept --target-tools name,name and --no-tool-rewrite for dialect debugging.',
  'save defaults to the current session ID; export writes a .capsule; load creates a new session.',
].join('\n');

function directory(cwd: string, path: string): string {
  if (path === '~') return homedir();
  return resolve(cwd, path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);
}

/** Tokenize command arguments without interpreting shell syntax. */
function words(text: string): string[] {
  const result: string[] = [];
  let word = '';
  let quote = '';
  let started = false;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\' && text[index + 1] && (quote !== "'")) {
      word += text[++index];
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
  if (quote) throw new Error('Close the quoted argument.');
  if (started) result.push(word);
  return result;
}

function parse(text: string, cwd: string) {
  const {positionals:args,values}=parseArgs({args:words(text),allowPositionals:true,options:{
    ...workflowFlags, store:{type:'string'},resources:{type:'string'},target:{type:'string'},to:{type:'string'},'estimate-cas':{type:'boolean'},
    'no-tool-rewrite':{type:'boolean'},'target-tools':{type:'string'},
  }});
  if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names.');
  const selectedTarget = values.to ?? values.target;
  if(selectedTarget!==undefined)requireReceiver(selectedTarget);
  return {args,values,store:new Store(storeDirectory(values.store ? directory(cwd,values.store) : undefined,cwd)),
    resources:values.resources?directory(cwd,values.resources):undefined,target:selectedTarget,estimateCAS:!!values['estimate-cas'],
    rewriteBuiltins:!values['no-tool-rewrite'],availableTargetTools:values['target-tools']?.split(',').map(name=>name.trim())};
}

function requireArguments(args: string[], count: number): void {
  if (args.length !== count) throw new Error(help);
}

async function capture(pi: ExtensionAPI, ctx: ExtensionCommandContext): Promise<CaptureRecords> {
  await ctx.waitForIdle();
  if (ctx.hasPendingMessages()) throw new Error('Wait for queued messages to finish before saving.');
  const manager = ctx.sessionManager;
  const entries = manager.getEntries();
  const leaf = manager.getLeafId();
  const sessionFile = manager.getSessionFile();
  const sourceStamp = sessionFile && existsSync(sessionFile) ? stamp(sessionFile) : undefined;
  const header = manager.getHeader();
  if (!header) throw new Error('This session has no persistent header. Start a session before saving.');
  if (header.version!==3) throw new Error('Pi capture requires native session format v3');
  const extensions:{nativeExtensions?:NativeExtension[]}={};
  for (const entry of entries) inspectPiEntry(entry,extensions);
  const projection = manager.buildSessionProjection();
  const messages = projection.messages.flatMap(original => convertToLlm([original]).map(wire =>
    wire.role==='user' ? {...wire,...piUserDisposition(original)} : wire));
  const last = messages.at(-1);
  if (last && (last.role !== 'assistant' || last.content.some(block => block.type === 'toolCall'))) {
    throw new Error('Save after Pi completes the current assistant turn.');
  }
  const active = new Set(pi.getActiveTools());
  const allTools = pi.getAllTools();
  const activeTools = allTools.filter(tool => active.has(tool.name));
  const tools = activeTools.map(tool => ({
    name: tool.name, description: tool.description, parameters: tool.parameters,
  }));
  return {
    harness: 'pi', harnessVersion: VERSION, ...extensions,
    native: (function* () { yield header as unknown as Json; yield* entries as unknown as Json[]; })(),
    header: { effectiveSystem: ctx.getSystemPrompt(), tools,
      agentGoToolDialect:{version:1,harness:'pi',provenance:'registry-source',
        builtins:allTools.filter(tool=>tool.sourceInfo.source==='builtin').map(tool=>tool.name)} } as unknown as RecordValue,
    messages: messages as unknown as Json[],
    model: { ...(ctx.model?{provider:ctx.model.provider,modelId:ctx.model.id}:projection.model??{}), thinkingLevel: projection.thinkingLevel },
    leafId: manager.getLeafId() ?? undefined,
    notes: ['Captured from the running Pi session and active branch.'],
    verifySource:()=>{
      if (manager.getLeafId()!==leaf) throw new Error('Pi session changed during capture');
      if (sessionFile && sourceStamp) assertStamp(sessionFile,sourceStamp);
    },
  };
}

export default function agentCapsule(pi: ExtensionAPI): void {
  const selections=new ChatSelections();
  let release:(()=>void)|undefined;
  pi.on('session_start',()=>{release??=retainHostIO();});
  pi.on('session_shutdown',()=>{release?.();release=undefined;});
  const handler = async (text: string, ctx: ExtensionCommandContext) => {
      release??=retainHostIO();
      let operation='command';
      try {
        const { args, values, store, resources, target, estimateCAS, rewriteBuiltins, availableTargetTools } = parse(text, ctx.cwd);
        const rawAction = args.shift() ?? 'sessions';
        operation=rawAction;
        // New primary verbs map onto the host-side operations. Legacy verbs stay
        // accepted so existing chat habits keep working during the transition.
        const aliases:Record<string,string>={pack:'save',open:'load',eject:'migrate',sessions:'recent',commit:'save',
          images:'status',mv:'migrate',move:'migrate'};
        const action = aliases[rawAction] ?? rawAction;
        const id=ctx.sessionManager.getSessionId();
        if(action==='recent'){
          requireArguments(args,0);
          const list=await selections.recent('pi',id,hostIO.recent);
          ctx.ui.notify(list,'info');return;
        }
        if(action==='setup'){
          requireArguments(args,0);
          ctx.ui.notify(await hostRequest('setup',[]),'info');return;
        }
        if(['grab','pull-workspace','import'].includes(action)){
          requireArguments(args,1);
          await ctx.waitForIdle();
          if(ctx.hasPendingMessages())throw new Error('Wait for queued messages before switching sessions.');
          const result=await hostIO.grab(store.root,args[0],'pi',ctx.cwd,{selected:selections.select(id,args[0]),currentId:id,availableTargetTools:pi.getActiveTools()});
          const continued=await ctx.switchSession(result.restored.session,{withSession:async fresh=>{fresh.ui.notify(grabText(result),'info');}});
          if(continued.cancelled)ctx.ui.notify('Switch cancelled. The imported session is available in /resume.','warning');
          return;
        }
        if(action==='import'){
          if(args.length<1||args.length>2)throw new Error('Usage: /cap import <file.capsule> [ref]');
          const imported=await hostRequest('import',[store.root,directory(ctx.cwd,args[0]),args[1]]);
          ctx.ui.notify(`Imported ${args[0]}\nImage ${imported.image.slice(0,12)}${args[1]?'\nRef '+args[1]:''}`,'info');return;
        }
        if(action==='push'||action==='pull'){
          requireArguments(args,2);
          const transferred=await hostRequest(action,[store.root,args[0],args[1]]);
          ctx.ui.notify(`${action==='push'?'Pushed':'Pulled'} ${args[0]}\nImage ${transferred.image}\n${args[1]}`,'info');return;
        }
        if(action==='export'){
          if(args.length<1||args.length>2)throw new Error('Usage: /cap export <name> [filename]');
          if(!store.readRef(args[0]))throw new Error('Image not found: '+args[0]+'. Use /cap save <name> first.');
          ctx.ui.notify('⏳ Exporting capsule…','info');
          const image=store.resolve(args[0]);
          ctx.ui.notify(await hostRequest('export',[store.root,image,ctx.cwd,args[1]])+'','info');return;
        }
        if (resources && !['save', 'fork', 'plan'].includes(action)) {
          throw new Error('--resources is supported by save, fork and plan.');
        }
        if (target && action !== 'migrate') throw new Error('--to/--target is supported by move and migrate.');
        if (estimateCAS && action !== 'plan') throw new Error('--estimate-cas is supported by plan.');
        if ((!rewriteBuiltins || availableTargetTools) && !['load','migrate'].includes(action)) {
          throw new Error('--no-tool-rewrite and --target-tools apply to load and migrate.');
        }
        const loadOptions = (selected: ReceiverHarness) => {
          const active = pi.getActiveTools();
          if (selected==='pi' && availableTargetTools?.some(name=>!active.includes(name))) {
            throw new Error('Target tool names must be active in this Pi host.');
          }
          return {rewriteBuiltins,availableTargetTools:availableTargetTools??(selected==='pi'?active:undefined)};
        };
        const settings=workflowSettings(action,values,value=>directory(ctx.cwd,value));
        const workflow=['inspect','diff','audit-share','distill','store'].includes(action)
          ? await hostRequest('workflow',[store.root,action,args,values,settings.save,ctx.cwd]) : undefined;
        if(workflow!==undefined){ctx.ui.notify(workflow,'info');return;}
        if (action === 'help') {
          requireArguments(args, 0);
          ctx.ui.notify(help, 'info');
          return;
        }
        if (action === 'plan') {
          requireArguments(args, 0);
          const plan = await hostRequest('plan',[{includeEphemeral:settings.save.includeEphemeral,strictSymlinks:settings.save.strictSymlinks,workspace: ctx.cwd, resources, estimateCAS,statCache:settings.save.statCache, store:store.root}]);
          ctx.ui.notify(`Capsule file preflight\n${JSON.stringify(plan.summary, null, 2)}\n${JSON.stringify(plan.estimatedAdditionalCAS, null, 2)}\n${plan.captureFileIO}`, 'info');
          return;
        }
        if (action === 'status') {
          requireArguments(args, 0);
          const names = await hostRequest('status',[store.root]);
          ctx.ui.notify(`Session ${ctx.sessionManager.getSessionId()}\nWorkspace ${ctx.cwd}\nCapsule images\n${names.length ? names.join('\n') : 'No saved images yet. Use /cap save <name>.'}`, 'info');
          return;
        }
        if (action === 'migrate' && target && args.length <= 1) {
          const image = args[0] ?? (await saveInHostWorker(store,await capture(pi,ctx),{
            session:ctx.sessionManager.getSessionFile() ?? '', workspace:ctx.cwd,statCache:settings.save.statCache,
            ...(rawAction==='eject'?{workspaceMode:'none' as const,localHandoff:true,statCache:false}:{}),
          })).image;
          const restored = rawAction==='eject'
            ? await hostRequest('eject',[store.root,image,target,ctx.cwd,loadOptions(target)])
            : await hostRequest('load',[store.root,image,restoreDestination(image),target,loadOptions(target)]);
          ctx.ui.notify(`Ready for ${target}\n${resumeCommand(restored,restored.image,store.root)}`, 'info');
          return;
        }
        if (action === 'save' || action === 'fork') {
          if (action === 'save' && args.length === 0) args.push(ctx.sessionManager.getSessionId());
          requireArguments(args, action === 'save' ? 1 : 2);
          if (action === 'fork' && store.readRef(args[0])) throw new Error('This saved name already exists. Choose a new fork name.');
          if (action === 'fork' && existsSync(directory(ctx.cwd, args[1]))) throw new Error('Choose a new destination directory.');
          const state = await capture(pi, ctx);
          const saved = await saveInHostWorker(store, state, {
            session: ctx.sessionManager.getSessionFile() ?? '', workspace: ctx.cwd, resources,...settings.save,
            ...(action === 'save' ? { ref: args[0], parent: store.readRef(args[0]) ?? undefined } : {}),
          });
          if (action === 'save') {
            ctx.ui.notify(`Saved image ${args[0]}\n${saved.image}\n${saved.report.count} sensitive values removed.${skippedLinks(saved.report.skippedExternalSymlinks)}`, 'info');
            return;
          }
          const image = await hostRequest('fork',[store.root,saved.image,args[0]]);
          const restored = await hostRequest('load',[store.root,image.image,directory(ctx.cwd,args[1]),'pi',loadOptions('pi')]);
          const result = await ctx.switchSession(restored.session, {
            withSession: async fresh => { fresh.ui.notify(`Opened ${args[0]} in ${restored.workspace}`, 'info'); },
          });
          if (result.cancelled) ctx.ui.notify(`Fork saved at ${restored.session}. Session switch was cancelled.`, 'warning');
          return;
        }
        if (action === 'load' && args.length === 1 &&
          (/^(?:[1-9]\d*|https?:\/\/)/.test(args[0]) || /\.(?:capsule|agb)$/i.test(args[0]) ||
            existsSync(directory(ctx.cwd, args[0])))) {
          await ctx.waitForIdle();
          if (ctx.hasPendingMessages()) throw new Error('Wait for queued messages before switching sessions.');
          const result = await hostIO.grab(store.root, args[0], 'pi', ctx.cwd,
            {selected: selections.select(id, args[0]), currentId: id, availableTargetTools: pi.getActiveTools()});
          const continued = await ctx.switchSession(result.restored.session,
            {withSession: async fresh => { fresh.ui.notify(grabText(result), 'info'); }});
          if (continued.cancelled) ctx.ui.notify('Switch cancelled. The imported session is available in /resume.', 'warning');
          return;
        }
        if (action === 'load') {
          requireArguments(args, settings.attach?1:2);
          await ctx.waitForIdle();
          if (ctx.hasPendingMessages()) throw new Error('Wait for queued messages to finish before loading.');
          await hostRequest('load',[store.root,args[0],settings.destination??directory(ctx.cwd,args[1]),'pi',{
            ...loadOptions('pi'),attach:settings.attach,onConflict:settings.onConflict},true],{
            activate:async restored=>{
              const result=await ctx.switchSession(restored.session,{
                withSession:async fresh=>{fresh.ui.notify(`Continued ${args[0]} in ${restored.workspace}${restored.platform.notice ? '\n'+restored.platform.notice : ''}`,'info');},
              });
              if(result.cancelled)ctx.ui.notify(settings.attach?'Session switch cancelled. Attach rolled back.':`Restored at ${restored.session}. Session switch was cancelled.`,'warning');
              return !result.cancelled;
            },
          });
          return;
        }
        if (action === 'sync' || action === 'migrate') {
          requireArguments(args, action === 'sync' ? 2 : 3);
          if (args[1].includes('://')) {
            const result = await hostRequest('ssh',[store.root,args[0],args[1],args[2],target??'pi',{rewriteBuiltins,availableTargetTools}]);
            ctx.ui.notify(result,'info');
            return;
          }
          const targetStore = new Store(directory(ctx.cwd, args[1]));
          const copied = await hostRequest('sync',[store.root,targetStore.root,args[0],/^[a-f0-9]{64}$/.test(args[0])?undefined:args[0]]);
          if (action === 'sync') {
            ctx.ui.notify(`Synced ${copied.image}\n${copied.transferredObjects} objects, ${copied.transferredBytes} bytes\nTarget store ${targetStore.root}`, 'info');
            return;
          }
          const restored = await hostRequest('load',[targetStore.root,copied.image,directory(ctx.cwd,args[2]),target??'pi',loadOptions(target??'pi')]);
          const next = resumeCommand(restored,restored.image,targetStore.root);
          ctx.ui.notify(`Transferred ${copied.image}\nTarget ${restored.harness}\nWorkspace ${restored.workspace}\nSession file ${restored.session}\n${next}`, 'info');
          return;
        }
        throw new Error(`Unknown Capsule command ${rawAction}\n${help}`);
      } catch (error) {
        ctx.ui.notify(hostCommandError(operation,error),'error');
      }
  };
  for (const name of ['capsule', 'cap', 'go']) {
    pi.registerCommand(name, {
      description: 'Capsule sessions: recent | grab | export | eject | setup',
      getArgumentCompletions: prefix => {
        const matches=['recent','grab','export','eject','setup','plan','pack','open','fork','sync','migrate','distill','inspect','diff','audit-share','store','status','help'].filter(name=>name.startsWith(prefix));
        return matches.length?matches.map(name=>({value:name,label:name})):null;
      },
      handler,
    });
  }
}
