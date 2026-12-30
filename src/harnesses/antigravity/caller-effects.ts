// The SDK supplies Cwd. The CLI's foreground command runs in the session's
// indexed workspace. A terminal handle or a daemon does not identify this process.
import {shellEffects,type CallerCommandContext,type CallerEffect} from '../../sessions/caller/tools.ts';
import {canonicalDirectory} from '../../worktree-roots.ts';

const readTools=new Set(['read_file','view_file','grep_search','find_by_name','list_dir','ask_question']);
const writeTools=new Set(['write_file','edit_file','write_to_file','replace_file_content','multi_replace_file_content']);
const sdkFields=new Set(['CommandLine','Cwd','WaitMsBeforeAsync','RunPersistent','RequestedTerminalID']);
const cliFields=new Set(['CommandLine','toolSummary','WaitMsBeforeAsync','IsDaemon','NotificationTimeoutSeconds']);

export function antigravityCallerEffects(tool:unknown,input:unknown,ctx:CallerCommandContext):CallerEffect[]{
  if(typeof tool!=='string' || !input || typeof input!=='object' || Array.isArray(input))return ['unknown'];
  if(writeTools.has(tool))return ['write'];
  if(readTools.has(tool))return ['read'];
  if(tool!=='run_command')return ['unknown'];
  const args=input as Record<string,unknown>;
  if(typeof args.Cwd==='string'){
    if(!Object.keys(args).every(key=>sdkFields.has(key)) || canonicalDirectory(args.Cwd)!==canonicalDirectory(ctx.workspace) ||
      args.RequestedTerminalID!==undefined || args.RunPersistent!==undefined && args.RunPersistent!==false)return ['unknown'];
  }else if(!Object.keys(args).every(key=>cliFields.has(key)) || typeof args.toolSummary!=='string' ||
    args.IsDaemon!==undefined && args.IsDaemon!==false)return ['unknown'];
  return shellEffects(args.CommandLine,ctx,ctx.workspace);
}
