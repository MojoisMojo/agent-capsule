// These notices travel with the image so a later restore can explain omissions.
export const missingWorkspaceNote='The original project directory is missing. Saved the conversation without workspace files, skills or Git history.';
export const previousTurnNote='Saved through the last completed turn. Later unfinished or aborted work was omitted.';
export const unansweredNote='Saved through the last submitted question. Its unfinished reply, tools and attachments were omitted.';
export const questionsOnlyNote='Saved completed Antigravity Q&A only. Tool activity, attachments and the full native transcript were omitted.';

// A coordinate is only compared with another scan of the same file by the
// same reader. Keep it off the public session JSON and out of image metadata.
const boundary=Symbol.for('agent-capsule/previous-turn-end/v1');
export function markPreviousTurn(row:{previousTurn?:boolean},end:number){
  row.previousTurn=true;
  Object.defineProperty(row,boundary,{value:end});
}
export function markUnanswered(row:{unanswered?:boolean},position?:number){
  row.unanswered=true;
  if(position!==undefined)Object.defineProperty(row,boundary,{value:'question/'+position});
}
export function savedBoundary(row:object):number|string|undefined{
  return (row as {[boundary]?:number|string})[boundary];
}
