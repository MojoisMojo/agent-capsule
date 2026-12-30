import type {Json,RecordValue} from './types.ts';

// Only outer host envelopes are reserved. Nested values and arbitrary project
// XML (for example <API_TOKEN>) are ordinary conversation outside an envelope.
const ambient = new Set([
  'environment_context','external_browser_tabs','in-app-browser-context','permissions instructions',
  'INSTRUCTIONS','collaboration_mode','codex_apps_client_time_context','app-context',
  'codex_internal_context','codex_apps_open_page_instructions','model_instructions','multi_agent_mode',
  'multi_agent_role','skills_instructions','recommended_plugins','task-notification',
  'system-reminder','ide_opened_file','ide_selection','image_resize_notice',
  'lifeos-ascent-delta','lifeos-memory-delta','lifeos-memory-health','lifeos-system-delta',
]);

// Recognize whole, line-delimited packets, including a reminder appended to
// genuine input. Preserve quoted examples, fenced code and unclosed packets.
function* segments(text:string,role:'input'|'assistant'='input',additionalAmbient?:ReadonlySet<string>):Generator<{kind:'ui'|'text';text:string}> {
  if(role==='input' && /^# AGENTS\.md instructions for [^\r\n]+$/u.test(text.trim())){
    yield {kind:'ui',text};
    return;
  }
  // A Desktop packet may immediately follow the closing tag of another one.
  const starts=/(?:^|(?<=>)) {0,3}(?:(`{3,}|~{3,})|(# AGENTS\.md instructions for [^\n]*\r?\n\s*)?<(permissions instructions|[\w.-]+)(?=[\s>])[^>\n]*>)/gm;
  const lineEnd=/[ \t]*(?:\r?\n|$)/y;
  const nextPacket=/ {0,3}<(permissions instructions|[\w.-]+)(?=[\s>])/y;
  const reserved=(name:string)=>name.startsWith('external_codex_apps_') || (role==='assistant'
    ? name==='oai-mem-citation' : ambient.has(name)||additionalAmbient?.has(name)||name==='send_user_message_question_reply');
  let at=0,fence='';
  for(let match; (match=starts.exec(text));){
    if(match.index!==at && match.index>0 && text[match.index-1]==='>')continue;
    if(match[1]){
      lineEnd.lastIndex=starts.lastIndex;
      if(!fence)fence=match[1];
      else if(match[1].startsWith(fence) && lineEnd.test(text))fence='';
      continue;
    }
    const name=match[3];
    if(fence || !reserved(name))continue;
    if(match[2] && name!=='INSTRUCTIONS')continue;
    const close='</'+name+'>',end=text.indexOf(close,starts.lastIndex);
    if(end<0)continue;
    const after=end+close.length;
    lineEnd.lastIndex=nextPacket.lastIndex=after;
    if(!lineEnd.test(text) && !reserved(nextPacket.exec(text)?.[1]??''))continue;
    let replacement='';
    if(name==='send_user_message_question_reply'){
      try{
        const replies:unknown=JSON.parse(text.slice(starts.lastIndex,end));
        if(!Array.isArray(replies)||!replies.every(reply=>typeof reply?.answer==='string'))continue;
        replacement=replies.map(reply=>reply.answer).join('\n');
      }catch{continue;}
    }
    if(match.index>at)yield {kind:'text',text:text.slice(at,match.index)};
    yield {kind:'ui',text:text.slice(match.index,after)};
    if(replacement)yield {kind:'text',text:replacement};
    starts.lastIndex=at=after;
  }
  if(at<text.length)yield {kind:'text',text:text.slice(at)};
}
function* humanTextParts(value:unknown,preserveSpacing=false,additionalAmbient?:ReadonlySet<string>):Generator<string> {
  for(const part of Array.isArray(value)?value:[value]){
    const text=typeof part==='string'?part:
      part && ['text','input_text'].includes(part.type)?part.text:undefined;
    if(typeof text==='string'){
      const spoken=[...segments(text,'input',additionalAmbient)].filter(piece=>piece.kind==='text').map(piece=>piece.text).join('');
      if(spoken.trim())yield preserveSpacing && spoken===text?text:spoken.trim();
    }
  }
}

// The display projection uses a file label. Native records keep the paths.
function mentionPreview(text:string):{body:string;file?:string} {
  const header=/^\s*# Files mentioned by the user:[ \t]*/i.exec(text);
  if(!header)return {body:text};
  let rest=text.slice(header[0].length).trimStart();
  let file:string|undefined;
  while(rest.startsWith('## ')){
    const entry=/^##[ \t]+([^\r\n]+?)[ \t]+\(/.exec(rest);
    if(!entry){
      // Some Desktop versions separate the display name and path with a colon.
      const line=/^##[ \t]+([^\r\n]+?):[ \t]+(?:\/|~\/|[A-Za-z]:[\\/])[^\r\n]*(?:\r?\n|$)/.exec(rest);
      if(!line)break;
      file??=line[1].trim().split(/[\\/]/).pop();
      rest=rest.slice(line[0].length).trimStart();
      continue;
    }
    let end=entry[0].length,depth=1;
    while(end<rest.length && depth){
      const c=rest[end++];
      if(c==='\n'||c==='\r')return {body:text};
      if(c==='(')depth++;
      if(c===')')depth--;
    }
    if(depth)return {body:text};
    file??=entry[1].trim().split(/[\\/]/).pop();
    rest=rest.slice(end).trimStart();
  }
  if(!file)return {body:text};
  return {body:rest.replace(/^#{1,2} My request for Codex:[ \t]*/i,'').trimStart(),file};
}

export function humanPreview(value:unknown):string {
  let attachment:string|undefined;
  for(const text of humanTextParts(value)){
    const {body,file}=mentionPreview(text);
    if(body.trim())return body;
    attachment??=file;
  }
  return attachment?'@'+attachment:'';
}

// Save all submitted text blocks without turning tool payloads or host context
// into a prompt. Display previews can be truncated and are never a save source.
export function submittedText(value:unknown,additionalAmbient?:ReadonlySet<string>):string {
  return [...humanTextParts(value,true,additionalAmbient)].join('\n');
}

// Use original human input when writing native transcript events.
export function humanInput(value:unknown):string {
  for(const text of humanTextParts(value))return text;
  return '';
}

export function sessionTitle(value:unknown):string {
  return Array.from(humanPreview(value).trim().slice(0,400).replace(/\s+/gu,' ')).slice(0,80).join('');
}

// Apply only to the projected conversation. Native archives and tool output
// retain the source records. Keep media and tool calls if their text is empty.
export function* desktopMessages(rows:Iterable<RecordValue>):Generator<RecordValue>{
  for(const row of rows){
    if(!['user','assistant','system'].includes(String(row.role))){yield row;continue;}
    const stringContent=typeof row.content==='string';
    const parts=stringContent?[{type:'text',text:row.content}]:row.content;
    if(!Array.isArray(parts)){yield row;continue;}
    if(!parts.length && row.role!=='system')continue;
    const content:Json[]=[];
    let changed=false;
    for(const part of parts){
      if(!part || typeof part!=='object' || Array.isArray(part) || part.type!=='text' || typeof part.text!=='string'){
        content.push(part);continue;
      }
      let text=part.text;
      if(row.role==='assistant'){
        // Capsules created before the UI separation appended a dedicated
        // assistant notice. Match its generated signature, not discussions of it.
        if(/^(?:\[Capsule environment handoff\]\nSession|\[Agent Go environment handoff generated by the local restore engine\]\nThe conversation) moved from (?:pi|dsh|codex|claude) to (?:pi|dsh|codex|claude)\.\n/.test(text)){
          changed=true;continue;
        }
        if(!text.includes('<external_codex_apps_') && !text.includes('<oai-mem-citation>')){content.push(part);continue;}
      }
      const pieces=[...segments(text,row.role==='assistant'?'assistant':'input')];
      if(pieces.some(piece=>piece.kind==='ui'))text=pieces.filter(piece=>piece.kind==='text').map(piece=>piece.text).join('').trim();
      if(row.role==='user'){
        const {body,file}=mentionPreview(text);
        text=body.trim()?body:file?'@'+file:body;
      }
      if(text!==part.text || !text.trim())changed=true;
      if(text.trim())content.push(text===part.text?part:{...part,text});
    }
    if(!changed)yield row;
    else if(content.length)yield {...row,content:stringContent?(content[0] as RecordValue).text:content};
  }
}
