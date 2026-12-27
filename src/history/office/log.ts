import {projectLabel,Transcript} from '../messages.ts';
import {addText,hidden,invalid,nativeId,readText} from './common.ts';

export function readLog(path:string,expected?:string){
  const out=new Transcript();
  const parents=new Map<string,string>();
  let tip='';
  for(const line of readText(path).split('\n')){
    if(!line.trim())continue;
    const row=JSON.parse(line);
    if(!row || typeof row.type!=='string')invalid();
    if(row.sessionId!=null){
      const id=nativeId(row.sessionId);
      if(expected && expected!==id || out.id && out.id!==id)invalid();
      out.id=id;
    }
    if(row.archived || row.isArchived || row.isSubagent || row.parentSessionId)invalid();
    if(!['message','reasoning','function_call','function_call_result'].includes(row.type))continue;
    const key=nativeId(row.id);
    if(row.parentId!=null)parents.set(key,nativeId(row.parentId));
    if(row.type!=='message'||hidden(row))continue;
    out.project??=projectLabel(row.cwd);
    addText(out,key,row.role,row.content,row.timestamp);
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
