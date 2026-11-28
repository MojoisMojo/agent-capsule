import {desktopRestore} from '../../src/desktop-restore.ts';
import {ChatSelections,exportChat,grab,grabText} from '../../src/chat-pull.ts';
import {setupCapsule,setupText} from '../../src/host-setup.ts';
import {restoreDestination,resumeCommand,storeDirectory} from '../../src/cli-paths.ts';
import {parseArgs} from 'node:util';
import {workflowFlags,workflowHelp,workflowSettings,runWorkflowCommand} from '../workflow.ts';
import {nativeSSHTransfer} from '../../src/ssh.ts';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { convertToLlm, VERSION, type ExtensionAPI, type ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import { Store, fork, load, planWorkspace, saveCaptureRecords, sync } from '../../src/index.ts';
import type { CaptureRecords } from '../../src/image.ts';
import type { Json, RecordValue } from '../../src/types.ts';
import {inspectPiEntry} from '../../src/pi-view.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {assertStamp,stamp} from '../../src/session-io.ts';

const help = [
  '/cap recent · /cap grab <number | project | .capsule | URL> · /cap export [filename] · /cap eject --to <harness> · /cap setup',
  '/cap plan [--resources directory] [--estimate-cas]',
  '/cap pack [name] [--resources directory]',
  '/cap open <image-or-name> <new-directory>',
  '/cap fork <name> <new-directory>',
  '/cap sync <image-or-name> <target-store-or-ssh-uri>',
  '/cap eject [image-or-name] --to pi|dsh|codex|claude',
  '/cap migrate <image-or-name> <target-store-or-ssh-uri> <new-directory> [--target pi|dsh|codex|claude]',
  workflowHelp,
  '/cap status',
  'Aliases: /capsule, /cap, /go (verbs: pack=save, open=load, eject=migrate).',
  'Use --store <directory> with any command. Quote paths containing spaces.',
  'Load/migrate accept --target-tools name,name and --no-tool-rewrite for dialect debugging.',
  'Pack/save defaults to the current session ID. Open/load and fork open the restored workspace.',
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
  if(selectedTarget!==undefined && selectedTarget!=='pi' && selectedTarget!=='dsh' && selectedTarget!=='codex' && selectedTarget!=='claude')throw new Error('--to/--target must be pi, dsh, codex or claude.');
  return {args,values,store:new Store(storeDirectory(values.store ? directory(cwd,values.store) : undefined,cwd)),
    resources:values.resources?directory(cwd,values.resources):undefined,target:selectedTarget as 'pi'|'dsh'|'codex'|'claude'|undefined,estimateCAS:!!values['estimate-cas'],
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
  const messages = convertToLlm(projection.messages);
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
  const handler = async (text: string, ctx: ExtensionCommandContext) => {
      try {
        const { args, values, store, resources, target, estimateCAS, rewriteBuiltins, availableTargetTools } = parse(text, ctx.cwd);
        const rawAction = args.shift() ?? 'recent';
        const action = rawAction === 'pack' ? 'save' : rawAction === 'open' ? 'load' : rawAction === 'eject' ? 'migrate' : rawAction;
        const id=ctx.sessionManager.getSessionId();
        if(action==='recent'){
          requireArguments(args,0);
          const list=await selections.recent('pi',id);
          ctx.ui.notify(list,'info');return;
        }
        if(action==='setup'){
          requireArguments(args,0);
          ctx.ui.notify(setupText(setupCapsule()),'info');return;
        }
        if(['grab','pull-workspace','import'].includes(action)){
          requireArguments(args,1);
          await ctx.waitForIdle();
          if(ctx.hasPendingMessages())throw new Error('Wait for queued messages before switching sessions.');
          const result=await grab(store,args[0],'pi',ctx.cwd,{selected:selections.select(id,args[0]),currentId:id,availableTargetTools:pi.getActiveTools()});
          const continued=await ctx.switchSession(result.restored.session,{withSession:async fresh=>{fresh.ui.notify(grabText(result),'info');}});
          if(continued.cancelled)ctx.ui.notify('Switch cancelled. The imported session is available in /resume.','warning');
          return;
        }
        if(action==='export'){
          if(args.length>1)throw new Error('Usage: /cap export [filename]');
          const saved=saveCaptureRecords(store,await capture(pi,ctx),{
            session:ctx.sessionManager.getSessionFile()??'',workspace:ctx.cwd,workspaceMode:'skeleton'});
          ctx.ui.notify(await exportChat(store,saved.image,ctx.cwd,args[0]),'info');return;
        }
        if (resources && !['save', 'fork', 'plan'].includes(action)) {
          throw new Error('--resources is supported by save, fork and plan.');
        }
        if (target && action !== 'migrate') throw new Error('--to/--target is supported by eject and migrate.');
        if (estimateCAS && action !== 'plan') throw new Error('--estimate-cas is supported by plan.');
        if ((!rewriteBuiltins || availableTargetTools) && !['load','migrate'].includes(action)) {
          throw new Error('--no-tool-rewrite and --target-tools apply to load and migrate.');
        }
        const loadOptions = (selected: 'pi'|'dsh'|'codex'|'claude') => {
          const active = pi.getActiveTools();
          if (selected==='pi' && availableTargetTools?.some(name=>!active.includes(name))) {
            throw new Error('Target tool names must be active in this Pi host.');
          }
          return {rewriteBuiltins,availableTargetTools:availableTargetTools??(selected==='pi'?active:undefined)};
        };
        const settings=workflowSettings(action,values,value=>directory(ctx.cwd,value));
        const workflow=runWorkflowCommand(store,action,args,values,settings.save,value=>directory(ctx.cwd,value));
        if(workflow!==undefined){ctx.ui.notify(workflow,'info');return;}
        if (action === 'help') {
          requireArguments(args, 0);
          ctx.ui.notify(help, 'info');
          return;
        }
        if (action === 'plan') {
          requireArguments(args, 0);
          const plan = planWorkspace({workspace: ctx.cwd, resources, estimateCAS,statCache:settings.save.statCache, store:store.root});
          ctx.ui.notify(`Capsule file preflight\n${JSON.stringify(plan.summary, null, 2)}\n${JSON.stringify(plan.estimatedAdditionalCAS, null, 2)}\n${plan.captureFileIO}`, 'info');
          return;
        }
        if (action === 'status') {
          requireArguments(args, 0);
          const refs = join(store.root, 'refs');
          const names = existsSync(refs) ? readdirSync(refs).filter(name => !name.endsWith('.lock') && !name.endsWith('.tmp')) : [];
          ctx.ui.notify(`Session ${ctx.sessionManager.getSessionId()}\nWorkspace ${ctx.cwd}\nCapsule store ${store.root}\n${names.length ? names.map(name => `${name}  ${store.resolve(name).slice(0, 12)}`).join('\n') : 'No saved capsules yet. Use /cap pack.'}`, 'info');
          return;
        }
        if (action === 'migrate' && target && args.length <= 1) {
          const image = args[0] ?? saveCaptureRecords(store,await capture(pi,ctx),{
            session:ctx.sessionManager.getSessionFile() ?? '', workspace:ctx.cwd,statCache:settings.save.statCache,
          }).image;
          const restored = rawAction==='eject'
            ? await desktopRestore(store,image,target,ctx.cwd,undefined,true,loadOptions(target))
            : load(store,image,restoreDestination(image),target,loadOptions(target));
          ctx.ui.notify(`Ready for ${target}\n${resumeCommand(restored,restored.image,store.root)}`, 'info');
          return;
        }
        if (action === 'save' || action === 'fork') {
          if (action === 'save' && args.length === 0) args.push(ctx.sessionManager.getSessionId());
          requireArguments(args, action === 'save' ? 1 : 2);
          if (action === 'fork' && store.readRef(args[0])) throw new Error('This saved name already exists. Choose a new fork name.');
          if (action === 'fork' && existsSync(directory(ctx.cwd, args[1]))) throw new Error('Choose a new destination directory.');
          const state = await capture(pi, ctx);
          const saved = saveCaptureRecords(store, state, {
            session: ctx.sessionManager.getSessionFile() ?? '', workspace: ctx.cwd, resources,...settings.save,
            ...(action === 'save' ? { ref: args[0], parent: store.readRef(args[0]) ?? undefined } : {}),
          });
          if (action === 'save') {
            ctx.ui.notify(`Saved ${args[0]}\n${saved.image}\n${saved.report.count} sensitive values removed.`, 'info');
            return;
          }
          const image = fork(store, saved.image);
          store.publish(args[0], image.image, null);
          const restored = load(store, image.image, directory(ctx.cwd, args[1]), 'pi',loadOptions('pi'));
          const result = await ctx.switchSession(restored.session, {
            withSession: async fresh => { fresh.ui.notify(`Opened ${args[0]} in ${restored.workspace}`, 'info'); },
          });
          if (result.cancelled) ctx.ui.notify(`Fork saved at ${restored.session}. Session switch was cancelled.`, 'warning');
          return;
        }
        if (action === 'load') {
          requireArguments(args, settings.attach?1:2);
          await ctx.waitForIdle();
          if (ctx.hasPendingMessages()) throw new Error('Wait for queued messages to finish before loading.');
          let undo:(()=>void)|undefined,commit:(()=>void)|undefined;
          const restored = load(store,args[0],settings.destination??directory(ctx.cwd,args[1]),'pi',{
            ...loadOptions('pi'),attach:settings.attach,onConflict:settings.onConflict,onAttachRollback:(rollback,accept)=>{undo=rollback;commit=accept;},
          });
          try {
            const result=await ctx.switchSession(restored.session,{
              withSession:async fresh=>{fresh.ui.notify(`Continued ${args[0]} in ${restored.workspace}${restored.platform.notice ? '\n'+restored.platform.notice : ''}`,'info');},
            });
            if(result.cancelled){
              undo?.();
              ctx.ui.notify(undo?'Session switch cancelled. Attach rolled back.':`Restored at ${restored.session}. Session switch was cancelled.`,'warning');
            }else commit?.();
          }catch(error){undo?.();throw error;}
          return;
        }
        if (action === 'sync' || action === 'migrate') {
          requireArguments(args, action === 'sync' ? 2 : 3);
          if (args[1].includes('://')) {
            const result = await nativeSSHTransfer(store,args[0],args[1],args[2],target??'pi',{rewriteBuiltins,availableTargetTools});
            ctx.ui.notify(result,'info');
            return;
          }
          const targetStore = new Store(directory(ctx.cwd, args[1]));
          const copied = sync(store, targetStore, args[0], /^[a-f0-9]{64}$/.test(args[0]) ? undefined : args[0]);
          if (action === 'sync') {
            ctx.ui.notify(`Synced ${copied.image}\n${copied.transferredObjects} objects, ${copied.transferredBytes} bytes\nTarget store ${targetStore.root}`, 'info');
            return;
          }
          const restored = load(targetStore, copied.image, directory(ctx.cwd, args[2]), target ?? 'pi',loadOptions(target??'pi'));
          const next = resumeCommand(restored,restored.image,targetStore.root);
          ctx.ui.notify(`Transferred ${copied.image}\nTarget ${restored.harness}\nWorkspace ${restored.workspace}\nSession file ${restored.session}\n${next}`, 'info');
          return;
        }
        throw new Error(`Unknown Capsule command ${rawAction}\n${help}`);
      } catch (error) {
        ctx.ui.notify(`Capsule ${error instanceof Error ? error.message : String(error)}`, 'error');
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
