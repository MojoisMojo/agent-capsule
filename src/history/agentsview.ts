import {lstatSync} from 'node:fs';
import {openReadOnlyDatabase} from '../sqlite.ts';
import {MAX_SESSION_RECORD_BYTES} from '../session-io.ts';
import {digest,historyTitle,Transcript} from './messages.ts';
import type {Session} from './read.ts';

type WebClient='chatgpt'|'gemini';
const incompatible=()=>new Error('Expected an AgentsView 0.52.0 sessions.db with SQLite schema 228. No changes imported.');

// In v0.52.0 the visible export can have no dialogue_text for either web
// provider. Stored exports omit is_system and has_thinking. Require the
// schema whose classification flags we know and inspect one local snapshot.
export function readAgentsView(path:string,client:WebClient,add:(session:Session)=>void){
  if(!lstatSync(path,{throwIfNoEntry:false})?.isFile())throw incompatible();
  const db=openReadOnlyDatabase(path);
  const agent=client==='gemini'?'gemini-apps':'chatgpt';
  let skipped=0;
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN');
    if(db.prepare('PRAGMA user_version').get()?.user_version!==228 ||
       db.prepare("SELECT count(*) AS n FROM pragma_table_list WHERE schema='main' AND type='table' "+
         "AND name IN ('sessions','messages')").get()?.n!==2)throw incompatible();
    const title=db.prepare('PRAGMA table_info(sessions)').all().some(col=>col.name==='title')?',title':'';
    const chats=db.prepare(`SELECT id,is_truncated,message_count${title} FROM sessions
      WHERE agent=? AND deleted_at IS NULL AND is_automated=0 AND parent_session_id IS NULL
      ORDER BY id`);
    const messages=db.prepare(`SELECT ordinal,role,timestamp,
      CASE WHEN length(CAST(coalesce(dialogue_text,content) AS BLOB))<=? THEN coalesce(dialogue_text,content) END AS body
      FROM messages WHERE session_id=? AND role IN ('user','assistant')
        AND is_system=0 AND is_sidechain=0 AND is_compact_boundary=0
        AND has_thinking=0 AND has_tool_use=0 ORDER BY ordinal`);
    const profile=digest('agentsview',client);
    for(const chat of chats.iterate(agent)){
      if(typeof chat.id!=='string'||!chat.id.startsWith(agent+':')||chat.id.length>1024){skipped++;continue;}
      const id=digest(profile,chat.id);
      const out=new Transcript();
      let bytes=0,previous=-1;
      for(const {ordinal,role,timestamp,body} of messages.iterate(MAX_SESSION_RECORD_BYTES,chat.id)){
        if(typeof ordinal!=='number'||!Number.isSafeInteger(ordinal)||ordinal<=previous)throw incompatible();
        previous=ordinal;
        if(typeof body!=='string'||(role!=='user'&&role!=='assistant')){out.gaps.add('incomplete-log');continue;}
        bytes+=Buffer.byteLength(body);
        if(bytes>128*1024**2||out.messages.size>=100000)throw new Error('AgentsView conversation exceeds the import limit.');
        out.add(digest(id,String(ordinal)),role,body,timestamp);
      }
      if(!out.messages.size){skipped++;continue;}
      if(chat.is_truncated || chat.message_count!==out.messages.size)out.gaps.add('incomplete-log');
      add({harness:client,profile,id,title:historyTitle(chat.title),messages:[...out.messages.values()],gaps:[...out.gaps]});
    }
    return skipped;
  }finally{db.close();}
}
