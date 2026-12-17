import {Decompress} from 'fzstd';
import {fileBuffers} from './session-io.ts';
import {completeFrames} from './zstd-frames.ts';

export const compressedRollout=(path:string)=>/\.jsonl\.zst(?:d)?$/.test(path);

// Codex freezes offsets in the original JSONL byte stream. Decode every frame,
// including on Node versions whose synchronous zlib stops at the first one.
export function* codexBuffers(path:string):Generator<Buffer>{
  if(!compressedRollout(path))return yield* fileBuffers(path);
  const ready:Buffer[]=[];
  const decoder=new Decompress(chunk=>{
    if(chunk.length)ready.push(Buffer.from(chunk.buffer,chunk.byteOffset,chunk.byteLength));
  });
  for(const block of fileBuffers(path)){
    // The decoder can retain partial input. fileBuffers reuses its read buffer.
    const bytes=Uint8Array.from(block);
    for(let start=0;start<bytes.length;start+=512){
      decoder.push(bytes.subarray(start,start+512));
      if(ready.length){yield* ready;ready.length=0;}
    }
  }
  if(!completeFrames(path))throw new Error('Incomplete compressed Codex rollout');
  decoder.push(new Uint8Array(),true);
  yield* ready;
}
