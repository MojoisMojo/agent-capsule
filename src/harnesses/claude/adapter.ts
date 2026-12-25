import {nativeAdmission} from '../../json-admission.ts';
import {sameSessionDirectory} from '../../worktree-roots.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {harnessDialects} from '../tool-catalog.ts';
import {randomUUID} from 'node:crypto';
import {basename,join} from 'node:path';
import {captureClaudeSpool,validateClaudeRow} from '../../claude-checkpoint.ts';
import {claudeFromView} from '../../claude-import.ts';
import {claudeProjectDirectory} from '../../claude-transcript.ts';
import {codexId} from '../../codex-rollout.ts';
import {inspectCallerTail,writeCallerPrefix} from '../../caller-checkpoint.ts';
import {claudeTranscripts} from '../session-files.ts';
import {inspectNativeLog} from '../native-discovery.ts';
import type {HarnessAdapter,ReceiverLocation} from '../types.ts';

const desktopPath=({cwd,sessionId}:ReceiverLocation)=>join('projects',claudeProjectDirectory(cwd),sessionId+'.jsonl');
export const claudeAdapter:HarnessAdapter<'claude'>={
  id:'claude', dialect:harnessDialects.claude, visibleMessages:desktopMessages,
  captureFiles:'single-log',
  ...nativeAdmission('claude'),
  nativeHeader(header,workspace){
    const native=header.agentGoClaude;
    if(!native || typeof native!=='object' || Array.isArray(native) || typeof native.cwd!=='string' || !sameSessionDirectory(native.cwd,workspace))
      throw new Error('Claude transcript cwd must match the captured workspace');
    const {terminalTextBlocks,hiddenTextBlocks,summaryTextBlocks,...metadata}=native;
    return {agentGoClaude:metadata};
  },
  files:home=>claudeTranscripts(join(home,'projects')),
  discover:(...args)=>inspectNativeLog('claude',...args),
  parse:({session,directory,leafId,original})=>captureClaudeSpool(session,directory,leafId,original),
  sourceId(first,header){
    validateClaudeRow(first);
    const id=first.sessionId??(header.agentGoClaude as {sessionId?:string}|undefined)?.sessionId;
    if(typeof id!=='string'||codexId(id)!==id)throw new Error('Missing Claude source session identity');
    return id;
  },
  caller:{
    nativeId:env=>env.CLAUDE_CODE_SESSION_ID?.trim()||env.CLAUDE_SESSION_ID?.trim(),
    fileId:path=>basename(path,'.jsonl'),
    header(row){if(typeof row.cwd==='string' && row.cwd)return {id:row.sessionId,cwd:row.cwd};},
    inspect:(...args)=>inspectCallerTail('claude',...args),
    checkpoint:(...args)=>writeCallerPrefix('claude',...args),
  },
  receiver:{
    *replay({rows,sourceId,sessionId}){
      for(const row of rows()){
        // Receiver permissions and undo history belong to the receiving profile.
        if(['permission-mode','file-history-snapshot','file-history-delta'].includes(String(row.type)))continue;
        yield {...row,sessionId,...(row.session_id===sourceId?{session_id:sessionId}:{})};
      }
    },
    newId:randomUUID,useId:codexId,
    project:({messages,cwd,sessionId,changes})=>claudeFromView(messages,cwd,sessionId,changes),
    sessionPath:location=>join('state','claude',desktopPath(location)),
    desktop:{kind:'file',path:desktopPath},
  },
};
