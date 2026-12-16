import {styleText} from 'node:util';
import width from 'fast-string-width';
import {scrubText} from './paths.ts';

// Chat integrations reuse these renderers. Only the CLI opts into terminal
// layout (columns) and ANSI decoration (color), independently for each stream.
export interface Display { columns?:number; color?:boolean }

export function terminal(stream:NodeJS.WriteStream, machine:boolean):Display {
  if(machine || !stream.isTTY || process.env.CI)return {};
  return {columns:stream.columns || 80,color:process.env.TERM!=='dumb' && !process.env.NO_COLOR};
}

export function theme(color=false){
  const paint=(format:Parameters<typeof styleText>[0])=>(text:string)=>
    color && text ? styleText(format,text,{validateStream:false}) : text;
  const ok=paint('green'), warn=paint('yellow'), err=paint('red'), cmd=paint('cyan');
  const clients=new Map([['codex',ok],['claude',warn],['dsh',paint('magenta')],['pi',paint('blue')]]);
  return {heading:paint('bold'),dim:paint('dim'),cmd,ok,warn,err,
    badge:paint(['bgCyan','black','bold']),
    client:(name:string,label=name)=>(clients.get(name)??cmd)(label),
    status:(text:string)=>(text.startsWith('✓')?ok:text.startsWith('✗')?err:text.startsWith('!')?warn:cmd)(text)};
}

export {width};
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

// Measure and clip *before* coloring. Never cut a grapheme or an ANSI escape.
export function clip(text:string,limit:number){
  if(limit<1)return '';
  if(width(text)<=limit)return text;
  let used=0;
  for(const {segment,index} of graphemes.segment(text)){
    used+=width(segment);
    if(used>=limit)return text.slice(0,index)+'…';
  }
  return text;
}

export function pad(text:string,cells:number,right=false){
  const space=' '.repeat(Math.max(0,cells-width(text)));
  return right?space+text:text+space;
}

export function wrap(text:string,columns:number,first='',indent=first){
  const lines:string[]=[];
  let prefix=first, line='';
  const flush=()=>{lines.push((prefix+line).trimEnd());prefix=indent;line='';};
  for(const word of text.split(' ')){
    if(line && width(prefix)+width(line)+1+width(word)>columns)flush();
    if(width(word)+width(prefix)>columns){
      for(const {segment} of graphemes.segment(word)){
        if(line && width(prefix)+width(line)+width(segment)>columns)flush();
        line+=segment;
      }
    }else line+=(line?' ':'')+word;
  }
  flush();
  return lines;
}

export type Pair=[string,string,...string[]];

// Share a description column across sections without letting a long flag
// consume the page. Narrow screens get stacked labels and indented values.
export function pairs(rows:Pair[],columns:number,style:(s:string)=>string,group=rows){
  let column=4;
  for(const [key] of group){
    const size=width(key);
    if(columns>=56 && size<=columns-36)column=Math.max(column,size+4);
  }
  const lines:string[]=[];
  for(const [key,value,...details] of rows){
    const stack=width(key)+4>column;
    const indent=' '.repeat(stack?4:column);
    if(stack)lines.push(...wrap(key,columns,'  ').map(style));
    lines.push(...wrap(value,columns,stack?indent:pad('  '+style(key),column),indent));
    for(const detail of details)lines.push(...wrap(detail,columns,indent));
  }
  return lines;
}

interface Column {
  label:string;
  min?:number;
  max?:number;
  right?:boolean;
  style?:(value:string,index:number)=>string;
}

// Only columns with a maximum may be shortened. Keep selectors, timestamps
// and counts intact, switching to stacked rows when even the minima won't fit.
export function table(columns:Column[],rows:string[][],view:Display){
  const t=theme(view.color);
  const sizes=columns.map(({label,min=0,max},i)=>{
    let size=Math.max(min,width(label));
    for(const row of rows)size=Math.max(size,width(row[i]));
    return Math.min(size,max??Infinity);
  });
  const total=()=>sizes.reduce((n,s)=>n+s,2*(sizes.length-1));
  const budget=view.columns??Infinity;
  for(let i=columns.length-1;i>=0 && total()>budget;i--){
    const {label,min=0,max}=columns[i];
    if(max!==undefined)sizes[i]=Math.max(min,width(label),sizes[i]-(total()-budget));
  }
  if(total()>budget){
    return rows.flatMap((row,n)=>[
      ...(n?['']:[]),
      ...pairs(row.map((value,i)=>[columns[i].label,value]),budget,t.dim),
    ]);
  }
  function line(row:string[],n:number){
    return row.map((text,i)=>{
      const {style,right}=columns[i];
      const value=clip(text,sizes[i]);
      const cell=n<0?t.heading(value):style?style(value,n):value;
      return pad(cell,sizes[i],right);
    }).join('  ').trimEnd();
  }
  return [line(columns.map(c=>c.label),-1),...(view.color?[t.dim('─'.repeat(total()))]:[]),...rows.map(line)];
}

// Retain joiners only inside emoji sequences. Standalone invisible characters,
// bidi overrides and terminal controls must not change how a row is displayed.
const emojiOrControl=/(\p{Extended_Pictographic}(?:\uFE0F?\p{Emoji_Modifier}?\u200D\p{Extended_Pictographic})+)|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
export function displayText(value:string){
  try {
    return scrubText(value).text.replace(emojiOrControl,(_,emoji)=>emoji??' ')
      .replace(/(:\/\/)[^/\s@]*:[^/\s@]*@/g,'$1[REDACTED]@')
      .replace(/(\b(?:api[_-]?key|password|secret|token)\s*[:=]\s*)\S+/gi,'$1[REDACTED]');
  }catch{return '[REDACTED]';}
}
