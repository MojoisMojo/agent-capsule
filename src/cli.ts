#!/usr/bin/env bun
import {version} from '../package.json' with {type:'json'};
import {isHarness,registeredHarnesses,requireReceiver,restorableHarnesses} from './harnesses/catalog.ts';
import {grab,grabText,recentText} from './chat-pull.ts';
import {integrationsCurrent,setupCapsule,setupText} from './host-setup.ts';
import {dshProfile} from './dsh-inbox.ts';
import {selectCaller} from './caller-selection.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {desktopRestore,restoreCollection} from './desktop-restore.ts';
import {cliVerb,parseCliArgs,validateFlags,CliUsageError} from './cli-args.ts';
import { join, resolve } from 'node:path';
import {homedir} from 'node:os';
import {selectMembers,chooseReceiver,selectMany,customizeCapture,selectCliSession,browseSessionsInteractive} from './cli-selection.ts';
import {hasStoredRef,loadSource} from './load-source.ts';
import {commandVerb,capturesCaller,saveUsage} from './command-verbs.ts';
import {isCancelled,confirmCapture,type Preview} from './cli-confirm.ts';
import {CliProgress} from './cli-progress.ts';
import {resultText} from './cli-result.ts';
import {progress} from './progress.ts';
import { resolveWorkspace, discoverSessions, assertSessionUnchanged, type DiscoveredSession } from './session-discovery.ts';
import { defaultSaveRef, unusedRef, storeDirectory, storePath as resolveStorePath, restoreDestination, resumeCommand, shellWord, workspaceReference } from './cli-paths.ts';
import * as render from './cli-render.ts';
import {terminal,displayText,type Display} from './cli-ui.ts';
import {renderMainHelp,commandHelp} from './cli-help.ts';
import {querySessions,sessionsText,selectedSessionsText} from './cli-sessions.ts';
import {listStoredImages,imagesText} from './cli-images.ts';
import {refreshCliSelection,rememberCliRecent} from './cli-recent.ts';
import {welcome,welcomeText} from './cli-welcome.ts';
import { doctor } from './doctor.ts';
import { setTimeout } from 'node:timers/promises';
import {handoffCapture,localHandoff} from './cli-handoff.ts';
import { existsSync, statSync } from 'node:fs';
import { assertDistributionRef } from './distribution.ts';
import {buildHub,pullHub} from './static-hub.ts';
import { createBundle, unbundle } from './bundle.ts';
import {listRemotes,resolveTarget,updateRemote} from './remotes.ts';
import {transferImage,transferRef} from './image-transfer.ts';
import { serveRegistry, pullRegistry } from './registry.ts';
import { serveSSHStdio, syncSSH, pullSSH, handoffSSH } from './ssh.ts';
import { assertHash, Store, sync } from './store.ts';
import { save, saveCollection, load, fork, type SaveOptions } from './image.ts';
import type { Harness } from './types.ts';
import {callerError,errorDetail,errorText,setupError,usageErrorText,type ArchiveAttempt} from './cli-error.ts';
import {collectStore} from './gc.ts';
import {defaultAttachDestination,type ConflictAction} from './attach.ts';
import {distill} from './distill.ts';
import {inspectImage,diffImages} from './inspect.ts';
import {auditShare,readDenyTerms} from './share-audit.ts';
import {withBundle} from './bundle-view.ts';
import {preflightExternal} from './external-services.ts';
import {workspaceGit} from './tree.ts';
import {workspaceModes,type WorkspaceMode} from './workspace-mode.ts';
import { planWorkspace } from './plan.ts';
import { rebuildFromRecovery } from './rebuild.ts';
import {offerUpdate} from './cli-update.ts';
import {checkUpdate,setupUpdateNotice,startUpdateNotifier,updateText} from './update-notifier.ts';

// A forced exit can truncate large writes to a pipe in Node.
function printOutput(value:string){
  return new Promise<void>((done,fail)=>process.stdout.write(value+'\n',error=>error?fail(error):done()));
}

let activeCommand=commandVerb(process.argv[2]);
let jsonErrors = process.argv.slice(2).includes('--json');
let interactive = process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY && !process.env.CI;
let feedback:CliProgress|undefined;
let archiveAttempt:ArchiveAttempt|undefined;
try {
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Capsule requires Bun >=1.4');
  }
  activeCommand=commandVerb(cliVerb(process.argv.slice(2)));
  const {values,positionals,selector,tokens,wizard}=parseCliArgs(process.argv.slice(2));
  jsonErrors = Boolean(values.json);
  const selfCapture=!!values['allow-active-caller-turn'];
  interactive &&= !jsonErrors && !selfCapture;
  const out=terminal(process.stdout,jsonErrors||selfCapture);
  const err=terminal(process.stderr,jsonErrors||selfCapture);
  // Preserve the machine receipt verbatim. Human summaries are built
  // only for terminals, from the same result and without another scan.
  const report=<T>(value:T,format:(value:T,view:Display)=>string)=>
    out.columns?format(value,out):JSON.stringify(value,null,2);
  const [verb, argument] = positionals;
  // commit/open remain hidden aliases for the previous transitional names.
  const command = activeCommand = commandVerb(verb);
  if(command!=='update' && command!=='setup')startUpdateNotifier({version});
  if (values.help && !verb)validateFlags(command,argument,tokens.filter(t=>t.kind!=='option'||!['help','all'].includes(t.name)));
  if (values.help) {
    await printOutput((verb === undefined ? renderMainHelp({...out,all:!!values.all}) : commandHelp(command,!!values.all,out.columns,out.color)).trimEnd());
    process.exit(0);
  }
  validateFlags(command,argument,tokens);
  if (values.version || command === 'version') {
    if ((verb !== undefined && command !== 'version') || argument !== undefined)
      throw new CliUsageError('Usage: cap --version [--json]');
    await printOutput(values.json ? JSON.stringify({version}) : version);
    process.exit(0);
  }
  if (!command) {
    const card = welcome();
    console.log(values.json ? JSON.stringify(card) : welcomeText(card,out));
    process.exit(0);
  }
  if (command === 'transport-stdio') { await serveSSHStdio(); process.exit(0); }
  const required = (name: string): string => {
    const value = values[name];
    if (typeof value !== 'string' || !value) throw new CliUsageError(`Missing --${name}`);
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
    if (value !== undefined && !isHarness(value)) throw new CliUsageError(`Invalid --${name}`);
    return value;
  };
  if(values.host!==undefined && command!=='serve' && command!=='move')
    throw new CliUsageError('--host requires move or serve');
  if(values.image!==undefined){
    if(command!=='move')throw new CliUsageError('--image selects a saved image for move');
    if(argument!==undefined || values.pick || values['strict-single'] || values.session!==undefined || values.harness ||
      values['workspace-mode'] || values.include || values['include-ephemeral'] || values['allow-active-caller-turn'])
      throw new CliUsageError('Select a saved image or a session to capture');
  }
  const requestedDshProfile = optional('dsh-profile') === undefined ? undefined : dshProfile(optional('dsh-profile'));
  if (requestedDshProfile !== undefined) {
    const to=optional('to');
    const receivingTarget=to?.startsWith('ssh://')?optional('target'):to??optional('target');
    if(command!=='setup' && (!['load','move','eject','migrate'].includes(command)||values['isolated-state']||receivingTarget!=='dsh'))
      throw new CliUsageError('--dsh-profile applies to setup or native migration with --to dsh');
  }
  // Reject a gated native target before creating a store, fetching a bundle,
  // saving a new ref, touching a workspace or submitting a desktop job.
  const workspaceHandoff=command==='load' && !!optional('attach') &&
    (optional('to') ?? optional('target'))==='antigravity';
  if(workspaceHandoff && (values['isolated-state'] || values['no-tool-rewrite'] || values['target-tools'] || optional('on-conflict')==='skip-workspace'))
    throw new CliUsageError('Antigravity workspace handoff installs skills and rules. Use --on-conflict fail or backup.');
  if(!workspaceHandoff && ['load','grab','clone','eject','migrate','move'].includes(command)){
    const target=optional('target');
    if(target)requireReceiver(target);
    const to=optional('to');
    const isStoreTransfer=command==='eject'||command==='migrate';
    if(isStoreTransfer&&!values.from&&isHarness(to)&&target&&target!==to)throw new CliUsageError('Conflicting --to and --target harness names');
    if(isStoreTransfer&&!values.from&&to&&!isHarness(to)&&!/[\\/]/.test(to)&&to!=='.'&&to!=='..')
      throw new CliUsageError('Unknown destination harness. Choose '+restorableHarnesses.join(', ')+'. For a local Store, use an explicit path such as ./store.');
    if(command==='move' && to && target && to!==target)throw new CliUsageError('Conflicting --to and --target harness names');
    if(command==='move' && to && !isHarness(to))
      throw new CliUsageError('Unknown destination harness. Choose '+restorableHarnesses.join(', ')+'.');
    if(to && (!isStoreTransfer || !target && !values.from && isHarness(to)))requireReceiver(to);
  }
  if (values.pick && values['strict-single']) throw new CliUsageError('Select either --pick or --strict-single');
  if ((values.pick || values['strict-single']) && (values.session!==undefined || !['sessions','save','move','pack','migrate','eject','sync','grab','load'].includes(command))) {
    throw new CliUsageError('--pick and --strict-single apply to session discovery');
  }
  if((values.pick || values['strict-single']) && (argument && ['eject','migrate','sync'].includes(command) || values.from))
    throw new CliUsageError('Select a saved image or a session to capture');
  if(values.pick && selector===undefined && !interactive)throw new CliUsageError('--pick needs an interactive terminal or an explicit session number or ID');
  if(optional('caller-id')&&!selfCapture)throw new CliUsageError('--caller-id requires --allow-active-caller-turn');
  if(selfCapture && (!capturesCaller(command)||['eject','move','migrate'].includes(command)&&argument ||
      values.pick||values['strict-single']||values.session||values.view||values.leaf||values.from))
    throw new CliUsageError('--allow-active-caller-turn requires capture of the current caller');
  const project = () => {
    // A chat may be rooted in a subdirectory of a larger checkout. Verify
    // its caller against that directory even when a parent has project markers.
    const found = resolveWorkspace(optional('workspace')??(selfCapture?'.':undefined));
    if (found.ascended && !values.json) console.error('Using project root ' + displayText(found.workspace));
    return found.workspace;
  };
  if(command==='update'){
    if(argument!==undefined || values.latest && values.next)
      throw new CliUsageError('Usage: cap update [--latest|--next] [--check] [-y|--yes] [--expected <version>] [--json]');
    const result=await checkUpdate({channel:values.latest?'latest':values.next?'next':undefined});
    if(values.json || values.check)await printOutput(values.json?JSON.stringify(result):updateText(result));
    else {
      const expected=optional('expected');
      if(expected!==undefined && result.updateAvailable!==null && result.targetVersion!==expected)
        throw new Error('The '+result.channel+' channel now points to '+result.targetVersion+'. Run cap update --check and confirm the version again.');
      await offerUpdate(result,!!interactive,!!values.yes,printOutput);
    }
    process.exit(result.updateAvailable===null?1:0);
  }
  if(command==='setup'){
    if(values['dsh-desktop']&&requestedDshProfile)
      throw new CliUsageError('Choose either --dsh-desktop or --dsh-profile '+requestedDshProfile+'.');
    if(argument)throw new CliUsageError('Usage: cap setup');
    const setup=setupCapsule({antigravity:!!values.antigravity,skills:!!values.skills,pi:!!values.pi,
      dshProfile:values['dsh-desktop']?'desktop':requestedDshProfile});
    await printOutput(values.json?JSON.stringify(setup):setupText(setup,out));
    if(interactive && integrationsCurrent(setup)){
      const result=await checkUpdate({automatic:true});
      if(result.updateAvailable){
        await printOutput(setupUpdateNotice);
        await offerUpdate(result,true,false,printOutput);
      }
    }
    process.exit(0);
  }
  const workspaceArgs = Array.isArray(values.workspace) ? values.workspace as string[] : [];
  if (workspaceArgs.length > 1 && command !== 'sessions')
    throw new CliUsageError('--workspace may be repeated only with sessions');
  if (command === 'sessions' || command==='recent') {
    const recent=command==='recent';
    if(recent && argument)throw new CliUsageError('Usage: cap recent [--json]');
    if (argument || (command==='sessions' && selector!==undefined)) throw new CliUsageError('Usage: cap sessions [-a] [--harness <id>] [--workspace <DIR>] [--grep <text>] [-n <count>] [--include-internal] [-i]');
    if (values.all && workspaceArgs.length) throw new CliUsageError('Use either -a or --workspace, not both');
    if (values.pick && (values.json || !interactive)) throw new CliUsageError('-i requires an interactive terminal');
    const harnessFilter=harness('harness');
    const all=!!values.all || recent && !workspaceArgs.length;
    const targets=all?[]:workspaceArgs.length?workspaceArgs.map(dir=>resolveWorkspace(dir).workspace):[project()];
    let scanned=0;
    if(interactive && err.rich){
      feedback=new CliProgress(true,err.color);
      progress('scan');
    }
    const {shown,candidates,limit,includeInternal,total,truncated,scanLimited}=await querySessions({
      targets,harness:harnessFilter,recent,limit:optional('limit')??(values.pick?'50':undefined),grep:optional('grep'),includeInternal:!!values['include-internal'],
    },feedback?()=>progress('scan',++scanned):undefined);
    rememberCliRecent(shown);
    feedback?.stop();
    if(recent){
      await printOutput(values.json?JSON.stringify({sessions:shown}):recentText(shown).split('\n').slice(0,shown.length?-1:undefined).join('\n'));
      process.exit(0);
    }
    const multiProject=all||targets.length>1;
    if(values.pick){
      if(!shown.some(row=>!row.skipped)){
        await printOutput(sessionsText(shown,{all:multiProject,candidates,total,truncated,scanLimited},out));
        process.exit(0);
      }
      const {filtered,selected}=await browseSessionsInteractive(shown,err);
      await printOutput(selected.length
        ? selectedSessionsText(selected,candidates,out)
        : sessionsText(filtered,{all:multiProject,candidates,total:filtered.length,truncated:false,scanLimited},out));
      process.exit(0);
    }
    if(values.json)await printOutput(JSON.stringify({workspace:all?undefined:targets.length===1?targets[0]:targets,workspaces:targets,all,limit,includeInternal,total,truncated,scanLimited,
      sessions:shown.map((row,index)=>({...row,index:index+1,status:row.skipped?'skipped':'ready'}))},null,2));
    else await printOutput(sessionsText(shown,{all:multiProject,candidates,total,truncated,scanLimited},out));
    process.exit(0);
  }
  const image = () => { if (!argument) throw new CliUsageError('Image or ref is required'); return argument; };
  if ((values['no-tool-rewrite'] || optional('target-tools')) && !['load','move','migrate','eject','clone'].includes(command)) {
    throw new CliUsageError('--no-tool-rewrite and --target-tools apply to load, eject and migrate');
  }
  if(values.public && !['push','pack','save','export','distill'].includes(command) && !(command==='bundle' && argument==='create'))throw new CliUsageError('--public applies to push, pack, save -o, export, distill or bundle create');
  if(optional('deny-terms')&&!values.public&&command!=='audit-share'&&command!=='hub')throw new CliUsageError('--deny-terms requires audit-share or --public');
  const forceScan = values['verify-all'] || values['no-stat-cache'];
  if (forceScan && !(['save','pack','move'].includes(command) || command === 'plan' && values['estimate-cas']
    || ['sync','migrate','eject'].includes(command) && !argument && !values.from)) {
    throw new CliUsageError('--verify-all and --no-stat-cache apply to capture or plan --estimate-cas');
  }
  const statCache = !forceScan;
  const capturePolicy = {includeEphemeral: Boolean(values['include-ephemeral']), strictSymlinks: Boolean(values['strict-symlinks'])};
  const shareOptions={public:!!values.public,denyTerms:optional('deny-terms')?readDenyTerms(required('deny-terms')):undefined};
  const mode=optional('workspace-mode') as WorkspaceMode|undefined;
  if(mode&&(!workspaceModes.includes(mode)||command==='distill' && (mode==='git'||mode==='used')))throw new CliUsageError('Invalid workspace mode');
  const exclude=values.exclude as string[]|undefined;
  const include=values.include as string[]|undefined;
  const conflict=optional('on-conflict') as ConflictAction|undefined;
  if(conflict&&!['fail','backup','skip-workspace'].includes(conflict))throw new CliUsageError('Invalid attach conflict action');
  if((conflict||values.attach)&&(!['load','clone'].includes(command)||!values.attach))throw new CliUsageError('Overlay options require load or clone --attach');
  const loadOptions = {attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],
    ...(requestedDshProfile?{dshProfile:requestedDshProfile}:{}),
    ...(optional('target-tools')?{availableTargetTools:optional('target-tools')!.split(',').map(name=>name.trim())}:{})};
  if(command==='rebuild') {
    if(!values.sandbox)throw new CliUsageError('Explicit --sandbox is required to execute rebuild declarations');
    console.log(JSON.stringify(await rebuildFromRecovery(required('recovery'),{sandbox:true}),null,2));
    process.exit(0);
  }
  if (command === 'plan') {
    await printOutput(report(planWorkspace({ ...capturePolicy, workspaceMode:mode, include, exclude, workspace: project(), resources: optional('resources'),
      estimateCAS:!!values['estimate-cas'],store:resolveStorePath(optional('store')),statCache,
      ...(optional('large-file-bytes') ? {largeFileBytes: Number(optional('large-file-bytes'))} : {}) }),render.planText));
    process.exit(0);
  }
  if((command==='audit-share'||command==='inspect') && argument && /\.(?:capsule|agb)$/i.test(argument) && existsSync(argument)){
    const result=await withBundle(argument,optional('store')?new Store(required('store')):undefined,(store,id)=>
      command==='inspect'?inspectImage(store,id):auditShare(store,id,shareOptions));
    await printOutput('passed' in result?report(result,render.auditText):report(result,render.inspectText));
    process.exit('passed' in result && !result.passed?1:0);
  }
  if(command==='remote'){
    const [,,name,target]=positionals;
    if(argument==='ls' && positionals.length===2){
      const remotes=listRemotes();
      await printOutput(jsonErrors?JSON.stringify({remotes}):remotes.map(r=>r.name+'  '+displayText(r.target)).join('\n')||'No remotes configured.');
    }else if(argument==='add' && positionals.length===4 || argument==='rm' && positionals.length===3){
      const result=updateRemote(name,target);
      await printOutput(jsonErrors?JSON.stringify(result):(result.removed?'Removed ':'Added ')+name);
    }else throw new CliUsageError('Usage: cap remote add <name> <target> | ls | rm <name>');
    process.exit(0);
  }
  const storePath = command==='doctor'?resolveStorePath(optional('store')):storeDirectory(optional('store'));
  const store = new Store(storePath);
  if (command === 'images') {
    if (argument) throw new CliUsageError('Usage: cap images [--store <DIR>] [--json]');
    const rows = listStoredImages(store);
    await printOutput(values.json ? JSON.stringify({images: rows}, null, 2) : imagesText(rows,out));
    process.exit(0);
  }
  if(command==='grab'){
    const target=harness('to');
    if(!argument || !target || positionals.length!==2 || (values.pick && !selector) || values['strict-single'])throw new CliUsageError('Usage: cap grab PROJECT|FILE.capsule --to HARNESS [--pick ID]');
    // An explicit ./1 still addresses a directory whose name is numeric.
    const numeric = /^[1-9]\d*$/.test(argument);
    if(numeric && selector)throw new Error('Choose a recent number or a project with --pick.');
    const current=project();
    let selected:DiscoveredSession|undefined;
    if(numeric || selector){
      const path=argument==='~'||argument.startsWith('~/')?resolve(process.env.HOME||homedir(),argument.slice(2)):argument;
      const workspace=numeric?current:resolveWorkspace(path,current).workspace;
      selected=await selectCliSession({workspace,constrainWorkspace:!numeric||!!values.workspace,
        harness:harness('harness'),selector:numeric?argument:selector});
    }
    const received=await grab(store,argument,target,current,{selected});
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
  let watchedSelection:DiscoveredSession|undefined;
  let selection:DiscoveredSession|undefined;
  const prompt=<T>(operation:()=>Promise<T>)=>feedback?feedback.prompt(operation):operation();
  const confirm=interactive && !values.yes ? async(options:SaveOptions,preview:Preview):Promise<{renamedFrom?:string}>=>{
    const previous=options.ref?store.readRef(options.ref):undefined;
    const fallbackRef=previous&&options.ref&&!preview.destination?unusedRef(store,options.ref):undefined;
    const decision=await prompt(()=>confirmCapture(options,{...preview,selected:selection,updating:!!previous,fallbackRef},err));
    if(decision==='rename' && fallbackRef){
      const renamedFrom=options.ref!;
      if(store.readRef(fallbackRef)!==null)throw new Error('Ref changed concurrently');
      options.ref=fallbackRef;
      options.newRef=true;
      return {renamedFrom};
    }
    if(decision==='overwrite')options.newRef=false;
    if(options.ref && previous!==store.readRef(options.ref))throw new Error('Ref changed concurrently');
    return {};
  }:undefined;
  const capture = async (positionalRef?:string, positionalSelector?:string, row?:DiscoveredSession):Promise<SaveOptions> => {
    progress('select');
    if(positionalSelector!==undefined && (values.pick || values['strict-single'] || values.session!==undefined || selfCapture))
      throw new CliUsageError('Choose a single session selector');
    const requestedWorkspace=project();
    let workspace=requestedWorkspace;
    let selectedHarness=harness('harness');
    let session=optional('session');
    let workspaceAlias:string|undefined;
    let verifySelection:(()=>void)|undefined;
    let record:SaveOptions['record'];
    let activeCaller;
    if(selfCapture){
      const candidate=selectCaller(selectedHarness,optional('caller-id'),workspace,process.argv.slice(2));
      workspace=candidate.workspace;session=candidate.session;selectedHarness=candidate.harness;
      workspaceAlias=candidate.workspaceAlias;activeCaller=candidate.caller;
    }else if(session===undefined){
      const select=()=>selectCliSession({workspace,constrainWorkspace:!!values.workspace,harness:selectedHarness,
        selector:positionalSelector??selector,view:err,prompt:!!values.pick && selector===undefined,strictSingle:!!values['strict-single']});
      const selected=row??(watchedSelection?await refreshCliSelection(watchedSelection):await (values.pick && selector===undefined?prompt(select):select()));
      workspace=selected.workspace;
      selection=selected;
      assertSessionUnchanged(selected);
      if(command==='sync' && values.watch && values.pick)watchedSelection=selected;
      workspaceAlias=selected.association!=='runtime_workspace_roots' && selected.nativeCwd!==workspace?selected.nativeCwd:undefined;
      verifySelection=()=>assertSessionUnchanged(selected);
      selectedHarness=selected.harness;
      session=selected.session;
      record=selected.record;
      if (!values.json && !process.stdout.isTTY && !['save','move'].includes(command))
        console.error(`Selected ${selectedHarness} session ${selected.id} in ${workspace}`);
    }
    if(!session || !selectedHarness)throw new CliUsageError('Pass --harness when supplying an explicit --session');
    if(positionalRef && optional('ref') && positionalRef!==optional('ref'))throw new CliUsageError('Conflicting save reference names');
    const newRef=command==='save' && positionalRef===undefined && !optional('ref');
    const ref=newRef?defaultSaveRef(store,workspace):
      positionalRef??optional('ref')??(command==='move'?undefined:workspaceReference(values.pick?workspace:requestedWorkspace));
    if(ref!==undefined)assertDistributionRef(ref);
    const workspaceMode=mode??(verb==='save'?(workspaceGit(workspace)?'git':'used'):undefined);
    if(workspaceMode==='git' && !workspaceGit(workspace))throw new CliUsageError('Git mode needs a repository. Use -w used or -w full.');
    return {
      ...capturePolicy,harness:selectedHarness,verifySelection,workspaceAlias,activeCaller,statCache,workspaceMode,include,exclude,newRef,
      runtime:optional('runtime'),session:resolve(session),record,workspace,resources:optional('resources'),ref,
      parent:optional('parent'),view:optional('view'),leaf:optional('leaf'),
    };
  };
  const here=!!(values.here||values['in-place']);
  if(here && (values.into||values.attach||values['isolated-state']))throw new CliUsageError('--here needs a live in-place restore');
  if((here||values['isolated-state'])&&!['load','move','eject','migrate'].includes(command))throw new CliUsageError('Desktop restore options apply to load, eject and switch');
  let result: unknown;
  let rendered:string|undefined;
  const humanReceipt=out.columns && ['pack','save','export','load','import','eject','move','migrate','push','pull'].includes(command);
  if(humanReceipt)feedback=new CliProgress(!!err.rich,err.color);
  switch (command) {
    case 'rm': {
      if(!argument || positionals.length!==2)throw new CliUsageError('Usage: cap rm <name>');
      assertDistributionRef(argument);
      rendered=report(store.removeRef(argument),r=>'Removed local image '+displayText(r.removed));
      break;
    }
    case 'image': {
      if(!argument || argument==='ls'){
        if(positionals.length>2)throw new CliUsageError('Usage: cap image ls [--store <DIR>] [--json]');
        if(values.force)throw new CliUsageError('Unknown option --force for cap image ls');
        const rows=listStoredImages(store);
        await printOutput(values.json?JSON.stringify({images:rows},null,2):imagesText(rows,out));
        process.exit(0);
      }
      if(argument==='rm'){
        if(positionals.length!==3||!positionals[2])throw new CliUsageError('Usage: cap image rm <name> [--store <DIR>] [--json]');
        if(values.force)throw new CliUsageError('Unknown option --force for cap image rm');
        assertDistributionRef(positionals[2]);
        rendered=report(store.removeRef(positionals[2]),r=>'Removed local image '+displayText(r.removed));
        break;
      }
      if(argument==='rename'){
        if(positionals.length!==4||!positionals[2]||!positionals[3])throw new CliUsageError('Usage: cap image rename <old> <new> [-f] [--store <DIR>] [--json]');
        assertDistributionRef(positionals[2]);
        assertDistributionRef(positionals[3]);
        rendered=report(store.renameRef(positionals[2],positionals[3],!!values.force),
          r=>'Renamed local image '+displayText(r.from)+' → '+displayText(r.to)+(r.overwritten?' (overwrote existing)':''));
        break;
      }
      throw new CliUsageError('Usage: cap image ls | rm <name> | rename <old> <new> [-f]');
    }
    case 'doctor': {
      const checks=doctor(store);
      if(!checks.store.valid)process.exitCode=1;
      rendered=report(checks,render.doctorText);
      break;
    }
    case 'serve': {
      const port = Number(optional('port') ?? 8787);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CliUsageError('Invalid TCP port');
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
    case 'push':
    case 'pull': {
      const address=resolveTarget(required(command==='push'?'to':'from'));
      const name=image(),ref=optional('ref');
      const transfer=await transferImage(store,command,name,address,{ref,expected,...shareOptions});
      const target=transferRef(name,address,ref)??name;
      rendered=report(transfer,(receipt,view)=>render.transferText(receipt,view,command,address,target,optional('store')));
      break;
    }
    case 'hub': {
      if(argument!=='build') throw new Error('Use hub build [REF ...] --out DIRECTORY');
      result = await buildHub(store,required('out'),positionals.slice(2),shareOptions.denyTerms);
      break;
    }
    case 'clone': {
      if (values.to && values.target && values.to !== values.target) throw new CliUsageError('Conflicting --to and --target harness names');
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
      if(argument==='gc'){
        rendered=report(collectStore(store,{pruneIncoming:!!values['prune-incoming'],dryRun:!!values['dry-run']}),render.gcText);
      }
      else if(argument==='fsck'){
        const checks=store.fsck();
        if(!checks.valid)process.exitCode=1;
        rendered=report(checks,render.storeText);
      }else if(argument==='unlock'){
        if(!positionals[2])throw new CliUsageError('Ref name is required');
        rendered=report(store.unlock(positionals[2],!!values['force-unknown']),render.unlockText);
      }else throw new CliUsageError('Use store fsck, store gc or store unlock');
      break;
    }
    case 'save':
    case 'pack':
    case 'export': {
      let output=optional('output')??optional('out');
      const base=optional('base');
      if(command==='save' && (positionals.length>2 || argument===''))throw new CliUsageError(saveUsage());
      const name=command==='save'?undefined:argument;
      const source=command==='save'?argument:undefined;
      if(command==='export' && argument)output??=argument+'.capsule';
      if(base!==undefined && !output)throw new CliUsageError('--base requires -o/--out');
      if(command!=='save' && positionals.length>2)throw new CliUsageError('Choose a single image name');
      if(command==='export' && !argument)throw new CliUsageError('Usage: cap export <name> -o <file.capsule>');
      const archiveOptions={...shareOptions,force:!!values.force};
      // Legacy pack NAME -o FILE exports an existing image when the project
      // has no live sessions. Explicit capture requests always stay captures.
      const legacyExport=command==='pack' && output && argument && !selfCapture && !values.pick &&
        !values['strict-single'] && values.session===undefined && !values.harness;
      if(argument && output && (command==='export' || legacyExport)){
        const named=hasStoredRef(store,argument);
        const stored=named || /^[a-f0-9]{64}$/.test(argument) && existsSync(store.objectPath(argument));
        if(!stored && command==='export')throw new Error('Image not found: '+argument+'. Use cap save first.');
        if(stored && (command==='export' || !(await discoverSessions(project())).length)){
          const archive=resolve(output);
          archiveAttempt={path:archive};
          const bundle=await createBundle(store,argument,archive,base,archiveOptions);
          archiveAttempt=undefined;
          result={...(command==='export'?{name:argument,ref:argument,image:bundle.image,bundle}:
            {...bundle,...(named?{ref:argument}:{})}),archive,openCommand:'cap load '+shellWord(output)};
          break;
        }
      }
      const count=(flag:string)=>{
        const value=optional(flag);
        if(value===undefined)return;
        if(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value)))throw new CliUsageError('Expected a positive session count');
        return Number(value);
      };
      const limit=count('limit'),recent=count('recent');
      let rows:DiscoveredSession[]=[];
      const expression=source??selector;
      const multiple=expression && (/^\d+-\d+$/.test(expression)||expression.includes(','));
      if(command==='save' && (wizard || limit || recent || multiple)){
        if((source!==undefined && values.pick) || (expression!==undefined && (limit || recent || wizard)) ||
            limit && (recent || wizard) || values.session || selfCapture || values['strict-single'])
          throw new CliUsageError('Choose a single session selector');
        rows=await prompt(()=>selectMany({workspace:project(),harness:harness('harness'),constrainWorkspace:!!values.workspace,
          prompt:wizard,view:err,selector:expression},limit,recent));
        if(rows.some(row=>row.workspace!==rows[0].workspace))throw new CliUsageError('Choose sessions from one workspace per collection');
      }
      const options=await capture(name,rows.length?undefined:source,rows[0]).catch(error=>{
        if(source!==undefined && error instanceof Error && error.message==='No session matches selection')
          throw new CliUsageError(error.message+'. '+saveUsage());
        throw error;
      });
      const sessions=[options];
      for(const row of rows.slice(1))sessions.push(await capture(options.ref,undefined,row));
      if(rows.length)selection=rows[0];
      const summary=wizard?await prompt(()=>customizeCapture(options,sessions)):undefined;
      const confirmed=await confirm?.(options,{output,summary,members:rows.length>1?rows:undefined});
      for(const item of sessions){item.ref=options.ref;item.newRef=options.newRef;}
      const saved=rows.length>1?saveCollection(store,rows.map((row,i)=>({
        options:sessions[i],title:row.title??row.firstMessage??row.id,updatedAtMs:row.updatedAtMs??row.completedAtMs,
      }))):save(store,options);
      const ref=options.ref!;
      if(output)archiveAttempt={path:resolve(output),saved:{name:ref,image:saved.image}};
      const bundle=output?await createBundle(store,saved.image,resolve(output),base,archiveOptions):undefined;
      archiveAttempt=undefined;
      const storeFlag=optional('store')?' --store '+shellWord(store.root):'';
      result={...saved,ref,...(confirmed?.renamedFrom?{renamedFrom:confirmed.renamedFrom}:{}),savedPath:join(store.root,'refs',ref),...(command==='save'?{name:ref}:{}),
        source:'members' in saved?{workspace:options.workspace}:
          {harness:options.harness,version:store.image(saved.image).harnessVersion,session:options.session,...(options.record?{id:options.record.id}:{}),workspace:options.workspace},
        ...(output && bundle?{archive:resolve(output),bundle}:{}),
        openCommand:'cap load '+shellWord(output??ref)+(output?'':storeFlag),
        loadCommand:'capsule load '+shellWord(ref)+storeFlag};
      break;
    }
    case 'distill': {
      const distilled = distill(store,image(),{ref:optional('ref'),workspaceMode:mode,include,turns:optional('turns'),leaf:optional('leaf'),maxToolOutputBytes:optional('max-tool-output-bytes')===undefined?undefined:Number(required('max-tool-output-bytes'))});
      const output = optional('output');
      const archive=output?resolve(output):undefined;
      const receipt=archive?{...distilled,archive,bundle:await createBundle(store,distilled.image,archive,optional('base'),shareOptions)}:distilled;
      rendered=report(receipt,(value,view)=>render.derivedText(value,view,optional('ref'),optional('store'),mode));
      break;
    }
    case 'import': {
      const input = optional('input') ?? argument;
      if (!input) throw new CliUsageError('Usage: cap import <file.capsule>');
      if (values.to || values.target || values.into || values.attach || values['isolated-state'])
        throw new Error('cap import imports only; use cap load to restore an image');
      if (optional('input') && argument && resolve(argument) !== resolve(optional('input')!)) throw new CliUsageError('Conflicting import inputs');
      const archive = resolve(input);
      if (!existsSync(archive)) throw new Error('Archive not found: ' + archive + '. Use cap load to continue an image.');
      const imported = await unbundle(store, archive, {ref: optional('ref'), expected, autoRef:true,force:!!values.force});
      result = {...imported,archive,savedPath:join(store.root,'refs',imported.ref!)};
      break;
    }
    case 'load': {
      const memberSelector=selector;
      if (values.to && values.target && values.to !== values.target) throw new CliUsageError('Conflicting --to and --target harness names');
      const requestedTarget = harness('to') ?? harness('target');
      const openImage=async(id:string,destination:string)=>{
        if(workspaceHandoff)return attachAntigravityWorkspace(store,id,required('attach'),destination,conflict);
        const selectedTarget=requestedTarget??await prompt(()=>chooseReceiver(store.image(store.resolve(id)).harness,!!interactive,err.rich));
        const restored=values['isolated-state']?load(store,id,destination,selectedTarget,loadOptions):
          await desktopRestore(store,id,selectedTarget,project(),optional('into'),here,loadOptions);
        return {...restored,resume:resumeCommand(restored,restored.image,store.root)};
      };
      const input = argument ?? workspaceReference(project());
      const into=optional('into')??(values.attach?defaultAttachDestination(required('attach')):undefined);
      // Git archives can target a clean clone. Validate it against the
      // admitted image before creating the desktop restore directory.
      const clone=into && !values['isolated-state'] && !values.attach && existsSync(join(into,'.git'));
      const received=await loadSource(store,input,{cwd:process.cwd(),destination:clone?undefined:into,ref:optional('ref'),expected,from:optional('from')});
      const root=received?.image??store.resolve(input);
      const collection=store.collection(root);
      if(collection){
        if(workspaceHandoff)throw new CliUsageError('Antigravity workspace handoff requires a single image');
        const members=values.pick?await prompt(()=>selectMembers(collection,memberSelector,err)):collection.members;
        const targets=[];
        for(const member of members){
          const target=requestedTarget??await prompt(()=>chooseReceiver(member.harness,!!interactive,err.rich));
          targets.push({member,target});
        }
        const isolated=!!values['isolated-state'];
        const restored=await restoreCollection(store,root,targets,{project:project(),into,here,isolated,loadOptions});
        const receipt={...received,image:root,sessionCount:restored.length,restored};
        rendered=report(receipt,({restored},view)=>restored.map((row,index)=>
          (index+1)+'/'+restored.length+'  '+displayText(row.member.title)+'\n'+
          resultText('load',row,{...view,elapsed:row.elapsed,image:store.image(row.image),isolated,
            workspaceHandoff:false,into:index===0?into:undefined})).join('\n\n'));
        break;
      }
      if(values.pick)throw new CliUsageError('Member selection requires a collection');
      const opened=await openImage(root,into??restoreDestination(received?.ref??received?.image??input));
      result=received?{...received,...opened,restored:opened}:opened;
      break;
    }
    case 'fork': {
      const ref=optional('ref');
      rendered=report(fork(store,image(),ref),(value,view)=>render.derivedText(value,view,ref,optional('store')));
      break;
    }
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
          const checkpoint = captureOptions.record?.revision ?? `${captureOptions.session}:${state.ino}:${state.size}:${state.mtimeNs}:${state.ctimeNs}`;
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
    case 'move':
    case 'eject':
    case 'migrate': {
      if(positionals.length>2)throw new CliUsageError('Choose a single handoff source');
      const move=command==='move';
      const savedImage=move?(values.image===undefined?undefined:required('image')):argument;
      if(savedImage && values.session!==undefined)throw new CliUsageError('Select a saved image or a session to capture');
      const from=values.from===undefined?undefined:required('from');
      const host=values.host===undefined?undefined:required('host');
      const to=optional('to');
      const target=isHarness(to)?to:harness('target');
      const native=!values['isolated-state'];
      const ref=optional('ref');
      if(move && !target)throw new CliUsageError('Usage: cap move [1|id] --to <id>');
      if(host && (from || !native))throw new CliUsageError('--host requires a native push to one SSH destination');
      if(!host && !from && target && (!to || isHarness(to))){
        const source=savedImage??await capture(undefined,move?argument:undefined);
        result=await localHandoff(store,source,{target,into:values.into===undefined?undefined:required('into'),isolated:!native,
          confirm:confirm && (async(capture,project,existing)=>{await confirm(capture,{destination:{target,project,existing,isolated:!native}});}),
          here:here||typeof source==='string'&&values.workspace?project():undefined,ref,loadOptions});
        break;
      }
      const into=required('into');
      // The receiver owns the profile and workspace. Only send conversion settings.
      const opts={ref,expected,into,target,native,
        ...(requestedDshProfile?{receiverDshProfile:requestedDshProfile}:{}),
        loadOptions:{rewriteBuiltins:loadOptions.rewriteBuiltins,availableTargetTools:loadOptions.availableTargetTools}};
      if(from){
        if(!savedImage || !move && to)throw new CliUsageError('--from restores a remote SSH image locally');
        result=await pullSSH(store,from,savedImage,{...opts,into:resolve(into)});
        break;
      }
      const endpoint=host??required('to');
      const ssh=!!host || endpoint.startsWith('ssh://');
      if(!ssh && endpoint.includes('://'))throw new Error('Use clone or open to restore from an HTTP endpoint');
      if(!ssh && expected!==undefined)throw new Error('--expected requires a distribution transport');
      const source=savedImage??await capture(undefined,move?argument:undefined);
      if(ssh && native && typeof source!=='string'){
        result=await handoffSSH(store,endpoint,async existing=>{
          const capture=handoffCapture(source,existing,false,ref);
          await confirm?.(capture,{destination:{target:target??source.harness,project:into,host:endpoint,existing}});
          return save(store,capture).image;
        },opts);
      }else{
        if(typeof source!=='string')await confirm?.(source,{destination:{target:target??source.harness,project:into,host:endpoint,isolated:true}});
        const id=typeof source==='string'?source:save(store,source).image;
        if(host)result=await handoffSSH(store,host,id,opts);
        else if(ssh)result=await syncSSH(store,endpoint,id,opts);
        else{
          const peer=new Store(endpoint);
          const transfer=sync(store,peer,id,ref);
          result={...transfer,restored:load(peer,transfer.image,into,target,loadOptions)};
        }
      }
      break;
    }
    case 'inspect': rendered=report(inspectImage(store,image()),render.inspectText);break;
    case 'diff':
      if(!positionals[2])throw new CliUsageError('Two image selectors are required');
      rendered=report(diffImages(store,image(),positionals[2]),render.diffText);
      break;
    case 'audit-share': {
      const audit=auditShare(store,image(),shareOptions);
      if(!audit.passed)process.exitCode=1;
      rendered=report(audit,render.auditText);
      break;
    }
    case 'preflight-external': result=await preflightExternal(store,image(),required('bindings'));break;
    default: throw new CliUsageError(`Unknown command ${command}`);
  }
  feedback?.stop();
  if(feedback && rendered===undefined){
    const output=result as Parameters<typeof resultText>[1];
    let metadata;
    // A transient handoff need not retain a named image after publication.
    try{metadata=store.image(output.image);}catch{/* The receiver receipt still describes the result. */}
    await printOutput(resultText(command,output,{...out,elapsed:feedback.elapsed,image:metadata,
      store:optional('store')?store.root:undefined,workspaceHandoff,
      isolated:!!values['isolated-state'],into:optional('into'),attach:optional('attach')}));
  }else await printOutput(rendered??JSON.stringify(result,null,2));
} catch (error) {
  feedback?.stop();
  if(isCancelled(error) || error instanceof Error && isCancelled(error.cause)){
    process.stderr.write('Cancelled.\n');
    process.exit(130);
  }
  const detail = errorDetail(error);
  if (process.stderr.isTTY && !jsonErrors) {
    const err=terminal(process.stderr,process.argv.includes('--allow-active-caller-turn'));
    const message=error instanceof CliUsageError ? usageErrorText(detail,activeCommand,err.color)
      :errorText(detail,feedback?.stage,archiveAttempt,err.color);
    process.stderr.write(message+'\n');
  } else process.stderr.write(JSON.stringify({error:detail,...callerError(detail),...setupError(detail)})+'\n');
  process.exitCode = 1;
}
