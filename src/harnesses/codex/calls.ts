import {closeSync,mkdtempSync,openSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rowsFromFile,writeAll} from '../../session-io.ts';
import type {RecordValue} from '../../types.ts';

/** Responses emits one item per call. Chat-style targets require one assistant
 * message for the whole parallel group, followed by all matching results. */
export function* groupCodexCalls(rows:Iterable<RecordValue>):Generator<RecordValue> {
  let head:RecordValue|undefined,content:RecordValue[]=[];
  const outstanding=new Set<string>();
  let directory:string|undefined,fd:number|undefined;
  const close=()=>{if(fd!==undefined){closeSync(fd);fd=undefined;}};
  try{
    for(const row of rows){
      const blocks=(Array.isArray(row.content)?row.content:[]) as RecordValue[];
      if(row.role==='assistant'&&(head||blocks.some(b=>b.type==='toolCall'))){
        head??=row;
        for(const block of blocks){
          if(block.type==='toolCall'){
            const id=String(block.id);
            if(outstanding.has(id))throw new Error('CODEX_DUPLICATE_CALL '+id);
            outstanding.add(id);
          }
          content.push(block);
        }
      }else if(head && row.role==='toolResult'){
        if(!outstanding.delete(String(row.toolCallId)))throw new Error('CODEX_UNPAIRED_OUTPUT '+row.toolCallId);
        if(outstanding.size){
          directory??=mkdtempSync(join(tmpdir(),'agent-go-parallel-'));
          fd??=openSync(join(directory,'results.jsonl'),'w',0o600);
          writeAll(fd,JSON.stringify(row)+'\n');
        }else{
          yield {...head,content,stopReason:'toolUse'};
          if(fd!==undefined){close();yield* rowsFromFile(join(directory!,'results.jsonl'));}
          yield row;
          head=undefined;content=[];
        }
      }else{
        if(head)throw new Error('CODEX_UNFLUSHED_TURN unexpected message during parallel calls');
        yield row;
      }
    }
    if(head)throw new Error('CODEX_UNFLUSHED_TURN pending parallel calls');
  }finally{close();if(directory)rmSync(directory,{recursive:true,force:true});}
}
