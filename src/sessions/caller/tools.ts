// Classify observed host calls without executing the shell, JavaScript or tools.
// Unrecognized programs have unknown effects; their output is not evidence that
// the project stayed unchanged.
import {realpathSync,lstatSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {basename,join,resolve,relative,isAbsolute} from 'node:path';
import {codexShellScript} from '../../harnesses/codex/shell-trace.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';
import {capsuleHome} from '../../capsule-paths.ts';
import {capturesCaller} from '../../command-verbs.ts';

export type CallerEffect = 'read'|'caller'|'caller-output'|'attempt'|'write'|'unknown';
type Token={kind:'word'|'separator'|'redirect';value:string};
type Args=Record<string,unknown>;
export interface CallerCommandContext {args:string[];workspace:string}

function valueOf(name:string,workspace:string):string|undefined{
  if(name==='HOME')return homedir();
  if(name==='PWD')return workspace;
  if(['CODEX_THREAD_ID','CLAUDE_SESSION_ID','CLAUDE_CODE_SESSION_ID'].includes(name))return process.env[name]??'';
}

// Words, list/pipeline separators, literal filenames and file descriptor
// redirects. Substitution, shell functions and dynamic evaluation stay opaque.
function tokens(script:string,cwd:string):Token[]|undefined{
  const out:Token[]=[];
  let word='',started=false,quote='';
  function flush(){if(started)out.push({kind:'word',value:word});word='';started=false;}
  for(let i=0;i<script.length;){
    const c=script[i++];
    if(c==='\\' && quote!=="'"){
      const next=script[i++];if(next===undefined)return;
      if(next!=='\n'){word+=quote && !['"','\\','$','`'].includes(next)?'\\'+next:next;started=true;}
      continue;
    }
    if(quote===c){quote='';continue;}
    if(!quote && (c==="'"||c==='"')){quote=c;started=true;continue;}
    if(quote!=="'" && c==='$'){
      const variable=/^(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/.exec(script.slice(i));
      if(!variable)return;
      const value=valueOf(variable[1]??variable[2],cwd);if(value===undefined)return;
      // An unquoted expansion containing whitespace would split into words.
      if(!quote && /[\s*?\[]/.test(value))return;
      word+=value;i+=variable[0].length;started=true;continue;
    }
    if(quote!=="'" && c==='`')return;
    if(quote){word+=c;continue;}
    if(c==='#'&&!started){const nl=script.indexOf('\n',i);i=nl<0?script.length:nl;continue;}
    if(c==='\n'||c===';'||c==='|'||c==='&'||c==='<'||c==='>'||(!started&&/\d/.test(c))){
      const rest=script.slice(i-1);
      const redirect=/^(?:\d*(?:>>>|<<<|<<|>>|<>|>&|<&|>\||>|<)|&>>?)/.exec(rest);
      if(redirect){flush();out.push({kind:'redirect',value:redirect[0]});i+=redirect[0].length-1;continue;}
      const op=/^(?:&&|\|\||\|&|\||;|\n)/.exec(rest);
      if(op){flush();out.push({kind:'separator',value:op[0]});i+=op[0].length-1;continue;}
      if(!/\d/.test(c))return;
    }
    if(/[(){}*?\[]/.test(c))return; // unquoted glob expansion can introduce new flags
    if(/\s/.test(c)){flush();continue;}
    if(!started && c==='~' && script[i]==='/')word=homedir();
    else word+=c;
    started=true;
  }
  if(quote)return;
  flush();return out;
}

const observers=new Set(['cat','pwd','ls','head','tail','wc','echo','printf','grep','egrep','fgrep','basename','dirname','which','true','false','test','[','sort','uniq','cut','tr','stat','du','df','uname','realpath','readlink','whoami','id','sw_vers']);
const writers=new Set(['rm','mv','cp','touch','mkdir','rmdir','install','chmod','chown','unlink','truncate','dd','patch','apply_patch']);
function capsuleProgram(program:string){
  if(program==='cap'||program==='capsule'||program===join(capsuleHome(),'bin','cap'))return true;
  if(!['cap','capsule'].includes(basename(program))||!program.startsWith('/'))return false;
  try{return realpathSync(program)===realpathSync(process.argv[1]);}catch{return false;}
}

function within(root:string,file:string){
  const sub=relative(root,file);
  return sub!=='..'&&!sub.startsWith('../')&&!isAbsolute(sub);
}

// An already opened diagnostic log may live in system temp, independent of
// the project. A symlink, hardlink, project path or missing target is ambiguous.
function tempLog(path:string,cwd:string,workspace:string){
  try{
    const lexical=resolve(cwd,path),actual=realpathSync(lexical),project=realpathSync(workspace);
    const stat=lstatSync(lexical);
    if(within(workspace,lexical)||within(project,actual)||!stat.isFile()||stat.nlink!==1)return false;
    return [tmpdir(),'/tmp'].some(dir=>{const root=canonicalDirectory(dir);return root && within(root,actual);});
  }catch{return false;}
}

const capsuleProbes=new Set(['sessions','doctor','images','inspect','plan','diff','audit']);
function classify(words:string[],ctx:CallerCommandContext,cwd:string):CallerEffect{
  let i=0;
  while(i<words.length){
    if(words[i]==='command'&&['-v','-V'].includes(words[i+1]))return 'read';
    if(['command','exec','env','/usr/bin/env'].includes(words[i])){i++;continue;}
    // These literal assignments do not change the command, file paths,
    // runtime preload hooks or the native caller identity.
    if(/^(?:LANG|LC_(?:ALL|CTYPE|MESSAGES|COLLATE|NUMERIC|TIME)|NO_COLOR|FORCE_COLOR|TERM|CI|COLUMNS|LINES|GIT_OPTIONAL_LOCKS)=/.test(words[i])){i++;continue;}
    break;
  }
  const program=words[i]??'',args=words.slice(i+1);
  if(capsuleProgram(program)){
    if(['--help','-h','--version'].includes(args[0])||
      args.length===2&&['--help','-h'].includes(args[1]))return 'read';
    if(capsuleProbes.has(args[0]) || args[0]==='image' && args[1]==='ls'){
      // An explicit store can materialize an archive inside the project.
      if(args.some(arg=>/^(--(?:out|output|into|store|attach)(?:=|$)|-o)/.test(arg)))return 'unknown';
      return 'read';
    }
    if(!capturesCaller(args[0]))return 'unknown';
    const exact=canonicalDirectory(cwd)===canonicalDirectory(ctx.workspace) && args.length===ctx.args.length && args.every((v,n)=>v===ctx.args[n]);
    const localOutput=exact?'caller-output':'unknown';
    // Failed capture attempts can have already written physical output before
    // reporting failure. Keep any such mixed turn if it targeted this project.
    for(let n=0;n<args.length;n++){
      const output=/^(--(?:output|out|into|store|attach)|-o)(?:=(.*))?$/.exec(args[n]);
      const path=output?(output[2]??args[n+1]):args[n].startsWith('-o')?args[n].slice(2):undefined;
      if(!path)continue;
      const target=resolve(cwd,path);
      if(within(ctx.workspace,target))return localOutput;
      try{if(within(realpathSync(ctx.workspace),realpathSync(target)))return localOutput;}
      catch{ /* An unsuccessful command may not have created its destination. */ }
    }
    return exact?'caller':'attempt'; // an earlier attempt needs an explicit failed result
  }
  const name=basename(program);
  if(program!==name && !['/bin/'+name,'/usr/bin/'+name].includes(program))return 'unknown';
  if(writers.has(name))return 'write';
  if(name==='rg')return args.some(a=>/^--(?:pre|hostname-bin)(?:=|$)/.test(a))?'unknown':'read';
  if(name==='sed')return args.length>=2 && args[0]==='-n' && /^\d+(?:,\d+)?p$/.test(args[1]) &&
    args.slice(2).every(v=>!v.startsWith('-'))?'read':'unknown';
  if(name==='jq')return args.length>0 && args.every(a=>/^-[erMc]+$/.test(a)||/^\.(?:[\w.]+|\[\d+\])*$/.test(a))?'read':'unknown';
  if(name==='git')return ['status','rev-parse','ls-files'].includes(args[0])&&
    !args.some(arg=>/^--output(?:=|$)/.test(arg))?'read':'unknown';
  if(name==='tee'){
    const files=args.filter(a=>a!=='-a' && a!=='--');
    return files.every(f=>tempLog(f,cwd,ctx.workspace)||f==='/dev/null')?'read':'write';
  }
  if(name==='sort' && args.some(a=>a==='--compress-program'||a.startsWith('--compress-program=')||a.startsWith('--output')||/^-[^-]*o/.test(a)))return 'unknown';
  if(name==='uniq' && args.length)return 'unknown'; // a second positional operand is an output file
  return observers.has(name)?'read':'unknown';
}

export function shellEffects(command:unknown,ctx:CallerCommandContext,workdir?:unknown):CallerEffect[]{
  if(typeof command!=='string'||command.length>131072)return ['unknown'];
  let cwd=typeof workdir==='string'?resolve(ctx.workspace,workdir):ctx.workspace;
  const parts=tokens(command,cwd);
  if(!parts)return ['unknown'];
  const effects:CallerEffect[]=[];
  let argv:string[]=[];
  function finish(){
    if(!argv.length)return;
    if(argv[0]==='cd'){
      const dirs=argv.slice(argv[1]==='--'?2:1);
      if(dirs.length!==1 || canonicalDirectory(resolve(cwd,dirs[0]))!==canonicalDirectory(ctx.workspace))effects.push('unknown');
      else {cwd=ctx.workspace;effects.push('read');}
    }else effects.push(classify(argv,ctx,cwd));
    argv=[];
  }
  for(let i=0;i<parts.length;i++){
    const part=parts[i];
    if(part.kind==='separator'){finish();continue;}
    if(part.kind==='word'){argv.push(part.value);continue;}
    const target=parts[++i];if(!target || target.kind!=='word')return ['unknown'];
    const op=part.value.replace(/^\d+/,'');
    if(op==='<'||(['>&','<&'].includes(op)&&/^[012-]$/.test(target.value)))continue;
    if(['>','>>','>|','&>','&>>','<>'].includes(op)) {
      if(target.value!=='/dev/null' && !tempLog(target.value,cwd,ctx.workspace))effects.push('write');
    }else effects.push('unknown');
  }
  finish();return effects.length?effects:['unknown'];
}

const readTools=new Set(['read','read_file','view','view_image','grep','glob','ls','askuserquestion','request_user_input']);
const writeTools=new Set(['apply_patch','write','write_file','edit','edit_file','multiedit','notebookedit']);
export function callerEffects(host:'codex'|'claude',tool:unknown,input:unknown,ctx:CallerCommandContext):CallerEffect[]{
  const name=typeof tool==='string'?tool.replace(/^(?:functions|mcp__node_repl)\./,'').toLowerCase():'';
  if(writeTools.has(name))return ['write'];
  const codexPrompt=host==='codex' && (tool==='request_user_input_async'||tool==='functions.request_user_input_async');
  if((readTools.has(name)||codexPrompt) && input && typeof input==='object')return ['read'];
  const args=(input && typeof input==='object'?input:{}) as Args;
  if(host==='claude' && name==='skill' && ['cap','capsule'].includes(String(args.skill)))return ['read'];
  if(name==='bash'||name==='shell_command')return shellEffects(args.command,ctx,args.workdir??args.cwd);
  if(name==='exec_command')return shellEffects(args.cmd,ctx,args.workdir);
  if(name==='shell' && Array.isArray(args.command)){
    const a=args.command;
    if(a.length===3 && ['bash','sh','zsh'].includes(basename(String(a[0]))) && ['-lc','-c'].includes(a[1]))return shellEffects(a[2],ctx,args.workdir??args.cwd);
    if(a.every(v=>typeof v==='string'))return [classify(a,ctx,typeof args.cwd==='string'?resolve(ctx.workspace,args.cwd):ctx.workspace)];
  }
  if(['exec','js','js_repl','mcp__node_repl__js'].includes(name)){
    const commands=codexShellScript(typeof input==='string'?input:args.code??args.input,true);
    if(commands)return commands.flatMap(c=>shellEffects(c.cmd,ctx,c.workdir));
  }
  return ['unknown'];
}
