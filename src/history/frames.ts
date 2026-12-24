import {frameBytes} from '../binary-frames.ts';
import {MAX_SESSION_RECORD_BYTES} from '../session-io.ts';
import type {SourceResult} from './read.ts';

// Only visible messages and explicitly allowed metadata leave the host.
// Local cache stamps and paths never enter an archive or an SSH stream.
export function* historyFrames(results:Iterable<SourceResult>,device?:string){
  yield frameBytes({op:'history',version:1,device});
  let count=0;
  for(const result of results){
    if('reason' in result)yield frameBytes({op:'issue',...result});
    else {
      const {messages,id,harness,profile,project,gaps,subagent,linkedParent}=result;
      yield frameBytes({op:'begin',id,harness,profile,project,gaps,subagent,linkedParent});
      let total=0;
      for(const [index,{text,...message}] of messages.entries()){
        const bytes=Buffer.from(text);
        total+=bytes.length;
        if(!bytes.length || bytes.length>MAX_SESSION_RECORD_BYTES || total>512*1024*1024 || index>=500000)
          throw new Error('History exceeds the session transfer limit.');
        yield frameBytes({op:'message',index,...message,size:bytes.length});
        yield bytes;
      }
      yield frameBytes({op:'end',count:messages.length});
    }
    count++;
  }
  yield frameBytes({op:'done',count});
}
