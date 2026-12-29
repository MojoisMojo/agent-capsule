// Local receipts must never echo an exception, a path, or any part of a
// conversation. Only identify a bad row after the batch has rolled back.
export class HistoryBusy extends Error {
  readonly code='CAPSULE_HISTORY_BUSY';
  constructor(){super('Could not lock history. Check for another running collection.');}
}

// The CLI bundle can contain separate copies of this constructor.
export function isHistoryBusy(error:unknown){
  return error instanceof Error && 'code' in error && error.code==='CAPSULE_HISTORY_BUSY';
}

export class InvalidPreview extends Error {
  constructor(readonly index?:number){super('Invalid Capsule chat preview. No changes imported.');}
}

export function browserFailure(error:unknown){
  if(isHistoryBusy(error))return {error:'busy'};
  if(error instanceof InvalidPreview && error.index!==undefined)return {error:'invalid',index:error.index};
  return {error:'Import failed'};
}
