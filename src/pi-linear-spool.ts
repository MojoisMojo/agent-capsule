import {closeSync,openSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import * as projection from '../lib/projection-pi.js';
import {inspectPiEntry,PiView} from './pi-view.ts';
import {assertStamp,fileBuffers,jsonLines,MAX_SESSION_RECORD_BYTES,rowsFromFile,stamp,writeAll} from './session-io.ts';
import type {CaptureSpool} from './session-spool.ts';

const maxInput=4*1024*1024;
const maxEntries=8192;
const forwardTypes=new Set(['message','custom_message','branch_summary','thinking_level_change','model_change']);

/** Project a proven physical ancestry directly. Rewinds, history edits and
 * ambiguous IDs need the disk index. Both readers consume a private snapshot. */
export function captureLinearPi(path:string,directory:string):CaptureSpool|undefined {
  const before=stamp(path);
  if (BigInt(before.size)>BigInt(maxInput)) return;
  const nativePath=join(directory,'native.jsonl');
  const native=openSync(nativePath,'wx',0o600);
  function* copy() {
    let bytes=0;
    for (const chunk of fileBuffers(path)) {
      bytes+=chunk.length;
      if (bytes>maxInput) throw new Error('Session changed during capture');
      writeAll(native,chunk);
      yield chunk;
    }
  }
  function linear() {
    const records=jsonLines(copy());
    try {
      const header=records.next().value;
      if (header?.type!=='session' || header.version!==3) return false;
      const seen=new Set<string>();
      let parent:string|null=null;
      for (const row of records) {
        if (!row || !forwardTypes.has(row.type) || row.parentId!==parent ||
            typeof row.id!=='string' || !row.id || seen.has(row.id) || seen.size>=maxEntries) return false;
        seen.add(row.id);
        parent=row.id;
      }
      return true;
    } finally {records.return(undefined);}
  }
  let eligible:boolean;
  try {eligible=linear();} finally {closeSync(native);}
  assertStamp(path,before);
  if (!eligible) {unlinkSync(nativePath);return;}
  const spool:CaptureSpool={version:1,harness:'pi',harnessVersion:'',directory,nativePath,
    messagesPath:join(directory,'messages.jsonl'),headerPath:join(directory,'header.json'),
    modelPath:join(directory,'model.json'),sourceStamp:before,notes:[],
    memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'bounded-linear',
      metadata:'bounded Pi ancestry identifiers'}};
  const output=openSync(spool.messagesPath,'wx',0o600);
  try {
    const view=new PiView(projection,message=>{
      if (message.content===undefined) throw new Error('Projected message lacks content');
      writeAll(output,JSON.stringify(message)+'\n');
    });
    const records=rowsFromFile(nativePath);
    try {
      records.next();
      for (const row of records) {inspectPiEntry(row,spool);view.observe(row);view.project(row);}
    } finally {records.return(undefined);}
    view.finish(spool);
  } finally {closeSync(output);}
  assertStamp(path,before);
  return spool;
}
