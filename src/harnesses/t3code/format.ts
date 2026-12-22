import {jsonLines} from '../../session-io.ts';
import type {RecordValue} from '../../types.ts';

export const t3Format='t3-thread-v1';
export const activityKinds=new Set(['command_execution','file_change','file_search','dynamic_tool','web_search',
  'proposed_plan','todo_list','checkpoint','compaction','handoff','subagent']);
export const activityStatuses=new Set(['idle','completed','failed','cancelled','interrupted']);

export function threadId(row:RecordValue){
  if(!row||Object.keys(row).length!==3||row.type!=='thread'||row.version!==1||typeof row.id!=='string'||!row.id.trim())
    throw new Error('Invalid T3 Code thread header');
  return row.id;
}

// The context view is consumed by native receivers. A valid archive stream
// must not authorize unrelated prompts or executable calls in that view.
export function validateT3Stream(bytes:Iterable<Uint8Array>,view?:Iterable<RecordValue>){
  const messages=view?.[Symbol.iterator]();
  let first=true,last='',activity=false;
  for(const row of jsonLines(bytes)){
    if(first){threadId(row);first=false;continue;}
    if(row?.type==='message'&&Object.keys(row).length===4&&!activity&&typeof row.text==='string'&&row.text.trim()&&
      (row.role==='user'||row.role==='assistant'&&last)&&Array.isArray(row.attachments)&&
      row.attachments.every((a:RecordValue)=>a&&Object.keys(a).length===3&&typeof a.name==='string'&&(a.type==='image'||a.type==='file')&&
        (a.artifact===null||typeof a.artifact==='string'&&/^attachments\/[a-f0-9]{64}\.[a-z0-9]{1,10}$/.test(a.artifact)))){
      if(messages){
        const message=messages.next().value;
        const block=Array.isArray(message?.content)&&message.content.length===1?message.content[0]:undefined;
        if(!message||message.role!==row.role||Object.keys(message).length!==2||
          block?.type!=='text'||block.text!==row.text||Object.keys(block).length!==2)
          throw new Error('T3 Code context view differs from thread');
      }
      last=row.role;
    }else if(row?.type==='activity'&&Object.keys(row).length===4&&typeof row.kind==='string'&&activityKinds.has(row.kind)&&
      typeof row.status==='string'&&activityStatuses.has(row.status)&&typeof row.ordinal==='number'&&Number.isSafeInteger(row.ordinal)&&row.ordinal>=0){
      activity=true;
    }else throw new Error('Invalid T3 Code thread record');
  }
  if(last!=='assistant')throw new Error('Incomplete T3 Code thread');
  if(messages&&!messages.next().done)throw new Error('Unexpected T3 Code context message');
}
