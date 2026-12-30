import {claudeVisibility} from '../../claude-checkpoint.ts';
import {relocateClaudeRow,rewriteClaudeArchive} from '../../claude-transcript.ts';
import {inspectCodexReceiverCheckpoint} from '../../codex-rollout.ts';
import {desktopMessages} from '../../desktop-text.ts';
import {codexSourceRows} from '../../harnesses/codex/restore.ts';
import {claudeTodoState,foldMigrationState} from '../../migration-state.ts';
import {nativeBytes} from '../../native-objects.ts';
import {relocate} from '../../paths.ts';
import {jsonLines} from '../../session-io.ts';
import type {Store} from '../../store.ts';
import type {Harness,Image,RecordValue} from '../../types.ts';

// Every consumer gets a fresh iterator. Probing the header or visibility must
// never consume a record needed for replay, projection or the exported View.
export function restoreSource(store:Store,image:Image,sourceHead:RecordValue,harness:Harness,
  mappings:[string,string][],inherited:boolean){
  const crossHarness=harness!==image.harness;
  const hiddenRows=new Set(crossHarness ? image.view.hiddenUserRows : []);
  const summaries=new Set(crossHarness || harness==='pi-roam' ? image.view.summaryRows : []);
  function* storedMessages(){
    for(const [index,id] of image.view.messages.entries()){
      const message=store.json<RecordValue>(id);
      if(hiddenRows.has(index)){
        if(message.role!=='user')throw new Error('Hidden view position is not a user message');
        continue;
      }
      const relocated=relocate(message,mappings) as RecordValue;
      if(summaries.has(index)){
        if(message.role!=='user')throw new Error('Summary view position is not a user message');
        relocated.capsuleCompactionContext=true;
      }
      yield relocated;
    }
  }
  const model = store.json<RecordValue>(image.view.model);
  const nativeRows = function* (): Generator<RecordValue> {
    // Legacy v1 permitted arbitrarily large individual records. Their reader
    // remains bounded by that largest record, while new worker input has a limit.
    if (image.harness==='claude') {
      // Foreign bookkeeping reads the verified source archive; its canonical
      // view is relocated separately before unsigned projection. Native replay
      // relocates ordinary fields while retaining attested blocks verbatim.
      yield* rewriteClaudeArchive(jsonLines(nativeBytes(store, image)),r=>crossHarness?r:relocateClaudeRow(r,mappings));
      return;
    }
    const codex=image.harness==='codex';
    const rows=jsonLines(nativeBytes(store,image),codex?undefined:Infinity);
    const environment=sourceHead.agentGoEnvironment as RecordValue|undefined;
    const source=codex?codexSourceRows(rows,image.cwd,inherited,!crossHarness,environment?.relatedDesktopRoots):rows;
    for(const row of source)yield relocate(row,mappings) as RecordValue;
  };
  // Read the complete immutable source before adding receiver context. A stale
  // seal cannot authorize an unfinished source tail or replace a real later turn.
  const codexReceiverCheckpoint=image.harness==='codex'&&!inherited?inspectCodexReceiverCheckpoint(nativeRows()):undefined;
  const claudeDisplay=crossHarness && image.harness==='claude' ? claudeVisibility(nativeRows,storedMessages,sourceHead) : undefined;
  const messages=()=>{
    const rows=storedMessages();
    if(!crossHarness)return rows;
    return desktopMessages(claudeDisplay?claudeDisplay(rows):rows);
  };
  function migrationState(){
    if(!crossHarness || harness==='pi-roam')return;
    return image.harness==='claude'?claudeTodoState(messages(),nativeRows):foldMigrationState(nativeRows,image.harness,image.leafId);
  }
  return {messages,model,nativeRows,codexReceiverCheckpoint,migrationState};
}
