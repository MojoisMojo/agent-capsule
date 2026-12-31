#!/usr/bin/env bun
import {version} from '../package.json' with {type:'json'};
import {isHarness,registeredHarnesses,requireReceiver,restorableHarnesses} from './harnesses/catalog.ts';
import {grab,grabText} from './chat-pull.ts';
import {integrationsCurrent,setupCapsule,setupText} from './host-setup.ts';
import {dshProfile} from './dsh-inbox.ts';
import {selectCaller} from './caller-selection.ts';
import {readMain} from './harnesses/pi-roam/source.ts';
import {roamOptions} from './harnesses/pi-roam/adapter.ts';
import {portableWorkspace} from './portable-paths.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {validProjectId} from './harnesses/t3code/claim.ts';
import {cliVerb,parseCliArgs,validateFlags,CliUsageError} from './cli-args.ts';
import { join, resolve } from 'node:path';
import {homedir} from 'node:os';
import {selectMembers,chooseReceiver,selectMany,customizeCapture,selectCliSession,browseSessionsInteractive} from './cli-selection.ts';
import {selectRecallSources,guideWebImport} from './cli-recall.ts';
import {interactiveRecall} from './cli-recall-progress.ts';
import {hasStoredRef} from './load-source.ts';
import {prepareLoad} from './operations/load.ts';
import type {DesktopOptions} from './desktop-restore.ts';
import {saveSelection,selectedSession} from './operations/save.ts';
import {commandVerb,capturesCaller,saveUsage} from './command-verbs.ts';
import {Cancelled,isCancelled,confirmCapture,confirmShare,type Preview} from './cli-confirm.ts';
import {CliProgress} from './cli-progress.ts';
import {resultText} from './cli-result.ts';
import {progress} from './progress.ts';
import { sessionSearchRoot, resolveWorkspace, assertSessionUnchanged, type DiscoveredSession } from './session-discovery.ts';
import {defaultSaveRef,unusedRef,storeDirectory,storePath as resolveStorePath,restoreDestination,workspaceReference} from './capsule-paths.ts';
import {shellWord,withResume,withHandoffResume} from './cli-paths.ts';
import * as render from './cli-render.ts';
import {terminal,displayText,type Display} from './cli-ui.ts';
import {renderMainHelp,commandHelp} from './cli-help.ts';
import {collectHistory,historyText,recoverInterruptedHistory} from './history/collect.ts';
import {collectLocalRoam} from './history/local.ts';
import {recallRoamAuthor,roamAuthorText} from './history/roam-authors.ts';
import {historyOutput} from './history/search.ts';
import {sshSources} from './history/ssh.ts';
import {transferHistory,transferText} from './history/transfer.ts';
import {receiveBrowser} from './history/receive-browser.ts';
import {chineseUI,webClients,webZipSources} from './history/web-coverage.ts';
import {collectionSelection} from './history/harness-scope.ts';
import {defaultWebClients,isSafariClient,historyReaders,isSSHReader,localReaders} from './history/clients.ts';
import {browserPlan,startBrowser} from './history/browser-recall.ts';
import {isHistoryBusy} from './history/browser-failure.ts';
import {browserDirectory,desktopAvailable,launchBrowser,isWebRange} from './history/browser-launch.ts';
import {collectSafari,safariReceipt} from './history/safari.ts';
import {connectBrowser} from './history/browser-setup.ts';
import {configuredHosts,listedHosts,hostListText,recallScope,recallUsage,numberedUsage} from './history/hosts.ts';
import {querySessions,sessionsText,selectedSessionsText} from './cli-sessions.ts';
import {listStoredImages,imagesText} from './cli-images.ts';
import {rememberCliRecent} from './cli-recent.ts';
import {welcome,welcomeText} from './cli-welcome.ts';
import { doctor, doctorReport } from './doctor.ts';
import {startCliLog,type CommandLog} from './run-log.ts';
import { setTimeout } from 'node:timers/promises';
import {localHandoff,remoteHandoff} from './operations/handoff.ts';
import { existsSync } from 'node:fs';
import { assertDistributionRef } from './distribution.ts';
import {buildHub,pullHub} from './static-hub.ts';
import { createBundle, unbundle } from './bundle.ts';
import {exportSaved,SavedExportError} from './operations/export.ts';
import {listRemotes,resolveTarget,updateRemote} from './remotes.ts';
import {transferImage,transferRef} from './image-transfer.ts';
import { serveRegistry, pullRegistry } from './registry.ts';
import { serveSSHStdio, syncSSH, pullSSH } from './ssh.ts';
import {assertHash} from './object-format.ts';
import {Store,sync} from './store.ts';
import { sessionSaveOptions, save, load, fork, type SaveOptions } from './image.ts';
import type { Harness } from './types.ts';
import {callerError,errorDetail,errorText,setupError,usageErrorText,type ArchiveAttempt} from './cli-error.ts';
import {collectStore} from './gc.ts';
import {defaultAttachDestination,type ConflictAction} from './attach.ts';
import {deriveWithReview,type ShareReview} from './share-review.ts';
import {stamp,assertStamp} from './session-io.ts';
import {saveSettings,defaultWorkspaceMode} from './save-options.ts';
import {inspectImage,diffImages} from './inspect.ts';
import {auditShare,readDenyTerms} from './share-audit.ts';
import {inspectArchive} from './operations/inspect.ts';
import {preflightExternal} from './external-services.ts';
import {workspaceGit} from './tree.ts';
import {workspaceMissing} from './worktree-roots.ts';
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
let runLog:CommandLog|undefined;
let archiveAttempt:ArchiveAttempt|undefined;
try {
  activeCommand=commandVerb(cliVerb(process.argv.slice(2)));
  runLog=startCliLog(activeCommand,process.argv.includes('--version')||process.argv.includes('-v')?'version':
    process.argv.includes('--help')||process.argv.includes('-h')?'help':'welcome');
  if (process.versions.bun) {
    const [major, minor] = process.versions.bun.split('.').map(Number);
    if (major < 1 || (major === 1 && minor < 4)) throw new Error('Capsule requires Bun >=1.4');
  }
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
  const command = activeCommand = commandVerb(verb);
  if(!['update','setup','history','recall'].includes(command))startUpdateNotifier({version});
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
  if(command==='history'){
    await printOutput(historyOutput(positionals.slice(1),values));
    process.exit(0);
  }
  if(command==='recall'){
    if(values.author!==undefined || values['list-authors']){
      const author=optional('author');
      if(positionals.length!==1 || !values.local || values.harness!=='pi-roam' ||
        values['list-authors'] && author!==undefined || author!==undefined && !/^[0-9a-f]{24}$/.test(author))
        throw new CliUsageError('Use cap recall --local --harness pi-roam --list-authors, then --author <id> with one listed ID.');
      const result=await recallRoamAuthor(author);
      await printOutput(values.json?JSON.stringify(result):roamAuthorText(result));
      process.exit(result.status==='failed'?1:0);
    }
    if(argument==='diagnose-web'){
      if(positionals.length!==2)throw new CliUsageError('Usage: cap recall diagnose-web [--json]');
      const browser=await launchBrowser(defaultWebClients,'diagnose');
      await printOutput(values.json?JSON.stringify({browser}):[
        chineseUI()?'在引导页点「开始检查」。浏览器会下载诊断日志，不会打开会话或写入历史。':
          'Click Start check in the browser guide. The browser will download a log without opening chats or writing to History.',
        browser.url,
      ].join('\n'));
      process.exit(0);
    }
    if(values.web){
      const keepBoth=values['on-conflict']==='keep-both';
      if(argument!==undefined || values['on-conflict']!==undefined && !keepBoth)
        throw new CliUsageError('Usage: cap recall --web [--on-conflict keep-both] [--json]');
      const result=await receiveBrowser(code=>process.stderr.write(
        'In the Capsule extension on this computer, preview selected chats and paste this private code within 5 minutes.\n'+code+'\n'
      ),keepBoth);
      await printOutput(values.json?JSON.stringify(result):transferText(result));
      process.exit(0);
    }
    if(argument!==undefined || values.index || values.output!==undefined || values['on-conflict']!==undefined){
      const result=await transferHistory(positionals.slice(1),values,process.cwd());
      await printOutput(values.json?JSON.stringify(result):transferText(result));
      process.exit(0);
    }
    const explicit=values.harness!==undefined || values.profile!==undefined ? collectionSelection(values) : undefined;
    if(explicit?.roam){
      const receipt=await collectLocalRoam(explicit);
      await printOutput(values.json?JSON.stringify(receipt):historyText(receipt,'cap',false));
      process.exit(receipt.status==='failed'?1:0);
    }
    const requested=optional('web-range');
    if(requested!==undefined && (!isWebRange(requested) ||
        tokens.filter(t=>t.kind==='option' && t.name==='web-range').length!==1))
      throw new CliUsageError('Choose one --web-range since, year or all.');
    if(values.safari){
      const safari=(explicit?.web??webClients).filter(isSafariClient);
      if(explicit?.native.length || explicit?.office.clients.length || explicit && safari.length!==explicit.web.length || tokens.filter(t=>t.kind==='option' && t.name==='safari').length!==1)
        throw new CliUsageError('Use cap recall --safari [--harness chatgpt,gemini] [--web-range since|year|all].');
      if(process.platform!=='darwin' || !desktopAvailable())
        throw new CliUsageError(chineseUI()?'请在 Mac 桌面上的终端运行 --safari。':'Run --safari in a desktop terminal on the Mac.');
      const controller=new AbortController();
      const stop=()=>controller.abort(new Cancelled());
      process.once('SIGINT',stop);
      process.once('SIGTERM',stop);
      const result=await collectSafari(safari,requested??'since',{
        signal:controller.signal,notify:text=>{if(!values.json)process.stderr.write(text+'\n');},
      }).finally(()=>{
        process.off('SIGINT',stop);
        process.off('SIGTERM',stop);
      });
      await printOutput(values.json?JSON.stringify(result):safariReceipt(result));
      process.exit(result.complete?0:1);
    }
    const scope=recallScope(tokens.filter(t=>t.kind!=='option'||!['harness','profile','web-range'].includes(t.name!)));
    if(!scope)throw new CliUsageError('Usage: cap '+recallUsage+' or cap '+numberedUsage+' [--json]');
    if(scope==='list'){
      const list=listedHosts();
      await printOutput(values.json?JSON.stringify(list):hostListText(list));
      process.exit(0);
    }
    const picking=scope==='choose' && interactive && !explicit;
    const recover=()=>{
      try{
        recoverInterruptedHistory(undefined,()=>{if(interactive)process.stderr.write(chineseUI()?
          '正在检查上次收集留下的历史库日志…\n':'Checking the previous History transaction…\n');});
      }catch(error){
        // A live writer owns this journal. Defer the read without touching
        // its transaction. The actual collection still requires a lock.
        if(isHistoryBusy(error))return false;
        throw error;
      }
      return true;
    };
    const chosen=picking?await selectRecallSources(configuredHosts(),err,requested,recover()):undefined;
    const range=requested??chosen?.range;
    const selection=scope==='choose'?chosen?.hosts??[]:scope;
    const {native,web,office}=explicit??(chosen && !chosen.readers.length ? {native:[],web:[],office:{clients:[]}} :
      collectionSelection({harness:(chosen?.readers??localReaders).join(',')}));
    if(range && !web.length)throw new CliUsageError('Choose a web source with --web-range, e.g. --harness chatgpt,gemini.');
    if(!Array.isArray(selection)||selection.length){
      if(!native.length && !office.clients.some(isSSHReader))throw new CliUsageError('Choose at least one coding client for SSH collection.');
      if(explicit?.office.profile)throw new CliUsageError('--profile requires a local scan.');
    }
    const filter=native.length===historyReaders.length?undefined:native;
    const implicit=chosen?chosen.implicit && range==='since' && !requested:!explicit;
    const plan=browserPlan(web,implicit || (String(values.harness).toLowerCase()==='all' && !range),range);
    if(!picking && !native.length && web.length)recover();
    const receipt=!native.length && !office.clients.length?undefined:interactive?
      await interactiveRecall({selection,filter,office},err,!!plan && !plan.standby):
      await collectHistory(sshSources(selection,filter,office.clients),undefined,undefined,process.cwd(),filter,undefined,office);
    // Release the index lock before opening a browser or waiting for files.
    const {browser,browserError,text:link}=await startBrowser(plan);
    if(receipt||browser){
      const offer=!!receipt && receipt.status!=='failed' && (!chosen || chosen.implicit) &&
        (!explicit || String(values.harness).trim().toLowerCase()==='all');
      const text=[receipt && historyText(receipt,'cap',offer),link].filter(Boolean).join('\n');
      await printOutput(values.json?JSON.stringify({...receipt,browser,browserError,webZipSources:offer?webZipSources:undefined}):text);
    }
    for(const client of chosen?.web??[])await guideWebImport(client);
    process.exit(receipt?.status==='failed'?1:0);
  }
  if(values.host!==undefined && command!=='serve' && command!=='move')
    throw new CliUsageError('--host requires move or serve');
  if(values.image!==undefined){
    if(command!=='move')throw new CliUsageError('--image selects a saved image for move');
    if(argument!==undefined || values.pick || values['strict-single'] || values.session!==undefined || values.harness ||
      values.workspace || values.include || values['include-ephemeral'] || values['allow-active-caller-turn'])
      throw new CliUsageError('Select a saved image or a session to capture');
  }
  const provider=optional('t3-provider');
  if(provider!==undefined&&provider!=='claude'&&provider!=='codex')throw new CliUsageError('Choose --t3-provider claude or codex');
  const t3ImportProject=optional('t3-import-project');
  if(provider!==undefined||t3ImportProject!==undefined){
    if(!['load','move'].includes(command)||optional('to')!=='t3code'||values.host||command==='move'&&values.from)
      throw new CliUsageError('T3 options require a local --to t3code');
    if(t3ImportProject!==undefined&&(!validProjectId(t3ImportProject)||values['isolated-state']))
      throw new CliUsageError('--t3-import-project requires a project ID and a live receiving profile');
  }
  const requestedDshProfile = optional('dsh-profile') === undefined ? undefined : dshProfile(optional('dsh-profile'));
  if (requestedDshProfile !== undefined) {
    const to=optional('to');
    const receivingTarget=to?.startsWith('ssh://')?optional('target'):to??optional('target');
    if(command!=='setup' && (!['load','move','migrate'].includes(command)||values['isolated-state']||receivingTarget!=='dsh'))
      throw new CliUsageError('--dsh-profile applies to setup or native migration with --to dsh');
  }
  // Reject a gated native target before creating a store, fetching a bundle,
  // saving a new ref, touching a workspace or submitting a desktop job.
  const workspaceHandoff=command==='load' && !!optional('attach') &&
    (optional('to') ?? optional('target'))==='antigravity';
  if(workspaceHandoff && (values['isolated-state'] || values['no-tool-rewrite'] || values['target-tools'] || optional('on-conflict')==='skip-workspace'))
    throw new CliUsageError('Antigravity workspace handoff installs skills and rules. Use --on-conflict fail or backup.');
  if(!workspaceHandoff && ['load','grab','clone','migrate','move'].includes(command)){
    const target=optional('target');
    if(target)requireReceiver(target);
    const to=optional('to');
    const isStoreTransfer=command==='migrate';
    if(isStoreTransfer&&!values.from&&isHarness(to)&&target&&target!==to)throw new CliUsageError('Conflicting --to and --target harness names');
    if(isStoreTransfer&&!values.from&&to&&!isHarness(to)&&!/[\\/]/.test(to)&&to!=='.'&&to!=='..')
      throw new CliUsageError('Unknown destination harness. Choose '+restorableHarnesses.join(', ')+'. For a local Store, use an explicit path such as ./store.');
    if(command==='move' && to && target && to!==target)throw new CliUsageError('Conflicting --to and --target harness names');
    if(command==='move' && to && !isHarness(to))
      throw new CliUsageError('Unknown destination harness. Choose '+restorableHarnesses.join(', ')+'.');
    if(to && (!isStoreTransfer || !target && !values.from && isHarness(to)))requireReceiver(to);
  }
  if (values.pick && values['strict-single']) throw new CliUsageError('Select either --pick or --strict-single');
  if ((values.pick || values['strict-single']) && (values.session!==undefined || !['sessions','save','move','migrate','grab','load'].includes(command))) {
    throw new CliUsageError('--pick and --strict-single apply to session discovery');
  }
  if((values.pick || values['strict-single']) && (argument && ['migrate'].includes(command) || values.from))
    throw new CliUsageError('Select a saved image or a session to capture');
  if(values.pick && selector===undefined && !interactive)throw new CliUsageError('--pick needs an interactive terminal or an explicit session number or ID');
  if(optional('caller-id')&&!selfCapture)throw new CliUsageError('--caller-id requires --allow-active-caller-turn');
  if(selfCapture && (!capturesCaller(command)||['move','migrate'].includes(command)&&argument ||
      values.pick||values['strict-single']||values.session||values.view||values.leaf||values.from))
    throw new CliUsageError('--allow-active-caller-turn requires capture of the current caller');
  const project = () => {
    // A chat may be rooted in a subdirectory of a larger checkout. Verify
    // its caller against that directory even when a parent has project markers.
    if(command==='save' && !selfCapture && optional('dir'))return sessionSearchRoot(optional('dir')!);
    const found = resolveWorkspace(optional('dir')??(selfCapture?'.':undefined));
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
    if(values.browser){
      if(positionals.length>2)throw new CliUsageError('Usage: cap setup --browser [extension-id|disconnect] [--json]');
      if(argument!==undefined){
        const result=connectBrowser(argument);
        await printOutput(values.json?JSON.stringify(result):result.connected?
          'Chrome connected. Use automatic import in the Capsule extension.':'Chrome disconnected. Your history is unchanged.');
        process.exit(0);
      }
      const {directory}=browserDirectory();
      const steps=chineseUI()?['打开 Chrome、Chromium、Edge 或 Brave 的扩展管理页。',
        '打开「开发者模式」（Edge 中叫「开发人员模式」）。',
        '把整个 extension 文件夹拖入扩展管理页，或点「加载未打包的扩展程序」（Edge 叫「加载解压缩的扩展」），在文件夹选择框中粘贴上方路径并确认。',
        '运行 cap recall 选择网站，在引导页点「开始收集」。']:['Open the extensions page in Chrome, Chromium, Edge or Brave.',
        'Turn on Developer mode.',
        'Drag the entire extension folder onto the extensions page, or click Load unpacked and paste the path above into the folder picker. Confirm the folder.',
        'Run cap recall, select websites and click Start collection in the browser guide.'];
      await printOutput(values.json?JSON.stringify({directory,steps}):[displayText(directory),...steps].join('\n'));
      process.exit(0);
    }
    if(values['dsh-desktop']&&requestedDshProfile)
      throw new CliUsageError('Choose either --dsh-desktop or --dsh-profile '+requestedDshProfile+'.');
    if(argument)throw new CliUsageError('Usage: cap setup');
    const setup=setupCapsule({antigravity:!!values.antigravity,skills:!!values.skills,pi:!!values.pi,piRoam:!!values['pi-roam'],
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
  const workspaceArgs = Array.isArray(values.dir) ? values.dir as string[] : [];
  if (workspaceArgs.length > 1 && command !== 'sessions')
    throw new CliUsageError('--dir may be repeated only with sessions');
  if (command === 'sessions') {
    if (argument || selector!==undefined) throw new CliUsageError('Usage: cap sessions [-a] [--harness <id>] [--dir <DIR>] [--grep <text>] [-n <count>] [--include-internal] [-i]');
    if (values.all && workspaceArgs.length) throw new CliUsageError('Use either -a or --dir, not both');
    if (values.pick && (values.json || !interactive)) throw new CliUsageError('-i requires an interactive terminal');
    const harnessFilter=harness('harness');
    const all=!!values.all || harnessFilter==='pi-roam' && !workspaceArgs.length;
    const targets=all?[]:workspaceArgs.length?workspaceArgs.map(sessionSearchRoot):[project()];
    let scanned=0;
    if(interactive && err.rich){
      feedback=new CliProgress(true,err.color);
      progress('scan');
    }
    const {shown,candidates,limit,includeInternal,total,truncated,scanLimited}=await querySessions({
      targets,harness:harnessFilter,limit:optional('limit')??(values.pick?'50':undefined),grep:optional('grep'),includeInternal:!!values['include-internal'],
    },feedback?()=>progress('scan',++scanned):undefined);
    rememberCliRecent(shown);
    feedback?.stop();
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
  if ((values['no-tool-rewrite'] || optional('target-tools')) && !['load','move','migrate','clone'].includes(command)) {
    throw new CliUsageError('--no-tool-rewrite and --target-tools apply to load, move, migrate and clone');
  }
  const forceScan = values['verify-all'] || values['no-stat-cache'];
  if (forceScan && !(['save','move'].includes(command) || command === 'plan' && values['estimate-cas']
    || ['sync','migrate'].includes(command) && !argument && !values.from)) {
    throw new CliUsageError('--verify-all and --no-stat-cache apply to capture or plan --estimate-cas');
  }
  const statCache = !forceScan;
  const capturePolicy = {includeEphemeral: Boolean(values['include-ephemeral']), strictSymlinks: Boolean(values['strict-symlinks'])};
  const shareOptions={denyTerms:optional('deny-terms')?readDenyTerms(required('deny-terms')):undefined};
  const settings=saveSettings({share:values.share,chat:values.chat,workspace:values.workspace,skills:values.skills,paths:values.paths,turns:values.turns});
  const mode=settings.workspaceMode;
  const exclude=values.exclude as string[]|undefined;
  const include=values.include as string[]|undefined;
  const conflict=optional('on-conflict') as ConflictAction|undefined;
  if(conflict&&!['fail','backup','skip-workspace'].includes(conflict))throw new CliUsageError('Invalid attach conflict action');
  if((conflict||values.attach)&&(!['load','clone'].includes(command)||!values.attach))throw new CliUsageError('Overlay options require load or clone --attach');
  const loadOptions:DesktopOptions = {t3ImportProject,t3Provider:provider,attach:optional('attach'),onConflict:conflict,rewriteBuiltins:!values['no-tool-rewrite'],
    ...(requestedDshProfile?{dshProfile:requestedDshProfile}:{}),
    ...(optional('target-tools')?{availableTargetTools:optional('target-tools')!.split(',').map(name=>name.trim())}:{})};
  if(command==='rebuild') {
    if(!values.sandbox)throw new CliUsageError('Explicit --sandbox is required to execute rebuild declarations');
    console.log(JSON.stringify(await rebuildFromRecovery(required('recovery'),{sandbox:true}),null,2));
    process.exit(0);
  }
  if (command === 'plan') {
    await printOutput(report(planWorkspace({ ...capturePolicy, content:mode?settings.content:undefined, workspaceMode:mode, include, exclude, workspace: project(), resources: optional('resources'),
      estimateCAS:!!values['estimate-cas'],store:resolveStorePath(optional('store')),statCache,
      ...(optional('large-file-bytes') ? {largeFileBytes: Number(optional('large-file-bytes'))} : {}) }),render.planText));
    process.exit(0);
  }
  if((command==='audit'||command==='inspect') && argument){
    const result=await inspectArchive(command,argument,shareOptions,optional('store')?new Store(required('store')):undefined);
    if(result){
      await printOutput('passed' in result?report(result,render.auditText):report(result,render.inspectText));
      process.exit('passed' in result && !result.passed?1:0);
    }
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
      const path=argument==='~'||argument.startsWith('~/')||process.platform==='win32'&&argument.startsWith('~\\')?resolve(process.env.HOME||homedir(),argument.slice(2)):argument;
      const workspace=numeric?current:resolveWorkspace(path,current).workspace;
      selected=await selectCliSession({workspace,constrainWorkspace:!numeric||!!values.dir,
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
  let selection:DiscoveredSession|undefined;
  const prompt=<T>(operation:()=>Promise<T>)=>feedback?feedback.prompt(operation):operation();
  const confirm=interactive && !values.yes ? async(options:SaveOptions,preview:Preview):Promise<{renamedFrom?:string}>=>{
    const previous=options.ref?store.readRef(options.ref):undefined;
    if(!preview.destination&&!previous&&!preview.output&&options.workspaceMode!=='all'&&!options.includeEphemeral&&!options.resources){
      options.newRef=true;
      return {};
    }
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
      const select=()=>selectCliSession({workspace,constrainWorkspace:!!values.dir,harness:selectedHarness,
        selector:positionalSelector??selector,view:err,prompt:!!values.pick && selector===undefined,strictSingle:!!values['strict-single']});
      const selected=row??await (values.pick && selector===undefined?prompt(select):select());
      selection=selected;
      assertSessionUnchanged(selected);
      ({workspace,harness:selectedHarness,session,record,workspaceAlias,verifySelection}=selectedSession(selected));
      if(selected.workspaceMissing)workspaceAlias=undefined;
      if (!values.json && !process.stdout.isTTY && !['save','move'].includes(command))
        console.error(`Selected ${selectedHarness} session ${selected.id} in ${workspace}`);
    }
    if(!session || !selectedHarness)throw new CliUsageError('Pass --harness when supplying an explicit --session');
    if(selectedHarness==='pi-roam' && !record){
      const source=readMain(resolve(session),false);
      workspace=source.workspace??portableWorkspace;
      if(values.dir && workspace!==requestedWorkspace)throw new CliUsageError('Pi Roam workspace does not match --dir');
      record={harness:'pi-roam',id:source.id,revision:source.revision,historyOnly:!source.workspace};
    }
    if(positionalRef && optional('ref') && positionalRef!==optional('ref'))throw new CliUsageError('Conflicting save reference names');
    const newRef=command==='save' && positionalRef===undefined && !optional('ref');
    const ref=newRef?defaultSaveRef(store,workspace):
      positionalRef??optional('ref')??(command==='move'?undefined:workspaceReference(values.pick?workspace:requestedWorkspace));
    if(ref!==undefined)assertDistributionRef(ref);
    const missing=selection?.workspaceMissing || command==='save' && !record?.historyOnly && workspaceMissing(workspace);
    if(missing && command!=='save')throw new CliUsageError('The original project directory is missing. Use cap save to capture its history.');
    if(missing && values.skills && settings.content.skills!=='none')throw new CliUsageError('The original project directory is missing. Omit --skills or use -s none.');
    const roam=selectedHarness==='pi-roam';
    const logical=selectedHarness==='t3code'&&!record?.bridge;
    const historyOnly=!!record?.historyOnly;
    if(roam && historyOnly && mode && mode!=='none')throw new CliUsageError('Pi Roam history-only requires -w none');
    const workspaceMode=historyOnly?'none':mode??(command==='save' && !missing?defaultWorkspaceMode(workspace):undefined);
    const content={...settings.content};
    if((logical||roam)&&!values.chat)content.chat='text';
    if(historyOnly&&(!roam||!values.skills))content.skills='none';
    if(workspaceMode==='git' && !workspaceGit(workspace))throw new CliUsageError('Git mode needs a repository. Use -w used or -w all.');
    const options:SaveOptions={
      ...capturePolicy,share:settings.share,protectText:settings.protectText,content:command==='save'||roam?content:undefined,harness:selectedHarness,verifySelection,workspaceAlias,activeCaller,statCache,workspaceMode,
      include:historyOnly&&!roam?undefined:include,exclude,newRef,
      runtime:optional('runtime'),session:resolve(session),record,workspace,resources:historyOnly&&!roam?undefined:optional('resources'),ref,
      parent:optional('parent'),view:optional('view'),leaf:optional('leaf'),
    };
    const captureOptions=roam?roamOptions(options):options;
    return missing?sessionSaveOptions({...captureOptions,workspaceMissing:true}):captureOptions;
  };
  const here=!!(values.here||values['in-place']);
  if(here && (values.into||values.attach||values['isolated-state']))throw new CliUsageError('--here needs a live in-place restore');
  if((here||values['isolated-state'])&&!['load','move','migrate'].includes(command))throw new CliUsageError('Desktop restore options apply to load, move and migrate');
  let result: unknown;
  let rendered:string|undefined;
  const humanReceipt=out.columns && ['save','export','load','import','move','migrate','push','pull'].includes(command);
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
      const includeLogs=!!(values.report||values.log);
      if(includeLogs&&values.json)throw new CliUsageError('Use either --json or --report');
      const limit=Number(optional('limit')??30);
      if(values.limit!==undefined&&(!includeLogs||!Number.isInteger(limit)||limit<1||limit>200))
        throw new CliUsageError('--limit requires --report or --log and a count from 1 to 200');
      progress('verify');
      if(includeLogs){
        const diagnostics=doctorReport(store,limit,runLog.invocation);
        if(!diagnostics.valid){process.exitCode=1;runLog.failed(new Error('Diagnostic check failed'),'DOCTOR_CHECK_FAILED');}
        rendered=diagnostics.text;
      }else{
        const checks=doctor(store);
        if(!checks.store.valid){process.exitCode=1;runLog.failed(new Error('Store integrity check failed'),'STORE_INVALID');}
        rendered=report(checks,render.doctorText);
      }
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
      const ssh=address.startsWith('ssh://');
      if(values['install-remote'] && !ssh)throw new CliUsageError('--install-remote requires an SSH target');
      const transfer=await transferImage(store,command,name,address,{ref,expected});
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
      result = withHandoffResume({...received,restored},store.root);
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
    case 'export': {
      if(!argument)throw new CliUsageError('Usage: cap export <name> -o <file.capsule>');
      if(positionals.length>2)throw new CliUsageError('Choose a single image name');
      const output=optional('output')??optional('out')??argument+'.capsule';
      if(!hasStoredRef(store,argument) && !(/^[a-f0-9]{64}$/.test(argument) && existsSync(store.objectPath(argument))))
        throw new Error('Image not found: '+argument+'. Use cap save first.');
      const archive=resolve(output);
      archiveAttempt={path:archive};
      const bundle=await createBundle(store,argument,archive,optional('base'),{force:!!values.force});
      archiveAttempt=undefined;
      result={name:argument,ref:argument,image:bundle.image,bundle,archive,openCommand:'cap load '+shellWord(output)};
      break;
    }
    case 'save': {
      const output=optional('output')??optional('out');
      const base=optional('base');
      if(positionals.length>2 || argument==='')throw new CliUsageError(saveUsage());
      if(base!==undefined && !output)throw new CliUsageError('--base requires -o/--out');
      const review=(sessions:SaveOptions[]=[])=>{
        if(!confirm||sessions.length&&!settings.share)return;
        const verify=sessions.map(item=>{
          if(item.verifySelection)return item.verifySelection;
          const before=stamp(item.session);
          return ()=>assertStamp(item.session,before);
        });
        return async (report:ShareReview|undefined,ref:string,previous:string|null)=>{
          const scope:string[]=[];
          const content=sessions[0]?.content??settings.content;
          if(report&&content.chat!=='text')scope.push(content.chat==='calls'?'tool arguments':'full tool history');
          if(report&&content.paths==='keep')scope.push('original paths');
          if(report&&((sessions[0]?.workspaceMode??mode)!=='none'||sessions[0]?.include?.length||include?.length))scope.push('project files');
          if(!report&&output)scope.push('private backup');
          if(output&&values.force&&existsSync(resolve(output)))scope.push('replacing the existing archive');
          const name=await prompt(()=>confirmShare(report,ref,previous?unusedRef(store,ref):undefined,output,scope,err));
          for(const check of verify)check();
          return name;
        };
      };
      if(values.from!==undefined){
        if(argument!==undefined||values.pick||values['strict-single']||values.session||values.dir||values.harness||values.recent||values.limit||
          values.view||values.runtime||values.resources||forceScan||values['include-ephemeral']||values['strict-symlinks'])
          throw new CliUsageError('Choose --from <image> or a live session');
        const from=required('from'),root=store.resolve(from);
        const original=store.image(store.collection(root)?.members[0].image??root);
        if(original.harness==='pi-roam'){
          if(!values.chat)settings.content.chat='text';
          if(original.workspaceMode==='none' && !original.resources){
            settings.workspaceMode??='none';
            if(!values.skills)settings.content.skills='none';
          }
        }
        const saved=await deriveWithReview(store,root,{...settings,ref:optional('ref'),include,exclude,leaf:optional('leaf')},review());
        const archive=output?resolve(output):undefined;
        const bundle=archive?await exportSaved(store,saved,{output:archive,base,force:!!values.force}):undefined;
        result={...saved,name:saved.ref,savedPath:join(store.root,'refs',saved.ref),archive,bundle,
          openCommand:'cap load '+shellWord(output??saved.ref)};
        break;
      }
      const source=argument;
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
      if(wizard || limit || recent || multiple){
        if((source!==undefined && values.pick) || (expression!==undefined && (limit || recent || wizard)) ||
            limit && (recent || wizard) || values.session || selfCapture || values['strict-single'])
          throw new CliUsageError('Choose a single session selector');
        rows=await prompt(()=>selectMany({workspace:project(),harness:harness('harness'),constrainWorkspace:!!values.dir,
          prompt:wizard,view:err,selector:expression},limit,recent));
        if(rows.some(row=>row.workspace!==rows[0].workspace))throw new CliUsageError('Choose sessions from one workspace per collection');
      }
      const options=await capture(undefined,rows.length?undefined:source,rows[0]).catch(error=>{
        if(source!==undefined && error instanceof Error && error.message==='No session matches selection')
          throw new CliUsageError(error.message+'. '+saveUsage());
        throw error;
      });
      const sessions=[options];
      for(const row of rows.slice(1))sessions.push(await capture(options.ref,undefined,row));
      if(rows.length)selection=rows[0];
      const summary=wizard?await prompt(()=>customizeCapture(options,sessions)):undefined;
      const confirmed=settings.share?undefined:await confirm?.(options,{output,summary,members:rows.length>1?rows:undefined});
      for(const item of sessions){item.ref=options.ref;item.newRef=options.newRef;}
      const saved=await saveSelection(store,rows.length?rows.map((row,i)=>({
        options:sessions[i],title:row.title??row.firstMessage??row.id,updatedAtMs:row.updatedAtMs??row.completedAtMs,
      })):options,review(sessions));
      const ref=saved.ref;
      const archive=output?resolve(output):undefined;
      const bundle=archive?await exportSaved(store,saved,{output:archive,base,force:!!values.force}):undefined;
      const storeFlag=optional('store')?' --store '+shellWord(store.root):'';
      result={...saved,estimate:summary,...(confirmed?.renamedFrom?{renamedFrom:confirmed.renamedFrom}:{}),savedPath:join(store.root,'refs',ref),name:ref,
        source:'members' in saved?{workspace:options.workspace}:
          {harness:options.harness,...(options.record?.bridge?{nativeProvider:options.record.bridge.harness}:{}),version:store.image(saved.image).harnessVersion,session:options.session,...(options.record?{id:options.record.id}:{}),workspace:options.workspace},
        ...(archive && bundle?{archive,bundle}:{}),
        openCommand:'cap load '+shellWord(output??ref)+(output?'':storeFlag),
        loadCommand:'capsule load '+shellWord(ref)+storeFlag};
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
      const input = argument ?? workspaceReference(project());
      const into=optional('into')??(values.attach?defaultAttachDestination(required('attach')):undefined);
      // Git archives can target a clean clone. Validate it against the
      // admitted image before creating the desktop restore directory.
      const clone=into && !values['isolated-state'] && !values.attach && existsSync(join(into,'.git'));
      // A prior native T3 publication can already own --into. Consult the
      // delivery receipt after admission, before creating another session.
      const retryT3=requestedTarget==='t3code'&&!values['isolated-state'];
      const prepared=await prepareLoad(store,input,{cwd:process.cwd(),destination:clone||retryT3?undefined:into,ref:optional('ref'),expected,from:optional('from')});
      if(prepared.kind==='collection'){
        if(workspaceHandoff)throw new CliUsageError('Antigravity workspace handoff requires a single image');
        if(t3ImportProject)throw new CliUsageError('--t3-import-project requires a single image. Review collection imports in T3 Code.');
        const {collection}=prepared;
        const members=values.pick?await prompt(()=>selectMembers(collection,memberSelector,err)):collection.members;
        const targets=[];
        for(const member of members){
          const target=requestedTarget??await prompt(()=>chooseReceiver(member.harness,!!interactive,err.rich));
          targets.push({member,target});
        }
        const isolated=!!values['isolated-state'];
        const loaded=await prepared.restore(targets,{project:project(),into,here,isolated,loadOptions});
        const receipt={...loaded,restored:loaded.restored.map(row=>withResume(row,store.root))};
        rendered=report(receipt,({restored},view)=>restored.map((row,index)=>
          (index+1)+'/'+restored.length+'  '+displayText(row.member.title)+'\n'+
          resultText('load',row,{...view,elapsed:row.elapsed,image:store.image(row.image),isolated,
            workspaceHandoff:false,into:index===0?into:undefined})).join('\n\n'));
        break;
      }
      if(values.pick)throw new CliUsageError('Member selection requires a collection');
      const {root,received}=prepared;
      const destination=into??restoreDestination(received?.ref??received?.image??input);
      let opened;
      if(workspaceHandoff){
        opened=attachAntigravityWorkspace(store,root,required('attach'),destination,conflict);
      }else{
        const target=requestedTarget??await prompt(()=>chooseReceiver(store.image(root).harness,!!interactive,err.rich));
        const restored=await prepared.restore(target,values['isolated-state']
          ?{isolated:true,destination,loadOptions}
          :{isolated:false,project:project(),into:optional('into'),here,loadOptions});
        opened=withResume(restored,store.root);
      }
      result=received?{...received,...opened,restored:opened}:opened;
      break;
    }
    case 'fork': {
      const ref=optional('ref');
      rendered=report(fork(store,image(),ref),(value,view)=>render.derivedText(value,view,ref,optional('store')));
      break;
    }
    case 'sync': {
      if(positionals.length!==2)throw new CliUsageError('Usage: cap sync <name> --to <target>');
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
      const imageOrRef=image(),ref=optional('ref');
      let remoteExpected = expected;
      const synchronize = async () => {
        if (target) return sync(store,target,imageOrRef,ref);
        const update = await syncSSH(store,to,imageOrRef,{ref,expected:remoteExpected});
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
        const handoff=await localHandoff(store,source,{target,into:values.into===undefined?undefined:required('into'),isolated:!native,
          confirm:confirm && (async(capture,project,existing)=>{await confirm(capture,{destination:{target,project,existing,isolated:!native}});}),
          here:here||typeof source==='string'&&values.dir?project():undefined,ref,loadOptions});
        result=withHandoffResume(handoff,store.root);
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
      if(!ssh && endpoint.includes('://'))throw new Error('Use clone or load to restore from an HTTP endpoint');
      if(!ssh && expected!==undefined)throw new Error('--expected requires a distribution transport');
      const source=savedImage??await capture(undefined,move?argument:undefined);
      if(ssh && native && typeof source!=='string'){
        result=await remoteHandoff(store,endpoint,source,opts,{
          confirm:confirm && (async(capture,project,existing)=>{
            await confirm(capture,{destination:{target:target??source.harness,project,host:endpoint,existing}});
          }),
        });
      }else{
        if(typeof source!=='string')await confirm?.(source,{destination:{target:target??source.harness,project:into,host:endpoint,isolated:true}});
        const id=typeof source==='string'?source:save(store,source).image;
        if(host)result=await remoteHandoff(store,host,id,opts);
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
    case 'audit': {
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
  if(error instanceof SavedExportError){
    archiveAttempt=error;
    error=error.cause;
  }
  runLog??=startCliLog(activeCommand,'welcome');
  feedback?.stop();
  if(isCancelled(error) || error instanceof Error && isCancelled(error.cause)){
    runLog.failed(error,'CANCELLED');
    process.stderr.write(activeCommand==='recall' && chineseUI()?'已取消。\n':'Cancelled.\n');
    process.exit(130);
  }
  const sqliteCode=error instanceof Error && 'errcode' in error?Number(error.errcode):0;
  const rollback=activeCommand==='history' && sqliteCode===776; // SQLITE_READONLY_ROLLBACK
  const readOnly=activeCommand==='recall' && (sqliteCode&255)===8;
  const detail=rollback?(chineseUI()?'上次收集被中断。请运行 cap recall 自动恢复历史库，出现来源菜单后可按 Esc 退出。':
    'A previous collection was interrupted. Run cap recall to recover History. You can press Esc at the source picker.'):
    readOnly?(chineseUI()?'无法写入历史库。请检查历史目录和索引的写入权限，保留日志文件后重试。':
      'History is not writable. Check write access to the history directory and index. Keep the journal files intact and retry.'):
      errorDetail(error);
  runLog.failed(error,error instanceof CliUsageError?'CLI_USAGE':callerError(detail)?.code??setupError(detail)?.code);
  if (process.stderr.isTTY && !jsonErrors) {
    const err=terminal(process.stderr,process.argv.includes('--allow-active-caller-turn'));
    const busy=activeCommand==='recall' && /Could not lock history|database is locked|SQLITE_BUSY/i.test(detail);
    const message=busy?(chineseUI()?'历史库正忙。请等待其他收集完成，或在原窗口按 Esc 停止后重试。':
      'History is busy. Wait for the other collection to finish or press Esc in its window, then retry.'):
      error instanceof CliUsageError ? usageErrorText(detail,activeCommand,err.color)
      :errorText(detail,feedback?.stage,archiveAttempt,err.color);
    process.stderr.write(message+'\n');
  } else process.stderr.write(JSON.stringify({error:detail,...callerError(detail),...setupError(detail),
    saved:archiveAttempt?.saved,shareReview:archiveAttempt?.shareReview})+'\n');
  process.exitCode = 1;
}
