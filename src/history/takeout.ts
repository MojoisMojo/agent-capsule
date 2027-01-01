import {lstatSync} from 'node:fs';
import {Parser} from 'htmlparser2';
import {fileBuffers} from '../session-io.ts';
import {digest,Transcript} from './messages.ts';
import type {Session} from './read.ts';
import {takeoutHtmlPromptId} from './web-dates.ts';

const invalid=()=>new Error('Expected a complete Gemini Apps MyActivity.html with recognizable prompts and time zones. No changes imported.');
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const offsets:Record<string,number>={UTC:0,GMT:0,PST:-8,PDT:-7,MST:-7,MDT:-6,CDT:-5,EST:-5,EDT:-4};

// Do not let the importing machine's time zone reinterpret a date, or guess
// ambiguous abbreviations such as CST. Check the calendar before applying the offset.
function activityTime(line:string){
  const stamp=line.trim().replace(/\s+/g,' ');
  const en=/^([A-Z][a-z]{2}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d\d):(\d\d) ?(AM|PM) (\S+)$/.exec(stamp);
  const zh=/^(\d{4})年(\d{1,2})月(\d{1,2})日 ?(上午|下午)? ?(\d{1,2}):(\d\d):(\d\d) (\S+)$/.exec(stamp);
  let year,month,day,hour,minute,second,period,zone;
  if(en){
    [, ,day,year,hour,minute,second,period,zone]=en;
    month=months.indexOf(en[1])+1;
  }else if(zh){
    [,year,month,day,period,hour,minute,second,zone]=zh;
  }else return;
  if(+year<2000||+month<1||+month>12||+day<1||+minute>59||+second>59||
    (period?(+hour<1||+hour>12):+hour>23))return;
  const h=period?(+hour%12+(['PM','下午'].includes(period)?12:0)):+hour;
  const utc=Date.UTC(+year,+month-1,+day,h,+minute,+second);
  if(new Date(utc).getUTCDate()!==+day)return;
  const numeric=/^(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d\d))?$/.exec(zone);
  let offset=offsets[zone]*60;
  if(numeric && +numeric[2]<=14 && +(numeric[3]??0)<60){
    offset=(numeric[1]==='-'?-1:1)*(Number(numeric[2])*60+Number(numeric[3]??0));
  }
  if(Number.isFinite(offset) && Math.abs(offset)<=14*60)return new Date(utc-offset*60000).toISOString();
}

const prompted=/^(?:Prompted\s+|提示词[：:]|向 Gemini 提问了[：:]?\s*)/i;
function activity(lines:string[]):Session|undefined{
  if(!lines.length||!prompted.test(lines[0].trim()))return;
  const stamps=lines.map(activityTime);
  const i=stamps.findIndex(Boolean);
  if(i<1||stamps.filter(Boolean).length!==1)return;
  const prompt=lines.slice(0,i).join('\n').trim().replace(prompted,'').trim();
  if(!prompt)return;
  const time=stamps[i]!;
  const response=lines.slice(i+1).join('\n').trim();
  const out=new Transcript();
  out.add('prompt','user',prompt,time);
  const question=out.messages.get('prompt');
  if(!question)return;
  if(response)out.add('answer','assistant',response,time);
  const answered=out.messages.has('answer');
  out.gaps.add(answered?'single-turn':'prompt-only');
  const profile=digest('web-export','gemini');
  // A bare HTML card can otherwise have the same body and path as JSON
  // recorded at exactly .000. Preserve the distinction across transfers.
  if(!answered)question.id=takeoutHtmlPromptId;
  const key=answered?digest(time,prompt):digest(takeoutHtmlPromptId,time,prompt);
  return {harness:'gemini',profile,id:digest(profile,key),
    messages:[...out.messages.values()],gaps:[...out.gaps]};
}

const blocks=new Set(['p','li','div','pre','blockquote','tr','h1','h2','h3','h4','h5','h6']);
const omit=new Set(['script','style','noscript','template','iframe','svg','button','textarea','object']);

// Stream one activity card at a time. Only a direct <br> in the body can
// delimit the timestamp. Links, scripts and attachment paths are never opened.
export function readTakeout(file:string,add:(s:Session)=>void){
  const state=lstatSync(file);
  if(!state.isFile()||state.size>512*1024**2)throw invalid();
  return readTakeoutHTML(fileBuffers(file),add);
}

export async function readTakeoutHTML(input:Iterable<Buffer>|AsyncIterable<Buffer>,add:(s:Session)=>void){
  let depth=0,hidden=0,outer=0,header=0,body=0,complete=false;
  let product='',lines:string[]=[],size=0,skipped=0,accepted=0;
  function append(value:string){
    if(!outer||hidden)return;
    size+=value.length;
    if(size>8*1024**2)throw invalid();
    if(header)product+=value;
    if(body)lines[lines.length-1]+=value;
  }
  const parser=new Parser({
    onopentag(tag,attrs){
      if(++depth>128||complete)throw invalid();
      if(hidden)return;
      if(omit.has(tag)||'hidden' in attrs||attrs['aria-hidden']==='true'||
         /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.style??'')){hidden=depth;return;}
      const classes=(attrs.class??'').split(/\s+/);
      if(classes.includes('outer-cell')){
        if(outer)throw invalid();
        outer=depth;product='';lines=[];size=0;
      }else if(outer && classes.includes('header-cell'))header=depth;
      else if(outer && !lines.length && classes.includes('content-cell') &&
        !classes.includes('mdl-typography--caption') && !classes.includes('mdl-typography--text-right')){
        body=depth;lines=[''];
      }else if(body && tag==='br'){
        if(depth===body+1){
          if(lines.length>=100000)throw invalid();
          lines.push('');
        }else append('\n');
      }
    },
    ontext:append,
    onclosetag(tag,implied){
      if(!hidden){
        if(depth===header)header=0;
        if(depth===body)body=0;
        else if(body && blocks.has(tag))append('\n');
        if(depth===outer){
          if(implied)throw invalid();
          if(/^(?:Gemini Apps|Gemini 应用(?:活动)?)$/i.test(product.trim())){
            const item=activity(lines);
            if(item){add(item);accepted++;}else skipped++;
          }
          outer=0;
        }
        if(tag==='html'&&!implied)complete=true;
      }
      if(depth===hidden)hidden=0;
      depth--;
    },
  });
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for await(const bytes of input)parser.write(decoder.decode(bytes,{stream:true}));
  parser.end(decoder.decode());
  if(!complete||!accepted)throw invalid();
  return skipped;
}
