import {codexSubmittedUser} from '../codex-rollout.ts';
import {desktopMessages,submittedText} from '../desktop-text.ts';
import {antigravityHumanBody} from '../harnesses/antigravity/steps.ts';
import {scrubText} from '../paths.ts';
import {createHash} from 'node:crypto';

export const digest=(...values:string[])=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
// Offline speaker selection cannot assert account ownership or a private audience.
type RoamLabels={speaker:'unknown';audience:'unknown';origin:'native';date:'message'|'unknown'};
export type Message={id:string;role:'user'|'assistant';time:string|number|null;text:string;sidechain?:true;timeBasis?:'activity';roam?:RoamLabels};
// Keep just the final directory component. A workspace is a search label,
// never an instruction to traverse another directory.
export function projectLabel(cwd:unknown){
  if(typeof cwd!=='string')return;
  const name=cwd.split(/[\\/]/).filter(Boolean).at(-1);
  if(!name || name==='.' || name==='..' || name.length>200 || /[\p{Cc}\p{Cf}]/u.test(name))return;
  try{return scrubText(name).text;}catch{return;}
}
// Titles are optional display metadata, never searchable turns or identifiers.
export function historyTitle(value:unknown){
  if(typeof value!=='string' || value.length>4096)return;
  try{
    const text=scrubText(value.replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu,' ').trim()).text;
    if(!text)return;
    const chars=Array.from(text);
    return chars.length>200?chars.slice(0,199).join('')+'…':text;
  }catch{return;}
}
export const gaps=['incomplete-log','missing-parent','missing-steps','unsupported','redaction','unreadable-index','linked-prefix','prompt-only','visible-only','single-turn','date-filtered'] as const;
export type Gap=typeof gaps[number];
export function timestamp(value:unknown){
  if(typeof value==='string' && value.length<=64 && Number.isFinite(Date.parse(value)))return value;
  return typeof value==='number' && Number.isFinite(value)?value:null;
}

// Accumulate only visible text for one session. Never spool native rows, tool
// arguments or thinking to disk, even temporarily on the SSH source.
export class Transcript {
  readonly gaps=new Set<Gap>();
  readonly messages=new Map<string,Message>();
  piBranches?:{leaf:string;messages:Message[]}[];
  id='';
  project?:string;
  title?:string;
  subagent=false;
  archived=false;
  continued=false;
  parents:string[]=[];
  linkedParent?:string;
  rows=0;
  add(key:string,role:Message['role'],content:unknown,time:unknown,sidechain=false){
    let text='';
    if(role==='user')text=submittedText(content);
    else {
      const body=typeof content==='string'?content:Array.isArray(content)?
        content.filter(block=>['text','output_text'].includes(block?.type)&&typeof block.text==='string').map(block=>block.text).join(''):'';
      const [visible]=desktopMessages([{role,content:body}]);
      if(typeof visible?.content==='string')text=visible.content;
    }
    this.addVisible(key,role,text,time,sidechain);
  }
  addVisible(key:string,role:Message['role'],text:string,time:unknown,sidechain=false){
    if(!text.trim())return;
    try{text=scrubText(text).text;}
    catch{this.gaps.add('redaction');return;}
    this.messages.set(key,{id:digest(key),role,text,time:timestamp(time),...(sidechain?{sidechain:true}:{})});
  }
}

type Row=Record<string,any>;
export function codexMessages(rows:Iterable<Row>,out:Transcript){
  const legacy=new Set<string>();
  let submitted=false,previous:{types:Set<string>;role:string;text:string}|undefined;
  function emit(key:string,role:Message['role'],content:unknown,time:unknown,type:string){
    out.add(key,role,content,time);
    const message=out.messages.get(key);
    if(!message)return;
    // One submission/reply can appear as both an event and a response.
    // Pair adjacent representations only, never deduplicate spoken text.
    if(previous && !previous.types.has(type) && previous.role===role && previous.text===message.text){
      out.messages.delete(key);previous.types.add(type);
    }else previous={types:new Set([type]),role,text:message.text};
  }
  for(const row of rows){
    const p=row.payload,key=String(++out.rows);
    if(row.type==='session_meta'){
      // A fork may embed the original session_meta after its own header.
      // Only the first envelope identifies this file and its author.
      if(out.rows===1){
        out.id=p?.id;
        out.project=projectLabel(p?.cwd);
        out.subagent=!!p?.source?.subagent || p?.source==='subagent';
        out.archived=!!p?.archived;
      }
      continue;
    }
    if(!p || p.capsuleCompactionContext || p.capsuleImportedContext)continue;
    if(row.type==='event_msg'){
      if(['task_started','turn_started','task_complete','turn_complete','turn_aborted'].includes(p.type))previous=undefined;
      const input=codexSubmittedUser(p);
      if(input){
        submitted=true;
        emit(key,'user',input.text,row.timestamp,p.type);
      }else if(p.type==='agent_message')emit(key,'assistant',p.message,row.timestamp,'event');
      else if(p.type==='item_completed' && p.item?.type==='AgentMessage')
        emit(key,'assistant',p.item.content??p.item.text,row.timestamp,'item');
    }else if(row.type==='response_item' && (p.type==='message'||p.type==='agent_message')){
      if(p.role==='assistant'||p.type==='agent_message')emit(key,'assistant',p.content,row.timestamp,'response');
      else if(!submitted && p.role==='user'){
        const text=submittedText(p.content);
        if(!text.startsWith('<turn_aborted>')){
          out.add(key,'user',text,row.timestamp);
          legacy.add(key);
        }
      }
    }
  }
  // Only old logs without submitted events need a response-item fallback.
  if(submitted)for(const key of legacy)out.messages.delete(key);
}

export function claudeMessages(rows:Iterable<Row>,out:Transcript){
  let customTitle:string|undefined,aiTitle:string|undefined;
  for(const row of rows){
    out.rows++;
    const role=row.type;
    if(!row.isSidechain && role==='custom-title')customTitle=historyTitle(row.customTitle);
    if(!row.isSidechain && role==='ai-title')aiTitle=historyTitle(row.aiTitle);
    if(role==='continued-in')out.continued=true;
    if(role!=='assistant' && role!=='user' || row.isMeta || row.isCompactSummary || row.isApiErrorMessage ||
       row.isVisibleInTranscriptOnly || row.capsuleCompactionContext || row.message?.role!==role)continue;
    if(!out.id && typeof row.sessionId==='string')out.id=row.sessionId;
    out.project??=projectLabel(row.cwd);
    const content=row.message.content;
    if(role==='user' && typeof content==='string' &&
       /^\s*<(?:local-command-(?:caveat|stdout|stderr)|command-(?:name|message)|bash-(?:input|stdout|stderr)|task-notification)>/.test(content))continue;
    const key=typeof row.uuid==='string'?row.uuid:String(out.rows);
    if(!out.messages.has(key))out.add(key,role,content,row.timestamp,!!row.isSidechain);
  }
  out.title=customTitle??aiTitle;
}

interface PiEntry {
  id:string;
  depth:number;
  parent?:PiEntry;
  message?:Message;
  edit?:{target:string;value?:Message};
}

// Only retain topology and sanitized text. A tool, label, compaction or
// selected-leaf marker can connect two messages without being one itself.
export function piMessages(rows:Iterable<Row>,out:Transcript){
  const nodes=new Map<string,PiEntry>(),leaves=new Set<PiEntry>();
  let tail:PiEntry|undefined;
  for(const row of rows){
    out.rows++;
    if(out.rows===1){
      if(row.type!=='session'||row.version>3)throw new Error('Unsupported Pi header');
      out.id=row.id;out.archived=!!row.archived;out.project=projectLabel(row.cwd);
      continue;
    }
    const id=String(row.id??out.rows);
    if(nodes.has(id))throw new Error('Duplicate Pi entry ID');
    // Older flat logs have no parent field. An explicit null starts a new
    // root, and a missing named parent must never join a neighboring branch.
    const parent=row.parentId===undefined?tail:row.parentId===null?undefined:nodes.get(row.parentId);
    if(row.parentId!=null && !parent)out.gaps.add('missing-parent');
    const node:PiEntry={id,parent,depth:(parent?.depth??0)+1};
    if(parent)leaves.delete(parent);
    nodes.set(id,node);
    leaves.add(node);
    tail=node;
    if(row.type==='session_info')out.title=historyTitle(row.name);
    if(row.type==='message'){
      const m=row.message;
      if((m?.role==='user'||m?.role==='assistant') && !m.isMeta){
        out.add(id,m.role,m.content,m.timestamp??row.timestamp);
        node.message=out.messages.get(id);
      }
    }else if(row.type==='context_edit'){
      const prior=nodes.get(row.targetId)?.message;
      if(!prior)continue;
      if(row.replacement!==null)out.add(id,prior.role,row.replacement?.content,prior.time);
      const replacement=out.messages.get(id);
      node.edit={target:row.targetId,value:replacement && {...replacement,id:prior.id}};
    }
  }
  if(!tail)return;
  out.messages.clear();
  // Pi reopens the last persisted entry. Walk backwards so the final edit
  // on this path wins, including a later replacement after an omission.
  function branch(leaf:PiEntry){
    const edits=new Map<string,Message|undefined>(),visible:[string,Message][]=[];
    for(let entry:PiEntry|undefined=leaf;entry;entry=entry.parent){
      if(entry.edit && !edits.has(entry.edit.target))edits.set(entry.edit.target,entry.edit.value);
      if(!entry.message)continue;
      const message=edits.has(entry.id)?edits.get(entry.id):entry.message;
      if(message)visible.push([entry.id,message]);
    }
    return visible.reverse();
  }
  for(const [id,message] of branch(tail))out.messages.set(id,message);
  leaves.delete(tail);
  // Bound expansion of shared prefixes in unusually wide trees. Never
  // truncate a branch into a plausible but incomplete conversation.
  let visits=0,bytes=0;
  for(const leaf of leaves){
    const messages:Message[]=[];
    visits+=leaf.depth;
    if(visits>500000){out.gaps.add('unsupported');return;}
    for(const [,message] of branch(leaf)){
      bytes+=Buffer.byteLength(message.text);
      if(bytes>512*1024*1024){out.gaps.add('unsupported');return;}
      messages.push({...message,sidechain:true});
    }
    if(messages.length)(out.piBranches??=[]).push({leaf:leaf.id,messages});
  }
}

export function dshMessages(rows:Iterable<Row>,out:Transcript){
  // Resolve native surface replacements before publishing. Non-message
  // entries may also delimit a replaced range.
  const surface:number[]=[];
  for(const row of rows){
    out.rows++;
    if(out.rows===1){
      if(row.type!=='session'||row.version!==4)throw new Error('Unsupported DSH header');
      out.id=row.id;out.archived=!!row.archived;out.project=projectLabel(row.cwd);continue;
    }
    if(row.type==='session/title')out.title=historyTitle(row.data?.title);
    let position=surface.length;
    if(row.surfaceOp && row.surfaceOp!=='append'){
      const first=surface.indexOf(row.surfaceOp.startSeq),last=surface.indexOf(row.surfaceOp.endSeq);
      if(first<0 || last<first){out.gaps.add('unsupported');continue;}
      position=first;
      for(const removed of surface.splice(first,last-first+1))out.messages.delete(String(removed));
    }
    if(row.surfaceOp || row.type==='user/message' || row.type==='assistant/message')surface.splice(position,0,row.seq);
    const m=row.data?.message??row.data;
    if(!m)continue;
    if(row.type==='user/message' && m.role==='user' && m.source?.kind==='user')
      out.add(String(row.seq),'user',m.content,row.time);
    if(row.type==='assistant/message' && m.role==='assistant' && m.source?.kind==='model')
      out.add(String(row.seq),'assistant',m.content,row.time);
  }
  if(surface.length){
    const order=new Map(surface.map((seq,i)=>[seq,i]));
    const sorted=[...out.messages].sort(([a],[b])=>(order.get(+a)??+a)-(order.get(+b)??+b));
    out.messages.clear();
    for(const [key,message] of sorted)out.messages.set(key,message);
  }
}

export function antigravityMessages(rows:Iterable<Row>,out:Transcript){
  const seen=new Set<number>();
  let first=Infinity;
  for(const row of rows){
    const n=row.step_index;
    if(!Number.isSafeInteger(n)||n<0||seen.has(n)){out.gaps.add('missing-steps');continue;}
    seen.add(n);
    first=Math.min(first,n);
    if(row.source==='USER_EXPLICIT' && row.type==='USER_INPUT' && typeof row.content==='string')
      out.add(String(n),'user',antigravityHumanBody(row.content),row.created_at);
    if(row.source==='MODEL' && row.type==='PLANNER_RESPONSE' && typeof row.content==='string')
      out.add(String(n),'assistant',row.content,row.created_at);
  }
  out.rows=seen.size;
  // Linked logs use the parent's step numbering. Keep their local turns
  // separate, point readers at the parent, and still flag interior holes.
  if(out.linkedParent && first>0)out.gaps.add('linked-prefix');
  for(const n of seen)if(n-(out.linkedParent?first:0)>=seen.size)out.gaps.add('missing-steps');
  const sorted=[...out.messages].sort(([a],[b])=>+a-+b);
  out.messages.clear();
  for(const [key,message] of sorted)out.messages.set(key,message);
}
