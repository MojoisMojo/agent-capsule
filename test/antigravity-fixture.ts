import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from '../src/sqlite.ts';

// Product-owner supplied transcript shapes; synthetic text, project paths and IDs.
export function writeAntigravityFixture(root:string,workspace:string,steps:unknown[],id:string=randomUUID()){
  const logs=join(root,'brain',id,'.system_generated','logs');
  mkdirSync(logs,{recursive:true});
  const session=join(logs,'transcript_full.jsonl');
  writeFileSync(session,steps.map(row=>JSON.stringify(row)+'\n').join(''));
  const db=new DatabaseSync(join(root,'conversation_summaries.db'));
  try{
    db.exec('CREATE TABLE IF NOT EXISTS conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT, step_count INTEGER)');
    db.prepare('INSERT INTO conversation_summaries VALUES(?,?,?)').run(id,JSON.stringify([pathToFileURL(workspace).href]),steps.length);
  }finally{db.close();}
  return {session,id,root};
}

// Only synthetic native descriptors; no captured protobuf bytes.
export function antigravityField(n:number,value:number|string|Buffer):Buffer{
  const uint=(value:number):Buffer=>value<128?Buffer.from([value]):Buffer.concat([Buffer.from([128+value%128]),uint(Math.floor(value/128))]);
  if(typeof value==='number')return Buffer.concat([uint(n*8),uint(value)]);
  const bytes=Buffer.from(value);
  return Buffer.concat([uint(n*8+2),uint(bytes.length),bytes]);
}
