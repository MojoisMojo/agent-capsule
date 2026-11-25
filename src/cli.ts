#!/usr/bin/env bun
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { resolveWorkspace, discoverSessions, selectDiscovered, assertSessionUnchanged } from './session-discovery.ts';
import { storeDirectory, storePath as resolveStorePath, restoreDestination, resumeCommand, shellWord, workspaceReference } from './cli-paths.ts';
import { doctor } from './doctor.ts';
import { setTimeout } from 'node:timers/promises';
import { existsSync, statSync } from 'node:fs';
import { assertDistributionRef } from './distribution.ts';
import {buildHub,pullHub} from './static-hub.ts';
import { createBundle, unbundle } from './bundle.ts';
import { serveRegistry, pushRegistry, pullRegistry } from './registry.ts';
import { serveSSHStdio, syncSSH, pullSSH } from './ssh.ts';
import { assertHash, Store, sync } from './store.ts';
import { save, load, fork, type SaveOptions } from './image.ts';
import type { Harness } from './types.ts';
import { scrubText } from './paths.ts';
import {collectStore} from './gc.ts';
import {defaultAttachDestination,type ConflictAction} from './attach.ts';
import {distill} from './distill.ts';
import {inspectImage,diffImages} from './inspect.ts';
import {auditShare,readDenyTerms} from './share-audit.ts';
import {withBundle} from './bundle-view.ts';
import {preflightExternal} from './external-services.ts';
import type {WorkspaceMode} from './workspace-mode.ts';
import { planWorkspace } from './plan.ts';
import { rebuildFromRecovery } from './rebuild.ts';

const help = `Agent Go — deterministic agent migration

agent-go doctor [--store DIR]
agent-go sessions [--workspace DIR] [--harness pi|dsh|codex|claude]
agent-go save [NAME] [--harness pi|dsh|codex|claude] [--pick | --strict-single] [--verify-all | --no-stat-cache]
agent-go load IMAGE [--to pi|dsh|codex|claude] [--into DIR]
agent-go migrate [IMAGE] --to pi|dsh|codex|claude [--into DIR]
agent-go plan [--workspace DIR] [--resources DIR] [--large-file-bytes N] [--estimate-cas] [--verify-all | --no-stat-cache] [--store DIR]
agent-go save --harness pi|dsh|codex|claude [--runtime SOURCE] --session FILE --workspace DIR --store DIR [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...]
agent-go load IMAGE --store DIR --into DIR [--target pi|dsh|codex|claude] [--target-tools NAMES] [--no-tool-rewrite]
agent-go fork IMAGE --store DIR [--ref NAME]
agent-go serve --store DIR [--host 127.0.0.1] [--port 8787]
agent-go push IMAGE --store DIR --to HTTP_URL [--ref NAME] [--expected SHA|absent] [--public] [--deny-terms FILE]
agent-go pull IMAGE --from HTTP_URL --store DIR [--ref NAME] [--expected SHA|absent]
agent-go clone IMAGE --from HTTP_URL --store DIR --into DIR [--target pi|dsh|codex|claude] [--ref NAME]
agent-go hub build [REF ...] --store DIR --out DIRECTORY [--deny-terms FILE]
agent-go pull HTTP_HUB_URL/REF [--store DIR] [--ref NAME]
agent-go clone HTTP_HUB_URL/REF --attach PROJECT [--target pi|dsh|codex|claude] [--on-conflict fail|backup|skip-workspace]
agent-go bundle create IMAGE --store DIR -o FILE [--base IMAGE] [--public] [--deny-terms FILE]
agent-go bundle unbundle FILE --store DIR [--ref NAME] [--expected SHA|absent]
agent-go sync IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) [--ref NAME]
agent-go migrate IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target pi|dsh|codex|claude]
agent-go sync --harness pi|dsh|codex|claude [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE [--resources DIR] [--ref NAME] [--watch] [--interval MS]
agent-go migrate --harness pi|dsh|codex|claude [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE --into DIR [--target pi|dsh|codex|claude]
agent-go distill IMAGE --store DIR [--ref NAME] [--workspace-mode skeleton|none|full] [--include PATH ...] [--leaf ID] [--turns 1,3-5] [--max-tool-output-bytes N]
agent-go load IMAGE --store DIR --attach PROJECT [--into SIDECAR] [--target pi|dsh|codex|claude] [--on-conflict fail|backup|skip-workspace]
agent-go inspect IMAGE|FILE.agb [--store DIR]
agent-go diff LEFT RIGHT --store DIR
agent-go audit-share IMAGE|FILE.agb [--store DIR] [--deny-terms FILE]
agent-go preflight-external IMAGE --store DIR --bindings FILE
agent-go store gc --store DIR [--prune-incoming] [--dry-run]
agent-go rebuild --recovery FILE --sandbox
agent-go store fsck --store DIR
agent-go store unlock NAME --store DIR [--force-unknown]

Registry credentials use AGENT_GO_REGISTRY_TOKEN on clients and AGENT_GO_REGISTRY_READ_TOKEN / AGENT_GO_REGISTRY_WRITE_TOKEN on the server.
Capture, transfer and restore run without model calls.
By default save selects the most recent completed session for the project. Use --pick to choose in a terminal.
The default store is under AGENT_GO_HOME (usually ~/.agent-go/store). Named restores use new private directories.
SOURCE overrides the bundled reader with an upstream source checkout. load writes recovery.json with the native resume path.
The agenti command remains available as a compatibility alias.
`;

try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Agent Go requires Bun >=1.4');
  }
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean' }, watch: { type: 'boolean' }, sandbox: {type:'boolean'}, 'force-unknown':{type:'boolean'}, 'estimate-cas':{type:'boolean'}, 'no-tool-rewrite':{type:'boolean'} };
  for(const key of ['prune-incoming','dry-run','public','pick','strict-single','verify-all','no-stat-cache'])options[key]={type:'boolean'};
  options.include={type:'string',multiple:true};
  options.output = {type:'string',short:'o'};
  for (const key of ['out','workspace-mode','turns','max-tool-output-bytes','attach','on-conflict','deny-terms','bindings','host','port','from','expected','base','harness', 'runtime', 'session', 'workspace', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes', 'recovery', 'target-tools']) {
    options[key] = { type: 'string' };
  }
  const { values, positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options });
  const [command, argument] = positionals;
  if (!command || values.help) { console.log(help); process.exit(0); }
  if (command === 'transport-stdio') { await serveSSHStdio(); process.exit(0); }
  const required = (name: string): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value) throw new Error(`Missing --${name}`);
    return value;
  };
  const optional = (name: string) => typeof values[name] === 'string' ? values[name] as string : undefined;
  const harness = (name: string): Harness | undefined => {
    const value = optional(name);
    if (value !== undefined && value !== 'pi' && value !== 'dsh' && value !== 'codex' && value !== 'claude') throw new Error(`Invalid --${name}`);
    return value;
  };
  if (values.pick && values['strict-single']) throw new Error('Select either --pick or --strict-single');
  if ((values.pick || values['strict-single']) && (optional('session') || !['save','migrate','sync'].includes(command))) {
    throw new Error('--pick and --strict-single apply to session discovery');
  }
  const project = () => {
    const found = resolveWorkspace(optional('workspace'));
    if (found.ascended) console.error('Using project root ' + found.workspace);
    return found.workspace;
  };
  if (command === 'sessions') {
    const workspace = project();
    const candidates = await discoverSessions(workspace, {harness:harness('harness')});
    console.log(JSON.stringify({workspace, sessions:candidates.map(({harness,id,session,completedAtMs})=>({harness,id,session,completedAtMs}))}, null, 2));
    process.exit(0);
  }
  const image = () => { if (!argument) throw new Error('Image or ref is required'); return argument; };
  if ((values['no-tool-rewrite'] || optional('target-tools')) && !['load','migrate','clone'].includes(command)) {
    throw new Error('--no-tool-rewrite and --target-tools apply to load and migrate');
  }
  if(values.public && command!=='push' && !(command==='bundle' && argument==='create'))throw new Error('--public applies to push or bundle create');
  if(optional('deny-terms')&&!values.public&&command!=='audit-share'&&command!=='hub')throw new Error('--deny-terms requires audit-share or --public');
  const forceScan = values['verify-all'] || values['no-stat-cache'];
  if (forceScan && !(command === 'save' || command === 'plan' && values['estimate-cas']
    || ['sync','migrate'].includes(command) && !argument && !values.from)) {
    throw new Error('--verify-all and --no-stat-cache apply to capture or plan --estimate-cas');
  }
  const statCache = !forceScan;
  const shareOptions={public:!!values.public,denyTerms:optional('deny-terms')?readDenyTerms(required('deny-terms')):undefined};
  const mode=optional('workspace-mode') as WorkspaceMode|undefined;
  if(mode&&!['full','skeleton','none'].includes(mode))throw new Error('Invalid workspace mode');
  const include=values.include as string[]|undefined;
  const conflict=optional('on-conflict') as ConflictAction|undefined;
  if(conflict&&!['fail','backup','skip-workspace'].includes(conflict))throw new Error('Invalid attach conflict action');
  if((conflict||values.attach)&&(!['load','clone'].includes(command)||!values.attach))throw new Error('Overlay options require load or clone --attach');
  const loadOptions = {attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],
    ...(optional('target-tools')?{availableTargetTools:optional('target-tools')!.split(',').map(name=>name.trim())}:{})};
  if(command==='rebuild') {
    if(!values.sandbox)throw new Error('Explicit --sandbox is required to execute rebuild declarations');
    console.log(JSON.stringify(await rebuildFromRecovery(required('recovery'),{sandbox:true}),null,2));
    process.exit(0);
  }
  if (command === 'plan') {
    console.log(JSON.stringify(planWorkspace({ workspace: project(), resources: optional('resources'),
      estimateCAS:!!values['estimate-cas'],store:resolveStorePath(optional('store')),statCache,
      ...(optional('large-file-bytes') ? {largeFileBytes: Number(optional('large-file-bytes'))} : {}) }), null, 2));
    process.exit(0);
  }
  if((command==='audit-share'||command==='inspect') && argument?.endsWith('.agb')&&existsSync(argument)){
    const result=await withBundle(argument,optional('store')?new Store(required('store')):undefined,(store,id)=>
      command==='inspect'?inspectImage(store,id):auditShare(store,id,shareOptions));
    console.log(JSON.stringify(result,null,2));
    process.exit('passed' in result && !result.passed?1:0);
  }
  const storePath = storeDirectory(optional('store'));
  const store = new Store(storePath);
  const token = process.env.AGENT_GO_REGISTRY_TOKEN;
  const expectedArg = optional('expected');
  const expected = expectedArg === 'absent' ? null : expectedArg;
  if (typeof expected === 'string') assertHash(expected);
  const distributionRef = () => {
    const ref = optional('ref') ?? (/^[a-f0-9]{64}$/.test(image()) ? 'latest' : image());
    assertDistributionRef(ref);
    return ref;
  };
  const capture = async (positionalRef?: string): Promise<SaveOptions> => {
    const workspace = project();
    let selectedHarness = harness('harness');
    let session = optional('session');
    let workspaceAlias: string | undefined;
    let verifySelection: (()=>void) | undefined;
    if (!session) {
      const sessions = await discoverSessions(workspace, {harness:selectedHarness});
      let candidate = selectDiscovered(sessions, !!values['strict-single']);
      if (values.pick) {
        if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('--pick needs an interactive terminal');
        sessions.forEach((item,index)=>console.error(`${index + 1}. ${item.harness}  ${new Date(item.completedAtMs).toISOString()}  ${item.id}`));
        const reader = createInterface({input:process.stdin,output:process.stderr});
        try {
          const choice = Number(await reader.question('Session number: '));
          if (!Number.isInteger(choice) || choice < 1 || choice > sessions.length) throw new Error('Invalid session number');
          candidate = sessions[choice - 1];
        } finally { reader.close(); }
      }
      assertSessionUnchanged(candidate);
      workspaceAlias = candidate.nativeCwd !== workspace ? candidate.nativeCwd : undefined;
      verifySelection = () => assertSessionUnchanged(candidate);
      selectedHarness = candidate.harness;
      session = candidate.session;
      console.error(`Selected ${selectedHarness} session ${candidate.id} in ${workspace}`);
    }
    if (!selectedHarness) throw new Error('Pass --harness when supplying an explicit --session');
    if (positionalRef && optional('ref') && positionalRef !== optional('ref')) throw new Error('Conflicting save reference names');
    const ref = positionalRef ?? optional('ref') ?? workspaceReference(workspace);
    assertDistributionRef(ref);
    return {
      harness:selectedHarness, verifySelection, workspaceAlias, statCache, workspaceMode:mode, include, runtime:optional('runtime'), session:resolve(session),
      workspace, resources:optional('resources'), ref, parent:optional('parent'), view:optional('view'), leaf:optional('leaf'),
    };
  };
  let result: unknown;
  switch (command) {
    case 'doctor': { const report = doctor(store); result = report; if (!report.store.valid) process.exitCode = 1; break; }
    case 'serve': {
      const port = Number(optional('port') ?? 8787);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid TCP port');
      const server = serveRegistry(store,{hostname:optional('host'),port,
        readToken:process.env.AGENT_GO_REGISTRY_READ_TOKEN,writeToken:process.env.AGENT_GO_REGISTRY_WRITE_TOKEN});
      await server.ready;
      console.log(JSON.stringify({protocol:'agent-go/registry/1',url:server.url}));
      await new Promise<void>(done => {
        const stop = () => { server.stop(); done(); };
        process.once('SIGINT',stop);
        process.once('SIGTERM',stop);
      });
      result = server.counters;
      break;
    }
    case 'push': result = await pushRegistry(store,image(),required('to'),distributionRef(),{token,expected,...shareOptions}); break;
    case 'hub': {
      if(argument!=='build') throw new Error('Use hub build [REF ...] --out DIRECTORY');
      result = await buildHub(store,required('out'),positionals.slice(2),shareOptions.denyTerms);
      break;
    }
    case 'pull':
    case 'clone': {
      const into = command === 'clone' ? (optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : required('into'))) : undefined;
      const target = harness('target');
      if (into && existsSync(into)) throw new Error('Destination already exists');
      const isStatic = /^https?:\/\//.test(image());
      if (isStatic && values.from) throw new Error('A static Hub URL already specifies the origin');
      const received = isStatic ? await pullHub(store,image(),optional('ref'),expected)
        : await pullRegistry(store,image(),required('from'),distributionRef(),{token,expected});
      if (into) {
        const restored = load(store,received.image,into,target,loadOptions);
        result = {...received,restored,resume:resumeCommand(restored,restored.image,store.root)};
      } else result = received;
      break;
    }
    case 'bundle': {
      const operand = positionals[2];
      if (!operand) throw new Error('Bundle create requires an image; unbundle requires an input file');
      if (argument === 'create') result = await createBundle(store,operand,required('output'),optional('base'),shareOptions);
      else if (argument === 'unbundle') result = await unbundle(store,operand,{ref:optional('ref'),expected});
      else throw new Error('Use bundle create or bundle unbundle');
      break;
    }
    case 'store': {
      if(argument==='gc')result=collectStore(store,{pruneIncoming:!!values['prune-incoming'],dryRun:!!values['dry-run']});
      else if(argument==='fsck') {const report=store.fsck();result=report;if(!report.valid)process.exitCode=1;}
      else if(argument==='unlock') {if(!positionals[2])throw new Error('Ref name is required');result=store.unlock(positionals[2],!!values['force-unknown']);}
      else throw new Error('Use store fsck, store gc or store unlock');
      break;
    }
    case 'save': {
      const options = await capture(argument);
      const saved = save(store, options);
      const ref = options.ref!;
      result = {...saved, ref, source:{harness:options.harness,session:options.session,workspace:options.workspace},
        loadCommand:'agent-go load ' + shellWord(ref) + (optional('store') ? ' --store ' + shellWord(store.root) : '')};
      break;
    }
    case 'distill': result=distill(store,image(),{ref:optional('ref'),workspaceMode:mode,include,turns:optional('turns'),leaf:optional('leaf'),maxToolOutputBytes:optional('max-tool-output-bytes')===undefined?undefined:Number(required('max-tool-output-bytes'))});break;
    case 'load': {
      if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names');
      const into = optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : restoreDestination(image()));
      const restored = load(store, image(), into, harness('to') ?? harness('target'), loadOptions);
      result = {...restored, resume:resumeCommand(restored,restored.image,store.root)};
      break;
    }
    case 'fork': result = fork(store, image(), optional('ref')); break;
    case 'sync': {
      const from = optional('from');
      if (from) {
        if (optional('to') || optional('session') || values.watch) throw new Error('--from selects a single SSH pull');
        result = await pullSSH(store,from,image(),{ref:optional('ref'),expected});
        break;
      }
      const to = required('to');
      if (to.includes('://') && !to.startsWith('ssh://')) throw new Error('Use push for an HTTP registry');
      const target = to.startsWith('ssh://') ? undefined : new Store(to);
      if (target && expected !== undefined) throw new Error('--expected requires a distribution transport');
      let captureOptions = !argument || optional('session') ? await capture() : undefined;
      if (captureOptions && optional('session') && !optional('ref')) captureOptions.ref = 'latest';
      const imageOrRef = captureOptions ? captureOptions.ref : image();
      const ref = captureOptions?.ref ?? optional('ref');
      let lastCheckpoint: string | undefined;
      let remoteExpected = expected;
      const synchronize = async () => {
        if (captureOptions) {
          if (values.watch && !optional('session')) captureOptions = await capture();
          const state = statSync(captureOptions.session, { bigint: true });
          const checkpoint = `${captureOptions.session}:${state.ino}:${state.size}:${state.mtimeNs}:${state.ctimeNs}`;
          if (!values.watch || checkpoint !== lastCheckpoint) {
            save(store, captureOptions);
            lastCheckpoint = checkpoint;
          }
        }
        if (target) return sync(store,target,imageOrRef!,ref);
        const update = await syncSSH(store,to,imageOrRef!,{ref,expected:remoteExpected});
        if (ref) remoteExpected = update.image;
        return update;
      };
      if (!values.watch) { result = await synchronize(); break; }
      const interval = Number(optional('interval') ?? 1000);
      if (!Number.isFinite(interval) || interval < 100) throw new Error('--interval must be at least 100 milliseconds');
      const controller = new AbortController();
      const stop = () => controller.abort();
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      let previous: string | undefined;
      try {
        while (!controller.signal.aborted) {
          try {
            const update = await synchronize();
            if (update.image !== previous) console.log(JSON.stringify(update));
            previous = update.image;
          } catch (error) {
            if (error instanceof Error && /Ref changed concurrently/i.test(error.message)) throw error;
            console.error(JSON.stringify({ retrying: true, error: error instanceof Error ? error.message : String(error) }));
          }
          try { await setTimeout(interval, undefined, { signal: controller.signal }); }
          catch (error) { if (!controller.signal.aborted) throw error; }
        }
      } finally {
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
      }
      process.exit(0);
    }
    case 'migrate': {
      if (!values.target && !values.from && ['pi','dsh','codex','claude'].includes(optional('to') ?? '')) {
        if (argument && optional('session')) throw new Error('Select a saved image or a session to capture');
        const id = argument ?? save(store,await capture()).image;
        const restored = load(store,id,optional('into') ?? restoreDestination(id),harness('to'),loadOptions);
        result = {image:restored.image, restored, resume:resumeCommand(restored,restored.image,store.root)};
        break;
      }
      const into = required('into');
      if (argument && optional('session')) throw new Error('Select a saved image or a session to capture');
      const targetHarness = harness('target');
      const from = optional('from');
      const opts = {ref:optional('ref'),expected,into,target:targetHarness,loadOptions};
      if (from) {
        if (optional('to') || optional('session')) throw new Error('--from restores a remote SSH image locally');
        result = await pullSSH(store,from,image(),{...opts,into:resolve(into)});
      } else {
        const to = required('to');
        if (to.includes('://') && !to.startsWith('ssh://')) throw new Error('Use clone to restore from an HTTP registry');
        const id = argument ? image() : save(store,await capture()).image;
        if (to.startsWith('ssh://')) result = await syncSSH(store,to,id,opts);
        else {
          if (expected !== undefined) throw new Error('--expected requires a distribution transport');
          const target = new Store(to);
          const transfer = sync(store,target,id,opts.ref);
          result = {...transfer,restored:load(target,transfer.image,into,targetHarness,loadOptions)};
        }
      }
      break;
    }
    case 'inspect': result=inspectImage(store,image());break;
    case 'diff': if(!positionals[2])throw new Error('Two image selectors are required');result=diffImages(store,image(),positionals[2]);break;
    case 'audit-share': {const report=auditShare(store,image(),shareOptions);result=report;if(!report.passed)process.exitCode=1;break;}
    case 'preflight-external': result=await preflightExternal(store,image(),required('bindings'));break;
    default: throw new Error(`Unknown command ${command}`);
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const detail = scrubText(error instanceof Error ? error.message : String(error)).text;
  console.error(JSON.stringify({ error: detail }));
  process.exitCode = 1;
}
