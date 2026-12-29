import {lstatSync,realpathSync} from 'node:fs';
import {submittedText} from '../../desktop-text.ts';
import {readObservation} from '../../observation-file.ts';
import {assertStamp,stamp,MAX_SESSION_RECORD_BYTES} from '../../session-io.ts';
import {openReadOnlyDatabase} from '../../sqlite.ts';
import {digest,Transcript} from '../messages.ts';
import type {OfficeClient} from '../clients.ts';
import type {SourceResult} from '../read.ts';

export function invalid():never{throw new Error('Invalid office conversation.');}
export function nativeId(value:unknown){
  if(typeof value==='string' && value.trim() && value.length<=1024)return value;
  if(typeof value==='number' && Number.isSafeInteger(value))return String(value);
  return invalid();
}

export function officeTime(value:unknown):number|null{
  if(typeof value==='string'){
    if(/^\d{10}(?:\d{3})?$/.test(value))value=Number(value);
    else if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(value)){
      const day=value.slice(0,10);
      const midnight=Date.parse(day);
      if(!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0,10)!==day)return null;
      const ms=Date.parse(value);
      return Number.isFinite(ms) && ms>0?ms:null;
    }
  }
  if(typeof value!=='number'||!Number.isSafeInteger(value))return null;
  if(value>=1e9 && value<1e10)return value*1000;
  return value>=1e12 && value<1e13?value:null;
}

// Never follow a client's shortcut into a different directory. Callers
// resolve the user's home directory or an explicitly selected file's parent.
function regular(file:string){
  const state=lstatSync(file);
  if(!state.isFile() || state.nlink!==1 || realpathSync(file)!==file)invalid();
}
export function readText(file:string){
  regular(file);
  const before=stamp(file);
  const bytes=readObservation(file,MAX_SESSION_RECORD_BYTES);
  if(!bytes)invalid();
  assertStamp(file,before);
  return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}

export function snapshot(path:string){
  regular(path);
  for(const ext of ['-wal','-shm','-journal']){
    if(lstatSync(path+ext,{throwIfNoEntry:false}))regular(path+ext);
  }
  const db=openReadOnlyDatabase(path);
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; BEGIN');
    return db;
  }catch(error){db.close();throw error;}
}

export function hidden(row:Record<string,any>){
  return row.isMeta || row.isSidechain || row.is_sidechain || row.synthetic || row.ignored || row.hidden ||
    row.isDeleted || row.deleted || row.deleted_at>0 || row.is_system || row.isSubagent || row.subagent ||
    row.archived || row.isArchived || row.is_archived || row.status==='archived' || row.status==='deleted' ||
    row.is_from_me===false && row.role==='user';
}

export function addText(out:Transcript,key:string,role:unknown,content:unknown,time:unknown,client?:OfficeClient){
  if(role!=='user' && role!=='assistant')return;
  const parts=Array.isArray(content)?content:[content];
  // The desktop client emits a separate text part containing the cached
  // image path. Match the accompanying file, never arbitrary path-like input.
  const imagePaths=new Set<string>();
  if(client==='qwenwork' && role==='user')for(const part of parts){
    if(part?.type==='file' && part.mime?.startsWith('image/') && typeof part.source?.path==='string')
      imagePaths.add(part.source.path);
  }
  const blocks=parts.flatMap(part=>{
    if(typeof part==='string')return [part];
    if(!part || hidden(part) || typeof part.text!=='string')return [];
    if(imagePaths.has(part.text.trim()))return [];
    if(client==='workbuddy' && role==='user' && part.type==='input_text' &&
      /^\s*<image_local_path>[^<]*<\/image_local_path>\s*$/.test(part.text))return [];
    return part.type==='text' || part.type===(role==='user'?'input_text':'output_text')?[part.text]:[];
  });
  let text=blocks.join('\n');
  if(role==='user'){
    // Desktop reminders precede the query in the same text block.
    if(client==='workbuddy' && text.includes('<system-reminder'))text=submittedText(text);
    text=text.trim().replace(/^<(user_query|user_message|USER_REQUEST)>([\s\S]*)<\/\1>$/,'$2');
  }
  if(client==='qwenwork' && role==='user'){
    // These leading envelopes can contain workspace rules and tool names.
    const context=/^<(host_context|workspace_context|runtime_environment|system-reminder|system_reminder|skills_directory|unattended_task|host_context_checkpoint)\b[^>]*>[\s\S]*?<\/\1>\s*/i;
    text=text.replaceAll('\r\n','\n');
    while(context.test(text))text=text.replace(context,'');
    const literal=/^<user_input_literal>([\s\S]*)<\/user_input_literal>$/.exec(text);
    if(literal){
      let decoded:unknown;
      try{decoded=JSON.parse(literal[1]);}catch{decoded=undefined;}
      if(typeof decoded!=='string'){out.gaps.add('incomplete-log');return;}
      text=decoded.replace(/<user-pasted-image\s+file="([^"]+)"[^>]*\/>/g,
        (_,file:string)=>'@'+file.split(/[\\/]/).pop());
    }
    if(/^Available (?:MCP servers|tools):\r?\n/.test(text)){
      const list=text.lastIndexOf('Available tools:\n');
      const end=list>=0?text.indexOf('\n',list+'Available tools:\n'.length):-1;
      if(end<0){out.gaps.add('incomplete-log');return;}
      text=text.slice(end+1).trim();
    }
  }
  out.add(key,role,text,officeTime(time));
}

export function result(harness:OfficeClient,profile:string,out:Transcript):SourceResult{
  const id=digest(profile,nativeId(out.id));
  if(!out.messages.size)return {harness,id,reason:'no-visible-text'};
  const messages=[...out.messages.values()].map(m=>({...m,id:digest(id,m.id)}));
  return {harness,profile,id,project:out.project,title:out.title,messages,gaps:[...out.gaps]};
}
