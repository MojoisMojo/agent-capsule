// Desktop emits these as whole content blocks. A quotation, code example or
// user sentence containing a tag is still ordinary conversation.
import type {Json,RecordValue} from './types.ts';

// Only consume complete, line-delimited envelopes at the start. Inline
// quotations and ordinary prose mentioning these tags are user content.
function* segments(text:string):Generator<{kind:'ui'|'instruction'|'text';text:string}> {
  let rest=text;
  while(rest){
    const start=rest.trimStart();
    const heading=/^# AGENTS\.md instructions for [^\n]+(?:\r?\n|$)/.exec(start);
    const body=heading?start.slice(heading[0].length).trimStart():start;
    const open=/^<(external_codex_apps_[\w.-]+|environment_context|permissions instructions|INSTRUCTIONS)>/.exec(body);
    if(!open || (heading && open[1]!=='INSTRUCTIONS')){
      yield {kind:heading?'instruction':'text',text:rest};return;
    }
    const close='</'+open[1]+'>',end=body.indexOf(close,open[0].length);
    if(end===-1){yield {kind:heading?'instruction':'text',text:rest};return;}
    const tail=body.slice(end+close.length);
    if(tail.trim() && !/^\s*\n|^\s*</.test(tail)){yield {kind:'text',text:rest};return;}
    yield {kind:open[1].startsWith('external_codex_apps_')?'ui':'instruction',text:rest.slice(0,rest.length-tail.length)};
    rest=tail.trimStart();
  }
}
export function hostEnvelopeOnly(value:Json):boolean {
  const parts=Array.isArray(value)?value:[value];
  return parts.length>0 && parts.every(part=>{
    const text=typeof part==='string'?part:part && typeof part==='object' && !Array.isArray(part) &&
      part.type==='text'?part.text:undefined;
    return typeof text==='string' && !!text.trim() && Array.from(segments(text)).every(piece=>piece.kind!=='text');
  });
}
function* humanTextParts(value:unknown):Generator<string> {
  for(const part of Array.isArray(value)?value:[value]){
    const text=typeof part==='string'?part:
      part && ['text','input_text'].includes(part.type)?part.text:undefined;
    if(typeof text==='string')for(const segment of segments(text)){
      if(segment.kind==='text' && segment.text.trim())yield segment.text;
    }
  }
}

// A Codex Desktop file mention is a Markdown heading followed by one or more
// file entries. Only the display title changes; the transcript keeps the paths.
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

// Use original human input when writing native transcript events.
export function humanInput(value:unknown):string {
  for(const text of humanTextParts(value))return text;
  return '';
}

export function sessionTitle(value:unknown):string {
  return Array.from(humanPreview(value).trim().slice(0,400).replace(/\s+/gu,' ')).slice(0,80).join('');
}

// Remove desktop UI blocks only from the derived message. Instruction text
// keeps its original role and tool results keep their original bytes.
export function* desktopMessages(rows:Iterable<RecordValue>):Generator<RecordValue>{
  for(const row of rows){
    if(!['user','assistant','system'].includes(String(row.role))){yield row;continue;}
    const parts:Json[]=typeof row.content==='string'?[{type:'text',text:row.content}]:
      Array.isArray(row.content)?row.content:[];
    const content:Json[]=[];
    let changed=false;
    for(const part of parts){
      if(!part || typeof part!=='object' || Array.isArray(part) || part.type!=='text' ||
        typeof part.text!=='string' || !part.text.includes('<external_codex_apps_')){
        content.push(part);continue;
      }
      const pieces=Array.from(segments(part.text));
      if(!pieces.some(piece=>piece.kind==='ui')){content.push(part);continue;}
      changed=true;
      const text=pieces.filter(piece=>piece.kind!=='ui').map(piece=>piece.text).join('\n');
      if(text)content.push({...part,text});
    }
    if(!changed)yield row;
    else if(content.length)yield {...row,content};
  }
}
