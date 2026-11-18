// The rollout stores custom_tool_call.input as the original line-oriented patch.
export interface PatchChunk {anchor?:string;before:string[];after:string[];eof:boolean}
export type PatchFile = {kind:'Add';path:string;content:string}|{kind:'Delete';path:string}|{kind:'Update';path:string;move?:string;chunks:PatchChunk[]};
export function parseCodexPatch(input:string):PatchFile[] {
  const lines=input.trim().replaceAll('\r\n','\n').split('\n');
  if(lines.shift()!=='*** Begin Patch'||lines.pop()!=='*** End Patch')throw new Error('Invalid Codex patch envelope');
  const files:PatchFile[]=[];
  for(let i=0;i<lines.length;){
    const head=/^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(lines[i++].trim());
    if(!head)throw new Error('Unknown Codex patch file header');
    const [,kind,path]=head;
    if(kind==='Delete'){files.push({kind,path});continue;}
    if(kind==='Add'){
      let content='';
      while(i<lines.length&&lines[i].startsWith('+'))content+=lines[i++].slice(1)+'\n';
      files.push({kind,path,content});continue;
    }
    const move=lines[i]?.startsWith('*** Move to: ')?lines[i++].slice(13):undefined;
    const chunks:PatchChunk[]=[];
    while(i<lines.length&&!lines[i].startsWith('*** ')){
      if(lines[i]===''){i++;continue;}
      const line=lines[i],marker=line==='@@'||line.startsWith('@@ ');
      if(!marker&&chunks.length)throw new Error('Codex update requires another @@ marker');
      if(marker)i++;
      const chunk:PatchChunk={before:[],after:[],eof:false,...(marker&&line.length>3?{anchor:line.slice(3)}:{})};
      while(i<lines.length){
        const diff=lines[i],prefix=diff[0];
        if(diff==='*** End of File'){chunk.eof=true;i++;break;}
        if(diff!==''&&prefix!==' '&&prefix!=='+'&&prefix!=='-')break;
        i++;
        if(prefix!=='+')chunk.before.push(diff.slice(1));
        if(prefix!=='-')chunk.after.push(diff.slice(1));
      }
      if(!chunk.before.length&&!chunk.after.length)throw new Error('Empty Codex patch hunk');
      chunks.push(chunk);
    }
    if(!chunks.length)throw new Error('Empty Codex file update');
    files.push({kind:'Update',path,move,chunks});
  }
  if(!files.length)throw new Error('Empty Codex patch');
  return files;
}

// Node argument program used only as a historical target shell invocation. Its
// argument is JSON, shell-quoted independently. Conversion never evaluates it.
export const CODEX_UPDATE_PROGRAM = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const file = JSON.parse(process.argv[1]);
const bytes = fs.readFileSync(file.path);
const lines = new TextDecoder('utf-8', {fatal:true,ignoreBOM:true}).decode(bytes).split('\n');
if (lines.at(-1) === '') lines.pop();
const normalize = line => line.trim()
  .replace(/[‐‑‒–—―−]/gu, '-').replace(/[‘’‚‛]/gu, "'").replace(/[“”„‟]/gu, '"')
  .replace(/[\u00a0\u2002-\u200a\u202f\u205f\u3000]/gu, ' ');
function search(pattern, start, eof) {
  if (!pattern.length) return start;
  if (pattern.length > lines.length) return -1;
  const from = eof ? lines.length - pattern.length : start;
  for (const fold of [x=>x, x=>x.trimEnd(), x=>x.trim(), normalize]) {
    for (let i=from; i+pattern.length<=lines.length; i++) {
      if (pattern.every((line,j)=>fold(line)===fold(lines[i+j]))) return i;
    }
  }
  return -1;
}
const replacements = [];
let cursor = 0;
for (const chunk of file.chunks) {
  if (chunk.anchor !== undefined) {
    const found = search([chunk.anchor],cursor,false);
    if (found<0) throw Error('Missing section context');
    cursor = found+1;
  }
  let before=chunk.before, after=chunk.after;
  if (!before.length) {
    replacements.push({at:lines.length-(lines.at(-1)===''?1:0),count:0,after});
    continue;
  }
  let at=search(before,cursor,chunk.eof);
  if (at<0 && before.at(-1)==='') {
    before=before.slice(0,-1);
    if (after.at(-1)==='') after=after.slice(0,-1);
    at=search(before,cursor,chunk.eof);
  }
  if (at<0) throw Error('Missing edit context');
  replacements.push({at,count:before.length,after});
  cursor=at+before.length;
}
replacements.sort((a,b)=>a.at-b.at);
let output=lines;
for (const {at,count,after} of replacements.reverse())
  output=output.slice(0,at).concat(after,output.slice(at+count));
if (output.at(-1)!=='') output.push('');
const destination=file.move??file.path;
if (file.move) fs.mkdirSync(path.dirname(destination),{recursive:true});
fs.writeFileSync(destination,output.join('\n'));
if (file.move && path.resolve(destination)!==path.resolve(file.path)) fs.unlinkSync(file.path);
`.trim();
