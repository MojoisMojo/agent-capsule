// The worker accepts text only. A receipt marker and all new entries share one
// Durable transaction. A lost reply can therefore be retried without replay.
export type Line={role:'user'|'assistant';text:string;summary?:true};
export const keyPattern=/^[a-f0-9]{64}$/;
export const marker='agentcapsule.capsule.import';

export function history(value:unknown):Line[]{
  if(!Array.isArray(value)||!value.length||value.length>10000)throw new Error('Invalid Capsule history size');
  const lines:Line[]=[];
  let bytes=0;
  for(const row of value){
    if(!row || (row.role!=='user' && row.role!=='assistant') || typeof row.text!=='string' || !row.text.trim() ||
      !lines.length && row.role!=='user' || row.summary!==undefined && (lines.length || row.summary!==true) ||
      Object.keys(row).some(k=>!['role','text','summary'].includes(k)))
      throw new Error('Invalid Capsule text entry');
    bytes+=Buffer.byteLength(row.text);
    if(bytes>8*1024*1024)throw new Error('Capsule text exceeds 8 MiB');
    lines.push({role:row.role,text:row.text,...(row.summary?{summary:true as const}:{})});
  }
  if(lines.at(-1)?.role!=='assistant')throw new Error('Capsule history must end in an answer');
  return lines;
}

export function drafts(key:string,rows:unknown,now:number){
  if(!keyPattern.test(key))throw new Error('Invalid Capsule import ID');
  return [{kind:marker,data:{key}},...history(rows).map(({role,text,summary})=>{
    const content=[{type:'text' as const,text}];
    if(role==='user')return {kind:summary?'pi.reset':'pi.user',...(summary?{head:'self' as const}:{}),
      model:[{role,content,timestamp:now}]};
    // No identity, cache, credentials, thought signatures or tool state from
    // the sending provider. Roam chooses a model for the user's next turn.
    return {kind:'pi.assistant',model:[{role,content,timestamp:now,stopReason:'stop' as const,
      api:'capsule',provider:'capsule',model:'imported-text',
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}]};
  })];
}

export type Draft=ReturnType<typeof drafts>[number];
export interface HistoryTransaction {
  first():Promise<{kind:string;data?:unknown}|undefined>;
  idle():Promise<boolean>;
  append(entry:Draft):Promise<void>;
}

export async function appendHistory(tx:HistoryTransaction,key:string,rows:unknown){
  const entries=drafts(key,rows,Date.now());
  const first=await tx.first();
  if(first){
    if(first.kind===marker && (first.data as {key?:string})?.key===key)return;
    throw new Error('Capsule import requires an empty session');
  }
  if(!await tx.idle())throw new Error('Capsule import requires an idle session');
  for(const entry of entries)await tx.append(entry);
}
