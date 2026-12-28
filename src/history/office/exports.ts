import {digest,Transcript} from '../messages.ts';
import {addText,hidden,invalid,nativeId,officeTime} from './common.ts';

type Row=Record<string,any>;

function pages(input:Row):Row[]{
  const rows=Array.isArray(input)?input:input?.pages??[input];
  if(!Array.isArray(rows) || !rows.length || rows.some(r=>!r || typeof r!=='object'))invalid();
  return rows;
}

function sequence(row:Row){
  if(row.sequence==null)return;
  if(!Number.isSafeInteger(row.sequence) || row.sequence<0)invalid();
  return row.sequence as number;
}

type Item={turn:string;order?:number;position?:number;row:Row};
type Chat={items:Map<string,Item>;turns:Map<string,number|undefined>;partial:boolean;truncated:boolean};

// A repeated page can complete a truncated item. Conflicting full versions
// are ambiguous, so never silently replace one person's words with another.
function merge(items:Map<string,Item>,key:string,item:Item){
  const previous=items.get(key);
  if(previous){
    const a=previous.row,b=item.row;
    if(previous.turn!==item.turn || a.role!==b.role || previous.order!==item.order)invalid();
    if(!!a.truncated===!!b.truncated && JSON.stringify(a.content)!==JSON.stringify(b.content))invalid();
    if(!a.truncated && b.truncated)return;
    const before=officeTime(a.created_at),after=officeTime(b.created_at);
    if(before && after && before!==after)invalid();
    if(!after)item.row.created_at=a.created_at;
    item.position??=previous.position;
  }
  items.set(key,item);
}

export function* doubaoPages(input:Row){
  const groups=new Map<string,Chat>();
  for(const page of pages(input)){
    if(!Array.isArray(page.turns) || hidden(page) || page.conversation && hidden(page.conversation))invalid();
    const id=nativeId(page.conversation?.id??page.conversation?.conversation_id??page.conversation_id);
    if(page.conversation_id!=null && nativeId(page.conversation_id)!==id)invalid();
    const chat=groups.get(id)??{items:new Map(),turns:new Map(),partial:false,truncated:false};
    groups.set(id,chat);
    chat.partial=!!(page.has_more || page.next_page);
    chat.truncated ||= !!page.truncated;
    for(const turn of page.turns){
      if(!Array.isArray(turn?.items))invalid();
      if(hidden(turn))continue;
      chat.truncated ||= !!turn.truncated;
      const order=sequence(turn),key=nativeId(turn.turn_id??order);
      if(chat.turns.has(key) && chat.turns.get(key)!==order)invalid();
      chat.turns.set(key,order);
      for(const row of turn.items){
        if(row?.type!=='message' || hidden(row) || !['user','assistant'].includes(row.role))continue;
        const position=sequence(row);
        const item=nativeId(row.item_id??(position===undefined?undefined:digest(key,String(position))));
        merge(chat.items,item,{turn:key,order,position,row});
      }
    }
  }
  for(const [id,chat] of groups){
    const out=new Transcript();
    out.id=id;
    out.gaps.add('visible-only');
    const orders=[...chat.turns.values()].filter((n):n is number=>n!==undefined).sort((a,b)=>a-b);
    if(chat.partial || chat.truncated || orders[0]>1 || orders.some((n,i)=>i>0 && n-orders[i-1]>1))out.gaps.add('incomplete-log');
    // Keep encounter order when the producer omitted some positions.
    const ids=[...chat.turns.keys()];
    if(orders.length===ids.length)ids.sort((a,b)=>chat.turns.get(a)!-chat.turns.get(b)!);
    const turns=new Map(ids.map((key,i)=>[key,i]));
    const unordered=new Set([...chat.items.values()].filter(i=>i.position===undefined).map(i=>i.turn));
    const rows=[...chat.items].sort(([,a],[,b])=>{
      if(a.turn===b.turn)return unordered.has(a.turn)?0:a.position!-b.position!;
      return turns.get(a.turn)!-turns.get(b.turn)!;
    });
    for(const [key,{row}] of rows){
      if(row.truncated)out.gaps.add('incomplete-log');
      addText(out,key,row.role,row.content,row.created_at);
    }
    yield out;
  }
}

function snapshot(out:Transcript,id?:unknown){
  out.gaps.add('visible-only');
  out.id=id==null?digest(JSON.stringify([...out.messages.values()])):nativeId(id);
  return out;
}

// Explicitly selected trajectory files describe one agent. Never traverse
// adjacent workspace files or use the file modification time as a chat date.
export function trajectory(text:string){
  const out=new Transcript();
  for(const line of text.split('\n')){
    if(!line.trim())continue;
    const row=JSON.parse(line);
    if(!row || !['user','assistant','tool','system'].includes(row.role))invalid();
    if(!hidden(row))addText(out,String(out.rows++),row.role,row.content,null);
  }
  return snapshot(out);
}

function pairsOf(input:Row){
  return Array.isArray(input)?input:input?.turns??input?.messages??input?.qa_pairs;
}

// Only dispatch known structures. Each reader validates every page or pair
// before the enclosing import can publish its index.
export function doubaoFormat(input:Row){
  const first=Array.isArray(input)?input[0]:input;
  const pair=pairsOf(input)?.[0];
  const work=Array.isArray(first?.pages) || Array.isArray(first?.turns?.[0]?.items);
  const cli=pair?.query!=null || pair?.question!=null;
  if(work===cli)invalid();
  return work?'doubao-work':'doubao-cli';
}

export function doubaoPairs(input:Row){
  const out=new Transcript();
  const pairs=pairsOf(input);
  if(!Array.isArray(input) && input && hidden(input))invalid();
  if(!Array.isArray(pairs)||!pairs.length)invalid();
  // CLI 2.42.1 documents [{query,response}] for doubao --export.
  const query=pairs[0]?.query!=null;
  const fields=query?['query','response']:['question','answer'];
  const seen=new Set<string>();
  for(const pair of pairs){
    if(pair?.[fields[0]]==null || pair[fields[1]]==null || pair[query?'question':'query']!=null ||
       pair.items!=null || pair.turns!=null)invalid();
    if(hidden(pair))continue;
    const key=nativeId(pair.turn_id??out.rows++);
    if(seen.has(key))invalid();
    seen.add(key);
    for(const field of fields){
      const part=pair[field];
      if(typeof part==='object' && hidden(part))continue;
      if(typeof part!=='object' && typeof part!=='string')invalid();
      const role=field===fields[0]?'user':'assistant';
      if(part.role && part.role!==role)invalid();
      if(role==='user' && part.is_from_me===false)continue;
      const content=part.type && part.type!=='message'?part:part.content??part.text??part;
      addText(out,key+':'+role,role,content,
        part.created_at??part.timestamp??pair[field+'_time']??pair[field+'_created_at']);
    }
  }
  return snapshot(out,input.session_id??input.conversation_id);
}

// DuMate enterprise session events are supplied in ascending page order.
// processed_at is a server processing clock, not the submission timestamp.
export function dumate(input:Row){
  const out=new Transcript();
  let more=false;
  for(const page of pages(input)){
    if(!Array.isArray(page.data))invalid();
    more=!!page.next_page;
    for(const row of page.data){
      if(typeof row?.id!=='string'||!row.id.startsWith('sevt_')||row.type==='session.deleted')invalid();
      if(row.session_thread_id || hidden(row))continue;
      const role=row.type==='user.message'?'user':row.type==='agent.message'?'assistant':null;
      if(role)addText(out,row.id,role,row.content,row.created_at);
    }
  }
  if(more)out.gaps.add('incomplete-log');
  return snapshot(out,input.session_id);
}
