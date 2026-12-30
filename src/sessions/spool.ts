import {closeSync,openSync} from 'node:fs';
import {join} from 'node:path';
import type { Harness, Json, MessagePosition, RecordValue } from '../types.ts';
import {writeAll} from '../session-io.ts';
import type { SourceStamp } from '../session-io.ts';

export interface CaptureSpool {
  version: 1;
  harness: Harness;
  harnessVersion: string;
  nativeExtensions?: import('../harness-compatibility.ts').NativeExtension[];
  directory: string;
  nativePath: string;
  /** Private staged regular files supplied by the host, separate from the workspace. */
  artifactsPath?: string;
  messagesPath: string;
  messagePositionsPath?: string;
  headerPath: string;
  modelPath: string;
  notes: string[];
  workspaceReferences?:{turn:number;path:string}[];
  leafId?: string;
  sourceStamp: SourceStamp;
  sourceDependencies?: import('../codex-lineage.ts').CodexSourceDependency[];
  preSanitizedRedactions?: number;
  memory: {
    payload: 'bounded-records';
    recordLimitBytes: number;
    index: 'disk-backed' | 'bounded-linear';
    metadata: 'surface positions, validator coordinates and v1 object identifiers' | 'bounded Pi ancestry identifiers';
  };
}


export interface ProjectionDisposition {
  capsuleHostContext?:boolean;
  capsuleCompactionContext?:boolean;
}

// Keep provider JSONL byte-exact. Sparse positions are written in final wire
// order and cost no space or extra file descriptor for ordinary conversations.
export function openMessageOutput(spool:Pick<CaptureSpool,'directory'|'messagesPath'|'messagePositionsPath'>) {
  const output=openSync(spool.messagesPath,'wx',0o600);
  let positions:number|undefined;
  let index=0;
  return {
    emit(message:RecordValue, disposition?:ProjectionDisposition) {
      if(message.content===undefined)throw new Error('Projected message lacks content');
      if(disposition?.capsuleHostContext || disposition?.capsuleCompactionContext) {
        if(message.role!=='user')throw new Error('A conversation display disposition requires a user-role provider message');
        if(positions===undefined) {
          spool.messagePositionsPath=join(spool.directory,'message-positions.jsonl');
          positions=openSync(spool.messagePositionsPath,'wx',0o600);
        }
        const coordinate:MessagePosition=[index,disposition.capsuleCompactionContext?'summary':'hidden'];
        writeAll(positions,JSON.stringify(coordinate)+'\n');
      }
      writeAll(output,JSON.stringify(message)+'\n');
      index++;
    },
    close() {try{closeSync(output);}finally{if(positions!==undefined)closeSync(positions);}},
  };
}

// Merge the sparse stream only while writing the image, including for the
// in-memory capture API. Do not infer provenance from identical provider text.
export function* applyMessagePositions(messages:Iterable<Json>,positions:Iterable<MessagePosition>):Generator<Json> {
  const cursor=positions[Symbol.iterator]();
  try {
    let next=cursor.next();
    let index=0;
    for(const message of messages) {
      if(!next.done && next.value[0]===index) {
        const kind=next.value[1];
        if(!message || typeof message!=='object' || Array.isArray(message) || message.role!=='user' ||
          (kind!=='summary' && kind!=='hidden'))throw new Error('Invalid captured message position');
        yield {...message,...(kind==='summary'?{capsuleCompactionContext:true}:{capsuleHostContext:true})};
        next=cursor.next();
      }else yield message;
      index++;
    }
    if(!next.done)throw new Error('Invalid captured message position');
  }finally{cursor.return?.();}
}
