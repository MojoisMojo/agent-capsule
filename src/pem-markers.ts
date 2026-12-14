// Recognize references with explicit syntax on both sides. A bare marker,
// including a JSON string whose entire value is the marker, remains unsafe.
function exampleEnd(text:string,start:number,after:number):number|undefined {
  const before=text.slice(Math.max(0,start-128),start);
  const suffix=text.slice(after,after+512);
  if(before.endsWith('`')){
    const inline=/^(?:\.\.\.)?`(?=[ \t]+(?:->|[A-Za-z]{1,16}[ .,(-]))/.exec(suffix);
    if(inline)return after+inline[0].length;
  }
  // A search hit in a doc comment must be followed by another numbered
  // source line, never an unprefixed continuation of the key.
  if(/\.\w+:\d+:[ \t]*\/\/\/[ \t]+[^\r\n]{1,48} $/.test(before) &&
    /^(?:\r?\n|\\+n)[\w./-]+:\d+:[ \t]*(?:\/\/\/|\.)/.test(suffix))return after;
  if(/\bBuffer\.from\(['"]$/.test(before)){
    const copy=/^\\+n(['"])\)\.copy\(/.exec(suffix);
    if(copy && copy[1]===before.at(-1))return after+copy[0].length;
  }
}

/** A quoted constant or documented reference can contain a delimiter without a key. */
export function quotedPemMarker(text:string,start:number,length:number,final=true):{opening:number;closing:number}|'pending'|undefined{
  const after=start+length;
  const example=exampleEnd(text,start,after);
  if(example!==undefined)return checkedLiteral(text,start,example,final);
  const quote=text[start-1];
  if(!['"',"'",'`'].includes(quote))return;
  let opening=start-1;
  while(opening>0&&text[opening-1]==='\\')opening--;
  const escapes=start-1-opening;
  if(escapes>32)return;
  const before=text.slice(Math.max(0,opening-128),opening);
  if(!/(?:[=(:,\[]|\breturn|\bcase)\s*$/.test(before))return;
  const closing=/^(\\*)(["'`])/.exec(text.slice(after,after+34));
  if(!closing)return !final&&after+34>text.length?'pending':undefined;
  if(closing[1].length!==escapes||closing[2]!==quote)return;
  const end=after+closing[0].length;
  return checkedLiteral(text,start-1,end,final,true);
}

function checkedLiteral(text:string,opening:number,end:number,final:boolean,constant=false){
  const tail=text.slice(end,end+512).replace(/\\+[rn]/g,'\n');
  if(constant&&!/^\s*(?:[;,\])}]|$)/.test(tail))return;
  const newline=tail.indexOf('\n');
  if(newline>=0){
    const next=tail.slice(newline+1).split('\n').map(line=>line.trim()).find(Boolean);
    // Quotes must never exempt a following real (including truncated) body.
    if(next&&/^(?:[A-Za-z0-9+/=]{4,}["'`}\],;]*$|Proc-Type:|DEK-Info:)/.test(next))return;
    if(!next&&text.length>end+512)return;
    if(!next&&!final)return 'pending';
  }else if(!final&&tail.trim().length<8)return 'pending';
  return {opening,closing:end-1};
}
