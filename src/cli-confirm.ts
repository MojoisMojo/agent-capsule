import {basename} from 'node:path';
import {createInterface,type Key} from 'node:readline';
import {harnessCatalog,type Harness} from './harnesses/catalog.ts';
import type {ShareReview} from './share-review.ts';
import type {SaveOptions} from './image.ts';
import {clip,displayText,pairs,theme,wrap,type Display,type Pair} from './cli-ui.ts';
export {displayText} from './cli-ui.ts';
import type {DiscoveredSession} from './session-discovery.ts';
import {assertStamp,stamp} from './session-io.ts';
import {workspaceFilter} from './workspace-mode.ts';
import {remotePrefix} from './ssh-login.ts';
import {remotePackage} from './ssh-remote.ts';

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

export async function confirmRemoteInstall(address:string){
  const peer=address.slice('ssh://'.length).split('/')[0];
  const answer=await terminalAnswer('Capsule was not found on '+displayText(peer)+'. Install '+remotePackage+
    ' in ~/'+remotePrefix+', download private Node.js and npm if needed, add cap and capsule to the login PATH,'+
    ' and run cap setup for skills and plugins? [y/N] ');
  if(!/^(y|yes)$/i.test(answer))throw new Cancelled();
}

export interface Preview {
  selected?:DiscoveredSession;
  summary?:string;
  members?:DiscoveredSession[];
  output?:string;
  updating?:boolean;
  fallbackRef?:string;
  destination?:{target:Harness;project?:string;host?:string;existing?:boolean;isolated?:boolean};
}

export type ConfirmDecision = 'save' | 'overwrite' | 'rename';

export function previewLines(options:SaveOptions,{selected,output,updating,fallbackRef,destination,summary,members}:Preview,view:Display={}) {
  const mode=options.workspaceMode??'full';
  const description={
    all:'all project files allowed by policy',
    full:'conversation + filtered workspace + Git if present',
    git:'local commits, staged and working changes, filtered untracked files (requires Git base)',
    used:'files referenced by tools',
    skills:'project instructions, skills and selected paths',
    skeleton:'conversation + project instructions, skills and selected paths (no Git)',
    none:'only explicitly included files',
  };
  const title=displayText(selected?.title||selected?.firstMessage||'').trim();
  const rows:Pair[]=[
    ['Selected',harnessCatalog[options.harness].displayName+' · '+displayText(selected?.id??basename(options.session))+
      (title?' · '+clip(title,72):'')],
    ['Project',displayText(options.workspace)],
    ['Scope',mode+' · '+description[mode]],
  ];
  if(options.content)rows.push(['Content',options.content.chat+' chat · '+options.content.skills+' skills · '+options.content.paths+' paths']);
  if(members){
    rows.splice(0,1,['Selected',members.length+' sessions'],...members.map((row,i):Pair=>
      [String(i+1),row.harness+' · '+clip(displayText(row.title??row.firstMessage??row.id),72)]));
  }
  if(summary)rows.push(['Estimate',summary]);
  if(options.exclude?.length)rows.push(['Exclude',options.exclude.map(displayText).join(', ')]);
  if(options.include?.length)rows.push(['Include',options.include.map(displayText).join(', ')]);
  if(options.includeEphemeral && mode!=='none')rows.push(['','Include ephemeral files']);
  if(options.resources)rows.push(['Resources',displayText(options.resources)]);
  if(options.ref)rows.push(['Image',displayText(options.ref)]);
  if(output)rows.push(['Archive',displayText(output)]);
  if(destination){
    const {target,host,project,existing,isolated}=destination;
    const action=isolated?'isolated restore':options.localHandoff?'reuse source project':
      existing?'keep existing project files':existing===false?'create new project':'restore';
    rows.push(['Target',harnessCatalog[target].displayName+' · '+action]);
    if(project)rows.push(['Into',(host?displayText(host)+':':'')+displayText(project)]);
  }
  const t=theme(view.color);
  const lines=pairs(rows,view.columns??Infinity,t.dim);
  if(updating && options.ref){
    const warning='! Warning: image "'+displayText(options.ref)+'" already exists'+
      (fallbackRef?' — default saves as "'+displayText(fallbackRef)+'"':'');
    lines.push(...wrap(warning,view.columns??Infinity).map(t.warn));
  }
  return lines;
}

export async function confirmCapture(options:SaveOptions,preview:Preview,view:Display={}):Promise<ConfirmDecision> {
  workspaceFilter(options.workspaceMode??'full',options.include,options.exclude);
  const before=options.verifySelection?undefined:stamp(options.session);
  const message=preview.members?'Save these sessions?':(preview.destination?'Move':'Save')+' this session?';
  const decision=await confirmPreview(message,preview.destination?'Handoff preview':'Capture preview',
    display=>previewLines(options,preview,display),view,options.ref,preview.fallbackRef,false);
  if(before)assertStamp(options.session,before);
  options.verifySelection?.();
  return decision;
}

export async function confirmShare(review:ShareReview|undefined,ref:string,fallback:string|undefined,output:string|undefined,
  scope:string[],view:Display){
  const risks=[...review?.warnings??[],...scope];
  if(!risks.length&&!fallback)return ref;
  const decision=await confirmPreview(review?'Save locally anyway?':'Save this copy?', review?'Share review':'Save a copy',display=>{
    const rows:Pair[]=[['Image',displayText(ref)]];
    if(output)rows.push(['Archive',displayText(output)]);
    if(review?.omittedTurns)rows.push(['Omitted',review.omittedTurns+' incomplete input(s)']);
    if(risks.length)rows.push(['Review',risks.join(', ')],['','The recipient could see this information. Nothing will be sent.']);
    return pairs(rows,display.columns??Infinity,theme(display.color).dim);
  },view,ref,fallback,risks.length>0);
  return decision==='rename'?fallback!:ref;
}

async function confirmPreview(message:string,title:string,lines:(view:Display)=>string[],view:Display,
  ref:string|undefined,fallbackRef:string|undefined,risky:boolean):Promise<ConfirmDecision>{
  const output=process.stderr;
  const conflict=ref&&fallbackRef;
  let decision:ConfirmDecision='save';
  if(view.rich && output.columns>=40){
    const {note,confirm,select}=await import('@clack/prompts');
    const body=lines({...view,columns:output.columns-6}).join('\n');
    note(body,title,{output,format:text=>text});
    if(conflict){
      const existing=displayText(ref!), fallback=displayText(fallbackRef!);
      const choice=await promptChoice<'rename'|'overwrite'|'cancel'>(signal=>select({
        message:'Image "'+existing+'" already exists',
        initialValue:risky?'cancel':'rename',
        output,
        signal,
        options:[
          {value:'rename',label:'Save as "'+fallback+'" (keep existing)'},
          {value:'overwrite',label:'Overwrite "'+existing+'"'},
          {value:'cancel',label:'Cancel'},
        ],
      }));
      if(choice==='cancel')throw new Cancelled();
      decision=choice;
    }else if(!await promptChoice(signal=>confirm({message,initialValue:!risky,output,signal}),true))throw new Cancelled();
  }else{
    output.write(lines(view).join('\n')+'\n');
    if(conflict){
      const existing=displayText(ref!), fallback=displayText(fallbackRef!);
      const answer=await terminalAnswer('Image "'+existing+'" already exists. Save as "'+fallback+(risky?'" [s], overwrite [o], or cancel [C]? ':'" [S], overwrite [o], or cancel [c]? '));
      if((!answer&&!risky)||/^(?:s|save)$/i.test(answer))decision='rename';
      else if(/^(?:o|overwrite)$/i.test(answer))decision='overwrite';
      else throw new Cancelled();
    }else{
      const answer=await terminalAnswer(message+(risky?' [y/N] ':' [Y/n] '));
      if((risky||answer)&&!/^(?:y|yes)$/i.test(answer))throw new Cancelled();
    }
  }
  return decision;
}
