// Local receipts must never echo an exception, a path, or any part of a
// conversation. Only identify a bad row after the batch has rolled back.
export class HistoryBusy extends Error {
  constructor(){super('Could not lock history. Check for another running collection.');}
}

export class InvalidPreview extends Error {
  constructor(readonly index?:number){super('Invalid Capsule chat preview. No changes imported.');}
}

export function browserFailure(error:unknown){
  if(error instanceof HistoryBusy)return {error:'busy'};
  if(error instanceof InvalidPreview && error.index!==undefined)return {error:'invalid',index:error.index};
  return {error:'Import failed'};
}
