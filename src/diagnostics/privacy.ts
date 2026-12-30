import {homedir} from 'node:os';
import {getSystemErrorMap} from 'node:util';
import {fileURLToPath} from 'node:url';

const hidden='[REDACTED]';
const sensitiveName=/(?:api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|token|secret|password|passwd|passphrase|credential|authorization|cookie|connection[_-]?string|(?:^|_)key$|(?:^|_)auth$|(?:database|redis|mongodb)[_-]?(?:url|uri)|(?:^|_)dsn$)/i;
const escapeRegex=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** Only use this on diagnostic metadata. Arbitrary error messages, argv,
 *  transcripts, and subprocess output must never reach the diagnostic sink. */
export function diagnosticText(text:string,home=process.env.HOME||homedir(),env=process.env):string {
  // Filter literal sensitive environment values even when they have no token prefix.
  const values=new Set<string>();
  for(const [key,value] of Object.entries(env)){
    if(!value||!sensitiveName.test(key))continue;
    values.add(value);
    values.add(JSON.stringify(value).slice(1,-1));
    try{values.add(encodeURIComponent(value));}catch{/* A malformed Unicode value has no URI spelling. */}
  }
  for(const value of [...values].sort((a,b)=>b.length-a.length))text=text.replaceAll(value,hidden);
  text=text
    .replace(/-----BEGIN (?:[\w-]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[\w-]+ )*PRIVATE KEY-----|$)/gi,hidden)
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi,hidden)
    .replace(/\b(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|xox[baprs]-[\w-]{12,}|glpat-[\w-]{12,}|hf_[\w-]{12,}|(?:sk|rk)_(?:live|test)_[\w-]{12,}|ya29\.[\w.-]{12,}|pypi-[\w-]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{25,}|npm_[\w-]{12,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g,hidden)
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/]+:[^\s/@]+@/gi,'$1'+hidden+'@')
    .replace(/([\w.-]*(?:api[_-]?key|access[_-]?key|private[_-]?key|token|secret|password|passwd|passphrase|credential|authorization|cookie|connection[_-]?string)[\w.-]*["']?\s*[:=]\s*)(?!\[REDACTED\])(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&#}\]]+)/gi,'$1'+hidden);
  // Do not match a sibling directory or the same string inside another path.
  const root=home.replace(/[/\\]+$/,'');
  if(root)text=text.replace(new RegExp('(^|file://|[^\\w./\\\\-])'+escapeRegex(root)+'(?=$|[/\\\\\\s"\'`),:;\\]}])','g'),'$1~');
  return text;
}

const errorNames=new Set(['Error','TypeError','RangeError','SyntaxError','ReferenceError','URIError','EvalError','AggregateError','AbortError','AssertionError']);
const systemCodes=new Set([...getSystemErrorMap().values()].map(([name])=>name));
const knownCodes=new Set([...systemCodes,'SQLITE_BUSY','SQLITE_LOCKED','SQLITE_CORRUPT','SQLITE_NOTADB','SQLITE_IOERR',
  'ERR_SQLITE_ERROR','ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ERR_MODULE_NOT_FOUND','MODULE_NOT_FOUND','ABORT_ERR']);
const failureCodes:readonly [RegExp,string][]=[
  [/^EMPTY_SESSION:/,'EMPTY_SESSION'],[/^CODEX_LINEAGE /,'CODEX_LINEAGE'],[/^CAPSULE_RECEIVER_UNVERIFIED:/,'CAPSULE_RECEIVER_UNVERIFIED'],
  [/^(?:Session changed|Pi session changed|DSH session changed|The session changed)/i,'SESSION_CHANGED'],
  [/^Ref changed concurrently/,'REF_CHANGED'],[/^Destination already exists/,'DESTINATION_EXISTS'],
  [/^Unknown local image name:/,'UNKNOWN_IMAGE'],[/^Invalid object id$/,'INVALID_OBJECT'],[/^Corrupt (?:sealed )?object /,'CORRUPT_OBJECT'],
  [/^Unterminated private key /,'PRIVATE_KEY_UNTERMINATED'],
];

export interface DiagnosticError {type:string;code?:string;stack?:string[];path?:string;destination?:string}

export function diagnosticError(error:unknown):DiagnosticError {
  if(!(error instanceof Error))return {type:'UnknownError'};
  const details=error as NodeJS.ErrnoException & {dest?:string};
  const type=errorNames.has(error.name)?error.name:'Error';
  const code=typeof details.code==='string'&&knownCodes.has(details.code)?details.code:
    failureCodes.find(([pattern])=>pattern.test(error.message))?.[1];
  const result:DiagnosticError={type,code};
  // A parser or external tool may put arbitrary input in the message or before
  // the stack header. Only admit actual stack locations after the full header.
  const header=error.name+(error.message?': '+error.message:'');
  const stack=typeof error.stack==='string'?error.stack:'';
  const offset=stack.indexOf(header+'\n');
  if(offset>=0){
    const frames=stack.slice(offset+header.length+1).split('\n').flatMap(line=>{
      const match=/^\s+at (?:((?:async |new )?[\w.$<>\[\]-]+(?: \[as [\w.$<>-]+\])?) \()?((?:file:\/\/|node:|bun:|[/\\]|[A-Za-z]:[/\\])[^\r\n]*?)(:\d+:\d+)\)?$/.exec(line);
      if(!match)return [];
      const [,name,location,position]=match;
      let path=location;
      if(location.startsWith('file://'))try{path=fileURLToPath(location);}catch{/* Preserve the available location. */}
      const site=path+position;
      return [diagnosticText(name?`at ${name} (${site})`:`at ${site}`)];
    }).slice(0,20);
    if(frames.length)result.stack=frames;
  }
  if(code&&systemCodes.has(code)){
    if(typeof details.path==='string')result.path=diagnosticText(details.path);
    if(typeof details.dest==='string')result.destination=diagnosticText(details.dest);
  }
  return result;
}
