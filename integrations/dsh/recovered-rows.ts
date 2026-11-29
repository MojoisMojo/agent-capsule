import {createReadStream} from 'node:fs';
import {MAX_SESSION_RECORD_BYTES} from '../../src/session-io.ts';

export async function* recoveredRows(path:string) {
  const pending:Buffer[]=[];
  let length=0;
  for await (const chunk of createReadStream(path)) {
    const bytes=chunk as Buffer;
    let offset=0;
    while(offset<bytes.length){
      const end=bytes.indexOf(10,offset);
      const part=bytes.subarray(offset,end<0?bytes.length:end);
      length+=part.length;
      if(length>MAX_SESSION_RECORD_BYTES)throw new Error('Restored session record exceeds 64 MiB');
      pending.push(part);
      if(end<0)break;
      const line=(pending.length===1?part:Buffer.concat(pending,length)).toString('utf8');
      pending.length=0;length=0;offset=end+1;
      if(line.trim())yield JSON.parse(line);
    }
  }
  if(length)throw new Error('Incomplete restored session record');
}
