import {lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {MAX_SESSION_RECORD_BYTES} from '../../../session-io.ts';
import {digest,projectLabel,Transcript} from '../../../history/messages.ts';
import type {SourceResult} from '../../../history/read.ts';
import {hidden,invalid,nativeId,officeTime,result,snapshot} from '../../../history/office/common.ts';

const layouts={
  'qoder-app':{platform:'darwin',directory:'com.qoder.app.stable'},
  'qoder-cn-app':{platform:'win32',directory:'com.qodercn.app.stable'},
} as const;
type AppClient=keyof typeof layouts;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId=(value:unknown):value is string=>typeof value==='string' && uuid.test(value);
const object=(value:unknown):value is Record<string,unknown>=>!!value && typeof value==='object' && !Array.isArray(value);
const limit=32_768;

export function qoderAppProfiles(home:string,harness:AppClient,ifInstalled=false){
  const {platform,directory}=layouts[harness];
  const profile=digest(harness,'stable');
  // Report the fixed profile even when the database is absent, so a refresh prunes only that profile.
  const missing={profile,absent:true as const,read:()=>[]};
  if(process.platform!==platform){
    if(ifInstalled)return [missing];
    invalid();
  }
  const location=platform==='darwin'?join(home,'Library','Application Support'):process.env.APPDATA;
  if(!location || !isAbsolute(location))invalid();
  const root=platform==='win32'?realpathSync(location):location;
  if(platform==='win32' && !lstatSync(root).isDirectory())invalid();
  const file=join(root,directory,'main.sqlite');
  if(ifInstalled && !lstatSync(file,{throwIfNoEntry:false}))return [missing];
  return [{profile,read:()=>qoderAppDatabase(file,profile,harness)}];
}

// Only the App index identifies the visible task, active turns and final reply.
function visibleText(raw:unknown,role:'user'|'assistant'){
  if(typeof raw!=='string')return invalid();
  const body:unknown=JSON.parse(raw);
  if(!object(body) || !Array.isArray(body.parts))return invalid();
  if(hidden(body) || body.isCompactSummary || body.isApiErrorMessage || body.summary===true ||
     body.role!==undefined && body.role!==role)return;
  const answer=role==='assistant';
  if(answer && (body.responseKind || body.backgroundTaskId))return;
  if(answer && (typeof body.finalTextId!=='string' || !body.finalTextId))invalid();
  const parts=answer?body.parts.filter(part=>object(part) && part.id===body.finalTextId):body.parts;
  if(answer && parts.length!==1)invalid();
  return parts.flatMap(part=>{
    if(!object(part) || part.type!=='text' || hidden(part) || part.isCompactSummary)return [];
    if(typeof part.text!=='string')invalid();
    return [part.text];
  }).join('\n');
}

export function* qoderAppDatabase(file:string,profile:string,harness:AppClient):Generator<SourceResult>{
  const db=snapshot(file);
  try{
    const tables=new Set(db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'").all().map(t=>t.name));
    if(db.prepare('PRAGMA user_version').get()?.user_version!==85 ||
       !['chat_sessions','chat_session_messages','chat_session_active_turns'].every(t=>tables.has(t)))invalid();
    const chats=db.prepare(`SELECT session_id,cwd FROM chat_sessions
      WHERE deleted_at IS NULL AND archived=0 AND archived_at IS NULL AND owner_session_id IS NULL
      AND session_kind='standard' AND conversation_mode='normal' AND execution_kind='local' ORDER BY session_id`);
    const turns=db.prepare('SELECT turn_id FROM chat_session_active_turns WHERE session_id=?');
    const messages=db.prepare(`SELECT turn_id,message_id,role,source,status,created_at,payload_schema_version,
      CASE WHEN length(CAST(payload_json AS BLOB))<=? THEN payload_json END AS body
      FROM chat_session_messages WHERE session_id=? AND role IN ('user','assistant')
      AND has_visible_content=1 ORDER BY sequence`);
    for(const chat of chats.iterate()){
      try{
        if(!isId(chat.session_id))invalid();
        const out=new Transcript();
        out.id=chat.session_id;
        out.project=projectLabel(chat.cwd);
        // Unknown active IDs leave no safe way to classify even completed rows.
        const active=new Set<string>();
        for(const row of turns.iterate(out.id)){
          if(active.size>=limit)invalid();
          active.add(nativeId(row.turn_id));
        }
        let bytes=0,damaged=false;
        for(const row of messages.iterate(MAX_SESSION_RECORD_BYTES,out.id)){
          if(++out.rows>limit)invalid();
          const role=row.role;
          if(role!=='user' && role!=='assistant')invalid();
          let key:string,text:string|undefined;
          try{
            if(row.status!=='completed' || (active.size && active.has(nativeId(row.turn_id)))){
              out.gaps.add('incomplete-log');continue;
            }
            if(row.payload_schema_version!==2 || !(row.source==='sdk-projection' || row.source==='cli-import' ||
                role==='user' && row.source==='host-projection')){out.gaps.add('unsupported');continue;}
            key=nativeId(row.message_id);
            text=visibleText(row.body,role);
          }catch{damaged=true;out.gaps.add('incomplete-log');continue;}
          if(out.messages.has(key))invalid();
          if(!text?.trim())continue;
          if((bytes+=Buffer.byteLength(text))>MAX_SESSION_RECORD_BYTES)invalid();
          const time=officeTime(row.created_at);
          if(time===null)out.gaps.add('incomplete-log');
          out.addVisible(key,role,text,time);
        }
        if(out.messages.size)yield result(harness,profile,out);
        else if(damaged || out.gaps.has('unsupported') || out.gaps.has('redaction'))invalid();
      }catch{
        const id=isId(chat.session_id)?digest(profile,chat.session_id):undefined;
        yield {harness,id,reason:'unreadable-session'};
      }
    }
  }catch{yield {harness,reason:'unsupported-database'};}
  finally{db.close();}
}
