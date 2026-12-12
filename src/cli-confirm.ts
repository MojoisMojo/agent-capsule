import {basename} from 'node:path';
import {createInterface} from 'node:readline';
import {harnessCatalog,type Harness} from './harnesses/catalog.ts';
import type {SaveOptions} from './image.ts';
import {scrubText} from './paths.ts';
import type {DiscoveredSession} from './session-discovery.ts';
import {assertStamp,stamp} from './session-io.ts';
import {workspaceFilter} from './workspace-mode.ts';

export class Cancelled extends Error {}

// Keep untrusted titles and filenames on one line, outside terminal control sequences.
export function displayText(value:string){
  try {
    return scrubText(value).text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,' ')
      .replace(/(:\/\/)[^/\s@]*:[^/\s@]*@/g,'$1[REDACTED]@')
      .replace(/(\b(?:api[_-]?key|password|secret|token)\s*[:=]\s*)\S+/gi,'$1[REDACTED]');
  }catch{return '[REDACTED]';}
}

export function terminalAnswer(question:string){
  return new Promise<string>((resolve,reject)=>{
    const reader=createInterface({input:process.stdin,output:process.stderr});
    const cancel=()=>{reject(new Cancelled());reader.close();};
    reader.once('close',()=>reject(new Cancelled()));
    reader.once('SIGINT',cancel);
    reader.question(question,answer=>{resolve(answer.trim());reader.close();});
  });
}

export interface Preview {
  selected?:DiscoveredSession;
  output?:string;
  updating?:boolean;
  destination?:{target:Harness;project?:string;host?:string;existing?:boolean;isolated?:boolean};
}

export function previewLines(options:SaveOptions,{selected,output,updating,destination}:Preview) {
  const mode=options.workspaceMode??'full';
  const description={
    full:'conversation + filtered workspace + Git if present',
    skeleton:'conversation + project instructions, skills and selected paths (no Git)',
    none:'conversation + available project metadata and skills (no workspace files or Git)',
  };
  const title=displayText(selected?.title||selected?.firstMessage||'').trim();
  const summary=Array.from(title);
  const lines=[
    'Selected  '+harnessCatalog[options.harness].displayName+' · '+displayText(selected?.id??basename(options.session))+
      (title?' · '+(summary.length>72?summary.slice(0,71).join('')+'…':title):''),
    'Project   '+displayText(options.workspace),
    'Scope     '+mode+' · '+description[mode],
  ];
  if(options.include?.length)lines.push('Include   '+options.include.map(displayText).join(', '));
  if(options.includeEphemeral && mode!=='none')lines.push('          Include ephemeral files');
  if(options.resources)lines.push('Resources '+displayText(options.resources));
  if(options.ref)lines.push('Image     '+displayText(options.ref)+(updating?' (update existing name)':''));
  if(output)lines.push('Archive   '+displayText(output));
  if(destination){
    const {target,host,project,existing,isolated}=destination;
    const action=isolated?'isolated restore':options.localHandoff?'reuse source project':
      existing?'keep existing project files':existing===false?'create new project':'restore';
    lines.push('Target    '+harnessCatalog[target].displayName+' · '+(host?displayText(host)+':':'')+
      (project?displayText(project)+' · ':'')+action);
  }
  return lines;
}

export async function confirmCapture(options:SaveOptions,preview:Preview) {
  workspaceFilter(options.workspaceMode??'full',options.include);
  const before=options.verifySelection?undefined:stamp(options.session);
  process.stderr.write(previewLines(options,preview).join('\n')+'\n');
  const answer=await terminalAnswer((preview.destination?'Move':'Save')+' this session? [Y/n] ');
  if(!/^(?:y|yes)?$/i.test(answer))throw new Cancelled();
  if(before)assertStamp(options.session,before);
  options.verifySelection?.();
}
