#!/usr/bin/env bun
import {isHarness,registeredHarnesses,requireReceiver,restorableHarnesses} from './harnesses/catalog.ts';
import {grab,grabText,recentText} from './chat-pull.ts';
import {setupCapsule, setupText} from './host-setup.ts';
import {dshProfile} from './dsh-inbox.ts';
import {recentSessions} from './session-discovery.ts';
import {selectCaller} from './caller-selection.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {desktopRestore} from './desktop-restore.ts';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { resolveWorkspace, discoverSessions, sessionList, pickDiscovered, selectDiscovered, assertSessionUnchanged, type DiscoveredSession } from './session-discovery.ts';
import { storeDirectory, storePath as resolveStorePath, restoreDestination, resumeCommand, shellWord, workspaceReference } from './cli-paths.ts';
import {mainHelp,allHelp,commandHelp} from './cli-help.ts';
import {filterSessions,isMainSession,sessionsText} from './cli-sessions.ts';
import {listStoredImages,imagesText} from './cli-images.ts';
import {rememberCliRecent,cliRecentSelection} from './cli-recent.ts';
import {welcome,welcomeText} from './cli-welcome.ts';
import { doctor } from './doctor.ts';
import { setTimeout } from 'node:timers/promises';
import {assertReceivingProject,captureReceivingProject,receivingProject} from './receiving-project.ts';
import { existsSync, statSync } from 'node:fs';
import { assertDistributionRef } from './distribution.ts';
import {buildHub,pullHub} from './static-hub.ts';
import { createBundle, unbundle } from './bundle.ts';
import { serveRegistry, pushRegistry, pullRegistry } from './registry.ts';
import { serveSSHStdio, syncSSH, pullSSH, type TransferResult } from './ssh.ts';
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

let jsonErrors = process.argv.slice(2).includes('--json');
try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Capsule requires Bun >=1.4');
  }
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean' }, watch: { type: 'boolean' }, sandbox: {type:'boolean'}, 'force-unknown':{type:'boolean'}, 'estimate-cas':{type:'boolean'}, 'no-tool-rewrite':{type:'boolean'}, all:{type:'boolean',short:'a'} };
  for(const key of ['skills','dsh-desktop','pi','antigravity','include-ephemeral','strict-symlinks','prune-incoming','dry-run','public','here','in-place','isolated-state','pick','strict-single','verify-all','no-stat-cache','allow-active-caller-turn'])options[key]={type:'boolean'};
  options.include={type:'string',multiple:true};
  options.output = {type:'string',short:'o'};
  options.input = {type:'string',short:'i'};
  options.limit = {type:'string',short:'n'};
  options['include-internal'] = {type:'boolean'};
  // sessions may inspect several directories; every other command accepts one.
  options.workspace = {type:'string',multiple:true};
  for (const key of ['out','workspace-mode','turns','max-tool-output-bytes','attach','on-conflict','deny-terms','bindings','host','port','from','expected','base','harness', 'runtime', 'session', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes', 'recovery', 'target-tools','caller-id','grep','dsh-profile']) {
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
  // commit/open remain hidden aliases for the previous transitional names.
  const command = verb==='switch'?'eject':verb==='mv'?'move':verb==='commit'?'save':verb==='open'?'load':verb;
  if (values.help) {
    console.log(verb === undefined ? (values.all ? allHelp : mainHelp) : commandHelp(command));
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
  const optional = (name: string) => {
    const value = values[name];
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && typeof value.at(-1) === 'string') return value.at(-1) as string;
    return undefined;
  };
  const harness = (name: string): Harness | undefined => {
    const value = optional(name);
    if (value !== undefined && !isHarness(value)) throw new Error(`Invalid --${name}`);
    return value;
  };
  const requestedDshProfile = optional('dsh-profile') === undefined ? undefined : dshProfile(optional('dsh-profile'));
  if (requestedDshProfile !== undefined) {
    const to=optional('to');
    const receivingTarget=to?.startsWith('ssh://')?optional('target'):to??optional('target');
    if (command === 'setup' && values['dsh-desktop'])
      throw new Error('Choose --dsh-desktop or --dsh-profile ' + requestedDshProfile);
    if(command!=='setup' && (!['load','move','eject','migrate'].includes(command)||values['isolated-state']||receivingTarget!=='dsh'))
      throw new Error('--dsh-profile applies to setup or native migration with --to dsh');
  }
  // Reject a gated native target before creating a store, fetching a bundle,
  // saving a new ref, touching a workspace or submitting a desktop job.
  const workspaceHandoff=command==='load' && !!optional('attach') &&
    (optional('to') ?? optional('target'))==='antigravity';
  if(workspaceHandoff && (values['isolated-state'] || values['no-tool-rewrite'] || values['target-tools'] || optional('on-conflict')==='skip-workspace'))
    throw new Error('Antigravity workspace handoff installs skills and rules. Use --on-conflict fail or backup.');
  if(!workspaceHandoff && ['load','grab','clone','eject','migrate','move'].includes(command)){
    const target=optional('target');
    if(target)requireReceiver(target);
    const to=optional('to');
    const isStoreTransfer=command==='eject'||command==='migrate';
    if(isStoreTransfer&&!values.from&&isHarness(to)&&target&&target!==to)throw new Error('Conflicting --to and --target harness names');
    if(isStoreTransfer&&!values.from&&to&&!isHarness(to)&&!/[\\/]/.test(to)&&to!=='.'&&to!=='..')
      throw new Error('Unknown destination client. Choose '+restorableHarnesses.join(', ')+'. For a local Store, use an explicit path such as ./store.');
    if(command==='move' && to && target && to!==target)throw new Error('Conflicting --to and --target harness names');
    if(command==='move' && to && !isHarness(to))
      throw new Error('Unknown destination client. Choose '+restorableHarnesses.join(', ')+'.');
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
    const setup=setupCapsule({antigravity:!!values.antigravity,skills:!!values.skills,dshDesktop:!!values['dsh-desktop'],pi:!!values.pi,dshProfile:requestedDshProfile});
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
  const workspaceArgs = Array.isArray(values.workspace) ? values.workspace as string[] : [];
  if (workspaceArgs.length > 1 && command !== 'sessions')
    throw new Error('--workspace may be repeated only with sessions');
  if (command === 'sessions') {
    if (argument) throw new Error('Usage: cap sessions [-a] [--harness <id>] [--workspace <DIR>] [--grep <text>] [-n <count>] [--include-internal]');
    if (values.all && workspaceArgs.length) throw new Error('Use either -a or --workspace, not both');
    const harnessFilter=harness('harness');
    const all=!!values.all;
    const targets=all?[]:workspaceArgs.length?workspaceArgs.map(dir=>resolveWorkspace(dir).workspace):[project()];
    const limit=optional('limit')===undefined?(all?20:10):Number(optional('limit'));
    if(!Number.isInteger(limit)||limit<1)throw new Error('-n count must be a positive integer');
    // Scan newest files first and stop after a bounded number of valid rows.
    // This keeps a large native history directory responsive.
    const scanCap=500;
    const scope=(workspace:string)=>({workspace,...(harnessFilter?{harness:harnessFilter}:{})});
    let candidates:DiscoveredSession[];
    let scanLimited=false;
    if(all){
      candidates=await recentSessions(undefined,scanCap,harnessFilter?{harness:harnessFilter}:undefined,{includeSkipped:true});
      scanLimited=candidates.length===scanCap;
    }else{
      const batches=await Promise.all(targets.map(workspace=>recentSessions(undefined,scanCap,scope(workspace),{includeSkipped:true})));
      scanLimited=batches.some(batch=>batch.length===scanCap);
      const seen=new Set<string>();
      candidates=batches.flat().filter(row=>{
        const key=JSON.stringify([row.harness,row.workspace,row.id]);
        if(seen.has(key))return false;
        seen.add(key);
        return true;
      }).sort((a,b)=>(b.updatedAtMs??b.completedAtMs)-(a.updatedAtMs??a.completedAtMs));
    }
    const includeInternal=!!values['include-internal'];
    const rows=filterSessions(candidates,{grep:optional('grep')},includeInternal);
    const shown=rows.slice(0,limit);
    rememberCliRecent(shown);
    const truncated=rows.length>shown.length||scanLimited;
    const multiProject=all||targets.length>1;
    if(values.json)console.log(JSON.stringify({workspace:all?undefined:targets.length===1?targets[0]:targets,workspaces:targets,all,limit,includeInternal,total:rows.length,truncated,scanLimited,
      sessions:shown.map((row,index)=>({...row,index:index+1,status:row.skipped?'skipped':'ready'}))},null,2));
    else console.log(sessionsText(shown,{all:multiProject,total:rows.length,truncated,scanLimited}));
    process.exit(0);
  }
  const image = () => { if (!argument) throw new Error('Image or ref is required'); return argument; };
  if ((values['no-tool-rewrite'] || optional('target-tools')) && !['load','migrate','eject','clone'].includes(command)) {
    throw new Error('--no-tool-rewrite and --target-tools apply to load, eject and migrate');
  }
  if(values.public && !['push','pack','save','export','distill'].includes(command) && !(command==='bundle' && argument==='create'))throw new Error('--public applies to push, pack, save -o, export, distill or bundle create');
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
  if((conflict||values.attach)&&(!['load','clone'].includes(command)||!values.attach))throw new Error('Overlay options require load or clone --attach');
  const loadOptions = {attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],
    ...(requestedDshProfile?{dshProfile:requestedDshProfile}:{}),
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
  if (command === 'images') {
    if (argument) throw new Error('Usage: cap images [--store <DIR>] [--json]');
    const rows = listStoredImages(store);
    console.log(values.json ? JSON.stringify({images: rows}, null, 2) : imagesText(rows));
    process.exit(0);
  }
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
  // Resolve the compact session selector used by sessions/commit/move. A
  // number refers to the list printed by `cap sessions` in this terminal; an
  // ID prefix is resolved against the current project (including worktrees).
  const resolveSession = async (selectorArg?: string): Promise<DiscoveredSession> => {
    if (selectorArg !== undefined && /^[1-9]\d*$/.test(selectorArg)) return cliRecentSelection(Number(selectorArg));
    const workspace = project();
    const rows = (await discoverSessions(workspace, {harness: harness('harness'), includeSkipped: true}))
      .filter(isMainSession);
    if (selectorArg === undefined) return selectDiscovered(rows, false);
    const matches = rows.filter(row => row.id.startsWith(selectorArg));
    if (matches.length !== 1) throw new Error(matches.length ? 'Ambiguous session ID prefix' : 'No session matches selection');
    if(matches[0].skipped)throw new Error('Session skipped: '+matches[0].skipped);
    return matches[0];
  };
  const optionsFor = (selected: DiscoveredSession, ref?: string): SaveOptions => {
    const workspace = selected.workspace;
    const workspaceAlias = selected.association !== 'runtime_workspace_roots' && selected.nativeCwd !== workspace
      ? selected.nativeCwd : undefined;
    if (ref !== undefined) assertDistributionRef(ref);
    return {
      ...capturePolicy, harness: selected.harness, verifySelection: () => assertSessionUnchanged(selected),
      workspaceAlias, statCache, workspaceMode: mode, include, runtime: optional('runtime'), session: selected.session,
      workspace, resources: optional('resources'), parent: optional('parent'), view: optional('view'), leaf: optional('leaf'),
      ...(ref !== undefined ? {ref} : {}),
    };
  };
  const saveOptionsFor = async (selectorArg: string | undefined, ref: string): Promise<SaveOptions> => {
    assertDistributionRef(ref);
    if (optional('session') !== undefined) {
      const selectedHarness = harness('harness');
      if (!selectedHarness) throw new Error('Pass --harness when supplying an explicit --session');
      return {...capturePolicy, harness: selectedHarness, statCache, workspaceMode: mode, include, runtime: optional('runtime'),
        session: resolve(required('session')), workspace: project(), resources: optional('resources'), ref,
        parent: optional('parent'), view: optional('view'), leaf: optional('leaf')};
    }
    return optionsFor(await resolveSession(selectorArg), ref);
  };
  const hasStoredRef = (value: string) => Boolean(value) && value !== '.' && value !== '..' && !/[/\\\x00-\x1f]/.test(value) && store.readRef(value) !== null;
  const here=!!(values.here||values['in-place']);
  if(here && (values.into||values.attach||values['isolated-state']))throw new Error('--here needs a live in-place restore');
  if((here||values['isolated-state'])&&!['load','eject','migrate'].includes(command))throw new Error('Desktop restore options apply to load, eject and switch');
  const handoffDestination=()=>{
    if(!values.into||values['isolated-state'])return;
    const destination=receivingProject(required('into'),store.root);
    return {...destination,proof:destination.existing?captureReceivingProject(destination.project,store.root):undefined};
  };
  const restore=async(id:string,target:Harness|undefined,legacyDirectory:string,boundWorkspace?:string,destination?:ReturnType<typeof handoffDestination>)=>{
    if(values['isolated-state'])return load(store,id,legacyDirectory,target,loadOptions);
    if(destination?.proof){
      assertReceivingProject(destination.proof,store.root);
      const result=await desktopRestore(store,id,target,destination.project,undefined,true,
        {...loadOptions,attach:destination.project,onConflict:'skip-workspace'});
      return {...result,workspaceScope:'history-only' as const};
    }
    const handoff=command==='eject'||command==='migrate';
    const workspace=boundWorkspace??(handoff&&!here&&!optional('workspace')?store.image(store.resolve(id)).cwd:project());
    if(handoff&&!values.into&&!statSync(workspace,{throwIfNoEntry:false})?.isDirectory())
      throw new Error('The source project is unavailable. Use --here to receive in the current project, or --into NEW_PROJECT.');
    const result=await desktopRestore(store,id,target,workspace,destination?.project??optional('into'),here||handoff,loadOptions);
    return {...result,...(handoff?{workspaceScope:values.into?'workspace' as const:'history-only' as const}:{})};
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
    case 'push': {
      const target=required('to');
      if(/^https?:\/\//.test(target)){
        result=await pushRegistry(store,image(),target,distributionRef(),{token,expected,...shareOptions});
        break;
      }
      if(shareOptions.public||shareOptions.denyTerms)throw new Error('--public and --deny-terms apply to HTTP registry pushes');
      const ref=optional('ref') ?? (/^[a-f0-9]{64}$/.test(image())?undefined:image());
      if(target.startsWith('ssh://')){
        result=await syncSSH(store,target,image(),{ref,expected});
        break;
      }
      if(expected!==undefined&&ref===undefined)throw new Error('--expected requires --ref');
      if(!/[\\/]/.test(target)&&target!=='.'&&target!=='..')
        throw new Error('Unknown destination client or path. Choose '+restorableHarnesses.join(', ')+', or use an explicit local path such as ./store.');
      const destination=new Store(resolve(target));
      if(expected!==undefined&&destination.readRef(ref!)!==expected)throw new Error('Ref changed concurrently');
      result=sync(store,destination,image(),ref);
      break;
    }
    case 'hub': {
      if(argument!=='build') throw new Error('Use hub build [REF ...] --out DIRECTORY');
      result = await buildHub(store,required('out'),positionals.slice(2),shareOptions.denyTerms);
      break;
    }
    case 'pull': {
      const source=required('from');
      const ref=optional('ref') ?? (/^[a-f0-9]{64}$/.test(image())?undefined:image());
      if(/^https?:\/\//.test(source)){
        result=await pullRegistry(store,image(),source,distributionRef(),{token,expected});
      }else if(source.startsWith('ssh://')){
        result=await pullSSH(store,source,image(),{ref,expected});
      }else{
        if(expected!==undefined&&ref===undefined)throw new Error('--expected requires --ref');
        const from=new Store(resolve(source));
        if(expected!==undefined&&store.readRef(ref!)!==expected)throw new Error('Ref changed concurrently');
        result=sync(from,store,image(),ref);
      }
      break;
    }
    case 'clone': {
      if (values.to && values.target && values.to !== values.target) throw new Error('Conflicting --to and --target harness names');
      const into = optional('into') ?? (values.attach ? defaultAttachDestination(required('attach')) : required('into'));
      const target = harness('to') ?? harness('target');
      if (into && existsSync(into)) throw new Error('Destination already exists');
      const isStatic = /^https?:\/\//.test(image());
      if (isStatic && values.from) throw new Error('The archive URL already specifies the origin');
      const received = isStatic ? await pullHub(store,image(),optional('ref'),expected)
        : await pullRegistry(store,image(),required('from'),distributionRef(),{token,expected});
      const restored = load(store,received.image,into,target,loadOptions);
      result = {...received,restored,resume:resumeCommand(restored,restored.image,store.root)};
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
      if (positionals.length > 3) throw new Error('Usage: cap save [1|id] <name> [-o <file.capsule>]');
      const name = positionals[2] ?? argument;
      if (!name) throw new Error('Usage: cap save [1|id] <name> [-o <file.capsule>]');
      const selectorArg = positionals[2] !== undefined ? argument : undefined;
      const output = optional('output') ?? optional('out');
      if (optional('base') !== undefined && !output) throw new Error('--base requires -o/--out');
      const options = await saveOptionsFor(selectorArg, name);
      const saved = save(store, options);
      const bundle = output ? await createBundle(store, saved.image, resolve(output), optional('base'), shareOptions) : undefined;
      result = {name, ref: name, ...saved,
        ...(output && bundle ? {archive: resolve(output), bundle} : {}),
        source: {harness: options.harness, version: store.image(saved.image).harnessVersion,
          session: options.session, workspace: options.workspace},
        openCommand: 'cap load ' + shellWord(output ?? name),
        loadCommand: 'capsule load ' + shellWord(name)};
      break;
    }
    case 'move': {
      const target = harness('to');
      if (!target) throw new Error('Usage: cap move [1|id] --to <id>');
      if (positionals.length > 2) throw new Error('Usage: cap move [1|id] --to <id>');
      const selected = await resolveSession(argument);
      const destination=handoffDestination();
      const options=optionsFor(selected);
      if(destination?.existing)options.workspaceMode='none';
      const saved=save(store,options);
      const restored=await restore(saved.image,target,restoreDestination(saved.image),selected.workspace,destination);
      result = {image: saved.image, restored, resume: resumeCommand(restored, restored.image, store.root)};
      break;
    }
    case 'pack':
    case 'export': {
      const output = optional('output') ?? optional('out');
      if (command === 'export') {
        if (!argument) throw new Error('Usage: cap export <name> -o <file.capsule>');
        if (!output) throw new Error('Missing -o/--out for cap export');
        if (!hasStoredRef(argument) && !(/^[a-f0-9]{64}$/.test(argument) && existsSync(store.objectPath(argument))))
          throw new Error('Image not found: ' + argument + '. Use cap save first.');
        const archive = resolve(output);
        const bundle = await createBundle(store, argument, archive, optional('base'), shareOptions);
        result = {name: argument, ref: argument, image: store.resolve(argument), archive, bundle,
          openCommand: 'cap load ' + shellWord(output)};
        break;
      }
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
            openCommand:'cap load ' + shellWord(output)};
          break;
        }
      }
      const options = await capture(argument);
      const saved = save(store, options);
      const ref = options.ref!;
      const bundle = output ? await createBundle(store, saved.image, resolve(output), optional('base'), shareOptions) : undefined;
      result = {...saved, ref, source:{harness:options.harness,version:store.image(saved.image).harnessVersion,session:options.session,workspace:options.workspace},
        ...(output && bundle ? {archive:resolve(output), bundle} : {}),
        openCommand:'cap load ' + shellWord(output ?? ref) + (!output && optional('store') ? ' --store ' + shellWord(store.root) : ''),
        loadCommand:'capsule load ' + shellWord(ref) + (optional('store') ? ' --store ' + shellWord(store.root) : '')};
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
    case 'import': {
      const input = optional('input') ?? argument;
      if (!input) throw new Error('Usage: cap import <file.capsule>');
      if (values.to || values.target || values.into || values.attach || values['isolated-state'])
        throw new Error('cap import imports only; use cap load to restore an image');
      if (optional('input') && argument && resolve(argument) !== resolve(optional('input')!)) throw new Error('Conflicting import inputs');
      const archive = resolve(input);
      if (!existsSync(archive)) throw new Error('Archive not found: ' + archive + '. Use cap load to continue an image.');
      const imported = await unbundle(store, archive, {ref: optional('ref'), expected, autoRef:true});
      result = {...imported, archive};
      break;
    }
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
        || (!storedDigest && !hasStoredRef(selector) && existsSync(selector) && statSync(selector).isFile());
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
        const receiving=handoffDestination();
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
        const restored = await restore(id,quickTarget,optional('into') ?? restoreDestination(id),boundWorkspace,receiving);
        result = {image:restored.image, restored, resume:resumeCommand(restored,restored.image,store.root)};
        break;
      }
      const into = required('into');
      if (argument && optional('session')) throw new Error('Select a saved image or a session to capture');
      const targetHarness = harness('target');
      const from = optional('from');
      const native=!values['isolated-state'];
      // The receiver owns the profile and workspace. Only send conversion settings.
      const opts = {ref:optional('ref'),expected,into,target:targetHarness,native,
        ...(requestedDshProfile?{receiverDshProfile:requestedDshProfile}:{}),
        loadOptions:{rewriteBuiltins:loadOptions.rewriteBuiltins,availableTargetTools:loadOptions.availableTargetTools}};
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
  if(process.stdout.isTTY&&!values.json&&['pack','save','export','load','import','eject','move'].includes(command)){
    const output=result as {name?:string;ref?:string;image:string;report?:{skippedExternalSymlinks?:string[]};source?:{harness:string;version?:string;workspace:string};restored?:ReturnType<typeof load>;session?:string;archive?:string;resume?:string};
    const received=(result as TransferResult).restored;
    if(received?.recovery){
      console.log((received.status??'restored')+'  '+received.harness+' session  '+received.sessionId);
      console.log('  Workspace  '+received.workspace);
      console.log('  Recovery   '+received.recovery);
      if(received.launcher?.message)console.log(received.launcher.message);
      if(received.codexIndex?.message)console.log(received.codexIndex.message);
      if(received.sshResume??received.resume)console.log('→ '+(received.sshResume??received.resume));
    }else if(workspaceHandoff){
      const workspace=result as ReturnType<typeof attachAntigravityWorkspace>;
      console.log('✓ Attached Antigravity workspace resources in '+workspace.workspace);
      console.log('  Receipt  '+workspace.directory+'/recovery.json');
      console.log('→ '+workspace.resume);
    }else if(command==='save'){
      const name=output.name??output.ref??output.image;
      console.log('✓ Saved image '+name+'  '+output.image.slice(0,12));
      if(output.archive)console.log('  '+output.archive);
      console.log('→ Continue with cap load '+shellWord(output.archive??name)+' --to <harness>');
    }else if(command==='export'){
      const name=output.name??output.ref??output.image;
      console.log('✓ Exported '+name);
      if(output.archive)console.log('  '+output.archive);
      console.log('→ Continue with cap load '+shellWord(output.archive??name)+' --to <harness>');
    }else if(command==='import'&&output.archive){
      console.log('✓ Imported '+output.archive);
      console.log('  Image  '+(output.ref??output.image.slice(0,12)));
      console.log('→ Continue with cap load '+shellWord(output.ref??output.image)+' --to <harness>');
    }else if(command==='pack'){
      console.log('✓ Packed capsule  '+(output.ref??output.image));
      if(output.source)console.log('  '+output.source.harness+' '+(output.source.version??'')+' · '+output.source.workspace);
      if(output.archive)console.log('  '+output.archive);
      const skipped=output.report?.skippedExternalSymlinks;
      if(skipped?.length)console.log('  Skipped '+skipped.length+' external symlink(s), e.g. '+JSON.stringify(skipped[0]));
      console.log('→ Continue with cap load '+shellWord(output.ref??output.image)+' --to <harness>');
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
