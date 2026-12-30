import {recordedProcess} from '../../process-status.ts';
import type {DatabaseSync} from '../../sqlite.ts';
import type {Harness,Json,RecordValue} from '../../types.ts';

const object=(value:unknown):value is RecordValue=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v);
type Status={state:'exited';exitCode:number;source:string;timedOut?:true}|{state:'unknown'|'running'|'interrupted';source:string;terminalAnnotation?:string;signal?:string};

function numeric(text:string):number|undefined {
  const n=Number(text);return /^-?\d+$/.test(text)&&Number.isSafeInteger(n)?n:undefined;
}
const exited=(exitCode:number,source:string):Status=>({state:'exited',exitCode,source});
const unknown=(source='not-recorded'):Status=>({state:'unknown',source});

/** Codex can persist a typed process event in addition to its text envelope.
 * Keep the index disk-backed and refuse conflicting status for reused call IDs. */
export function codexExitIndex(db:DatabaseSync,rows:Iterable<RecordValue>,activeView=false) {
  db.exec('CREATE TABLE codex_exits(call_id TEXT PRIMARY KEY, calls INTEGER, events INTEGER, code INTEGER)');
  const add=db.prepare('INSERT INTO codex_exits VALUES(?,?,?,?) ON CONFLICT(call_id) DO UPDATE SET '+
    'calls=calls+excluded.calls, events=events+excluded.events, code=coalesce(excluded.code,code)');
  const call=(p:RecordValue)=>{
    const id=p.call_id??(p.type==='local_shell_call'?p.id:undefined);
    if(typeof id==='string' && ['function_call','custom_tool_call','local_shell_call'].includes(String(p.type)))
      add.run(id,1,0,null);
  };
  for(const row of rows){
    const p=row.payload;
    if(!object(p))continue;
    if(row.type==='response_item')call(p);
    // A malformed completion is still evidence that the native lifecycle
    // was recorded. Count it so an older receipt, fallback frame or second
    // event cannot silently turn a corrupt result into an established pass.
    if(row.type==='event_msg'&&p.type==='exec_command_end'&&typeof p.call_id==='string')
      add.run(p.call_id,0,1,integer(p.exit_code)?p.exit_code:null);
    // The normal View resets at a compaction. Teaching exports read all turns.
    if(activeView&&row.type==='compacted'){
      db.exec('DELETE FROM codex_exits');
      if(Array.isArray(p.replacement_history))for(const item of p.replacement_history)if(object(item))call(item);
    }
  }
  const get=db.prepare('SELECT CASE WHEN calls=1 AND events=1 THEN code END AS code FROM codex_exits WHERE call_id=? AND events>0');
  return (id:string)=>get.get(id)?.code;
}

// A local shell carrying an environment or OS user stays source-bound.
// Recognizing its outcome does not make the invocation portable.
export function codexShellName(name:unknown){
  if(typeof name!=='string')return;
  const tool=name.replace(/^functions\./,'');
  if(tool==='exec_command'||tool==='shell_command'||tool==='shell'||tool==='write_stdin'||tool==='local_shell_call')return tool;
}

function shellTool(harness:Harness,name:string,args:RecordValue):boolean {
  if(harness==='pi'||harness==='dsh')return name==='bash'&&typeof args.command==='string';
  const n=codexShellName(name);
  if(n==='exec_command')return typeof args.cmd==='string';
  if(n==='shell_command')return typeof args.command==='string';
  if(n==='shell'||(harness==='codex'&&n==='local_shell_call'))return Array.isArray(args.command);
  return n==='write_stdin'&&integer(args.session_id);
}

function codexStatus(text:string,name:string):Status {
  // A provider header is anchored before the Output boundary. Process output
  // cannot override it by printing an exit marker or a second mock header.
  const type=name.replace(/^functions\./,'');
  const frame=type==='exec_command'||type==='write_stdin'
    ? /^Chunk ID: [a-f0-9]{6,32}\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nProcess exited with code (-?\d+)\r?\n(?:Original token count: \d+\r?\n)?(?:Final output|Output):(?:\r?\n|$)/.exec(text)
    : /^Exit code: (-?\d+)\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nOutput:(?:\r?\n|$)/.exec(text);
  const code=frame&&numeric(frame[1]);
  if(typeof code==='number')return exited(code,'codex-frame');
  if((type==='exec_command'||type==='write_stdin')&&/^Chunk ID: [a-f0-9]{6,32}\r?\nWall time: \d+(?:\.\d+)? seconds\r?\nProcess running with session ID \d+\r?\n(?:Original token count: \d+\r?\n)?(?:Final output|Output):(?:\r?\n|$)/.test(text))
    return {state:'running',source:'codex-frame'};
  return unknown();
}

function shellStatus(harness:Harness,call:RecordValue,result:RecordValue,dialect:RecordValue|undefined,processCode:unknown):Status|undefined {
  const args=object(call.arguments)?call.arguments:{},name=String(call.name);
  if(!shellTool(harness,name,args))return;
  const simple=name.replace(/^functions\./,'');
  const includes=(names:Json|undefined)=>Array.isArray(names)&&(names.includes(name)||names.includes(simple)||
    harness==='codex' && names.includes('functions.'+simple));
  if(includes(dialect?.custom)||(dialect?.provenance==='registry-source'&&!includes(dialect.builtins)))return unknown('custom-tool');
  const confirmedBuiltin=includes(dialect?.builtins);
  const text=typeof result.content==='string'?result.content:Array.isArray(result.content)&&result.content.length===1&&object(result.content[0])&&
    result.content[0].type==='text'&&typeof result.content[0].text==='string'?result.content[0].text:'';
  if(harness==='codex'){
    if(processCode===null)return unknown('ambiguous-native-events');
    if(integer(processCode))return exited(processCode,'codex-exec-command-end');
    return recordedProcess(result.capsuleHistory)??recordedProcess(result.details)??codexStatus(text,name);
  }
  const details=object(result.details)?result.details:undefined,structured=object(result.structuredContent)?result.structuredContent:undefined;
  if(typeof details?.signal==='string'&&/^SIG[A-Z0-9]{1,12}$/.test(details.signal))return {state:'interrupted',source:'tool-metadata',signal:details.signal};
  if(integer(details?.exitCode))return exited(details.exitCode,'tool-metadata');
  if(integer(structured?.exit_code))return exited(structured.exit_code,'tool-metadata');
  if(harness==='pi'){
    const history=recordedProcess(details);
    if(history)return history;
    if(confirmedBuiltin&&result.isError===false)return exited(0,'pi-bash-success');
    // Pi appends the status on a fresh paragraph to a failed built-in call.
    // Require both native error metadata and the complete trailing paragraph.
    const tail=/(?:^|\n\n)Command exited with code (-?\d+)$/.exec(text);
    const code=tail&&numeric(tail[1]);
    if(confirmedBuiltin&&result.isError===true&&typeof code==='number'&&code!==0)return exited(code,'pi-bash-error');
    if(confirmedBuiltin&&result.isError===true){
      const timeout=/(?:^|\n\n)Command timed out after \d+(?:\.\d+)? seconds(?:\. The shell exited with code (-?\d+) after \d+(?:\.\d+)? seconds, but background processes it started kept writing output until the timeout\.)?$/.exec(text);
      if(timeout){
        const shellExit=timeout[1]&&numeric(timeout[1]);
        return typeof shellExit==='number'?{state:'exited',source:'pi-bash-timeout',timedOut:true,exitCode:shellExit}:{state:'interrupted',source:'pi-bash-timeout'};
      }
      if(/(?:^|\n\n)Command aborted$/.test(text))return {state:'interrupted',source:'pi-bash-aborted'};
    }
    return !confirmedBuiltin&&result.isError===true&&tail?{state:'unknown',source:'unverified-pi-tool',terminalAnnotation:tail[0].trim()}:unknown();
  }
  // The pinned DSH renderer appends its status to unescaped stdout and
  // persists only cwd in presentationMeta. A successful program can print
  // precisely the same terminal line. Keep the line but never certify its code.
  const annotation=/(?:^|\n)(\[exit code: -?\d{1,10}\]|\[killed by signal: SIG[A-Z0-9]{1,12}\]|\[timed out after \d{1,12}ms\])$/.exec(text);
  return annotation?{state:'unknown',source:'dsh-text-only',terminalAnnotation:annotation[1]}:unknown();
}

// A native completion supersedes provisional import annotations, including
// failure bits retained on a calls-only export.
function codexError(status:Status,message:RecordValue){
  if((status.source==='not-recorded'||status.source==='capsule-history') &&
    object(message.capsuleHistory)&&message.capsuleHistory.toolError===true)return true;
  return status.state==='exited'&&status.exitCode!==0;
}

/** Keep the original content untouched. An unknown exit is not a successful exit. */
export function codexResult(call:RecordValue,message:RecordValue,dialect:RecordValue|undefined,processCode:unknown):RecordValue {
  const status=shellStatus('codex',call,message,dialect,processCode);
  const {capsuleHistory,...plain}=message;
  if(!status || status.source==='custom-tool')return plain;
  const details=object(message.details)?message.details:{};
  return {...plain,isError:codexError(status,message),details:{...details,processStatus:status}};
}

export function resultOutputBytes(message:RecordValue) {
  return Buffer.byteLength(JSON.stringify([message.content,message.details??null,...(message.structuredContent!==undefined?[message.structuredContent]:[])]));
}

export function foldResult(harness:Harness,call:RecordValue,message:RecordValue,bytes:number,workspace:string,dialect?:RecordValue,processCode?:unknown):RecordValue {
  const args=object(call.arguments)?call.arguments:{},fields:RecordValue={};
  for(const key of ['role','toolCallId','toolName','isError','timestamp'])if(message[key]!==undefined)fields[key]=message[key];
  const details:RecordValue={foldedBytes:bytes};
  const status=shellStatus(harness,call,message,dialect,processCode);
  if(status){
    details.processStatus=status;
    // Codex's native function_call_output has no isError bit.
    if(harness==='codex')fields.isError=codexError(status,message);
    if(status.state==='exited'){
      details.exitCode=status.exitCode;
    }
  }else if(object(message.details)&&integer(message.details.exitCode))details.exitCode=message.details.exitCode;
  // Retain the full native call separately, including exact shell commands and
  // edits. The compact result ties it to the same ID without duplicating them.
  const location:RecordValue={};
  for(const key of ['path','file_path','directory','workdir','cwd']){
    if(typeof args[key]==='string'&&args[key].length<=4096)location[key]=args[key];
  }
  if(shellTool(harness,String(call.name),args)&&!('workdir' in args)&&!('cwd' in args)&&!String(call.name).endsWith('write_stdin'))
    location.defaultWorkspace=workspace;
  const summary:RecordValue={tool:call.name,callId:message.toolCallId,...(Object.keys(location).length?{location}:{}),
    ...(status?{processStatus:status}:{}),...(details.exitCode!==undefined?{exitCode:details.exitCode}:{})};
  // Preserve the recipient's native rendering/error convention when known.
  const suffix=status?.state==='exited'&&status.exitCode!==0?
    harness==='pi'?'\n\nCommand exited with code '+status.exitCode:harness==='dsh'?'\n[exit code: '+status.exitCode+']':'\nProcess exited with code '+status.exitCode:'';
  return {...fields,content:[{type:'text',text:'[Capsule folded '+bytes+' bytes of historical tool output]\n'+JSON.stringify(summary)+suffix}],details};
}
