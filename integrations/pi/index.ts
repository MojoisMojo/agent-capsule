import {restorableHarnesses} from '../../src/harnesses/catalog.ts';
import {retainHostIO,hostCommandError} from '../host-io.ts';
import {ChatSelections} from '../../src/chat-pull.ts';
import {chatCommand,chatCommands} from '../chat-command.ts';
import {workflowHelp} from '../workflow.ts';
import { existsSync } from 'node:fs';
import { convertToLlm, VERSION, type ExtensionAPI, type ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import type { CaptureRecords } from '../../src/image.ts';
import type { Json, RecordValue } from '../../src/types.ts';
import {piUserDisposition,inspectPiEntry} from '../../src/pi-view.ts';
import type {NativeExtension} from '../../src/harness-compatibility.ts';
import {assertStamp,stamp} from '../../src/session-io.ts';

const help = [
  'Core: /cap setup · /cap sessions · /cap images · /cap save <name> [-o file] · /cap load <name|file|url> · /cap export <name> -o <file> · /cap share [filename] · /cap import <file.capsule> · /cap move --to <harness>',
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
    try {
      const manager=ctx.sessionManager;
      const message=await chatCommand(text,{
        harness:'pi',cwd:ctx.cwd,id:manager.getSessionId(),session:manager.getSessionFile()??'',selections,help,
        activeTools:async()=>pi.getActiveTools(),
        capture:async run=>run(await capture(pi,ctx)),
        ready:async()=>{
          await ctx.waitForIdle();
          if(ctx.hasPendingMessages())throw new Error('Wait for queued messages before switching sessions.');
        },
        notify:message=>ctx.ui.notify(message,'info'),
        activate:async(restored,message,attach)=>{
          const result=await ctx.switchSession(restored.session,{
            withSession:async fresh=>{fresh.ui.notify(message,'info');},
          });
          if(result.cancelled)ctx.ui.notify(attach?'Session switch cancelled. Attach rolled back.':
            'Switch cancelled. The imported session is available in /resume.','warning');
          return {accepted:!result.cancelled,text:''};
        },
      });
      if(message)ctx.ui.notify(message,'info');
    } catch(error){
      ctx.ui.notify(hostCommandError(text.trim().split(/\s+/)[0]||'command',error),'error');
    }
  };
  for (const name of ['capsule', 'cap', 'go']) {
    pi.registerCommand(name, {
      description: 'Capsule: sessions | images | save | load | move | export | import | share',
      getArgumentCompletions: prefix => {
        const matches=chatCommands.filter(name=>name.startsWith(prefix));
        return matches.length?matches.map(name=>({value:name,label:name})):null;
      },
      handler,
    });
  }
}
