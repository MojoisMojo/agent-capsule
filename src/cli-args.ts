import {parseArgs} from 'node:util';

import {contentFlags} from './save-options.ts';
import {commandVerb} from './command-verbs.ts';
import {checkRecallSelectors,historyFlags,lookupStrings} from './history/options.ts';
import {numberedFlags} from './history/hosts.ts';
import {harnessId} from './harnesses/catalog.ts';

export class CliUsageError extends Error {}

const files=['workspace','include','exclude','resources','include-ephemeral','strict-symlinks','verify-all','no-stat-cache'];
const capture=[...files,'dir','harness','session','pick','strict-single','allow-active-caller-turn','caller-id',
  'view','runtime','leaf','ref','yes','store'];
const restore=['to','target','into','here','in-place','dsh-profile','t3-provider','t3-import-project','isolated-state','target-tools','no-tool-rewrite'];
const archive=['output','out','base'];
const transfer=['ref','expected','store'];

// Validate after parsing so short forms, inline values and -- are interpreted
// by parseArgs. Legacy and internal commands retain their own validation.
const flags:Record<string,string[]>={
  version:['version'],
  update:['latest','next','check','yes','expected'],
  setup:['skills','pi','pi-roam','antigravity','dsh-desktop','dsh-profile'],
  recall:['local','host','list-hosts','all-hosts',...numberedFlags,'output','on-conflict','index'],
  history:historyFlags,
  sessions:['all','limit','harness','dir','grep','include-internal','pick'],
  images:['store'],
  image:['store','force'],
  save:[...capture,...archive,'from','share','chat','skills','paths','turns','force','limit','recent'],
  load:[...restore,...transfer,'pick','dir','attach','on-conflict','from'],
  move:[...capture,...restore,'parent','host','from','image','expected'],
  export:[...archive,'store','force'],
  rm:['store'],
  import:['input',...transfer,'force'],
  remote:[],
  push:['to','install-remote',...transfer],
  pull:['from','install-remote',...transfer],
  serve:['host','port','store'],
  inspect:['store'],
  diff:['store'],
  sync:['to','from','watch','interval',...transfer],
  'audit':['deny-terms','store'],
  fork:['ref','store'],
  doctor:['store','report','log','limit'],
  plan:[...files,'dir','estimate-cas','large-file-bytes','store'],
  rebuild:['recovery','sandbox'],
  store:['store'],
};

export function validateFlags(command:string,argument:string|undefined,tokens:ReturnType<typeof parseCliArgs>['tokens']){
  let allowed=!command?['version']:Object.hasOwn(flags,command)?flags[command]:undefined;
  // Browser modes are exclusive, including when new setup or collection flags are added.
  const has=(name:string)=>tokens.some(token=>token.kind==='option'&&token.name===name);
  if(command==='setup'&&has('browser'))allowed=['browser'];
  if(command==='recall')checkRecallSelectors(tokens);
  if(command==='recall'&&!argument&&!has('list-hosts')){
    allowed=[...flags.recall,'harness','profile'];
    if(!has('index')&&!has('output')&&!has('on-conflict'))allowed.push('web-range');
    if(has('author')||has('list-authors'))allowed=['local','harness','author','list-authors'];
  }
  if(command==='recall'&&has('safari')&&!argument)allowed=['safari','web-range','harness'];
  else if(command==='recall'&&argument==='diagnose-web')allowed=[];
  else if(command==='recall'&&has('web'))allowed=['web','on-conflict'];
  else if(command==='recall'&&argument==='import')allowed=['harness','on-conflict'];
  else if(command==='recall'&&argument==='export')allowed=['harness','profile','output','index'];
  if(!allowed && !['transport-stdio','grab','hub','clone','sync','migrate','preflight-external'].includes(command))
    throw new CliUsageError('Unknown command '+command);
  const maintenance=argument==='gc'?['dry-run','prune-incoming']:argument==='unlock'?['force-unknown']:[];
  for(const token of tokens){
    if(token.kind!=='option'||token.name==='json')continue;
    if(command==='store' && maintenance.includes(token.name))continue;
    if(token.name==='tag' && allowed?.includes('ref'))continue;
    const misplacedVersion=token.name==='version' && command && command!=='version';
    if(misplacedVersion || (token.name==='install-remote' && !allowed) || (allowed && !allowed.includes(token.name))){
      throw new CliUsageError(`Unknown option ${token.rawName} for cap ${command}`);
    }
  }
}

// Keep the command context even when strict option parsing fails.
export function cliVerb(args:string[]){
  return parseArgs({args,options:cliOptions(),strict:false,allowPositionals:true}).positionals[0];
}

function cliOptions(){
  const options: NonNullable<NonNullable<Parameters<typeof parseArgs>[0]>['options']> = { help: { type: 'boolean',short:'h' }, watch: { type: 'boolean' }, sandbox: {type:'boolean'}, 'force-unknown':{type:'boolean'}, 'estimate-cas':{type:'boolean'}, 'no-tool-rewrite':{type:'boolean'}, all:{type:'boolean',short:'a'} };
  for(const key of ['report','log','latest','next','check','skills','dsh-desktop','pi','pi-roam','antigravity','include-ephemeral','strict-symlinks','prune-incoming','dry-run','here','in-place','isolated-state','pick','strict-single','verify-all','no-stat-cache','allow-active-caller-turn'])options[key]={type:'boolean'};
  options.profile={type:'string'};
  options.author={type:'string'};
  options['list-authors']={type:'boolean'};
  options.local={type:'boolean'};
  options['list-hosts']={type:'boolean'};
  options['all-hosts']={type:'boolean'};
  for(const key of numberedFlags)options[key]={type:'string'};
  options.index={type:'boolean'};
  options.status={type:'boolean'};
  for(const key of lookupStrings)options[key]={type:'string'};
  options.include={type:'string',multiple:true,short:'I'};
  options.exclude={type:'string',multiple:true,short:'X'};
  options['install-remote']={type:'boolean'};
  options.force={type:'boolean',short:'f'};
  options.tag={type:'string',short:'t'};
  options.recent={type:'string'};
  options.output = {type:'string',short:'o'};
  options.input = {type:'string',short:'i'};
  options.limit = {type:'string',short:'n'};
  options['include-internal'] = {type:'boolean'};
  options.browser={type:'boolean'};
  options.web={type:'boolean'};
  options.safari={type:'boolean'};
  options['web-range']={type:'string'};
  // sessions may inspect several directories; every other command accepts one.
  options.dir = {type:'string',multiple:true};
  for (const key of ['out','image','attach','on-conflict','deny-terms','bindings','host','port','from','expected','base','harness', 'runtime', 'session', 'store', 'resources', 'ref', 'parent', 'view', 'leaf', 'into', 'target', 'to', 'interval', 'large-file-bytes', 'recovery', 'target-tools','caller-id','grep','dsh-profile','t3-provider','t3-import-project']) {
    options[key] = { type: 'string' };
  }
  options.version={type:'boolean',short:'v'};
  options.json={type:'boolean'};
  options.yes={type:'boolean',short:'y'};
  Object.assign(options,contentFlags);
  options.into.short='d';
  return options;
}

export function parseCliArgs(args:string[]){
  const options=cliOptions();
  const verb=cliVerb(args);
  const command=commandVerb(verb);
  if(command==='setup')options.skills={type:'boolean'};
  if(command!=='import'){
    delete options.input.short;
    options.pick.short='i';
  }
  // parseArgs has no optional-value flags. Keep bare --pick for the TTY prompt.
  let selector:string|undefined,seenPick=false;
  for(let i=0;i<args.length && args[i]!=='--';i++){
    if(args[i]==='-rn')args[i]='--recent';
    if(args[i]==='-i' && command!=='import'||args[i]==='--pick'||args[i].startsWith('--pick=')){
      if(seenPick)throw new CliUsageError('Choose a single --pick selection');
      seenPick=true;
    }
    if(args[i].startsWith('--pick=')){selector=args[i].slice(7);args[i]='--pick';}
    else if(args[i]==='--pick' && args[i+1] && !args[i+1].startsWith('-'))selector=args.splice(i+1,1)[0];
  }
  try{
    const parsed=parseArgs({args,allowPositionals:true,options,tokens:true});
    const {values,positionals}=parsed;
    const assign=(flag:string,value:string|undefined)=>{
      if(value===undefined)return;
      if(values[flag]!==undefined && values[flag]!==value)throw new CliUsageError('Conflicting --'+flag+' arguments');
      values[flag]=value;
    };
    for(const token of parsed.tokens){
      if(token.kind==='option' && (token.name==='tag'||token.name==='ref'))assign('ref',token.value);
      if(token.kind==='option' && (token.name==='t3-provider'||token.name==='t3-import-project'))assign(token.name,token.value);
    }
    for(const flag of ['harness','target',...(['load','move','migrate','clone','grab'].includes(command)?['to']:[])]){
      const value=values[flag];
      if(typeof value==='string')values[flag]=harnessId(value)??value;
    }
    const positionalHarness=(index:number,flag:string)=>{
      if(positionals.length>index+1)throw new CliUsageError('Too many arguments for cap '+command);
      const name=positionals[index];
      if(name===undefined)return;
      assign(flag,harnessId(name)??name);
      positionals.pop();
    };
    if(command==='push'||command==='pull'){
      if(positionals.length>3)throw new CliUsageError('Choose a single transfer target');
      if(positionals.length===3)assign(command==='push'?'to':'from',positionals.pop());
    }
    if(command==='sessions')positionalHarness(1,'harness');
    if(command==='load'||command==='move')positionalHarness(2,'to');
    if(verb==='mv' && (values.host!==undefined||values.from!==undefined||values.image!==undefined))
      throw new CliUsageError('cap mv transfers live sessions locally. Use cap push and then cap load on the receiving machine.');
    if(command==='import'||command==='export'){
      if(positionals.length>3)throw new CliUsageError('Too many arguments for cap '+command);
      if(positionals.length===3)assign(command==='import'?'ref':'output',positionals.pop());
    }
    if(values.out!==undefined && values.output!==undefined && values.out!==values.output)
      throw new CliUsageError('Conflicting archive paths');
    return {...parsed,selector,wizard:parsed.tokens.some(t=>t.kind==='option' && t.rawName==='-i' && t.name==='pick')};
  }catch(error){
    if(!(error instanceof Error))throw error;
    throw new CliUsageError(error.message);
  }
}

// Never suggest an internal transport or a retired spelling.
export function suggestCommand(verb:string){
  let best=3, suggestion:string|undefined;
  for(const name of [...Object.keys(flags),'mv']){
    if(Math.abs(verb.length-name.length)>2)continue;
    let row=Array.from({length:name.length+1},(_,i)=>i);
    for(const c of verb){
      const next=[row[0]+1];
      for(let i=0;i<name.length;i++)next.push(Math.min(row[i+1]+1,next[i]+1,row[i]+Number(c!==name[i])));
      row=next;
    }
    const distance=row[name.length];
    if(distance<best){best=distance;suggestion=name;}
    else if(distance===best)suggestion=undefined;
  }
  return suggestion;
}
