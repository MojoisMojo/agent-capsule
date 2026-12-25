import {createBundle} from '../bundle.ts';
import type {ShareReview} from '../share-review.ts';
import type {Store} from '../store.ts';

export interface Archive {output:string;base?:string;force?:boolean}
interface Saved {ref:string;image:string;shareReview?:ShareReview}

export function archive(store:Store,image:string,{output,base,force}:Archive){
  return createBundle(store,image,output,base,{force});
}

// Chat reports the partial success directly. The CLI classifies the original
// error and includes the completed save in its structured receipt.
export class SavedExportError extends Error {
  readonly saved;
  constructor(readonly path:string,{ref,image,shareReview}:Saved,cause:unknown){
    super('Saved '+ref+' ('+image+'), but export failed. '+(cause instanceof Error?cause.message:cause),{cause});
    this.saved={name:ref,image};
    this.shareReview=shareReview;
  }
  readonly shareReview?:ShareReview;
}

export async function exportSaved(store:Store,saved:Saved,output:Archive){
  // The ref may already point at another image by the time export begins.
  try{return await archive(store,saved.image,output);}
  catch(error){throw new SavedExportError(output.output,saved,error);}
}
