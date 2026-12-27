import {projectLabel,Transcript} from '../messages.ts';
import {addText,hidden,invalid,nativeId,readText} from './common.ts';

export function readLog(path:string,client:'workbuddy'|'qwenwork',expected?:string){
  const out=new Transcript();
  const parents=new Map<string,string>();
  let tip='',owner='';
  for(const line of readText(path).split('\n')){
    if(!line.trim())continue;
    const row=JSON.parse(line);
    if(!row || typeof row.type!=='string')invalid();
    const session=row.sessionId??row.session_id;
    if(session!=null){
      const id=nativeId(session);
      if(expected && expected!==id || out.id && out.id!==id)invalid();
      out.id=id;
    }
    if(row.archived || row.isArchived || row.isSubagent || row.parentSessionId || row.parent_session_id)invalid();
    const account=row.account_id??row.accountId;
    if(account!=null){
      const next=nativeId(account);
      if(owner && owner!==next)invalid();
      owner=next;
    }
    if(client==='qwenwork'){
      if(!['user','assistant'].includes(row.type) || row.isSidechain)continue;
      if(row.type==='user' && row.is_from_me===false)continue;
      const key=nativeId(row.uuid??row.id);
      if(row.parentUuid!=null)parents.set(key,nativeId(row.parentUuid));
      if(hidden(row) || row.isCompactSummary || !row.message || hidden(row.message))continue;
      if(row.isApiErrorMessage){
        out.gaps.add('incomplete-log');
        continue;
      }
      if(row.message.role && row.message.role!==row.type)invalid();
      out.project??=projectLabel(row.cwd);
      addText(out,key,row.type,row.message.content,row.timestamp,client);
      if(out.messages.has(key))tip=key;
      continue;
    }
    if(!['message','reasoning','function_call','function_call_result'].includes(row.type))continue;
    const key=nativeId(row.id);
    // Desktop compaction starts a new physical chain. Its internal message
    // points back to the last visible reply via logicalParentId. The bundled
    // CLI uses ordinary parent links for its compact request and response.
    const compact=row.providerData?.isCompactInternal===true || row.providerData?.agent==='compact';
    const parent=row.parentId??(compact?row.logicalParentId:undefined);
    if(parent!=null)parents.set(key,nativeId(parent));
    if(row.type!=='message'||hidden(row)||compact)continue;
    if(row.role==='assistant' && (row.providerData?.error || row.status==='error' || row.status==='failed')){
      out.gaps.add('incomplete-log');
      continue;
    }
    out.project??=projectLabel(row.cwd);
    addText(out,key,row.role,row.content,row.timestamp,client);
    if(out.messages.has(key))tip=key;
  }
  // Regeneration can leave sibling replies in the log. Follow the latest
  // visible leaf through intermediate tool and reasoning nodes.
  if(tip && parents.size){
    const branch=new Set<string>();
    for(let key:string|undefined=tip;key;key=parents.get(key)){
      if(branch.has(key))invalid();
      branch.add(key);
    }
    for(const key of out.messages.keys())if(!branch.has(key)){
      out.messages.delete(key);
      out.gaps.add('incomplete-log');
    }
  }
  return out;
}
