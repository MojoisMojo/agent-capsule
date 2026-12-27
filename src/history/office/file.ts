import {realpathSync} from 'node:fs';
import {basename,dirname,extname,join} from 'node:path';
import {digest,Transcript} from '../messages.ts';
import type {OfficeClient} from '../options.ts';
import type {SourceResult} from '../read.ts';
import {invalid,readText,result} from './common.ts';
import {readLog} from './log.ts';

// Only accept a branded transcript with alternating, standalone headings.
// A role label inside a code fence is part of the original answer.
function qwenText(text:string,markdown:boolean){
  const lines=text.replace(/\r\n?/g,'\n').trim().split('\n');
  const title=lines.shift()!;
  if(!/^(?:# )?(?:千问办公|QwenWork)(?:$|[ ·：:—-])/i.test(title))invalid();
  const out=new Transcript();
  let role:'user'|'assistant'|undefined,fence='';
  let body:string[]=[];
  const flush=()=>{
    const content=body.join('\n').trim();
    if(role){
      if(!content)invalid();
      out.add(String(out.rows++),role,content,null);
    }else if(content)invalid();
    body=[];
  };
  for(const line of lines){
    const marker=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if(marker){
      if(!fence)fence=marker[1];
      else if(marker[1].startsWith(fence) && !marker[2].trim())fence='';
    }
    const heading=!fence && (markdown?/^## (用户|我|User|助手|千问|千问办公|QwenWork|Assistant)\s*$/i:
      /^(用户|我|User|助手|千问|千问办公|QwenWork|Assistant)[：:]\s*$/i).exec(line);
    if(!heading){body.push(line);continue;}
    flush();
    const next=/^(用户|我|User)$/i.test(heading[1])?'user':'assistant';
    if(next===role || !role && next!=='user')invalid();
    role=next;
  }
  flush();
  if(fence || out.messages.size<2)invalid();
  out.gaps.add('visible-only');
  out.id=digest(JSON.stringify([...out.messages.values()]));
  return out;
}

export function* officeFile(harness:OfficeClient,path:string):Generator<SourceResult>{
  const profile=digest(harness,'file');
  try{
    const file=join(realpathSync(dirname(path)),basename(path));
    const ext=extname(file).toLowerCase();
    if(ext==='.jsonl'){
      const row=result(harness,profile,readLog(file,harness));
      if('reason' in row)invalid();
      yield row;
    }
    else if(harness==='qwenwork' && (ext==='.md'||ext==='.txt'))
      yield result(harness,profile,qwenText(readText(file),ext==='.md'));
    else invalid();
  }catch{
    // Raw JSON parser errors can include excerpts of private text.
    throw new Error('Unrecognized or unreadable '+harness+' transcript. Check the file format and 64 MiB limit.');
  }
}
