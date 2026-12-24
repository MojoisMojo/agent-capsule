import {suggestCommand} from './cli-args.ts';
import {shortUsage} from './cli-help.ts';
import {displayText,theme} from './cli-ui.ts';
import {stageNames} from './cli-progress.ts';
import type {Stage} from './progress.ts';
import {scrubText} from './paths.ts';

export function errorDetail(error:unknown){
  try{return scrubText(error instanceof Error?error.message:String(error)).text;}
  catch{return 'Unterminated private key cannot be safely captured';}
}

// Keep the scrubbed diagnostic in JSON.error for existing consumers. Both
// interactive users and agents receive the same reason and recovery step.
const callerFailures:readonly [RegExp,string,string,string][]=[
  [/^Cannot uniquely locate the caller: multiple/, 'CALLER_AMBIGUOUS',
    'Several sessions or rollout segments could be the caller.',
    'Check the source thread UUID and its rollout files. Do not pick a session by modification time.'],
  [/^Cannot uniquely locate the caller/, 'CALLER_NOT_FOUND',
    'No matching active conversation was found in the local session logs.',
    'Run the save command in the source chat and check that the host uses the same session directory.'],
  [/^Caller session does not belong/, 'CALLER_WORKSPACE',
    'The command is running outside the conversation’s workspace.',
    'Run the command from the project originally opened by this conversation.'],
  [/^This turn includes a file-changing operation/, 'CALLER_WRITE',
    'The current turn changed files. Saving now would omit those changes from the conversation.',
    'Finish this turn and send the save request as a separate message.'],
  [/^Self-capture needs a preceding completed business turn/, 'CALLER_NO_HISTORY',
    'There is no completed conversation turn to save.',
    'Complete one work request before asking to save the conversation.'],
  [/^Could not identify the running Capsule command/, 'CALLER_COMMAND',
    'The active conversation log does not show a unique matching Capsule command.',
    'Run the installed Capsule command directly in the host shell without a script or wrapper.'],
  [/^Capsule could not verify the other work/, 'CALLER_UNVERIFIED',
    'Another operation in this turn could not be verified as read-only.',
    'Finish the turn. Request a save without using other tools in the same turn.'],
  [/^(Caller session identity changed|Self-capture needs the current host session UUID|Multiple hosts supplied)/, 'CALLER_ID',
    'The session identifier could not be matched to the source conversation.',
    'Check the host selection and the session ID supplied by the host. Do not substitute another thread’s ID.'],
  [/^(The active Capsule invocation changed|Caller transcript changed|Nested Codex caller turn)/, 'CALLER_CHANGED',
    'The active turn or its log changed during capture.',
    'Wait for the host to finish writing the turn, then save from the same conversation.'],
  [/^CODEX_LINEAGE /, 'CODEX_LINEAGE',
    'Codex rollout history could not be verified.',
    'Check that the original rollout and all ancestor segments are present and unchanged in the same Codex home.'],
];

export function callerError(detail:string){
  for(const [pattern,code,message,next] of callerFailures){
    if(pattern.test(detail))return {code,message,next};
  }
}

const setupFailures:readonly [RegExp,string,(match:RegExpMatchArray,detail:string)=>string,string][]=[
  [/^Capsule setup found an independently edited file: (.+)$/, 'SETUP_FILE_CONFLICT',
    m=>'Existing skill or command file has manual edits: '+displayText(m[1]),
    'Back up or remove that file, then rerun "cap setup" (or configure another harness individually, e.g. "cap setup --pi", "--dsh-desktop", or "--antigravity").'],
  [/^Existing setup file needs attention: (.+)$/, 'SETUP_FILE_INVALID',
    m=>'Existing setup target is not a regular file or is too large: '+displayText(m[1]),
    'Inspect or remove that file, then rerun "cap setup".'],
  [/^Setup directory is a symlink or file: (.+)$/, 'SETUP_DIR_INVALID',
    m=>'Expected a real setup directory, found a file or symlink: '+displayText(m[1]),
    'Replace it with a real directory, then rerun "cap setup".'],
  [/^Unexpected Capsule setup index: (.+)$/, 'SETUP_INDEX_INVALID',
    m=>'Capsule setup index is not a regular file: '+displayText(m[1]),
    'Move or remove that entry, then rerun "cap setup".'],
  [/^Setup destination changed: (.+)$/, 'SETUP_CHANGED',
    m=>'A setup file changed while installation was running: '+displayText(m[1]),
    'Wait a moment for any concurrent install to finish, then rerun "cap setup".'],
  [/SQLITE_BUSY|database is locked/i, 'SETUP_DB_LOCKED',
    ()=>'Capsule setup database is temporarily locked by another process.',
    'Wait a few seconds for the other setup or refresh to finish, then rerun "cap setup".'],
  [/^(?:EACCES|EPERM):/, 'PERMISSION_DENIED',
    ()=>'Permission denied while writing installation or setup files.',
    'Check directory write permissions (for global npm installs, retry with NPM_CONFIG_PREFIX="$HOME/.local" npm install -g agent-capsule without sudo) and retry.'],
  [/^(?:Pi settings packages must be an array|Invalid DSH cordis\.patch\.yml|Invalid dsh\.profile\.bundles|Expected an object in )/, 'SETUP_CONFIG_INVALID',
    (_m,detail)=>'A host configuration file could not be parsed: '+displayText(detail.split('\n')[0]),
    'Inspect and fix the host configuration file shown above, then rerun "cap setup".'],
];

export function setupError(detail:string){
  for(const [pattern,code,format,next] of setupFailures){
    const match=detail.match(pattern);
    if(match)return {code,message:format(match,detail),next};
  }
}

export interface ArchiveAttempt {
  path:string;
  saved?:{name:string;image:string};
  shareReview?:import('./share-review.ts').ShareReview;
}

export function errorText(detail:string,stage?:Stage,archive?:ArchiveAttempt,color=false){
  const lines:string[]=[];
  if(archive?.saved)lines.push('✓ Saved '+displayText(archive.saved.name)+' · '+archive.saved.image.slice(0,12));
  const explain=(message:string,action:string)=>lines.push('✗ '+message,'→ '+action);
  const caller=callerError(detail);
  const setup=caller?undefined:setupError(detail);
  if(caller){
    explain(caller.message,caller.next);
  }else if(setup){
    explain(setup.message,setup.next);
  }else if(/Session changed (during capture|since selection)|no longer available\. Run cap sessions/i.test(detail)){
    explain('Session changed since selection.','Wait for the source turn to finish, then run cap sessions and select it again.');
  }else if(/^Ref changed concurrently/.test(detail)){
    explain('The image name changed during this operation.','Check the latest image before updating the name, or choose a different name.');
  }else if(/^Attach (?:file\/directory )?conflict: /.test(detail)){
    explain('A file already exists at '+displayText(detail.slice(detail.indexOf(': ')+2))+'.','Choose another folder or resolve the conflict and retry.');
  }else if(/^Destination (already exists|appeared during restore)/.test(detail)){
    explain('Cannot restore into an existing destination.','Choose an unused directory with --into.');
  }else if(/^Receiving project (?:parent )?changed|^Destination changed during restore/.test(detail)){
    explain('The receiving project changed during handoff.','Check the target directory before choosing it again.');
  }else if(/^Update Capsule on the receiving host to support SSH project preflight/.test(detail)){
    explain('Remote Capsule does not support project preflight.','Update Capsule on the receiving host.');
  }else if(/Unterminated private key cannot be safely captured/i.test(detail)){
    explain('Security check blocked capture. A possible private key has no closing marker.',
      'Review the source conversation and selected files for sensitive material before saving.');
  }else if(/^Public sharing blocked:/.test(detail)){
    explain('Public sharing checks blocked export.','Use cap audit to review the image before sharing.');
  }else if(archive && /^EEXIST:/.test(detail) && stage==='export'){
    explain('Archive already exists at '+displayText(archive.path)+'.',
      archive.saved?'Use cap export with the saved image and a different output path.':'Choose a different output path with -o.');
  }else if(/^ENOSPC:/.test(detail)){
    explain('Not enough disk space'+(stage?' while '+stageNames[stage].toLowerCase():'')+'.','Check free space on the store and destination filesystems.');
  }else{
    const prefix=archive?'Could not export archive':stage?stageNames[stage]+' failed':'';
    if(prefix)lines.push('✗ '+prefix);
    lines.push((prefix?'  ':'✗ ')+detail.split('\n').map(displayText).join('\n  '));
  }
  const t=theme(color);
  return lines.map(line=>line.startsWith('  ')?line:t.status(line)).join('\n');
}

export function usageErrorText(detail:string,command:string,color=false){
  const t=theme(color);
  const usage=shortUsage(command);
  const suggestion=detail.startsWith('Unknown command ')?suggestCommand(command):undefined;
  const reason=detail.startsWith('Usage:')?'Invalid arguments for cap '+(usage?command:'version'):detail.split('\n')[0];
  const lines=[t.status('✗ '+displayText(reason))];
  if(usage)lines.push(t.dim('  Usage: '+usage));
  const target=usage?'cap '+command:'cap';
  const versionHint=/^Unknown option (-v|--version) for/.test(detail)?' Use "cap --version" for the CLI version.':'';
  lines.push(t.status(suggestion?`→ Did you mean "cap ${suggestion}"?`:`→ Run "${target} --help" for details.${versionHint}`));
  return lines.join('\n');
}
