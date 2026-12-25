import {nativeAdmission} from '../../json-admission.ts';
import {writeFileSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {desktopMessages,humanPreview} from '../../desktop-text.ts';
import {scrubText} from '../../paths.ts';
import {portableWorkspace} from '../../portable-paths.ts';
import {MAX_SESSION_RECORD_BYTES,SessionChangedError,stamp,writeJsonRows} from '../../session-io.ts';
import {harnessDialects} from '../tool-catalog.ts';
import type {HarnessAdapter,SessionRecord} from '../types.ts';
import type {SaveOptions} from '../../image.ts';
import {check} from './durable.ts';
import {instances,listMain,readMain} from './source.ts';
import {roamHeader,roamSourceId} from './archive.ts';
import {roamReceiver} from './receiver.ts';

type Main=ReturnType<typeof readMain>;
const historyNotice='Pi Roam history-only (-w none). The machine is remote or its local folder could not be verified.';
const workspaceOf=(source:Main)=>source.workspace??portableWorkspace;

function selected(source:Main):SessionRecord {
  return {harness:'pi-roam',id:source.id,revision:source.revision,...(!source.workspace?{historyOnly:true}:{})};
}

function verify(source:Main,record?:SessionRecord){
  if(record && (record.harness!=='pi-roam' || source.id!==record.id || source.revision!==record.revision ||
    Boolean(record.historyOnly)!==(source.workspace===undefined)))throw new SessionChangedError();
}

// Apply the same restrictions to explicit worker paths, API calls, and
// indexed sessions. Revalidate the binding before any workspace inspection.
export function roamOptions(options:SaveOptions):SaveOptions {
  const source=readMain(resolve(options.session),false);
  verify(source,options.record);
  check(!options.leaf && !options.view && !options.parent && !options.resources && !options.workspaceAlias,
    'custom views, resources, parents, aliases and leaf selection are unavailable');
  check(!options.content || options.content.chat==='text','only -c text is supported');
  const historyOnly=!source.workspace;
  if(historyOnly)check(!options.include?.length && (!options.workspaceMode || options.workspaceMode==='none') &&
    (!options.content || options.content.skills==='none'),'history-only requires -w none -s none without includes');
  else check(resolve(options.workspace)===source.workspace,'workspace does not match the local machine');
  return {...options,session:resolve(options.session),workspace:workspaceOf(source),record:selected(source),
    workspaceMode:historyOnly?'none':options.workspaceMode,
    content:options.content??{chat:'text',skills:historyOnly?'none':'local',paths:'keep'}};
}

export const piRoamAdapter:HarnessAdapter<'pi-roam'>={
  id:'pi-roam',dialect:harnessDialects['pi-roam'],visibleMessages:desktopMessages,
  ...nativeAdmission('pi-roam'),
  captureFiles:'sidecars',caller:null,receiver:roamReceiver,
  *files(home,includeSkipped){
    for(const instance of instances(home)){
      try{
        for(const item of listMain(instance))yield {session:item.session,modified:item.modified,
          record:{harness:'pi-roam',id:item.id,revision:''}};
      }catch{
        if(includeSkipped)yield {session:join(instance,'server','store.sqlite'),modified:0,
          record:{harness:'pi-roam',id:basename(instance),revision:'unsupported'}};
      }
    }
  },
  async discover(session,workspace,roots,includeSkipped,indexed){
    const base={harness:'pi-roam' as const,session,version:'Chord 4',completedAtMs:indexed?.modified??0};
    try{
      check(indexed?.record.revision!=='unsupported','unsupported or unreadable server store');
      const source=readMain(session,true,workspace?roots:undefined);
      check(!indexed || indexed.record.id===source.id,'main changed during scan');
      if(indexed)Object.assign(indexed.record,selected(source));
      const inputs=source.transcript!.messages.filter(row=>row.role==='user' && !row.capsuleCompactionContext);
      const preview=(index:number)=>scrubText(humanPreview(inputs.at(index)?.content)).text.slice(0,300);
      const firstMessage=preview(0);
      return {...base,id:source.id,workspace:workspaceOf(source),nativeCwd:workspaceOf(source),
        completedAtMs:source.modified,firstMessage,lastMessage:preview(-1),
        title:source.workspace?undefined:'History only · '+firstMessage,
        hasCompactionContext:!!source.transcript!.messages[0]?.capsuleCompactionContext,
        association:!source.workspace?'history-only':!workspace || source.workspace===workspace?'cwd':'worktree'};
    }catch(error){
      if(!includeSkipped || !indexed || workspace)return;
      return {...base,id:indexed.record.id,workspace:portableWorkspace,nativeCwd:portableWorkspace,
        title:'Pi Roam · '+indexed.record.id,skipped:error instanceof Error && error.message.startsWith('Pi Roam:')
          ?error.message:'unavailable or changed during scan'};
    }
  },
  assertRecord(session,record){
    try{verify(readMain(session,false),record);}
    catch{throw new SessionChangedError();}
  },
  parse({session,directory,record,leafId}){
    check(!leafId,'leaf selection is unavailable');
    const source=readMain(session,true);
    verify(source,record);
    const {messages,paths,media}=source.transcript!;
    const nativePath=join(directory,'native.jsonl'),messagesPath=join(directory,'messages.jsonl');
    const headerPath=join(directory,'header.json'),modelPath=join(directory,'model.json');
    const header=roamHeader(source.id,!source.workspace);
    writeJsonRows(nativePath,[header,...messages]);
    writeJsonRows(messagesPath,messages);
    writeFileSync(headerPath,JSON.stringify({capsulePiRoam:header,
      ...(!source.workspace?{agentGoEnvironment:{version:1}}:{})}),{mode:0o600});
    writeFileSync(modelPath,'{}',{mode:0o600});
    return {version:1,harness:'pi-roam',harnessVersion:'Chord 4',directory,nativePath,messagesPath,headerPath,modelPath,
      sourceStamp:stamp(session),workspaceReferences:source.workspace?paths:[],
      notes:[...(!source.workspace?[historyNotice]:[]),...(media?['Pi Roam text export omits media.']:[])],
      memory:{payload:'bounded-records',recordLimitBytes:MAX_SESSION_RECORD_BYTES,index:'bounded-linear',
        metadata:'surface positions, validator coordinates and v1 object identifiers'}};
  },
  sourceId:roamSourceId,
};
