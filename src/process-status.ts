import type {RecordValue} from './types.ts';

const object=(v:unknown):v is RecordValue=>!!v && typeof v==='object' && !Array.isArray(v);
// Each decoder can produce only a subset of the process states. In
// particular, missing or conflicting evidence cannot certify a zero.
const statesBySource=new Map<string,readonly string[]>([
  ['codex-exec-command-end',['exited']],
  ['codex-frame',['exited','running']],
  ['codex-desktop',['exited','unknown']],
  ['not-recorded',['unknown']],
  ['ambiguous-native-events',['unknown']],
  ['capsule-history',['exited','unknown','running']],
]);

// Copy only the process facts that can be represented without host-specific
// handles or arbitrary tool metadata. Never infer a code from an error flag.
type ProcessFacts={state:'exited';exitCode:number}|{state:'unknown'|'running'};
function facts(value:RecordValue):ProcessFacts|undefined{
  if(value.state==='exited' && typeof value.exitCode==='number' && Number.isSafeInteger(value.exitCode))
    return {state:'exited',exitCode:value.exitCode};
  if((value.state==='unknown'||value.state==='running') && value.exitCode===undefined)
    return {state:value.state};
}

export function recordedProcess(details:unknown):(ProcessFacts & {source:string})|undefined{
  const status=object(details)?details.processStatus:undefined;
  if(!object(status) || typeof status.source!=='string')return;
  const outcome=facts(status);
  if(outcome&&statesBySource.get(status.source)?.includes(outcome.state))return {...outcome,source:status.source};
}

// Claude's tool_result has no process-status field. Render only information
// absent from the output. Never parse this note back as process evidence.
export function claudeProcessContent(message:RecordValue,content:RecordValue[]):RecordValue[]{
  if(message.toolName!=='Bash')return content;
  const status=recordedProcess(message.details);
  if(status?.source==='codex-exec-command-end' && status.state==='exited')
    return [{type:'text',text:'[Codex recorded process exit code '+status.exitCode+'.]\n'},...content];
  if(status?.source==='codex-desktop' && status.state==='unknown')
    return [{type:'text',text:'[Codex did not establish a final process exit code.]\n'},...content];
  return content;
}

// Only a shape check for a separately supplied, bound failure flag. Neither
// the placeholder nor an imported label establishes a failure on its own.
export function omittedShellBody(value:unknown):boolean{
  return typeof value==='string'&&/^(?:\[Imported (?:codex exec_command|pi bash|claude Bash) failure\]\n)*\[omitted\]$/.test(value);
}

// Keep Capsule's provenance on the transcript row, outside provider payloads.
// A receiver may discard it. Do not simulate a native process completion.
export function processReceipt(message:RecordValue,includeToolError=false):RecordValue {
  const status=recordedProcess(message.details);
  if(!status || typeof message.toolCallId!=='string'||!message.toolCallId)return {};
  const {source,...outcome}=status;
  // Codex lacks an independent error bit. An enclosing tool can fail even
  // when a child exited zero or no single child exit was established.
  const error=includeToolError && message.isError===true && (status.state!=='exited'||status.exitCode===0);
  return {capsuleProcessStatus:{version:1,callId:message.toolCallId,...outcome,...(error?{toolError:true}:{})}};
}

export function receiptStatus(value:unknown,id:string):RecordValue|undefined{
  if(!id || !object(value) || value.version!==1 || value.callId!==id ||
    (value.toolError!==undefined && value.toolError!==true) ||
    Object.keys(value).some(k=>!['version','callId','state','exitCode','toolError'].includes(k)))return;
  const status=facts(value);
  if(status)return {...status,source:'capsule-history'};
}
