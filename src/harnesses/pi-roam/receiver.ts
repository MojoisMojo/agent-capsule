import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {history,type Line} from '../../../integrations/pi-roam/history.ts';
import {scrubText} from '../../paths.ts';
import type {NativeReceiver} from '../types.ts';

export const roamReceiver:NativeReceiver={
  replay:null,
  desktop:{kind:'pi-roam'},
  newId:randomUUID,useId:id=>id,
  sessionPath:()=>join('state','pi-roam','history.jsonl'),
  project({messages,changes}){
    // Only authored words reach the plugin. In particular, never turn an
    // unavailable tool call or a result into a free-form assistant message.
    const rows:Line[]=[];
    let redactions=0;
    for(const row of messages){
      const role=row.role;
      if(role!=='user' && role!=='assistant')continue;
      const summary=role==='user' && row.capsuleCompactionContext===true;
      if(summary)rows.length=0;
      const parts=Array.isArray(row.content)?row.content:[{type:'text',text:row.content}];
      const body=parts.flatMap(part=>part && typeof part==='object' && !Array.isArray(part) &&
        part.type==='text' && typeof part.text==='string'?[part.text]:[]).join('\n');
      if(!body.trim())continue;
      const {text,count}=scrubText(body);
      redactions+=count;
      rows.push({role,text,...(summary?{summary:true as const}:{})});
    }
    changes.push('Pi Roam imports only visible conversation text and the active summary. No tools or model runs are restored.');
    if(redactions)changes.push('Redacted '+redactions+' sensitive values from Pi Roam history.');
    return history(rows);
  },
};
