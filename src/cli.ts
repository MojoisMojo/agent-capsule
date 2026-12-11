#!/usr/bin/env bun
import {isHarness,requireReceiver,restorableHarnesses} from './harnesses/catalog.ts';
import {grab,grabText,recentText} from './chat-pull.ts';
import {setupCapsule, setupText} from './host-setup.ts';
import {recentSessions} from './session-discovery.ts';
import {selectCaller} from './caller-selection.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {desktopRestore} from './desktop-restore.ts';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { resolveWorkspace, discoverSessions, sessionList, pickDiscovered, selectDiscovered, assertSessionUnchanged } from './session-discovery.ts';
import { storeDirectory, storePath as resolveStorePath, restoreDestination, resumeCommand, shellWord, workspaceReference } from './cli-paths.ts';
import {rememberCliRecent,cliRecentSelection} from './cli-recent.ts';
import {welcome,welcomeText} from './cli-welcome.ts';
import {helpText} from './cli-help.ts';
import {dshProfile as parseDshProfile} from './dsh-inbox.ts';
import {runInteractive,selectSession} from './cli-interactive.ts';
import {runBatchCommand} from './cli-batch.ts';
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
import {receivingProject as inspectReceivingProject} from './receiving-project.ts';


let jsonErrors = process.argv.slice(2).includes('--json');
try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Capsule requires Bun >=1.4');
  }
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean' }, watch: { type: 'boolean' }, sandbox: {type:'boolean'}, 'force-unknown':{type:'boolean'}, 'estimate-cas':{type:'boolean'}, 'no-tool-rewrite':{type:'boolean'} };
  for(const key of ['skills','dsh-desktop','pi','antigravity','include-ephemeral','strict-symlinks','prune-incoming','dry-run','public','here','in-place','isolated-state','pick','strict-single','verify-all','no-stat-cache','allow-active-caller-turn','retry-failed'])options[key]={type:'boolean'};
  options.include={type:'string',multiple:true};
  options.output = {type:'string',short:'o'};
  for (const key of ['out','workspace-mode','turns','max-tool-output-bytes','attach','on-conflict','deny-terms','bindings','host','port','from','expected','base','harness', 'runtime', 'session', 'workspace', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes', 'recovery', 'target-tools','caller-id','dsh-profile','last','resume']) {
    options[key] = { type: 'string' };
  }
  options.json={type:'boolean'};
  options.all={type:'boolean'};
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
  if (values.help || command==='help') { console.log(helpText(command==='help'?argument:command,!!values.all)); process.exit(0); }
  const batchMode=['migrate','eject'].includes(command)&&!!(values.all||values.last!==undefined||values.resume!==undefined);
  if((values.last!==undefined||values.resume!==undefined||values['retry-failed']||values.all)&&!batchMode)
    throw new Error('Batch selection uses cap migrate --all, --last N or --resume FILE. Full help: cap --help --all.');
  const interactiveTerminal=!values.json && process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY;
  // The plain file/URL short form gets the import picker. Explicit options keep their CLI semantics.
  const importInput=interactiveTerminal && ['load','open'].includes(command) && argument && positionals.length===2 && Object.keys(values).length===0 &&
    (/^https?:\/\//.test(argument) || /\.(?:capsule|agb)$/i.test(argument) && statSync(argument,{throwIfNoEntry:false})?.isFile()) ? argument:undefined;
  if (interactiveTerminal && (
    importInput!==undefined || (!command && process.argv.length===2) || (['save','pack'].includes(command) && !argument && process.argv.length===3) ||
    (['load','open'].includes(command) && !argument && process.argv.length===3) ||
    (['eject','migrate'].includes(command) && !argument && process.argv.length===3))) {
    await runInteractive({action:['save','pack'].includes(command)?'export':['load','open'].includes(command)?'import':undefined,input:importInput});
    process.exit(0);
  }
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
  const dshProfile=optional('dsh-profile')===undefined?undefined:parseDshProfile(optional('dsh-profile'));
  if(dshProfile && command!=='setup' && (!['open','load','grab','eject','migrate'].includes(command) ||
      (optional('to')??optional('target'))!=='dsh' || values['isolated-state']))
    throw new Error('--dsh-profile applies to setup or native migration with --to dsh.');
  if(command==='setup' && values['dsh-desktop'] && dshProfile==='web')throw new Error('Choose --dsh-desktop or --dsh-profile web.');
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
    if(isStoreTransfer&&!values.from&&isHarness(to)&&target&&target!==to)throw new Error('Conflicting --to and --target harness names');
    if(isStoreTransfer&&!values.from&&to&&!isHarness(to)&&!/[\\/]/.test(to)&&to!=='.'&&to!=='..')
      throw new Error('Unknown destination client. Choose '+restorableHarnesses.join(', ')+'. For a local Store, use an explicit path such as ./store.');
    if(to && (!isStoreTransfer || !values.from && isHarness(to)))requireReceiver(to);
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
  if(batchMode){
    const allowed=new Set(['all','last','resume','retry-failed','harness','to','target','workspace','into','store','json','dry-run','dsh-profile']);
    for(const key of Object.keys(values))if(!allowed.has(key))throw new Error('--'+key+' is not supported for batch migration.');
    if(argument||positionals.length!==1)throw new Error('Batch migration selects local conversations; omit image and session arguments.');
    if(values.to&&values.target)throw new Error('Choose one destination with --to HARNESS.');
    process.exit(await runBatchCommand({workspace:project(),harness:harness('harness'),target:harness(values.target?'target':'to'),
      into:optional('into'),store:optional('store'),profile:dshProfile,all:!!values.all,last:optional('last'),resume:optional('resume'),
      retryFailed:!!values['retry-failed'],dryRun:!!values['dry-run'],json:!!values.json,interactive:interactiveTerminal}));
  }
  if(command==='setup'){
    if(argument)throw new Error('Usage: cap setup');
    const setup=setupCapsule({antigravity:!!values.antigravity,skills:!!values.skills,dshDesktop:!!values['dsh-desktop'],pi:!!values.pi,dshProfile});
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
  const loadOptions = {attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],dshProfile,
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
  // A cancelled arrow-key picker must not create even an empty default store.
  let promptedSession:Awaited<ReturnType<typeof selectSession>>;
  if(values.pick && selector===undefined && command!=='grab'){
    if (!process.stdin.isTTY || !process.stderr.isTTY) throw new Error('--pick needs an interactive terminal');
    promptedSession=await selectSession(await discoverSessions(project(),{harness:harness('harness'),includeSkipped:true}));
    if(!promptedSession)process.exit(0);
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
    const received=await grab(store,argument,target,project(),{pick:selector,selected,dshProfile});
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
      const sessions = promptedSession?[promptedSession]:await discoverSessions(workspace, {harness:selectedHarness,includeSkipped:true});
      if(!values.pick && sessions.length && sessions.every(row=>row.skipped))throw new Error(sessionList(sessions));
      let candidate;
      if(promptedSession)candidate=promptedSession;
      else if(selector!==undefined)candidate=pickDiscovered(sessions,selector);
      else candidate=selectDiscovered(sessions,!!values['strict-single']);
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
  if((here||values['isolated-state'])&&!['open','load','eject','migrate'].includes(command))throw new Error('Desktop restore options apply to open, load, eject, migrate and switch');
  const restore=(id:string,target:Harness|undefined,legacyDirectory:string,boundWorkspace?:string)=>{
    if(values['isolated-state'])return load(store,id,legacyDirectory,target,loadOptions);
    const handoff=command==='eject'||command==='migrate';
    const into=optional('into'),destination=handoff&&into?inspectReceivingProject(into,store.root):undefined;
    if(destination?.existing)return desktopRestore(store,id,target,destination.project,undefined,true,
      {...loadOptions,attach:destination.project,onConflict:'skip-workspace'}).then(result=>({...result,workspaceScope:'history-only' as const}));
    const receivingProject=boundWorkspace??(handoff&&!here&&!optional('workspace')?store.image(store.resolve(id)).cwd:project());
    if(handoff&&!into&&!statSync(receivingProject,{throwIfNoEntry:false})?.isDirectory())
      throw new Error('The source project is unavailable. Use --here to receive in the current project, or --into NEW_PROJECT.');
    return desktopRestore(store,id,target,receivingProject,destination?.project??into,here||handoff,loadOptions)
      .then(result=>({...result,...(handoff?{workspaceScope:into?'workspace' as const:'history-only' as const}:{})}));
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
      const storedDigest=/^[a-f0-9]{64}$/.test(selector)&&existsSync(store.objectPath(selector));
      const isArchiveFile = (/\.(?:capsule|agb)$/i.test(selector) && !hasStoredRef(selector))
        || (command === 'open' && !storedDigest && !hasStoredRef(selector) && existsSync(selector) && statSync(selector).isFile());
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
      const quickTarget = !values.from && isHarness(optional('to'))
        ? harness('to')
        : (!values.to && !values.from && isHarness(optional('target')) ? harness('target') : undefined);
      if (quickTarget) {
        if (argument && optional('session')) throw new Error('Select a saved image or a session to capture');
        const receiving=values.into&&!values['isolated-state']?inspectReceivingProject(required('into'),store.root):undefined;
        let id=argument, boundWorkspace:string|undefined;
        if (!id) {
          const options=await capture();
          if ((!values.into||receiving?.existing) && !values['isolated-state']) {
            boundWorkspace=options.workspace;
            options.localHandoff=!receiving||receiving.project===options.workspace;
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
      // Remote publication uses the receiver's profile. Never forward local
      // profile paths or authentication/settings as remote load options.
      const native=!values['isolated-state'];
      const remoteLoadOptions=native?{rewriteBuiltins:loadOptions.rewriteBuiltins,
        ...(loadOptions.availableTargetTools?{availableTargetTools:loadOptions.availableTargetTools}:{}),
        ...(loadOptions.onConflict?{onConflict:loadOptions.onConflict}:{})}:loadOptions;
      const opts = {ref:optional('ref'),expected,into,target:targetHarness,native,loadOptions:remoteLoadOptions};
      if (from) {
        if (optional('to') || optional('session')) throw new Error('--from restores a remote SSH image locally');
        result = await pullSSH(store,from,image(),{...opts,into:resolve(into),...(dshProfile?{receiverDshProfile:dshProfile}:{})});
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
  if(process.stdout.isTTY&&!values.json&&['pack','open','load','eject','migrate'].includes(command)){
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
      const remote=recovery as typeof recovery & {status?:string;sshResume?:string;resume?:string;recovery?:string;launcher?:{message?:string};workspaceScope?:string;codexIndex?:{status:string}};
      const status='registration' in recovery ? (recovery.registration as {status:string}).status : undefined;
      const pending=remote.status==='pending'||remote.codexIndex&&remote.codexIndex.status!=='indexed';
      console.log((status==='queued'?'… Queued for ': pending?'… Listing pending for ':remote.status==='prepared'?'✓ Prepared ':'✓ Restored ')+recovery.harness+' session  '+recovery.sessionId);
      console.log('  Workspace  '+recovery.workspace);
      console.log('  Recovery   '+(remote.recovery??recovery.directory+'/recovery.json'));
      if(remote.workspaceScope)console.log('  Scope      '+remote.workspaceScope);
      if(remote.launcher?.message)console.log('  '+remote.launcher.message);
      console.log('→ '+(remote.sshResume??output.resume??remote.resume));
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
