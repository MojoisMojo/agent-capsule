import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {submittedText} from '../../../desktop-text.ts';
import {digest,projectLabel,timestamp,Transcript} from '../../../history/messages.ts';
import type {SourceResult} from '../../../history/read.ts';
import {invalid,officeTime,readText,result} from '../../../history/office/common.ts';

const layouts={
  'qoder-cli':{variable:'QODER_CONFIG_DIR',directory:'.qoder'},
  'qoder-cn-cli':{variable:'QODERCN_CONFIG_DIR',directory:'.qoder-cn'},
} as const;
type CliClient=keyof typeof layouts;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const replyId=/^[A-Za-z0-9_.:-]{1,128}$/;
const metadata=new Set(['workspace-directories','runtime-config','worktree-state','custom-title','ai-title','last-prompt','token-stats','file-history-snapshot']);
const object=(value:unknown):value is Record<string,unknown>=>!!value && typeof value==='object' && !Array.isArray(value);
const commands=new Set(['command-message','command-name','command-args','local-command-caveat','local-command-stdout',
  'local-command-stderr','bash-input','bash-stdout','bash-stderr','task-notification']);
const command=(text:string)=>commands.has(/^\s*<([a-z-]+)>/.exec(text)?.[1]??'');

function internalInput(content:unknown){
  if(Array.isArray(content) && content.length>0 && content.every(block=>object(block) && block.type==='tool_result'))return 'tool-result';
  const first=Array.isArray(content) && object(content[0]) && content[0].type==='text'?content[0].text:content;
  if(typeof first==='string' && command(first))return 'command';
}

function legacyText(row:CliMessage){
  if(row.humanInput!==undefined || row.origin!==undefined || row.userType!=='external' || row.sourceToolAssistantUUID!==undefined)return;
  const content=row.message.content;
  if(typeof content!=='string' && !(Array.isArray(content) && content.length &&
      content.every(block=>object(block) && block.type==='text' && typeof block.text==='string')))return;
  return submittedText(typeof content==='string'?content:content.map(block=>block.text).join('\n'),commands);
}

type CliMessage=Record<string,unknown>&{type:'user'|'assistant';message:Record<string,unknown>};
type CliNode={id:string;key:string;depth:number;parent?:CliNode;row?:CliMessage;interrupted?:boolean};
type Reply={id:string;group:string|undefined;parts:string[];rows:number};

function cliHistory(path:string,id:string){
  const out=new Transcript(),nodes=new Map<string,CliNode>(),keys=new Set<string>();
  out.id=id;
  let tail:CliNode|undefined,checkpoint:CliNode|undefined,unconfirmed:CliNode|undefined,frozen=false;
  for(const [line] of readText(path).matchAll(/[^\n]+/g)){
    if(!line.trim())continue;
    if(++out.rows>32_768)invalid();
    let row:unknown;
    try{row=JSON.parse(line);}catch{out.gaps.add('incomplete-log');break;}
    if(!object(row) || typeof row.type!=='string' || row.sessionId!==undefined && row.sessionId!==id)invalid();
    if(metadata.has(row.type))continue;
    if(row.type==='active-leaf'){
      if(row.sessionId!==id)invalid();
      if(!frozen && row.explicit===true && row.rewound===true && row.compactBoundaryUuid===undefined && typeof row.leafUuid==='string'){
        const selected=nodes.get(row.leafUuid);
        if(!selected)invalid();
        tail=checkpoint=selected;unconfirmed=undefined;continue;
      }
      if(row.explicit!==false || row.rewound ||
         !frozen && (row.leafUuid!==(tail?.id??null) || row.compactBoundaryUuid!==undefined))invalid();
      if(!frozen){checkpoint=tail;unconfirmed=undefined;}
      continue;
    }
    if(frozen)continue;
    if(row.sessionId!==id || row.entrypoint!=='cli')invalid();
    if(row.isSidechain===true)continue;
    const node=row.uuid;
    const key=typeof node==='string' && row.type==='user' && node.startsWith('user:')?node.slice(5):node;
    if(row.isSidechain!==false || typeof node!=='string' || typeof key!=='string' || !uuid.test(key) || keys.has(key))invalid();
    if(row.type==='system' && row.subtype==='compact_boundary'){
      if(row.logicalParentUuid!==(tail?.id??null) || row.parentUuid!==null)invalid();
      out.gaps.add('unsupported');frozen=true;continue;
    }
    // Copied compaction context is not additional user activity.
    if(row.isCompactSummary || row.isCompactionPrefix){out.gaps.add('unsupported');frozen=true;continue;}
    const parent=typeof row.parentUuid==='string'?nodes.get(row.parentUuid):undefined;
    if(row.parentUuid===null?!!tail:!parent){out.gaps.add('missing-parent');frozen=true;continue;}
    const internal=row.type==='attachment' || row.type==='system' &&
      (row.subtype==='informational' || row.subtype==='error' || row.subtype==='api_retry');
    let dialog:CliMessage|undefined;
    if(!internal){
      if(row.type!=='user' && row.type!=='assistant' || !object(row.message) || row.message.role!==row.type)invalid();
      dialog=row as CliMessage;
    }
    if(tail && parent && parent!==tail){
      // Without a checkpoint, the shallowest fork bounds the common prefix.
      if(checkpoint || !unconfirmed || parent.depth<unconfirmed.depth)unconfirmed=checkpoint??parent;
    }
    const interrupted=row.type==='system' && (row.subtype==='error' || row.subtype==='api_retry');
    tail={id:node,key,parent,depth:(parent?.depth??0)+1,row:dialog,interrupted};
    nodes.set(node,tail);keys.add(key);
  }
  if(unconfirmed){tail=unconfirmed;out.gaps.add('unsupported');}
  const chain:CliNode[]=[],occurrences=new Map<string,number>();
  for(let node=tail;node;node=node.parent){
    chain.push(node);
    const id=node.row?.type==='assistant'?node.row.message.id:undefined;
    if(typeof id==='string')occurrences.set(id,(occurrences.get(id)??0)+1);
  }
  let pending=false;
  let reply:Reply|undefined;
  function discardReply(){
    if(reply?.parts.some(text=>text.trim()))out.gaps.add('incomplete-log');
    reply=undefined;
  }
  function add(key:string,role:'user'|'assistant',text:string,value:unknown){
    const raw=typeof value==='string'?value:'';
    const ms=officeTime(raw);
    const time=ms!==null && !/^\d+$/.test(raw)?timestamp(raw)??ms:ms;
    if(time===null)out.gaps.add('incomplete-log');
    out.addVisible(key,role,text,time);
  }
  for(const {key,row,interrupted} of chain.reverse()){
    if(interrupted || row?.isApiErrorMessage){discardReply();continue;}
    if(!row)continue;
    if(row.type==='user')discardReply();
    if(row.isMeta)continue;
    const message=row.message;
    if(row.type==='user'){
      const input=row.humanInput,internal=input===undefined?internalInput(message.content):undefined;
      if(internal==='tool-result')continue;
      if(pending)out.gaps.add('incomplete-log');
      pending=false;
      if(internal==='command')continue;
      const authored=object(input) && input.mode==='prompt' && typeof input.text==='string' && input.text.trim() &&
        object(row.origin) && row.origin.kind==='human'?input.text:undefined;
      const text=authored??legacyText(row);
      if(text===undefined){out.gaps.add('unsupported');continue;}
      if(!text.trim() || authored===undefined && command(text))continue;
      if(authored===undefined)out.gaps.add('visible-only');
      out.project??=projectLabel(row.cwd);
      add(key,'user',text,row.timestamp);
      pending=out.messages.has(key);
    }else if(pending){
      const parts=Array.isArray(message.content)?message.content:[];
      let text=parts.flatMap(block=>object(block) && block.type==='text' && typeof block.text==='string'?[block.text]:[]).join('');
      const narration=parts.length>0 && parts.every(block=>object(block) &&
        (block.type==='thinking' || block.type==='redacted_thinking' || block.type==='text' && typeof block.text==='string'));
      const id=message.id,group=row.responseGroupId,stop=message.stop_reason;
      const same=reply && reply.id===id && reply.group===group;
      if(stop===null || stop===undefined){
        if(!narration || typeof id!=='string' || !replyId.test(id) || group!==undefined && (typeof group!=='string' || !group)){
          discardReply();
          if(text.trim())out.gaps.add('incomplete-log');
          continue;
        }
        if(!same || !reply){discardReply();reply={id,group,parts:[],rows:0};}
        reply.parts.push(text);reply.rows++;
        continue;
      }
      if(stop!=='end_turn'){
        if(stop==='tool_use' && same && parts.some(block=>object(block) && block.type==='tool_use'))reply=undefined;
        else discardReply();
        continue;
      }
      // Without a response group, the message ID must identify this run alone.
      if(reply && same && narration && (reply.group!==undefined || occurrences.get(reply.id)===reply.rows+1)){
        text=reply.parts.join('')+text;reply=undefined;
      }else discardReply();
      if(text.trim())add(key,'assistant',text,row.timestamp);
      else out.gaps.add('incomplete-log');
      pending=false;
    }
  }
  if(pending)out.gaps.add('incomplete-log');
  if(!out.messages.size && out.gaps.size)invalid();
  return out;
}

export function qoderCliProfiles(home:string,harness:CliClient,ifInstalled=false){
  const {variable,directory}=layouts[harness];
  const root=resolve(process.env[variable] || join(home,directory));
  const projects=join(root,'projects');
  const profile=digest(harness,root);
  // Report the checked root even when it is absent, so a refresh prunes only that profile.
  if(ifInstalled && !lstatSync(projects,{throwIfNoEntry:false}))return [{profile,absent:true as const,read:()=>[]}];
  return [{profile,*read():Generator<SourceResult>{
    if(!lstatSync(projects).isDirectory() || realpathSync(projects)!==projects)invalid();
    const paths=new Map<string,string|null>();
    for(const bucket of readdirSync(projects,{withFileTypes:true})){
      if(!bucket.isDirectory())continue;
      const folder=join(projects,bucket.name);
      if(realpathSync(folder)!==folder)invalid();
      for(const entry of readdirSync(folder,{withFileTypes:true})){
        if(!entry.isFile() || !entry.name.endsWith('.jsonl'))continue;
        const id=entry.name.slice(0,-6);
        if(uuid.test(id))paths.set(id,paths.has(id)?null:join(folder,entry.name));
      }
    }
    for(const [id,path] of paths){
      try{
        if(!path)invalid();
        const out=cliHistory(path,id);
        if(out.messages.size)yield result(harness,profile,out);
      }catch{yield {harness,reason:'unreadable-session',id:digest(profile,id)};}
    }
  }}];
}
