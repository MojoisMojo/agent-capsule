import type {ShareReview} from '../src/share-review.ts';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {ChatSelections,grabText} from '../src/chat-pull.ts';
import type {ChatSource} from '../src/chat-handoff.ts';
import {rowNumbers} from '../src/cli-selection.ts';
import {commandVerb,saveUsage} from '../src/command-verbs.ts';
import {activeRunLog} from '../src/run-log.ts';
import {storeDirectory,workspaceReference} from '../src/capsule-paths.ts';
import {withResume,withHandoffResume} from '../src/cli-paths.ts';
import {resultText} from '../src/cli-result.ts';
import {displayText} from '../src/cli-ui.ts';
import type {RegisterDsh} from '../src/desktop-restore.ts';
import {harnessId,isHarness,requireReceiver,restorableHarnesses,type Harness} from '../src/harnesses/catalog.ts';
import type {CaptureRecords,load} from '../src/image.ts';
import {remoteSetupNotice,recallScope,recallUsage,numberedFlags,numberedUsage} from '../src/history/hosts.ts';
import {isHistorySelector} from '../src/history/clients.ts';
import {checkRecallSelectors,historyFlags,lookupStrings} from '../src/history/options.ts';
import {resolveTarget} from '../src/remotes.ts';
import {resolveWorkspace,type DiscoveredSession} from '../src/session-discovery.ts';
import {assertHash,Store} from '../src/store.ts';
import {hostIO,hostRequest,skippedLinks,withHostCapture} from './host-io.ts';
import {workflowFlags,workflowHelp,workflowSettings} from './workflow.ts';

type Recovery=ReturnType<typeof load>;
interface ChatHost {
  harness:'pi'|'dsh';
  id:string;
  cwd:string;
  session:string;
  selections:ChatSelections;
  help:string;
  activeTools():Promise<string[]>;
  capture<T>(run:(state:CaptureRecords)=>Promise<T>):Promise<T>;
  registerDsh?:RegisterDsh;
  ready?():Promise<void>;
  notify?(text:string):void;
  historyNotice?(notice:string):void;
  activate(recovery:Recovery,message:string,attach:boolean):Promise<{accepted:boolean;text:string}>;
}

export const chatCommandDescription='Collect, package or search past chats, save, move, share or load sessions';
export const chatPrimaryCommands=['sessions','recall','history','images','image','save','load','move','export','import','rm','remote','audit','update','help'] as const;
export const chatCommands=['sessions','recall','history','images','image','save','load','move','export','import','rm','remote','push','pull','setup','update',
  'plan','fork','inspect','diff','audit','store','status','help'];

export function chatHelp(harness:'pi'|'dsh',all=false):string{
  const lines=[
    'Capsule — search and package chat history, save, move, share or load sessions (zero model tokens).',
    'Core workflow:',
    '  /cap recall --local · Collect coding and office chats across all local accounts. Optional web link on desktop (5 minutes).',
    '  /cap recall --harness codex,workbuddy · Mix local clients or select chatgpt,gemini,doubao-web for web chats',
    '  /cap recall --host laptop · Add coding chats from an SSH host',
    '  /cap recall export [--index] [-o chats.hcapsule] · Include local and indexed web and office chats',
    '  /cap recall import <file> · Import offline chats or a ChatGPT, Gemini or DeepSeek web ZIP',
    '  /cap history --status [--year YYYY] · Check collection and annual coverage',
    '  /cap history [text] [--role user|assistant] [--since YYYY-MM-DD] · Search offline',
    '  /cap history --session <id> [-n <limit>] [--offset <n>] · Read in order',
    '  /cap sessions [-a] [--harness <id>] [--grep <text>]',
    '  /cap images · /cap image ls|rm|rename <old> <new> [-f]',
    workflowHelp.split('\n').slice(0,6).join('\n'),
    '  /cap load <name|file|url> [<harness>] [-d <dir>|--attach .|--here]',
    `  /cap move [1|id] --to <${restorableHarnesses.join('|')}>`,
    '  /cap rm <name>',
    '  /cap audit <name|file> [--deny-terms <file>]',
    '  /cap export <name> [file.capsule] [-f]',
    '  /cap import <file.capsule> [name] [-f]',
    '  /cap setup · /cap update',
    'Transfer & inspect:',
    '  /cap remote add|ls|rm · /cap push <name> <target> · /cap pull <name> <target>',
    '  /cap inspect|diff|audit|fork · /cap plan · /cap status · /cap store gc',
  ];
  if(!all){
    lines.push('Run "/cap help --all" for advanced options.');
    return lines.join('\n');
  }
  const target=harness==='dsh'?'DSH':'Pi';
  lines.push(
    'Advanced workflow:',
    '  /cap '+recallUsage,
    '  /cap '+numberedUsage+' · Use the list from /cap recall --list-hosts',
    '  /cap recall --harness chatgpt,gemini,doubao-web --web-range since|year|all · Collect web chats on a desktop',
    '  /cap recall --harness workbuddy --profile <id> · Select one account by its 12-character ID',
    '  /cap recall import <file> --harness deepseek · Import a DeepSeek web ZIP or conversations.json',
    '  /cap recall import <file> --harness <office-client> · Read a selected transcript',
    '  /cap recall --harness doubao-web · Collect Doubao chats in the browser extension',
    '  /cap recall export --recap --harness doubao-web · Prepare a local Recap snapshot',
    '  /cap recall export --harness <client,...> [--profile ID] [--index] [-o office.hcapsule]',
    '  /cap recall agentsview <chatgpt|gemini> <sessions.db> · Import from AgentsView',
    workflowHelp.split('\n').slice(6).join('\n'),
    'Options & notes:',
    '  '+remoteSetupNotice,
    '  Use --store <dir> with any command. Quote paths containing spaces.',
    '  load/move accept --target-tools name,name and --no-tool-rewrite for dialect debugging.',
    `  save generates a project and time tag by default. Use -t/--tag or --ref to name it. Use -o to export the saved image. Load creates a new ${target} session.`,
    '  Aliases: /cap, /capsule. Additional commands: grab, migrate, sync.',
  );
  return lines.join('\n');
}

function words(input: string): string[] {
  const result: string[] = [];
  let word = '';
  let quote = '';
  let started = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    // File pickers quote spaces with double quotes. Apostrophes and Windows
    // separators in the path are literal, not shell quotes or escapes.
    if (!started && character === '@') {
      const mention = /^@(?:"([^"]+)"|([^"\s]+))(?=\s|$)/.exec(input.slice(index));
      if (mention && /\.(?:h?capsule|agb)$/i.test(mention[1] ?? mention[2])) {
        result.push('@' + (mention[1] ?? mention[2]));
        index += mention[0].length - 1;
        continue;
      }
    }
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

function parse(text:string){
  const argv=words(text).map(token=>token==='-rn'?'--recent':token);
  const {positionals:[raw='',...args],values,tokens}=parseArgs({args:argv,allowPositionals:true,tokens:true,options:{
    tag:{type:'string',short:'t'},local:{type:'boolean'},'list-hosts':{type:'boolean'},'all-hosts':{type:'boolean'},
    'pick-hosts':{type:'string'},'except-hosts':{type:'string'},'list-id':{type:'string'},
    'web-range':{type:'string'},profile:{type:'string'},year:{type:'string'},since:{type:'string'},until:{type:'string'},offset:{type:'string'},source:{type:'string'},
    project:{type:'string'},role:{type:'string'},session:{type:'string'},branches:{type:'string'},status:{type:'boolean'},
    ...workflowFlags,store:{type:'string'},resources:{type:'string'},target:{type:'string'},to:{type:'string'},
    from:{type:'string'},host:{type:'string'},image:{type:'string'},harness:{type:'string'},ref:{type:'string'},expected:{type:'string'},
    dir:{type:'string',multiple:true},grep:{type:'string'},limit:{type:'string',short:'n'},recent:{type:'string'},
    all:{type:'boolean',short:'a'},force:{type:'boolean',short:'f'},
    'include-internal':{type:'boolean'},'estimate-cas':{type:'boolean'},'large-file-bytes':{type:'string'},
    'no-tool-rewrite':{type:'boolean'},'target-tools':{type:'string'},'isolated-state':{type:'boolean'},
    here:{type:'boolean'},'in-place':{type:'boolean'},output:{type:'string',short:'o'},out:{type:'string'},
    index:{type:'boolean'},recap:{type:'boolean'},base:{type:'string'},input:{type:'string',short:'i'},
  }});
  for(const token of tokens){
    if(token.kind!=='option'||(token.name!=='ref'&&token.name!=='tag'))continue;
    if(values.ref!==undefined && token.value!==values.ref)throw new Error('Conflicting --tag and --ref names');
    values.ref=token.value;
  }
  const verb=commandVerb(raw);
  const action=verb==='migrate'&&args.length!==3?'move':verb;
  if(action && !chatCommands.includes(action) && !['grab','pull-workspace','migrate','sync'].includes(action))
    throw new Error('Unknown command /cap '+displayText(raw)+'. Run /cap help.');
  for(const flag of ['harness','to','target'] as const){
    const value=values[flag];
    if(typeof value==='string')values[flag]=harnessId(value)??value;
  }
  const allowed:Record<string,string[]>={
    ...Object.fromEntries([...lookupStrings,'session','status'].map(key=>[key,['history']])),
    'web-range':['recall'],'list-hosts':['recall'],'all-hosts':['recall'],
    ...Object.fromEntries(numberedFlags.map(key=>[key,['recall']])),
    resources:['plan','save','fork','move'],target:['load','move','migrate'],to:['load','move','migrate','push','sync'],
    from:['save','move','pull','sync'],host:['move','recall'],local:['recall'],image:['move'],profile:['recall'],harness:['sessions','save','move','history','recall'],dir:['sessions','save','move','plan','load'],
    expected:['push','pull','import','sync'],ref:['sync','save','import','move','push','pull','load','fork'],input:['import'],
    grep:['sessions'],'include-internal':['sessions','history'],
    limit:['sessions','save','history'],recent:['save'],force:['save','export','import','image'],all:['sessions','help'],
    ...Object.fromEntries(['estimate-cas','large-file-bytes'].map(key=>[key,['plan']])),
    output:['save','export','recall'],'on-conflict':['load','recall'],index:['recall'],recap:['recall'],out:['save','export'],base:['save','export'],
    ...Object.fromEntries(['here','in-place','isolated-state'].map(key=>[key,['load','move']])),
    ...Object.fromEntries(['target-tools','no-tool-rewrite'].map(key=>[key,['load','move','migrate']])),
  };
  for(const [key,value] of Object.entries(values)){
    if(value===''||Array.isArray(value)&&value.includes(''))throw new Error('Missing value for --'+key);
    if(allowed[key]&&!allowed[key].includes(action))throw new Error('--'+key+' requires '+allowed[key].join(' or '));
  }
  if(values.to && values.target && values.to!==values.target)throw new Error('Conflicting --to and --target');
  if(values.dir && values.dir.length>1 && action!=='sessions')throw new Error('Only sessions accepts multiple workspaces');
  if(values.all && values.dir)throw new Error('Use either -a or --dir, not both');
  if(values.harness!==undefined&&action!=='recall'&&!(action==='history'?isHistorySelector:isHarness)(values.harness))throw new Error('Unknown source harness');
  if(values.out&&values.output&&values.out!==values.output)throw new Error('Conflicting output paths');
  if(values.base&&!values.out&&!values.output)throw new Error('Choose an output file with -o');
  return {action,verb,args,values,tokens};
}

export async function chatCommand(text:string,host:ChatHost):Promise<string>{
  const start=Date.now();
  const {action,verb,args,values,tokens}=parse(text);
  activeRunLog()?.identify(verb);
  const {cwd,id,harness,selections,registerDsh}=host;
  const home=process.env.HOME||homedir();
  const path=(value:string)=>value==='~'?home:resolve(cwd,value.startsWith('~/')?join(home,value.slice(2)):value);
  // DSH's picker and Pi's file completion emit @path or @"path with spaces".
  // Resolve a picked file before image lookup so a same-named ref cannot shadow it.
  const inputFile=(value:string)=>path(value.startsWith('@')&&value.length>1?value.slice(1):value);
  if(['load','inspect','audit','grab','pull-workspace'].includes(action) &&
      args[0]?.startsWith('@') && /\.(?:capsule|agb)$/i.test(args[0]) && !args[0].includes('://')){
    args[0]=inputFile(args[0]);
  }
  if(action==='history'){
    if(Object.keys(values).some(key=>!historyFlags.includes(key)))throw new Error('Usage: /cap history [text] [--session <id>]');
    return hostRequest('history',[args,values]);
  }
  if(action==='recall'){
    checkRecallSelectors(tokens);
    if(values.recap && args[0]!=='export')throw new Error('Use /cap recall export --recap --harness doubao-web.');
    if(args.length && Object.keys(values).every(key=>key==='output'||key==='on-conflict'||key==='index'||key==='recap'||key==='harness'||key==='profile')){
      if(values.output)values.output=path(values.output);
      if(args[0]==='import' && args[1])args[1]=inputFile(args[1]);
      if(args[0]==='agentsview' && args[2])args[2]=inputFile(args[2]);
      const reply=await hostRequest('historyFile',[args,values,cwd]);
      if(reply.notice)host.historyNotice?.(reply.notice);
      return reply.text;
    }
    const selected=values.harness!==undefined || values.profile!==undefined || values['web-range']!==undefined;
    const scope=recallScope(tokens.filter(t=>t.kind!=='option'||!['harness','profile','web-range'].includes(t.name)));
    if(args.length || !scope || selected && scope==='list' ||
        tokens.filter(t=>t.kind==='option' && t.name==='web-range').length>1)
      throw new Error('Usage: /cap '+recallUsage+' or /cap '+numberedUsage);
    const receipt=await hostRequest('recall',[cwd,selected && scope==='choose'?[]:scope,selected?values:undefined]);
    if(receipt.notice)host.historyNotice?.(receipt.notice);
    return receipt.text;
  }
  if(action==='update'){
    if(args.length)throw new Error('Usage: /cap update');
    return hostRequest('update',[]);
  }
  const root=storeDirectory(values.store?path(values.store):undefined,cwd);
  const settings=workflowSettings(action,values,path);
  const workspace=values.dir?.[0]?path(values.dir[0]):undefined;
  const sourceHarness=isHarness(values.harness)?values.harness:undefined;
  const count=(min:number,max=min)=>{if(args.length<min||args.length>max||args.includes(''))throw new Error(host.help);};
  const resources=values.resources?path(values.resources):undefined;
  const output=values.output??values.out;
  const archive=output?{output:path(output),base:values.base,force:!!values.force}:undefined;
  const expected=values.expected==='absent'?null:values.expected;
  if(typeof expected==='string')assertHash(expected);
  const capture={...settings.save,resources,ref:values.ref};
  const withSource=async<T>(selector:string|undefined,run:(source:ChatSource,verify?:()=>void)=>Promise<T>)=>{
    if(selector!==undefined){
      const selected=selections.select(id,selector);
      return run({selector,selected,cwd,workspace,harness:sourceHarness});
    }
    if(sourceHarness && sourceHarness!==harness || workspace && resolveWorkspace(workspace).workspace!==resolveWorkspace(cwd).workspace)
      throw new Error('Choose a session number or ID to capture a different conversation.');
    return host.capture(state=>withHostCapture(state,(descriptor,verify)=>run({descriptor,session:host.session,workspace:cwd},verify)));
  };
  const withCompanionHint=async(reply:string)=>{
    if(selections.companionHintShown)return reply;
    selections.companionHintShown=true;
    const tip=await hostRequest('onboardingHint',[]);
    return tip?reply+'\n\n'+tip:reply;
  };
  switch(action){
    case 'help':count(0);return values.all?chatHelp(harness,true):host.help;
    case 'setup':count(0);selections.companionHintShown=true;return hostRequest('setup',[]);
    case '':count(0);return withCompanionHint(await selections.recent(harness,id,hostIO.recent));
    case 'sessions':{
      count(0);
      const targets=values.all?[]:values.dir?.map(value=>resolveWorkspace(path(value)).workspace)??[resolveWorkspace(undefined,cwd).workspace];
      const result=await hostRequest('sessions',[{targets,harness:sourceHarness,limit:values.limit,grep:values.grep,includeInternal:values['include-internal']}]);
      selections.remember(id,result.rows);
      return withCompanionHint(result.text);
    }
    case 'images':count(0);return hostRequest('images',[root]);
    case 'image':{
      const sub=args[0]??'ls';
      if(sub==='ls'){
        count(0,1);
        if(values.force)throw new Error('--force applies only to /cap image rename');
        return hostRequest('images',[root]);
      }
      if(sub==='rm'){
        count(2);
        if(values.force)throw new Error('--force applies only to /cap image rename');
        const removed=await hostRequest('rm',[root,args[1]]);
        return 'Removed local image '+removed.removed;
      }
      if(sub==='rename'){
        count(3);
        const renamed=await hostRequest('rename',[root,args[1],args[2],!!values.force]);
        return 'Renamed local image '+renamed.from+' -> '+renamed.to+(renamed.overwritten?' (overwrote existing)':'');
      }
      throw new Error('Usage: /cap image ls | rm <name> | rename <old> <new> [-f]');
    }
    case 'status':{
      count(0);
      const names=await hostRequest('status',[root]);
      return 'Session '+id+'\nWorkspace '+cwd+'\nCapsule images\n'+(names.join('\n')||'No saved images yet. Use /cap save -t <name>.');
    }
    case 'plan':{
      count(0);
      const plan=await hostRequest('plan',[{...settings.save,workspace:workspace??cwd,resources,estimateCAS:values['estimate-cas'],store:root,
        largeFileBytes:values['large-file-bytes']?Number(values['large-file-bytes']):undefined}]);
      return 'Capsule file preflight\n'+JSON.stringify(plan,null,2);
    }
    case 'inspect':case 'audit':
      if(args.length!==1)throw new Error(workflowHelp);
      return hostRequest('inspect',[root,action,args[0],{
        file:path(args[0]),useStore:!!values.store,denyTermsFile:values['deny-terms']?path(values['deny-terms']):undefined,
      }]);
    case 'diff':
      if(args.length!==2)throw new Error(workflowHelp);
      return hostRequest('diff',[root,args[0],args[1]]);
    case 'store':
      if(args.length!==1||args[0]!=='gc')throw new Error(workflowHelp);
      return hostRequest('gc',[root,{pruneIncoming:values['prune-incoming'],dryRun:values['dry-run']}]);
    case 'import':{
      count(values.input?0:1,values.input?1:2);
      const input=values.input??args[0];
      if(values.input&&args[0]&&inputFile(args[0])!==inputFile(input))throw new Error('Conflicting import inputs');
      if(values.ref&&args[1]&&values.ref!==args[1])throw new Error('Conflicting import names');
      const result=await hostRequest('import',[root,inputFile(input),values.ref??args[1],expected,!!values.force]);
      return 'Imported '+input+'\nImage '+result.image.slice(0,12)+'\nRef '+result.ref;
    }
    case 'rm':{
      count(1);
      const removed=await hostRequest('rm',[root,args[0]]);
      return 'Removed local image '+removed.removed;
    }
    case 'remote':{
      const sub=args[0]??'ls';
      if(sub==='ls'){
        count(0,1);
        const items=await hostRequest('remote',['ls']);
        if(!Array.isArray(items))throw new Error('Unexpected remote response');
        return items.length?items.map(r=>r.name+'  '+r.target).join('\n'):'No configured remotes.';
      }
      if(sub==='add'){
        count(3);
        const added=await hostRequest('remote',['add',args[1],args[2]]);
        if(Array.isArray(added))throw new Error('Unexpected remote response');
        return 'Added remote '+added.name+' -> '+added.target;
      }
      if(sub==='rm'){
        count(2);
        const removed=await hostRequest('remote',['rm',args[1]]);
        if(Array.isArray(removed))throw new Error('Unexpected remote response');
        return 'Removed remote '+removed.name;
      }
      throw new Error('Usage: /cap remote add <name> <target> | ls | rm <name>');
    }
    case 'export':{
      count(1,2);
      if(args.length===2 && output)throw new Error('Conflicting archive paths');
      const file=output??args[1]??args[0]+'.capsule';
      const resolved=path(file);
      host.notify?.('⏳ Exporting capsule…');
      const result=await hostRequest('export',[root,args[0],{output:resolved,base:values.base,force:!!values.force}]);
      return 'Exported '+args[0]+' · '+result.image+'\n'+resolved;
    }
    case 'save':{
      if(archive)host.notify?.('⏳ Exporting capsule…');
      if(args.includes('')||args.length>1)throw new Error(saveUsage('/cap save'));
      const positive=(value:string,label:string)=>{
        if(!/^[1-9]\d*$/.test(value)||!Number.isSafeInteger(Number(value)))throw new Error('Expected a positive '+label);
        return Number(value);
      };
      const limit=values.limit!==undefined?positive(values.limit,'session count'):undefined;
      const recent=values.recent!==undefined?positive(values.recent,'recent session count'):undefined;
      const selector=args[0];
      const multiArg=selector && (/^\d+-\d+$/.test(selector)||selector.includes(','));
      if(limit && recent || (limit||recent) && selector!==undefined)throw new Error('Choose a single session selector');
      const settings={...capture,newRef:values.ref===undefined};
      const review=(saved:{shareReview?:ShareReview;ref:string})=>{
        if(!saved.shareReview)return '';
        const {passed,warnings,omittedTurns}=saved.shareReview;
        return (omittedTurns?'\nOmitted '+omittedTurns+' incomplete input(s).':'')+
          (passed?'\nPrivacy check found no matches. Review the text before sending.':
            '\nReview before sending — '+warnings.join(', ')+'. Run /cap audit '+saved.ref);
      };
      if(values.from!==undefined){
        if(selector!==undefined||limit||recent||workspace||sourceHarness||resources||values['verify-all']||values['no-stat-cache']||
          values['include-ephemeral']||values['strict-symlinks'])throw new Error('Choose --from <image> or a live session');
        const saved=await hostRequest('saveFrom',[root,values.from,settings,archive]);
        return 'Saved image '+saved.ref+'\n'+saved.image+'\n'+saved.report.count+' sensitive values removed.'+(archive?'\n'+archive.output:'')+review(saved);
      }
      if(limit || recent || multiArg){
        let rows:DiscoveredSession[]|undefined;
        if(limit || multiArg){
          const expr=limit?'1-'+limit:selector!;
          rows=[];
          for(const n of rowNumbers(expr))rows.push(selections.select(id,String(n))!);
        }
        const saved=await hostRequest('saveMany',[root,workspace??cwd,{rows,recent,harness:sourceHarness,constrainWorkspace:!!workspace},settings,archive]);
        const label=saved.count>1?`${saved.count} sessions in image ${saved.ref}`:`image ${saved.ref}`;
        return 'Saved '+label+'\n'+saved.image+'\n'+saved.report.count+' sensitive values removed.'+
          skippedLinks(saved.report.skippedExternalSymlinks)+(archive?'\n'+archive.output:'')+review(saved);
      }
      try{
        const saved=await withSource(selector,(source,verify)=>
          hostRequest('save',[root,source,settings,archive],{verify}));
        return 'Saved image '+saved.ref+'\n'+saved.image+'\n'+saved.report.count+' sensitive values removed.'+
          skippedLinks(saved.report.skippedExternalSymlinks)+(archive?'\n'+archive.output:'')+review(saved);
      }catch(error){
        const detail=error instanceof Error?error.message:String(error);
        if(selector!==undefined && detail.includes('No session matches selection'))throw new Error(detail+'. '+saveUsage('/cap save'));
        if(selector===undefined && /EMPTY_SESSION:|Complete a conversation turn before saving/i.test(detail)){
          const workspaceTarget=resolveWorkspace(undefined,cwd).workspace;
          let candidate=await hostRequest('sessions',[{targets:[workspaceTarget]}]);
          let scopeNote='this project';
          if(!candidate.rows.length){
            candidate=await hostRequest('sessions',[{targets:[]}]);
            scopeNote='all projects';
          }
          selections.remember(id,candidate.rows);
          if(!candidate.rows.length)return 'This chat is a new session without completed turns yet, and no earlier sessions were found to save.';
          return [
            'This chat is a new session without completed turns, so nothing was saved.',
            `Candidate sessions (${scopeNote}):`,
            candidate.text,
            'Reply with which session to save and how to pack it — e.g.: /cap save <number> [-t <name>] [--share] [-w none|used|git|all] (or /cap sessions -n 30 --grep <text> / -a to see more).',
          ].join('\n');
        }
        throw error;
      }
    }
    case 'grab':case 'pull-workspace':{
      count(1);
      await host.ready?.();
      const result=await hostIO.grab(root,args[0],harness,cwd,{selected:selections.select(id,args[0]),currentId:id,registerDsh,
        availableTargetTools:harness==='pi'?await host.activeTools():undefined});
      const message=grabText(result);
      return harness==='pi'&&!('registration' in result.restored)?(await host.activate(result.restored,message,false)).text:message;
    }
    case 'push':case 'pull':case 'sync':{
      const flag=action==='pull'?values.from:values.to??values.from;
      if(values.to&&values.from)throw new Error('Choose --to or --from');
      count(flag?1:2);
      const [image]=args,endpoint=flag??args[1];
      const ref=values.ref??(/^[a-f0-9]{64}$/.test(image)?undefined:image);
      if(action==='sync'){
        const remote=endpoint.includes('://');
        if(remote&&!/^(ssh|https?):\/\//.test(endpoint))throw new Error('Invalid transfer endpoint');
        if(remote&&!endpoint.startsWith('ssh://'))throw new Error('Use push or pull for HTTP registries');
        if(values.from&&!remote)throw new Error('--from requires an SSH endpoint for sync');
        const address=remote?endpoint:path(endpoint);
        if(!values.from){
          if(remote)return hostRequest('ssh',[root,image,address]);
          const copied=await hostRequest('sync',[root,address,image,ref]);
          return 'Synced '+copied.image+'\n'+copied.transferredObjects+' objects, '+copied.transferredBytes+' bytes\nTarget store '+address;
        }
        const result=await hostRequest('transfer',[root,'pull',image,address,{ref,expected,installRemote:false}]);
        return 'Pulled '+image+'\nImage '+result.image+'\n'+address;
      }
      const address=endpoint.startsWith('~/')?path(endpoint):resolveTarget(endpoint);
      const result=await hostRequest('transfer',[root,action,image,address,{ref,expected}]);
      return (action==='push'?'Pushed ':'Pulled ')+image+'\nImage '+result.image+'\n'+address;
    }
  }
  if(action==='fork'&&args.length===1){
    if(resources||values['include-ephemeral']||values['strict-symlinks']||values['verify-all']||values['no-stat-cache'])
      throw new Error('Capture options require a live chat fork into a new directory');
    const branch=await hostRequest('fork',[root,args[0],values.ref]);
    return 'Forked '+args[0]+'\nImage '+branch.image+(values.ref?'\nRef '+values.ref:'');
  }
  const receiver=values.to??values.target;
  if(action==='move'&&!receiver)throw new Error('Usage: /cap move [1|id] --to <harness>');
  const positionalTarget=action==='load'&&args.length===2&&!receiver?harnessId(args[1]):undefined;
  if(positionalTarget)requireReceiver(positionalTarget);
  const target=positionalTarget??receiver??harness;
  requireReceiver(target);
  const here=!!(values.here||values['in-place']);
  const isolated=!!values['isolated-state'];
  if(here&&(values.into||values.attach||isolated))throw new Error('--here needs an in-place restore');
  const direct=target==='dsh'&&!!registerDsh;
  const requested=values['target-tools']?.split(',').map(name=>name.trim());
  const localTools=target===harness&&!values.host?await host.activeTools():undefined;
  if(localTools&&requested?.some(name=>!localTools.includes(name)))throw new Error('Target tools must be active in this host.');
  const loadOptions={rewriteBuiltins:!values['no-tool-rewrite'],availableTargetTools:requested??localTools};
  const summary=(result:Parameters<typeof resultText>[1])=>resultText(action,result,{
    elapsed:Date.now()-start,isolated,into:values.into,attach:values.attach,workspaceHandoff:false,
  });
  if(action==='move'){
    count(0,1);
    const image=verb==='move'?values.image:args[0];
    if(values.image&&(args.length||verb!=='move'))throw new Error('Choose a single handoff source');
    if(image&&(sourceHarness||resources||values.workspace||values.include||values['include-ephemeral']||
      values['strict-symlinks']||values['verify-all']||values['no-stat-cache']))throw new Error('Choose an image or capture options');
    if(values.host&&(values.from||isolated))throw new Error('--host requires a native push to one SSH destination');
    if(values.from&&!image)throw new Error('--from requires a saved image');
    if((values.host||values.from)&&!values.into)throw new Error('SSH handoff requires --into');
    const into=values.into&&!values.host?path(values.into):values.into;
    const job={target,host:values.host,from:values.from,into,isolated,direct,loadOptions,
      here:here||image&&workspace?resolveWorkspace(workspace,cwd).workspace:undefined};
    const move=(source:ChatSource|string,verify?:()=>void)=>hostRequest('move',[
      root,source,{...capture,workspaceMode:values.workspace?capture.workspaceMode:undefined},job,
    ],{verify,registerDsh});
    const result=image?await move(image):await withSource(verb==='move'?args[0]:undefined,move);
    return summary('protocol' in result?result:withHandoffResume(result,root));
  }
  if(!['load','fork','migrate'].includes(action))throw new Error(host.help);
  const {attach,onConflict}=settings;
  let selector=args[0]??workspaceReference(resolveWorkspace(undefined,cwd).workspace);
  let into=settings.destination??(values.into?path(values.into):undefined);
  let storeRoot=root;
  let legacy=false;
  if(action==='fork'){
    count(2);
    if(values.ref)throw new Error('Use /cap fork <image> --ref <name> or /cap fork <name> <directory>');
    if(new Store(root).readRef(args[0]))throw new Error('Choose a new name for this fork.');
    into=path(args[1]);
    if(existsSync(into))throw new Error('Choose a new destination directory.');
    const saved=await withSource(undefined,(source,verify)=>hostRequest('save',[root,source,capture],{verify}));
    selector=(await hostRequest('fork',[root,saved.image,args[0],true])).image;
    legacy=true;
  }else if(action==='migrate'){
    // Preserve the original three-argument store-to-store command.
    count(3);
    if(args[1].includes('://'))return hostRequest('ssh',[root,selector,args[1],args[2],target,loadOptions]);
    storeRoot=path(args[1]);
    selector=(await hostRequest('sync',[root,storeRoot,selector,/^[a-f0-9]{64}$/.test(selector)?undefined:selector])).image;
    into=path(args[2]);
    legacy=true;
  }else{
    count(0,2);
    if(args.length===2 && !positionalTarget){
      if(into||here||attach)throw new Error('Choose a single load destination');
      into=path(args[1]);
      legacy=true;
    }
  }
  const same=target===harness;
  // The positional directory is the legacy recovery directory. Pi attach
  // also needs the host activation callback before committing its overlay.
  const recoveryOnly=isolated||legacy||!!attach&&same&&(target==='pi'||!direct);
  const activate=same&&!isolated&&(action!=='migrate'||harness==='dsh');
  if(activate)await host.ready?.();
  let activated:string|undefined;
  const show=async(recovery:Recovery)=>{
    const message='Continued '+selector+' in '+recovery.workspace+(recovery.platform.notice?'\n'+recovery.platform.notice:'');
    const result=await host.activate(recovery,message,!!attach);
    activated=result.text;
    return result.accepted;
  };
  const restored=await hostRequest('open',[storeRoot,selector,cwd,target,{...loadOptions,attach,onConflict},
    {into,here,isolated:recoveryOnly,activate,direct,ref:values.ref}],{activate:show,registerDsh});
  if(Array.isArray(restored))return restored.map((row,index)=>
    (index+1)+'/'+restored.length+'  '+displayText(row.member.title)+'\n'+
    resultText('load',withResume(row,storeRoot),{elapsed:row.elapsed,isolated:isolated||legacy,workspaceHandoff:false,
      into:index===0?into:undefined,attach:index===0?attach:undefined})).join('\n\n');
  if(!recoveryOnly&&activate&&target==='pi'&&!('registration' in restored))await show(restored);
  if(activated!==undefined)return activated;
  return summary(withResume(restored,storeRoot));
}
