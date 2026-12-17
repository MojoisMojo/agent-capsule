import {basename} from 'node:path';
import {createInterface,type Key} from 'node:readline';
import {harnessCatalog,type Harness} from './harnesses/catalog.ts';
import type {SaveOptions} from './image.ts';
import {clip,displayText,pairs,theme,type Display,type Pair} from './cli-ui.ts';
export {displayText} from './cli-ui.ts';
import type {DiscoveredSession} from './session-discovery.ts';
import {assertStamp,stamp} from './session-io.ts';
import {workspaceFilter} from './workspace-mode.ts';

// Bun can emit separate copies of this module for selection and capture.
// Keep cancellation recognizable across those copies and SSH error causes.
const cancelled=Symbol.for('agent-capsule/cli-cancelled');
class Cancelled extends Error {
  readonly [cancelled]=true;
}
export function isCancelled(error:unknown){
  return error instanceof Error && cancelled in error;
}

// Clack owns raw mode and the cursor. Abort through its signal so that
// interrupted prompts also restore the terminal. Ctrl+D is not a Clack cancel key.
export async function promptChoice<T>(run:(signal:AbortSignal)=>Promise<T|symbol>,confirmation=false){
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  let typed='';
  const keypress=(text:string|undefined,key:Key)=>{
    if(key.ctrl && key.name==='d')return cancel();
    // Clack otherwise ignores unknown characters and treats a later 'y'
    // (even in "maybe") as consent. Reject unrecognized input.
    if(['up','down','left','right'].includes(key.name??''))typed='';
    if(confirmation && !['return','up','down','left','right','escape','space','tab'].includes(key.name??'')){
      typed+=(text??'?').toLowerCase();
      if(!['y','ye','yes','n','no'].includes(typed))cancel();
    }
  };
  const input=process.stdin;
  const choice=run(controller.signal);
  input.on('keypress',keypress);
  input.once('end',cancel);
  try{
    const answer=await choice;
    if(typeof answer==='symbol'||controller.signal.aborted)throw new Cancelled();
    // A paste can deliver several keypresses together. Only a complete
    // affirmative response or the selected option via Enter can confirm.
    if(confirmation && answer && !/^(?:y|yes)?$/.test(typed))throw new Cancelled();
    return answer;
  }finally{
    input.off('keypress',keypress);
    input.off('end',cancel);
  }
}

export function terminalAnswer(question:string){
  return new Promise<string>((resolve,reject)=>{
    const reader=createInterface({input:process.stdin,output:process.stderr,terminal:false});
    const cancel=()=>{reject(new Cancelled());reader.close();};
    process.once('SIGINT',cancel);
    reader.once('close',()=>{process.off('SIGINT',cancel);reject(new Cancelled());});
    reader.question(question,answer=>{resolve(answer.trim());reader.close();});
  });
}

export interface Preview {
  selected?:DiscoveredSession;
  summary?:string;
  members?:DiscoveredSession[];
  output?:string;
  updating?:boolean;
  destination?:{target:Harness;project?:string;host?:string;existing?:boolean;isolated?:boolean};
}

export function previewLines(options:SaveOptions,{selected,output,updating,destination,summary,members}:Preview,view:Display={}) {
  const mode=options.workspaceMode??'full';
  const description={
    full:'conversation + filtered workspace + Git if present',
    git:'local commits, staged and working changes, filtered untracked files (requires Git base)',
    used:'project instructions, skills and files referenced by tools',
    skills:'project instructions, skills and selected paths',
    skeleton:'conversation + project instructions, skills and selected paths (no Git)',
    none:'conversation + available project metadata and skills (no workspace files or Git)',
  };
  const title=displayText(selected?.title||selected?.firstMessage||'').trim();
  const rows:Pair[]=[
    ['Selected',harnessCatalog[options.harness].displayName+' · '+displayText(selected?.id??basename(options.session))+
      (title?' · '+clip(title,72):'')],
    ['Project',displayText(options.workspace)],
    ['Scope',mode+' · '+description[mode]],
  ];
  if(members){
    rows.splice(0,1,['Selected',members.length+' sessions'],...members.map((row,i):Pair=>
      [String(i+1),row.harness+' · '+clip(displayText(row.title??row.firstMessage??row.id),72)]));
  }
  if(summary)rows.push(['Estimate',summary]);
  if(options.exclude?.length)rows.push(['Exclude',options.exclude.map(displayText).join(', ')]);
  if(options.include?.length)rows.push(['Include',options.include.map(displayText).join(', ')]);
  if(options.includeEphemeral && mode!=='none')rows.push(['','Include ephemeral files']);
  if(options.resources)rows.push(['Resources',displayText(options.resources)]);
  if(options.ref)rows.push(['Image',displayText(options.ref)+(updating?' (update existing name)':'')]);
  if(output)rows.push(['Archive',displayText(output)]);
  if(destination){
    const {target,host,project,existing,isolated}=destination;
    const action=isolated?'isolated restore':options.localHandoff?'reuse source project':
      existing?'keep existing project files':existing===false?'create new project':'restore';
    rows.push(['Target',harnessCatalog[target].displayName+' · '+action]);
    if(project)rows.push(['Into',(host?displayText(host)+':':'')+displayText(project)]);
  }
  return pairs(rows,view.columns??Infinity,theme(view.color).dim);
}

export async function confirmCapture(options:SaveOptions,preview:Preview,view:Display={}) {
  workspaceFilter(options.workspaceMode??'full',options.include,options.exclude);
  const before=options.verifySelection?undefined:stamp(options.session);
  const message=preview.members?'Save these sessions?':(preview.destination?'Move':'Save')+' this session?';
  const output=process.stderr;
  if(view.rich && output.columns>=40){
    const {note,confirm}=await import('@clack/prompts');
    const body=previewLines(options,preview,{...view,columns:output.columns-6}).join('\n');
    note(body,preview.destination?'Handoff preview':'Capture preview',{output,format:text=>text});
    if(!await promptChoice(signal=>confirm({message,initialValue:true,output,signal}),true))throw new Cancelled();
  }else{
    output.write(previewLines(options,preview,view).join('\n')+'\n');
    const answer=await terminalAnswer(message+' [Y/n] ');
    if(!/^(?:y|yes)?$/i.test(answer))throw new Cancelled();
  }
  if(before)assertStamp(options.session,before);
  options.verifySelection?.();
}
