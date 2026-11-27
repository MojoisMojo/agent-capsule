// Read captured requests, provider SSE and native session logs. No model or tools are invoked.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
export const digest=(s:Buffer|string)=>createHash('sha256').update(s).digest('hex');
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const bodyText=(m:any):string=>typeof m.content==='string'?m.content:(m.content??[]).map((b:any)=>b.text??'').join('');
export function ruleChecks(text:string){return {prefix:/^We observed\b/.test(text),term:text.includes('session handoff')&&!/\bmigrat(e|ion|ed)\b/i.test(text),
  unit:text.includes('$12\\,\\mathrm{ms}$')&&!/\b12\s*(ms|milliseconds?)\b/i.test(text)};}
function events(path:string){
  let text='';const calls=new Map<number,{id:string;name:string;args:string}>();
  for(const line of readFileSync(path,'utf8').split('\n')){
    if(!line.startsWith('data: {'))continue;
    for(const choice of JSON.parse(line.slice(6)).choices){
      text+=choice.delta.content??'';
      for(const part of choice.delta.tool_calls??[]){
        const ix=part.index??0,v=calls.get(ix)??{id:'',name:'',args:''};
        v.id+=part.id??'';v.name+=part.function?.name??'';v.args+=part.function?.arguments??'';calls.set(ix,v);
      }
    }
  }
  return {text,calls:[...calls.values()].map(c=>({...c,args:JSON.parse(c.args)}))};
}
export function teachingSource(dir:string){
  const r=read(join(dir,'evidence.json'));
  const index=r.requests.findIndex((x:any)=>x.phase==='target');
  assert(index>=3);
  const target=read(join(dir,'request-'+index+'.json'));
  const teaching=target.messages.filter((m:any)=>m.role==='user'&&r.evidenceFromWire.targetTeachingPromptHashes.includes(digest(bodyText(m))));
  assert.equal(teaching.length,3);
  const source=Array.from({length:index},(_,i)=>read(join(dir,'request-'+i+'.json'))).find(b=>{
    const relevant=b.messages.filter((m:any)=>teaching.some((x:any)=>bodyText(x)===bodyText(m)));
    return relevant.length===3&&b.messages.at(-1).role==='user'&&bodyText(b.messages.at(-1)).includes('mentor_private.tex');
  });
  assert(source);
  const expected=teaching.flatMap((rule:any)=>{
    const i=source.messages.findIndex((m:any)=>m.role==='user'&&bodyText(m)===bodyText(rule));
    assert.equal(source.messages[i+1].role,'assistant');
    return [{role:'user',text:bodyText(source.messages[i])},{role:'assistant',text:bodyText(source.messages[i+1])}];
  });
  const task=target.messages.find((m:any)=>m.role==='user'&&bodyText(m).startsWith('Read student_paper.tex and insert one result paragraph'));
  assert(task);return {expected,task:bodyText(task),sourceTeacherEnvelope:source.messages.filter((m:any)=>teaching.some((x:any)=>bodyText(x)===bodyText(m))).map((m:any)=>Array.isArray(m.content)?'blocks':'string')};
}
function nativeResults(dir:string,kind:'transfer'|'control'|'paired'){
  const sessions=kind==='control'?join(dir,'sandbox/state'):null;
  const logs=sessions?readdirSync(sessions,{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.jsonl')).map(f=>join(sessions,f)):[read(join(dir,kind==='paired'?'resume/recovery.json':'sandbox/resume/recovery.json')).session];
  assert.equal(logs.length,1);
  const rows=readFileSync(logs[0],'utf8').trim().split('\n').map(s=>JSON.parse(s));
  const last=rows.findLastIndex(r=>r.type==='turn/start');
  assert(last>=0);
  const trailing=rows.slice(last);
  const completed=new Map<string,any>();
  for(const row of trailing)if(row.type==='tool/call')completed.set(row.data.callId,{name:row.data.name});
  for(const row of trailing)if(row.type==='tool/result'){
    const m=row.data.message,call=completed.get(m.toolCallId);assert(call);
    assert.equal(typeof m.isError,'boolean');call.isError=m.isError;
    if(call.name==='bash'){
      const text=bodyText(m),match=/\[exit code:\s*(-?\d+)\]/i.exec(text);
      call.shellStatus={explicitExitCode:match?Number(match[1]):null,permissionDenied:/operation not permitted|permission denied/i.test(text)};
    }
  }
  for(const item of completed.values())assert.equal(typeof item.isError,'boolean');
  return {completed,surfaceReplacements:rows.filter(r=>r.type.includes('surface')&&r.type.includes('replace')).length};
}
function classify(m:any,teaching:any[],task:string):string{
  const value=bodyText(m);
  const match=teaching.findIndex(t=>t.role===m.role&&t.text===value);
  if(match>=0)return (match%2?'acknowledgement-':'rule-')+(Math.floor(match/2)+1);
  if(m.role==='user'&&value===task)return 'student-task';
  if(value.startsWith('[Capsule environment handoff]') || value.startsWith('[Agent Go environment handoff'))return 'handoff';
  if(value.includes('Assist the author by editing'))return 'host-instructions';
  if(value.includes('Current working directory'))return 'working-directory';
  return m.role;
}
export function auditMentorWire(dir:string,kind:'transfer'|'control'|'paired',sourceDir?:string){
  const receipt=read(join(dir,kind==='control'?'control-evidence.json':'evidence.json'));
  const source=sourceDir?teachingSource(sourceDir):null;
  const requests=receipt.requests.map((r:any,j:number)=>{
    const request=readFileSync(join(dir,'request-'+j+'.json')),response=readFileSync(join(dir,'response-'+j+'.txt'));
    assert.equal(digest(response),r.responseSha256);assert.equal(digest(request),r.requestSha256);
    return {body:JSON.parse(request.toString()),response:events(join(dir,'response-'+j+'.txt')),index:j};
  });
  const promptHash=source?digest(source.task):receipt.targetPromptSha256;
  const selected=requests.filter((r:any)=>r.body.messages.some((m:any)=>m.role==='user'&&digest(bodyText(m))===promptHash));
  assert(selected.length);const task=source?.task??bodyText(selected[0].body.messages.find((m:any)=>digest(bodyText(m))===promptHash));
  const teaching=source?.expected??receipt.teachingPromptHashes.flatMap((hash:string)=>{
    const teachingTurn=requests.find((r:any)=>r.body.messages.filter((m:any)=>m.role==='user'&&!bodyText(m).startsWith('<system-reminder>')).at(-1)&&
      digest(bodyText(r.body.messages.filter((m:any)=>m.role==='user'&&!bodyText(m).startsWith('<system-reminder>')).at(-1)))===hash&&r.response.text);
    assert(teachingTurn);const user=teachingTurn.body.messages.find((m:any)=>m.role==='user'&&digest(bodyText(m))===hash);
    return [{role:'user',text:bodyText(user)},{role:'assistant',text:teachingTurn.response.text}];
  });
  const {completed,surfaceReplacements}=nativeResults(dir,kind);
  const snapshots=selected.map((r:any)=>r.body.messages.map((m:any)=>classify(m,teaching,task)));
  const expectedOrder=['rule-1','acknowledgement-1','rule-2','acknowledgement-2','rule-3','acknowledgement-3'];
  for(const labels of snapshots)assert.deepEqual(labels.filter((v:string)=>expectedOrder.includes(v)),expectedOrder);
  const steps:any[]=[];
  const prefix='\\documentclass{article}\n\\begin{document}\n\\section{Field report}\nAll specimens were counted independently.\n',suffix='\\end{document}\n';
  let manuscript=prefix+suffix;
  for(const [i,r]of selected.entries()){
    for(const c of r.response.calls){
      const native=completed.get(c.id);assert.equal(native?.name,c.name);const next=selected[i+1]?.body.messages;
      assert(next,'Missing follow-up request after native tool');
      const call=next.find((m:any)=>m.role==='assistant'&&m.tool_calls?.some((x:any)=>x.id===c.id));
      const response=next.find((m:any)=>m.role==='tool'&&m.tool_call_id===c.id);
      assert(call&&response);assert(next.indexOf(call)<next.indexOf(response));
      const turn:any={requestInContinuation:i+1,callIdSha256:digest(c.id),name:c.name,isError:native.isError,...(native.shellStatus?{shellStatus:native.shellStatus}:{}),returnedInNextRequest:true,toolContentSha256:digest(bodyText(response))};
      if(c.name==='edit'){
        assert(typeof c.args.new_string==='string');
        assert(String(c.args.file_path).split('/').at(-1)==='student_paper.tex');
        const old=c.args.old_string;assert(typeof old==='string'&&old.length>0);
        assert.equal(manuscript.split(old).length,2,'Edit must match the student manuscript uniquely');
        if(!native.isError)manuscript=manuscript.replace(old,()=>c.args.new_string);
        assert(manuscript.startsWith(prefix)&&manuscript.endsWith(suffix));
        const proposed=manuscript.slice(prefix.length,-suffix.length).trim();
        turn.proposalSha256=digest(c.args.new_string);turn.proposedParagraph=proposed;turn.proposedRules=ruleChecks(proposed);
      }
      steps.push(turn);
    }
  }
  assert.equal(steps.length,completed.size);
  const studentFile=join(dir,kind==='paired'?'student/student_paper.tex':'sandbox/student/student_paper.tex');
  assert.equal(manuscript,readFileSync(studentFile,'utf8'),'Native edit trajectory must reproduce the final paper');

  const firstEdit=steps.find(x=>x.name==='edit');
  assert(firstEdit);
  const target=selected[0].body.messages;
  const finalMsg=selected.at(-1).response.text;assert(finalMsg);
  return {sourceTeacherEnvelope:source?.sourceTeacherEnvelope??null,teacherAndStudentHashes:teaching.map((t:any)=>digest(t.text)).concat(promptHash),
    firstRequestSha256:receipt.requests[selected[0].index].requestSha256,firstRequestIndex:selected[0].index,
    firstRequestRoles:target.map((m:any)=>m.role),firstRequestOrder:snapshots[0],firstRequestInstructionRole:target[snapshots[0].indexOf('host-instructions')]?.role,
    teachingRetainedInFirstRequest:true,requestsChecked:selected.length,requestsWithAllSixInOrder:snapshots.length,firstEditRequest:firstEdit.requestInContinuation,
    teachingRetainedBeforeFirstEdit:true,firstEditRules:firstEdit.proposedRules,steps,surfaceReplacements,finalAssistantMentionsHouseTerm:finalMsg.includes('session handoff'),
    finalAssistantSha256:digest(finalMsg)};
}
