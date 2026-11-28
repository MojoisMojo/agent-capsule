// Self-capture always addresses one native session UUID. A running tool may
// seal the preceding completed turn, but may never seal its own open turn.
import {createHash} from 'node:crypto';
import {closeSync,fstatSync,ftruncateSync,openSync,readSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {nativeSessionFiles} from './session-discovery.ts';
import {canonicalDirectory,worktreeRoots} from './worktree-roots.ts';
import {jsonLines,rowsFromFile,writeAll} from './session-io.ts';
import {humanPreview} from './desktop-text.ts';
import {validateCodexRow} from './codex-rollout.ts';
import {ClaudeRateLimitBoundary,validateClaudeRow} from './claude-checkpoint.ts';
import type {Harness} from './types.ts';

export interface CallerCapture {id:string;nativeCwd:string;workspace?:string;args:string[]}
type Host='codex'|'claude';
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function selectCaller(harness:Harness|undefined,suppliedId:string|undefined,workspace:string){
  const codexId=process.env.CODEX_THREAD_ID?.trim();
  const claudeId=process.env.CLAUDE_CODE_SESSION_ID?.trim() || process.env.CLAUDE_SESSION_ID?.trim();
  const host=harness??(codexId?'codex':claudeId?'claude':undefined);
  if(host!=='codex'&&host!=='claude')throw new Error('Self-capture needs --harness codex or claude');
  const nativeId=host==='codex'?codexId:claudeId;
  const id=suppliedId?.trim() || nativeId;
  if(!id||!uuid.test(id)||nativeId&&id!==nativeId)throw new Error('Self-capture needs the current host session UUID');
  const matches=[...nativeSessionFiles(host,process.env,homedir())].filter(file=>host==='claude'?
    basename(file)===id+'.jsonl':basename(file).endsWith('-'+id+'.jsonl'));
  if(matches.length!==1)throw new Error('Cannot uniquely locate the caller in its native session pool');
  const roots=worktreeRoots(workspace);
  for(const row of rowsFromFile(matches[0])){
    if(host==='claude' && !row.cwd)continue;
    const meta=host==='claude'?row:validateCodexRow(row,true);
    if((host==='claude'?meta.sessionId:meta.id)!==id)break;
    const native=canonicalDirectory(meta.cwd);
    if(native && roots.has(native))return {harness:host,session:matches[0],id,nativeCwd:String(meta.cwd),workspace:native,
      workspaceAlias:meta.cwd!==native?meta.cwd as string:undefined};
    if(host==='codex' && Array.isArray(meta.runtime_workspace_roots) &&
      meta.runtime_workspace_roots.some((root:unknown)=>canonicalDirectory(root)===workspace))
      return {harness:host,session:matches[0],id,nativeCwd:String(meta.cwd),workspace};
    break;
  }
  throw new Error('Caller session does not belong to the current workspace');
}

// A single direct command. No shell evaluation, redirections, pipelines or
// matching against quoted references to a command inside another program.
function shellWords(command:unknown):string[] {
  if(typeof command!=='string')return [];
  const words:string[]=[];
  let token='',quote='',started=false;
  for(let i=0;i<command.length;i++){
    const c=command[i];
    if(c==='\n'||c==='\r')return [];
    if(c==='\\' && quote!=="'"){if(++i>=command.length)return [];token+=command[i];started=true;continue;}
    if(quote!=="'" && (c==='`'||c==='$'&&command[i+1]==='('))return [];
    if(quote){if(c===quote)quote='';else token+=c;continue;}
    if(c==="'"||c==='"'){quote=c;started=true;continue;}
    if(/[;&|<>`]/.test(c))return [];
    if(/\s/.test(c)){if(started)words.push(token);token='';started=false;continue;}
    started=true;token+=c;
  }
  if(quote)return [];
  if(started)words.push(token);
  if(words[0]==='exec')words.shift();
  return words;
}

function expandHome(word:string):string {
  const home=/^(?:~|\$HOME|\$\{HOME\})\/(.*)$/.exec(word);
  return home?join(homedir(),home[1]):word;
}

function skillFile(host:Host,path:unknown):boolean{
  if(typeof path!=='string')return false;
  const root=host==='codex' ? resolve(process.env.CODEX_HOME || join(homedir(),'.codex')):
    resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(),'.claude'));
  return (host==='codex'?['capsule','cap']:['capsule']).some(name=>expandHome(path)===join(root,'skills',name,'SKILL.md'));
}

function codexShell(name:unknown,args:unknown):unknown {
  if(!args||typeof args!=='object')return;
  const data=args as {cmd?:unknown;command?:unknown};
  switch(name){
    case 'functions.exec_command': case 'exec_command': return data.cmd;
    case 'functions.shell_command': case 'shell_command': return data.command;
    case 'functions.shell': case 'shell': {
      const a=data.command;
      if(Array.isArray(a)&&a.length===3&&['sh','bash','zsh'].includes(basename(String(a[0])))&&['-lc','-c'].includes(a[1]))return a[2];
      return;
    }
  }
}

// Codex code mode can wrap one shell call in a custom exec tool. Admit
// only a literal JSON argument object and one invocation; never execute JS.
function codeModeShell(name:unknown,input:unknown):unknown {
  if(name!=='exec'&&name!=='functions.exec'||typeof input!=='string')return;
  const match=/^\s*text\(\s*await\s+tools\.exec_command\((\{[\s\S]*\})\)\s*\);?\s*$/.exec(input);
  if(!match)return;
  try{return JSON.parse(match[1]).cmd;}catch{return;}
}

// Recognize one literal directory change. Never evaluate shell substitutions.
function callerWords(command:unknown,workspace:string):string[]{
  if(typeof command!=='string')return [];
  const cd=/^[ \t]*cd[ \t]+(?:'([^'\r\n]+)'|"([^"\\$`\r\n]+)"|([^\s'"\\;&|<>`$*?\[\](){}#]+))[ \t]+&&[ \t]+(.+)$/.exec(command);
  if(!cd)return shellWords(command);
  const directory=cd[1]??cd[2]??expandHome(cd[3]);
  // Resolve relative paths with respect to the caller's project. The CLI has
  // independently verified its current working directory and native identity.
  const expected=canonicalDirectory(workspace);
  if(!expected || canonicalDirectory(resolve(workspace,directory))!==expected)return [];
  const words=shellWords(cd[4]);
  return ['cap','capsule'].includes(basename(words[0]??''))?words:[];
}

class CallerTurn {
  closedAt=0;
  open=false;
  private callerId?:string;
  private otherTool=false;
  private human=false;
  private readonly skillReads=new Map<string,boolean>();
  constructor(private readonly host:Host,private readonly args:string[],private readonly workspace:string){}
  next(){this.open=true;this.callerId=undefined;this.otherTool=false;this.human=false;this.skillReads.clear();}
  completed(end:number){this.closedAt=end;this.open=false;}
  user(){this.human=true;}
  call(id:unknown,command:unknown,skillLoad=false){
    if(!this.open)return;
    const [program,...args]=callerWords(command,this.workspace);
    const cat=(program==='cat'||program==='/bin/cat') && args.length===1 && skillFile(this.host,args[0]);
    if(typeof id==='string' && (cat||skillLoad) && !this.callerId){
      if(!this.skillReads.has(id))this.skillReads.set(id,false);
      return;
    }
    if(typeof id==='string' && ['cap','capsule'].includes(basename(program??'')) &&
      args.length===this.args.length && args.every((w,i)=>{
        if(w===this.args[i]||expandHome(w)===this.args[i])return true;
        // The native Bash transcript can retain the unexpanded Skill argument.
        const variable=/^\$\{(CLAUDE_SESSION_ID|CLAUDE_CODE_SESSION_ID)\}$/.exec(w);
        return this.host==='claude' && args[i-1]==='--caller-id' && !!variable &&
          (process.env[variable[1]]??'')===this.args[i];
      }) &&
      (!this.callerId || this.callerId===id))this.callerId=id;
    else this.otherTool=true;
  }
  result(id:unknown){
    if(typeof id==='string' && this.skillReads.has(id))this.skillReads.set(id,true);
    else this.otherTool=true;
  }
  boundary(){
    if(!this.closedAt)throw new Error('Self-capture needs a preceding completed business turn');
    if(this.open && (!this.human || !this.callerId || this.otherTool || [...this.skillReads.values()].includes(false)))
      throw new Error('Open turn is not a single active Capsule caller; finish the turn before capturing');
    return this.closedAt;
  }
}

// Hosts can append telemetry while their own shell tool is running. Read a
// fixed extent; if it grew, verify the entire admitted prefix a second time.
// Replacement, truncation and edits to an observed prefix fail closed.
function* liveExtent(path:string):Generator<Buffer>{
  const source=openSync(path,'r');
  try{
    const initial=fstatSync(source,{bigint:true}),size=Number(initial.size);
    const bytes=Buffer.allocUnsafe(64*1024),digest=createHash('sha256');
    const changed=()=>new Error('Caller transcript changed during self-capture');
    function* chunks(){
      for(let offset=0;offset<size;){
        const n=readSync(source,bytes,0,Math.min(bytes.length,size-offset),offset);
        if(!n)throw changed();
        offset+=n;yield bytes.subarray(0,n);
      }
    }
    for(const chunk of chunks()){digest.update(chunk);yield chunk;}
    function current(){
      const state=statSync(path,{bigint:true});
      if(state.dev!==initial.dev||state.ino!==initial.ino||state.size<initial.size)throw changed();
      return state;
    }
    const state=current();
    if(state.size===initial.size){
      if(initial.mtimeNs!==state.mtimeNs||initial.ctimeNs!==state.ctimeNs)throw changed();
    }else{
      const check=createHash('sha256');
      for(const chunk of chunks())check.update(chunk);
      if(!check.digest().equals(digest.digest()))throw changed();
      current();
    }
  }finally{closeSync(source);}
}

// Stage a bounded-record private copy and discard the caller tail before the
// native adapter can ever hash it, publish a ref, or include it in an archive.
export function writeCallerPrefix(host:Host,session:string,directory:string,caller:CallerCapture):string {
  const path=join(directory,'closed-prefix.jsonl');
  const fd=openSync(path,'wx',0o600),turn=new CallerTurn(host,caller.args,caller.workspace??caller.nativeCwd);
  const quota=new ClaudeRateLimitBoundary();
  let size=0,first=true,claudeParent:string|undefined;
  try{
    for(const row of jsonLines(liveExtent(session))){
      const line=JSON.stringify(row)+'\n';writeAll(fd,line);size+=Buffer.byteLength(line);
      if(host==='codex'){
        const p=validateCodexRow(row,first);
        if(first && (p.id!==caller.id || p.cwd!==caller.nativeCwd))throw new Error('Caller session identity changed');
        first=false;
        if(row.type==='event_msg'){
          if(p.type==='task_started'||p.type==='turn_started'){
            if(turn.open)throw new Error('Nested Codex caller turn');
            turn.next();
          }else if(p.type==='task_complete'||p.type==='turn_complete')turn.completed(size);
          else if(p.type==='turn_aborted'){turn.open=false;turn.closedAt=0;}
          else if(p.type==='user_message' && humanPreview(p.message) || p.type==='item_completed' && (p.item as any)?.type==='UserMessage'){
            if(!turn.open)turn.next();
            turn.user();
          }else if(p.type==='exec_command_begin')turn.call(p.call_id,codexShell('shell',p));
          else if(p.type==='exec_command_end')turn.result(p.call_id);
        }else if(row.type==='response_item'){
          if(p.role==='user' && p.type==='message' && humanPreview(p.content)){
            if(!turn.open)turn.next();
            turn.user();
          }
          if((p.type==='function_call'||p.type==='custom_tool_call') && !turn.open)turn.next();
          if(p.type==='function_call'){
            const args=JSON.parse(String(p.arguments));
            turn.call(p.call_id,codexShell(p.name,args));
          }else if(p.type==='custom_tool_call')turn.call(p.call_id,codeModeShell(p.name,p.input));
          else if(p.type==='function_call_output'||p.type==='custom_tool_call_output')turn.result(p.call_id);
        }
      }else {
        validateClaudeRow(row);
        if(row.sessionId!==caller.id || row.cwd && !row.isSidechain && row.cwd!==caller.nativeCwd)throw new Error('Caller session identity changed');
        quota.observe(row);
        if(row.isSidechain)continue;
        const msg=row.message as any;
        if(row.type==='assistant' && (msg.stop_reason==='end_turn' && typeof row.requestRef==='string'||quota.accepted?.leaf===row.uuid)){
          turn.completed(size);claudeParent=String(row.uuid);
        }else if(row.type==='assistant'||row.type==='user'){
          if(turn.closedAt && row.parentUuid!==claudeParent)throw new Error('Caller does not continue the last completed Claude branch');
          claudeParent=String(row.uuid);
          if(!turn.open)turn.next();
          if(row.type==='user' && !row.isMeta)turn.user();
          for(const part of Array.isArray(msg.content)?msg.content:[]){
            if(part.type==='tool_use'){
              const load=part.name==='Read' && skillFile(host,part.input?.file_path) ||
                part.name==='Skill' && ['cap','capsule'].includes(part.input?.skill);
              turn.call(part.id,part.name==='Bash'?part.input?.command:undefined,load);
            }
            if(part.type==='tool_result')turn.result(part.tool_use_id);
          }
        }else if(row.type==='attachment' && !row.isSidechain)claudeParent=String(row.uuid);
      }
    }
    ftruncateSync(fd,turn.boundary());
  }finally{closeSync(fd);}
  return path;
}
