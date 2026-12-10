/** A delimiter-only string constant is code, rather than a PEM body. */
export function quotedPemMarker(text:string,start:number,length:number,final=true):{opening:number;closing:number}|'pending'|undefined{
  const quote=text[start-1];
  if(!['"',"'",'`'].includes(quote))return;
  let opening=start-1;
  while(opening>0&&text[opening-1]==='\\')opening--;
  const escapes=start-1-opening;
  if(escapes>32)return;
  const before=text.slice(Math.max(0,opening-128),opening);
  if(!/(?:[=(:,\[]|\breturn|\bcase)\s*$/.test(before))return;
  const after=start+length;
  const closing=/^(\\*)(["'`])/.exec(text.slice(after,after+34));
  if(!closing)return !final&&after+34>text.length?'pending':undefined;
  if(closing[1].length!==escapes||closing[2]!==quote)return;
  const end=after+closing[0].length;
  const tail=text.slice(end,end+512).replace(/\\+[rn]/g,'\n');
  if(!/^\s*(?:[;,\])}]|$)/.test(tail))return;
  const newline=tail.indexOf('\n');
  if(newline>=0){
    const next=tail.slice(newline+1).split('\n').map(line=>line.trim()).find(Boolean);
    // Quotes must never exempt a following real (including truncated) body.
    if(next&&/^(?:[A-Za-z0-9+/=]{4,}["'`}\],;]*$|Proc-Type:|DEK-Info:)/.test(next))return;
    if(!next&&text.length>end+512)return;
    if(!next&&!final)return 'pending';
  }else if(!final&&tail.trim().length<8)return 'pending';
  return {opening:start-1,closing:end-1};
}
