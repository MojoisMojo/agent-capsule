import {historyTitle,projectLabel,Transcript} from '../messages.ts';
import type {SourceResult} from '../read.ts';
import {addText,hidden,invalid,nativeId,result,snapshot} from './common.ts';

function data(value:unknown){
  if(typeof value!=='string')invalid();
  const object=JSON.parse(value);
  if(!object || typeof object!=='object' || Array.isArray(object))invalid();
  return object;
}

// Desktop attachment chips are Markdown links to file parts in the same
// message. Match both the label and the part ID, leaving typed links alone.
function duMatePrompt(parts:Record<string,any>[]){
  const files=new Map<string,string>();
  for(const part of parts){
    if(part.type==='file' && !hidden(part) && typeof part.filename==='string' && part.filename)
      files.set(part.id,part.filename);
  }
  if(!files.size)return;
  for(const part of parts){
    if(part.type!=='text' || typeof part.text!=='string' || hidden(part))continue;
    part.text=part.text.replace(/\[([^\[\]\r\n]+)\]\(file:(prt_[\w-]+)\)(\s*)/g,
      (link:string,name:string,id:string,space:string)=>files.get(id)===name?'@'+name+(space || ' '):link);
  }
}

// One read-only transaction per partition. Do not fall back to a writable
// driver, or to legacy files when an unfamiliar database is present.
export function* officeDatabase(harness:'qwenwork'|'dumate',file:string,profile:string):Generator<SourceResult>{
  const db=snapshot(file);
  try{
    const tables=new Set(db.prepare("SELECT name FROM pragma_table_list WHERE schema='main' AND type='table'").all().map(t=>t.name));
    const v2=harness==='qwenwork' && ['session_v2','session_message','session_part'].every(t=>tables.has(t));
    const [session,message,part]=v2?['session_v2','session_message','session_part']:['session','message','part'];
    if(![session,message,part].every(t=>tables.has(t)))invalid();
    const columns=(table:string)=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name));
    const active=(table:string)=>{
      const cols=columns(table);
      return ['time_archived','time_deleted','deleted_at','is_deleted','is_archived']
        .filter(c=>cols.has(c)).map(c=>' AND coalesce('+c+',0)<=0').join('');
    };
    const title=columns(session).has('title')?',title':'';
    const chats=db.prepare("SELECT id,directory"+title+" FROM "+session+" WHERE coalesce(parent_id,'')=''"+active(session)+' ORDER BY id');
    const messages=db.prepare("SELECT id,data,time_created,"+(v2?'type':"''")+' AS role FROM '+message+
      ' WHERE session_id=?'+active(message)+' ORDER BY '+(v2?'seq,id':'time_created,id'));
    const scoped=columns(part).has('session_id');
    const parts=db.prepare('SELECT '+(harness==='dumate'?'id,':'')+'data FROM '+part+' WHERE message_id=?'+(scoped?' AND session_id=?':'')+
      active(part)+' ORDER BY '+(v2?'ordinal':'id'));
    for(const chat of chats.iterate()){
      try{
        const out=new Transcript();
        out.id=nativeId(chat.id);
        out.project=projectLabel(chat.directory);
        out.title=historyTitle(chat.title);
        let bytes=0;
        const parse=(value:unknown)=>{
          if(typeof value!=='string'||(bytes+=Buffer.byteLength(value))>64*1024**2)invalid();
          return data(value);
        };
        for(const row of messages.iterate(out.id)){
          const id=nativeId(row.id),body=parse(row.data);
          const role=row.role || body.role || body.type;
          if(hidden(body) || body.role && role!==body.role || role!=='user' && role!=='assistant')continue;
          if(role==='assistant' && (body.summary===true || harness==='dumate' && body.quickOpening===true))continue;
          if(role==='assistant' && body.error){out.gaps.add('incomplete-log');continue;}
          const content=[];
          for(const part of parts.iterate(...(scoped?[id,out.id]:[id]))){
            const block=parse(part.data);
            if(harness==='dumate'){
              if(role==='assistant' && block.phase==='commentary')continue;
              block.id=part.id;
            }
            content.push(block);
          }
          if(harness==='dumate' && role==='user')duMatePrompt(content);
          // DuMate can tombstone individual parts. Never recover one from
          // a message-level preview when the visible part list is empty.
          const blocks=content.length || harness==='dumate'?content:body.content??body.text;
          addText(out,id,role,blocks,body.timestamp??body.time?.created??row.time_created,harness);
        }
        yield result(harness,profile,out);
      }catch{yield {harness,reason:'unreadable-session'};}
    }
  }catch{yield {harness,reason:'unsupported-database'};}
  finally{db.close();}
}
