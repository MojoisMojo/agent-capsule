#!/usr/bin/env bun
import {isHarness,registeredHarnesses,requireReceiver,restorableHarnesses} from './harnesses/catalog.ts';
import {grab,grabText,recentText} from './chat-pull.ts';
import {setupCapsule, setupText} from './host-setup.ts';
import {recentSessions} from './session-discovery.ts';
import {selectCaller} from './caller-selection.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {desktopRestore} from './desktop-restore.ts';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { resolveWorkspace, discoverSessions, sessionList, pickDiscovered, selectDiscovered, assertSessionUnchanged } from './session-discovery.ts';
import { storeDirectory, storePath as resolveStorePath, restoreDestination, resumeCommand, shellWord, workspaceReference } from './cli-paths.ts';
import {rememberCliRecent,cliRecentSelection} from './cli-recent.ts';
import {welcome,welcomeText} from './cli-welcome.ts';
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

const help = `Capsule — deterministic session capsules for stateful AI agents

capsule doctor [--store DIR] [--json]
capsule sessions [--json] [--workspace DIR] [--harness ${registeredHarnesses.join('|')}]
capsule recent [--json]
capsule grab NUMBER|PROJECT|FILE.capsule --to HARNESS [--pick ID]
capsule setup [--skills] [--dsh-desktop] [--pi] [--antigravity] [--json]
capsule pack [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--workspace DIR] [--session FILE] [--runtime SOURCE] [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule open [IMAGE|FILE.capsule] [--here | --in-place | --isolated-state] [--json] [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--into DIR] [--attach PROJECT] [--on-conflict fail|backup|skip-workspace] [--store DIR] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule open IMAGE|FILE.capsule --to antigravity --attach PROJECT [--into SIDECAR] [--on-conflict fail|backup]
capsule switch [IMAGE] --to ${restorableHarnesses.join('|')} [--here | --into DIR]
capsule eject [IMAGE] [--isolated-state] [--json] --to ${restorableHarnesses.join('|')} [--into DIR] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--store DIR] [--target-tools NAMES] [--no-tool-rewrite]
capsule eject IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses.join('|')}] [--ref NAME] [--expected SHA|absent] [--target-tools NAMES] [--no-tool-rewrite]
capsule save [NAME] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE] [--harness ${registeredHarnesses.join('|')}] [--pick [NUMBER|ID-PREFIX] | --strict-single] [--verify-all | --no-stat-cache] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE [--to ${restorableHarnesses.join('|')}] [--into DIR]
capsule migrate [IMAGE] --to ${restorableHarnesses.join('|')} [--into DIR]
capsule plan [--workspace DIR] [--resources DIR] [--large-file-bytes N] [--estimate-cas] [--verify-all | --no-stat-cache] [--store DIR] [--include-ephemeral] [--strict-symlinks]
capsule save --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR [--resources DIR] [--ref NAME] [--parent IMAGE] [--view FILE] [--leaf ID] [--workspace-mode full|skeleton|none] [--include PATH ...] [--include-ephemeral] [--strict-symlinks]
capsule load IMAGE --store DIR --into DIR [--target ${restorableHarnesses.join('|')}] [--target-tools NAMES] [--no-tool-rewrite]
capsule fork IMAGE [--store DIR] [--ref NAME]
capsule serve [--store DIR] [--host 127.0.0.1] [--port 8787]
capsule push IMAGE [--store DIR] --to HTTP_URL [--ref NAME] [--expected SHA|absent] [--public] [--deny-terms FILE]
capsule pull IMAGE --from HTTP_URL [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule clone IMAGE --from HTTP_URL [--store DIR] --into DIR [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--ref NAME]
capsule bundle create IMAGE [--store DIR] -o FILE.capsule [--base IMAGE] [--public] [--deny-terms FILE]
capsule bundle unbundle FILE.capsule [--store DIR] [--ref NAME] [--expected SHA|absent]
capsule sync [IMAGE] [--store DIR] (--to STORE_OR_SSH_URI | --from SSH_URI) [--ref NAME] [--expected SHA|absent] [--verify-all | --no-stat-cache]
capsule migrate IMAGE --store DIR (--to STORE_OR_SSH_URI | --from SSH_URI) --into TARGET_DIR [--target ${restorableHarnesses.join('|')}]
capsule sync --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE [--resources DIR] [--ref NAME] [--watch] [--interval MS]
capsule migrate --harness ${registeredHarnesses.join('|')} [--runtime SOURCE] --session FILE --workspace DIR --store DIR --to STORE --into DIR [--target ${restorableHarnesses.join('|')}]
capsule distill IMAGE [--store DIR] [--ref NAME] [--workspace-mode skeleton|none|full] [--include PATH ...] [--leaf ID] [--turns 1,3-5] [--max-tool-output-bytes N] [-o FILE.capsule] [--base IMAGE] [--public] [--deny-terms FILE]
capsule load IMAGE [--store DIR] --attach PROJECT [--into SIDECAR] [--to ${restorableHarnesses.join('|')}] [--target ${restorableHarnesses.join('|')}] [--on-conflict fail|backup|skip-workspace]
capsule inspect IMAGE|FILE.capsule|FILE.agb [--store DIR]
capsule diff LEFT RIGHT [--store DIR]
capsule audit-share IMAGE|FILE.capsule|FILE.agb [--store DIR] [--deny-terms FILE]
capsule preflight-external IMAGE [--store DIR] --bindings FILE
capsule store gc [--store DIR] [--prune-incoming] [--dry-run]
capsule rebuild --recovery FILE --sandbox
capsule store fsck [--store DIR]
capsule store unlock NAME [--store DIR] [--force-unknown]

Run cap or capsule to start.
Portable archives use .capsule (CAPSULE1 magic) and seamlessly read legacy .agb (AGB1) bundles.
Registry credentials use CAPSULE_REGISTRY_TOKEN on clients and CAPSULE_REGISTRY_READ_TOKEN / CAPSULE_REGISTRY_WRITE_TOKEN on the server.
Capture, transfer and restore run without model calls.
By default pack/save selects the most recent completed session for the project. Use --pick in a terminal, or --pick NUMBER|ID-PREFIX from cap sessions.
For a pack or eject from inside Codex, Claude or Antigravity, --allow-active-caller-turn seals the previous completed turn.
Select the source with --harness. Its native shell supplies the session ID, or pass --caller-id SESSION_ID.
The default store is under CAPSULE_HOME (usually ~/.agentcapsule/store). Named restores use new private directories.
SOURCE overrides the bundled reader with an upstream source checkout. open/load writes recovery.json with the native resume path.
`;

let jsonErrors = process.argv.slice(2).includes('--json');
try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Capsule requires Bun >=1.4');
  }
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean' }, watch: { type: 'boolean' }, sandbox: {type:'boolean'}, 'force-unknown':{type:'boolean'}, 'estimate-cas':{type:'boolean'}, 'no-tool-rewrite':{type:'boolean'} };
  for(const key of ['skills','dsh-desktop','pi','antigravity','include-ephemeral','strict-symlinks','prune-incoming','dry-run','public','here','in-place','isolated-state','pick','strict-single','verify-all','no-stat-cache','allow-active-caller-turn'])options[key]={type:'boolean'};
  options.include={type:'string',multiple:true};
  options.output = {type:'string',short:'o'};
  for (const key of ['out','workspace-mode','turns','max-tool-output-bytes','attach','on-conflict','deny-terms','bindings','host','port','from','expected','base','harness', 'runtime', 'session', 'workspace', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes', 'recovery', 'target-tools','caller-id']) {
    options[key] = { type: 'string' };
  }
  options.json={type:'boolean'};
  // parseArgs has no optional-value flags. Keep bare --pick for the TTY prompt.
  const args=process.argv.slice(2);
  let selector:string|undefined;
  for(let i=0;i<args.length && args[i]!=='--';i++){
    if(args[i].startsWith('--pick=')){selector=args[i].slice(7);args[i]='--pick';}
    else if(args[i]==='--pick' && args[i+1] && !args[i+1].startsWith('-'))selector=args.splice(i+1,1)[0];
  }
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options });
  jsonErrors = Boolean(values.json);
  const [verb, argument] = positionals;
  const command = verb==='switch'?'eject':verb;
  if (values.help) { console.log(help); process.exit(0); }
  if (!command) {
    const card = welcome();
    console.log(values.json ? JSON.stringify(card) : welcomeText(card));
    process.exit(0);
  }
  if (command === 'transport-stdio') { await serveSSHStdio(); process.exit(0); }
  const required = (name: string): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value) throw new Error(`Missing --${name}`);
    return value;
  };
  const optional = (name: string) => typeof values[name] === 'string' ? values[name] as string : undefined;
  const harness = (name: string): Harness | undefined => {
    const value = optional(name);
    if (value !== undefined && !isHarness(value)) throw new Error(`Invalid --${name}`);
    return value;
  };
  // Reject a gated native target before creating a store, fetching a bundle,
  // saving a new ref, touching a workspace or submitting a desktop job.
  const workspaceHandoff=['open','load'].includes(command) && !!optional('attach') &&
    (optional('to') ?? optional('target'))==='antigravity';
  if(workspaceHandoff && (values['isolated-state'] || values['no-tool-rewrite'] || values['target-tools'] || optional('on-conflict')==='skip-workspace'))
    throw new Error('Antigravity workspace handoff installs skills and rules. Use --on-conflict fail or backup.');
  if(!workspaceHandoff && ['open','load','grab','clone','eject','migrate'].includes(command)){
    const target=optional('target');
    if(target)requireReceiver(target);
    const to=optional('to');
    const isStoreTransfer=command==='eject'||command==='migrate';
    if(to && (!isStoreTransfer || !target && !values.from && isHarness(to)))requireReceiver(to);
  }
  if (values.pick && values['strict-single']) throw new Error('Select either --pick or --strict-single');
  if ((values.pick || values['strict-single']) && (optional('session') || !['save','pack','migrate','eject','sync','grab'].includes(command))) {
    throw new Error('--pick and --strict-single apply to session discovery');
  }
  const selfCapture=!!values['allow-active-caller-turn'];
  if(optional('caller-id')&&!selfCapture)throw new Error('--caller-id requires --allow-active-caller-turn');
  if(selfCapture && (!['save','pack','eject'].includes(command)||command==='eject'&&argument ||
      values.pick||values['strict-single']||values.session||values.view||values.leaf||values.from))
    throw new Error('--allow-active-caller-turn requires capture of the current caller with pack, save or eject');
  const project = () => {
    const found = resolveWorkspace(optional('workspace'));
    if (found.ascended && !values.json) console.error('Using project root ' + found.workspace);
    return found.workspace;
  };
  if(command==='setup'){
    if(argument)throw new Error('Usage: cap setup');
    const setup=setupCapsule({antigravity:!!values.antigravity,skills:!!values.skills,dshDesktop:!!values['dsh-desktop'],pi:!!values.pi});
    console.log(values.json?JSON.stringify(setup):setupText(setup));
    process.exit(0);
  }
  if(command==='recent'){
    if(argument)throw new Error('Usage: cap recent [--json]');
    const rows=await recentSessions();
    rememberCliRecent(rows);
    console.log(values.json?JSON.stringify({sessions:rows}):recentText(rows).split('\n').slice(0,rows.length? -1:undefined).join('\n'));
    process.exit(0);
  }
  if (command === 'sessions') {
    const workspace = project();
    let unattributed=0;
    const candidates=await discoverSessions(workspace,{harness:harness('harness'),includeSkipped:true,onUnattributed:()=>unattributed++});
    if(values.json)console.log(JSON.stringify({workspace,unattributed,sessions:candidates.map((row,index)=>({...row,index:index+1,status:row.skipped?'skipped':'ready'}))},null,2));
    else {
      console.log(sessionList(candidates));
      if(unattributed)console.log('Skipped '+unattributed+' unreadable session file(s) with no identifiable workspace.');
    }
    process.exit(0);
  }
  const image = () => { if (!argument) throw new Error('Image or ref is required'); return argument; };
  if ((values['no-tool-rewrite'] || optional('target-tools')) && !['load','open','migrate','eject','clone'].includes(command)) {
    throw new Error('--no-tool-rewrite and --target-tools apply to open, load, eject and migrate');
  }
  if(values.public && !['push','pack','save','distill'].includes(command) && !(command==='bundle' && argument==='create'))throw new Error('--public applies to push, pack, distill or bundle create');
  if(optional('deny-terms')&&!values.public&&command!=='audit-share'&&command!=='hub')throw new Error('--deny-terms requires audit-share or --public');
  const forceScan = values['verify-all'] || values['no-stat-cache'];
  if (forceScan && !(['save','pack'].includes(command) || command === 'plan' && values['estimate-cas']
    || ['sync','migrate','eject'].includes(command) && !argument && !values.from)) {
    throw new Error('--verify-all and --no-stat-cache apply to capture or plan --estimate-cas');
  }
  const statCache = !forceScan;
  const capturePolicy = {includeEphemeral: Boolean(values['include-ephemeral']), strictSymlinks: Boolean(values['strict-symlinks'])};
  const shareOptions={public:!!values.public,denyTerms:optional('deny-terms')?readDenyTerms(required('deny-terms')):undefined};
  const mode=optional('workspace-mode') as WorkspaceMode|undefined;
  if(mode&&!['full','skeleton','none'].includes(mode))throw new Error('Invalid workspace mode');
  const include=values.include as string[]|undefined;
  const conflict=optional('on-conflict') as ConflictAction|undefined;
  if(conflict&&!['fail','backup','skip-workspace'].includes(conflict))throw new Error('Invalid attach conflict action');
  if((conflict||values.attach)&&(!['load','open','clone'].includes(command)||!values.attach))throw new Error('Overlay options require open, load or clone --attach');
  const loadOptions = {attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],
    ...(optional('target-tools')?{availableTargetTools:optional('target-tools')!.split(',').map(name=>name.trim())}:{})};
  if(command==='rebuild') {
    if(!values.sandbox)throw new Error('Explicit --sandbox is required to execute rebuild declarations');
    console.log(JSON.stringify(await rebuildFromRecovery(required('recovery'),{sandbox:true}),null,2));
    process.exit(0);
  }
  if (command === 'plan') {
    console.log(JSON.stringify(planWorkspace({ ...capturePolicy, workspace: project(), resources: optional('resources'),
      estimateCAS:!!values['estimate-cas'],store:resolveStorePath(optional('store')),statCache,
      ...(optional('large-file-bytes') ? {largeFileBytes: Number(optional('large-file-bytes'))} : {}) }), null, 2));
    process.exit(0);
  }
  if((command==='audit-share'||command==='inspect') && argument && /\.(?:capsule|agb)$/i.test(argument) && existsSync(argument)){
    const result=await withBundle(argument,optional('store')?new Store(required('store')):undefined,(store,id)=>
      command==='inspect'?inspectImage(store,id):auditShare(store,id,shareOptions));
    console.log(JSON.stringify(result,null,2));
    process.exit('passed' in result && !result.passed?1:0);
  }
  const storePath = storeDirectory(optional('store'));
  const store = new Store(storePath);
  if(command==='grab'){
    const target=harness('to');
    if(!argument || !target || positionals.length!==2 || (values.pick && !selector) || values['strict-single'])throw new Error('Usage: cap grab PROJECT|FILE.capsule --to HARNESS [--pick ID]');
    // An explicit ./1 still addresses a directory whose name is numeric.
    const numeric = /^[1-9]\d*$/.test(argument);
    if(numeric && selector)throw new Error('Choose a recent number or a project with --pick.');
    const selected=numeric ? await cliRecentSelection(Number(argument)) : undefined;
    const received=await grab(store,argument,target,project(),{pick:selector,selected});
    console.log(values.json?JSON.stringify(received):grabText(received));
    process.exit(0);
  }
  const token = process.env.CAPSULE_REGISTRY_TOKEN ?? process.env.AGENT_GO_REGISTRY_TOKEN;
  const expectedArg = optional('expected');
  const expected = expectedArg === 'absent' ? null : expectedArg;
  if (typeof expected === 'string') assertHash(expected);
  const distributionRef = () => {
    const ref = optional('ref') ?? (/^[a-f0-9]{64}$/.test(image()) ? 'latest' : image());
    assertDistributionRef(ref);
    return ref;
  };
  const capture = async (positionalRef?: string): Promise<SaveOptions> => {
    const requestedWorkspace=project();
    let workspace=requestedWorkspace;
    let selectedHarness = harness('harness');
    let session = optional('session');
    let workspaceAlias: string | undefined;
    let verifySelection: (()=>void) | undefined;
    let activeCaller;
    if(selfCapture){
      const candidate=selectCaller(selectedHarness,optional('caller-id'),workspace,process.argv.slice(2));
      workspace=candidate.workspace;session=candidate.session;selectedHarness=candidate.harness;
      workspaceAlias=candidate.workspaceAlias;activeCaller=candidate.caller;
    } else if (!session) {
      const sessions = await discoverSessions(workspace, {harness:selectedHarness,includeSkipped:true});
      if(!values.pick && sessions.length && sessions.every(row=>row.skipped))throw new Error(sessionList(sessions));
      let candidate;
      if(selector!==undefined)candidate=pickDiscovered(sessions,selector);
      else if (values.pick) {
        if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('--pick needs an interactive terminal');
        console.error(sessionList(sessions));
        const reader = createInterface({input:process.stdin,output:process.stderr});
        try {
          candidate=pickDiscovered(sessions,(await reader.question('Session number or ID prefix: ')).trim());
        } finally { reader.close(); }
      } else candidate=selectDiscovered(sessions,!!values['strict-single']);
      workspace=candidate.workspace;
      assertSessionUnchanged(candidate);
      workspaceAlias = candidate.association!=='runtime_workspace_roots' && candidate.nativeCwd !== workspace ? candidate.nativeCwd : undefined;
      const selected=candidate;
      verifySelection = () => assertSessionUnchanged(selected);
      selectedHarness = candidate.harness;
      session = candidate.session;
      if (!values.json && !process.stdout.isTTY) console.error(`Selected ${selectedHarness} session ${candidate.id} in ${workspace}`);
    }
    if (!selectedHarness) throw new Error('Pass --harness when supplying an explicit --session');
    if (positionalRef && optional('ref') && positionalRef !== optional('ref')) throw new Error('Conflicting save reference names');
    const ref = positionalRef ?? optional('ref') ?? workspaceReference(requestedWorkspace);
    assertDistributionRef(ref);
    return {
      ...capturePolicy, harness:selectedHarness, verifySelection, workspaceAlias, activeCaller, statCache, workspaceMode:mode, include, runtime:optional('runtime'), session:resolve(session),
      workspace, resources:optional('resources'), ref, parent:optional('parent'), view:optional('view'), leaf:optional('leaf'),
    };
  };
  const hasStoredRef = (value: string) => Boolean(value) && value !== '.' && value !== '..' && !/[/\\\x00-\x1f]/.test(value) && store.readRef(value) !== null;
  const here=!!(values.here||values['in-place']);
  if(here && (values.into||values.attach||values['isolated-state']))throw new Error('--here needs a live in-place restore');
  if((here||values['isolated-state'])&&!['open','load','eject'].includes(command))throw new Error('Desktop restore options apply to open, load, eject and switch');
  const restore=(id:string,target:Harness|undefined,legacyDirectory:string,boundWorkspace?:string)=>{
    if(values['isolated-state'] || command==='migrate')return load(store,id,legacyDirectory,target,loadOptions);
    return desktopRestore(store,id,target,boundWorkspace ?? project(),optional('into'),here||command==='eject',loadOptions);
  };
  let result: unknown;
  switch (command) {
    case 'doctor': { const report = doctor(store); result = report; if (!report.store.valid) process.exitCode = 1; break; }
    case 'serve': {
      const port = Number(optional('port') ?? 8787);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid TCP port');
      const server = serveRegistry(store,{hostname:optional('host'),port,
        readToken:process.env.CAPSULE_REGISTRY_READ_TOKEN ?? process.env.AGENT_GO_REGISTRY_READ_TOKEN,
        writeToken:process.env.CAPSULE_REGISTRY_WRITE_TOKEN ?? process.env.AGENT_GO_REGISTRY_WRITE_TOKEN});
      await server.ready;
      console.log(JSON.stringify({protocol:'capsule/registry/1',url:server.url}));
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
      if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names');
      const into = command === 'clone' ? (optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : required('into'))) : undefined;
      const target = harness('to') ?? harness('target');
      if (into && existsSync(into)) throw new Error('Destination already exists');
      const isStatic = /^https?:\/\//.test(image());
      if (isStatic && values.from) throw new Error('The archive URL already specifies the origin');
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
    case 'pack':
    case 'save': {
      const output = optional('output');
      if (command === 'pack' && !selfCapture && output && argument && !values.pick && !values['strict-single'] && !optional('session') && !optional('harness')) {
        const stored = Boolean(hasStoredRef(argument) || (/^[a-f0-9]{64}$/.test(argument) && existsSync(store.objectPath(argument))));
        let hasLiveSession = false;
        if (stored) {
          try { hasLiveSession = (await discoverSessions(project())).length > 0; } catch { hasLiveSession = false; }
        }
        if (stored && !hasLiveSession) {
          const archive = resolve(output);
          const bundle = await createBundle(store, argument, archive, optional('base'), shareOptions);
          result = {...bundle, ...(hasStoredRef(argument) ? {ref:argument} : {}), archive,
            openCommand:'cap open ' + shellWord(output)};
          break;
        }
      }
      const options = await capture(argument);
      const saved = save(store, options);
      const ref = options.ref!;
      const bundle = output ? await createBundle(store, saved.image, resolve(output), optional('base'), shareOptions) : undefined;
      result = {...saved, ref, source:{harness:options.harness,version:store.image(saved.image).harnessVersion,session:options.session,workspace:options.workspace},
        ...(output && bundle ? {archive:resolve(output), bundle} : {}),
        openCommand:'cap open ' + shellWord(output ?? ref) + (!output && optional('store') ? ' --store ' + shellWord(store.root) : ''),
        loadCommand:'capsule open ' + shellWord(ref) + (optional('store') ? ' --store ' + shellWord(store.root) : '')};
      break;
    }
    case 'distill': {
      const distilled = distill(store,image(),{ref:optional('ref'),workspaceMode:mode,include,turns:optional('turns'),leaf:optional('leaf'),maxToolOutputBytes:optional('max-tool-output-bytes')===undefined?undefined:Number(required('max-tool-output-bytes'))});
      const output = optional('output');
      if (output) {
        const archive = resolve(output);
        const bundle = await createBundle(store, distilled.image, archive, optional('base'), shareOptions);
        result = {...distilled, archive, bundle};
      } else result = distilled;
      break;
    }
    case 'open':
    case 'load': {
      if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names');
      const selectedTarget = harness('to') ?? harness('target');
      const openImage=async(id:string,destination:string)=>{
        if(workspaceHandoff)return attachAntigravityWorkspace(store,id,required('attach'),destination,conflict);
        const restored=await restore(id,selectedTarget,destination);
        return {...restored,resume:resumeCommand(restored,restored.image,store.root)};
      };
      const selector = argument ?? workspaceReference(project());
      if (/^https?:\/\//.test(selector)) {
        if (values.from) throw new Error('The archive URL already specifies the origin');
        const explicitInto = optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : undefined);
        if (explicitInto && existsSync(explicitInto)) throw new Error('Destination already exists');
        const received = await pullHub(store, selector, optional('ref'), expected);
        const destination = explicitInto ?? restoreDestination(received.ref ?? received.image);
        const opened = await openImage(received.image,destination);
        result = {...received, ...opened, restored:opened};
        break;
      }
      const isArchiveFile = (/\.(?:capsule|agb)$/i.test(selector) && !hasStoredRef(selector))
        || (command === 'open' && !hasStoredRef(selector) && existsSync(selector) && statSync(selector).isFile());
      if (isArchiveFile) {
        const explicitInto = optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : undefined);
        if (explicitInto && existsSync(explicitInto)) throw new Error('Destination already exists');
        const imported = await unbundle(store, resolve(selector), {ref:optional('ref'), expected});
        const destination = explicitInto ?? restoreDestination(optional('ref') ?? imported.image);
        const opened = await openImage(imported.image,destination);
        result = {...imported, ...opened, restored:opened};
        break;
      }
      const into = optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : restoreDestination(selector));
      result = await openImage(selector,into);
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
    case 'eject':
    case 'migrate': {
      const quickTarget = !values.target && !values.from && isHarness(optional('to'))
        ? harness('to')
        : (!values.to && !values.into && !values.from && isHarness(optional('target')) ? harness('target') : undefined);
      if (quickTarget) {
        if (argument && optional('session')) throw new Error('Select a saved image or a session to capture');
        let id=argument, boundWorkspace:string|undefined;
        if (!id) {
          const options=await capture();
          if (command==='eject' && !values.into && !values['isolated-state']) {
            boundWorkspace=options.workspace;
            options.localHandoff=true;
            options.statCache=false;
            options.workspaceMode='none';
            options.ref=optional('ref');
          }
          id=save(store,options).image;
        }
        const restored = await restore(id,quickTarget,optional('into') ?? restoreDestination(id),boundWorkspace);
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
        if (to.includes('://') && !to.startsWith('ssh://')) throw new Error('Use clone or open to restore from an HTTP endpoint');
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
  if(process.stdout.isTTY&&!values.json&&['pack','open','load','eject'].includes(command)){
    const output=result as {ref?:string;image:string;report?:{skippedExternalSymlinks?:string[]};source?:{harness:string;version?:string;workspace:string};restored?:ReturnType<typeof load>;session?:string;archive?:string;resume?:string};
    if(workspaceHandoff){
      const workspace=result as ReturnType<typeof attachAntigravityWorkspace>;
      console.log('✓ Attached Antigravity workspace resources in '+workspace.workspace);
      console.log('  Receipt  '+workspace.directory+'/recovery.json');
      console.log('→ '+workspace.resume);
    }else if(command==='pack'){
      console.log('✓ Packed capsule  '+(output.ref??output.image));
      if(output.source)console.log('  '+output.source.harness+' '+(output.source.version??'')+' · '+output.source.workspace);
      if(output.archive)console.log('  '+output.archive);
      const skipped=output.report?.skippedExternalSymlinks;
      if(skipped?.length)console.log('  Skipped '+skipped.length+' external symlink(s), e.g. '+JSON.stringify(skipped[0]));
      console.log('→ Continue with cap open '+shellWord(output.ref??output.image)+' --to <harness>');
    }else{
      const recovery=output.restored??result as ReturnType<typeof load>;
      const status='registration' in recovery ? (recovery.registration as {status:string}).status : undefined;
      console.log((status==='queued'?'… Queued for ': '✓ Restored ')+recovery.harness+' session  '+recovery.sessionId);
      console.log('  Workspace  '+recovery.workspace);
      console.log('  Recovery   '+recovery.directory+'/recovery.json');
      console.log('→ '+output.resume);
    }
  }else console.log(JSON.stringify(result, null, 2));
} catch (error) {
  const detail = scrubText(error instanceof Error ? error.message : String(error)).text;
  if (process.stderr.isTTY && !jsonErrors) {
    let message = detail;
    if (/^Attach (?:file\/directory )?conflict: /.test(detail))
      message = 'A file already exists at ' + detail.slice(detail.indexOf(': ') + 2) + '. Choose another folder or resolve the conflict and retry.';
    console.error('✗ ' + message);
  } else console.error(JSON.stringify({ error: detail }));
  process.exitCode = 1;
}
