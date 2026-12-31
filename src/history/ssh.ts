import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {FrameReader,countField,hashField} from '../binary-frames.ts';
import {isHarness,type Harness} from '../harnesses/catalog.ts';
import {scrubText} from '../paths.ts';
import {MAX_SESSION_RECORD_BYTES} from '../session-io.ts';
import {prepareRemote} from '../ssh-remote.ts';
import {remotePrefix} from '../ssh-login.ts';
import {SourceError,type Source} from './collect.ts';
import {configuredHosts,resolveHostSelection,validHost,type RecallScope} from './hosts.ts';
import {gaps,historyTitle,projectLabel,timestamp,type Message} from './messages.ts';
import {problems,type Problem,type SourceResult} from './read.ts';
import {historyReaders,isWebClient,isProfileClient,isHistoryClient,isSSHReader,sshProfileReaders,type ProfileClient} from './clients.ts';

// The wire format follows the initiating CLI, even if the host is newer.
// Keep readable history available if package installation or setup fails.
const setupFailed='CAPSULE_HISTORY_SETUP_FAILED';
const readerCommand=[
  'for minimum in 22 20; do',
  '  for runtime in "$HOME/'+remotePrefix+'/runtime/bin/node" node "$HOME/'+remotePrefix+'/bun/bun" "$HOME/.bun/bin/bun" bun "$HOME/.local/bin/node" "$HOME"/.nvm/versions/node/*/bin/node; do',
  '    "$runtime" -e \'process.exit(process.versions.bun || parseInt(process.versions.node)>=Number(process.argv[1]) ? 0 : 1)\' "$minimum" </dev/null >/dev/null 2>&1 || continue',
  '    case "$runtime" in *bun) exec "$runtime" run - ;; *) exec "$runtime" --input-type=module - ;; esac',
  '  done',
  'done',
  'exit 127',
].join('\n');

const invalid=():never=>{throw new SourceError('invalid-stream');};

export async function* receiveHistory(input:AsyncIterable<Uint8Array>,origin?:(device:string)=>void,
  reportProfiles?:(profiles:ReadonlyMap<ProfileClient,string>)=>void):AsyncGenerator<SourceResult>{
  const reader=new FrameReader(input),decoder=new TextDecoder('utf8',{fatal:true});
  const seen=new Set<string>(),checked=new Map<ProfileClient,string>();
  let count=0;
  const header=await reader.frame('history');
  if(header.version!==1)invalid();
  if(origin)origin(hashField(header.device));
  if(header.checkedProfiles!==undefined){
    if(origin || !Array.isArray(header.checkedProfiles) || header.checkedProfiles.length>sshProfileReaders.length)return invalid();
    for(const entry of header.checkedProfiles){
      if(!Array.isArray(entry) || entry.length!==2)return invalid();
      const [harness,profile]=entry;
      if(!isProfileClient(harness) || !isSSHReader(harness) || checked.has(harness))return invalid();
      checked.set(harness,hashField(profile));
    }
  }
  for(;;){
    const frame=await reader.frame();
    if(frame.op==='done'){
      if(frame.count!==count)invalid();
      await reader.end();
      reportProfiles?.(checked);
      return;
    }
    const harness=frame.harness;
    // Archive imports require a device header; SSH uses its own reader allowlist.
    if(!isHistoryClient(harness)||(!origin && !isSSHReader(harness)))return invalid();
    if(++count>1000000)invalid();
    if(frame.op==='issue'){
      const reason=frame.reason as Problem['reason'];
      if(!isHarness(harness) && !isProfileClient(harness) || !problems.includes(reason))return invalid();
      yield {harness,reason,...(frame.id===undefined?{}:{id:hashField(frame.id)})};
      continue;
    }
    const id=hashField(frame.id),profile=hashField(frame.profile);
    const reported=isProfileClient(harness)?checked.get(harness):undefined;
    if(frame.op!=='begin'||seen.has(id)||(reported!==undefined && reported!==profile)||
       !Array.isArray(frame.gaps)||frame.gaps.length>gaps.length||
       !frame.gaps.every(gap=>gaps.includes(gap)&&gap!=='date-filtered'))return invalid();
    if(frame.dateFiltered!==undefined){
      if(!origin||frame.dateFiltered!==true||!isWebClient(harness)||
         !frame.gaps.includes('visible-only')||frame.gaps.length>=gaps.length)return invalid();
      frame.gaps.push('date-filtered');
    }
    seen.add(id);
    const messages:Message[]=[];
    let total=0;
    for(;;){
      const row=await reader.frame();
      if(row.op==='end'){
        if(row.count!==messages.length||!messages.length)invalid();
        break;
      }
      const {role,time}=row,size=countField(row.size);
      total+=size;
      if(row.op!=='message'||row.index!==messages.length || (role!=='user' && role!=='assistant') ||
         time!==timestamp(time)||frame.dateFiltered&&!time||!size||size>MAX_SESSION_RECORD_BYTES||total>512*1024*1024||messages.length>=500000)
        return invalid();
      const bytes=Buffer.allocUnsafe(size);
      let offset=0;
      for await(const part of reader.body(size))offset+=part.copy(bytes,offset);
      if(row.timeBasis!==undefined && (!origin||harness!=='gemini'||row.timeBasis!=='activity'||!time))return invalid();
      messages.push({id:hashField(row.id),role,text:scrubText(decoder.decode(bytes)).text,time:timestamp(time),
        ...(row.timeBasis==='activity'?{timeBasis:'activity' as const}:{}),
        ...(row.sidechain===true?{sidechain:true}:{})});
    }
    const project=projectLabel(frame.project);
    yield {harness,id,profile,gaps:frame.gaps,messages,title:historyTitle(frame.title),...(project?{project}:{}),
      ...(frame.linkedParent!==undefined && (harness==='antigravity'||harness==='pi' && messages.every(m=>m.sidechain))
        ?{linkedParent:hashField(frame.linkedParent)}:{}),
      ...(frame.subagent===true?{subagent:true}:{})};
  }
}

function readerProgram(){
  try{
    const base=import.meta.url.endsWith('.ts')?'../../lib/':'./';
    return readFileSync(new URL(base+'history-reader.js',import.meta.url));
  }catch{throw new SourceError('reader-unavailable');}
}

async function* remoteHistory(host:string,profiles:Map<string,string>,selected?:readonly (Harness|ProfileClient)[]):AsyncGenerator<SourceResult>{
  profiles.clear();
  if(!validHost(host))throw new SourceError('ssh-config');
  const program=readerProgram();
  if(selected && !selected.every(isSSHReader))throw new SourceError('ssh-config');
  const filter=selected?'export CAPSULE_RECALL_READERS='+selected.join(',')+'\n':'unset CAPSULE_RECALL_READERS\n';
  const command=prepareRemote(filter+'prepare_capsule </dev/null >/dev/null 2>&1 || echo '+setupFailed+' >&2\n'+readerCommand);
  const child=spawn('ssh',['-T','-oBatchMode=yes','-oStrictHostKeyChecking=yes','-oConnectTimeout=8',
    '-oConnectionAttempts=1','-oForwardAgent=no','-oClearAllForwardings=yes','-oForwardX11=no',
    '-oPermitLocalCommand=no','-oRemoteCommand=none','--',host,command],{stdio:'pipe'});
  let diagnostic='',unavailable=false,timedOut=false;
  const closed=new Promise<number|null>(resolve=>{
    child.on('error',()=>{unavailable=true;resolve(null);});
    child.on('close',resolve);
  });
  const cancel=()=>{timedOut=true;child.kill('SIGKILL');};
  // The first frame can follow a Node download and npm install.
  let idle=setTimeout(cancel,5*60*1000);
  const limit=setTimeout(cancel,2*60*60*1000);
  child.stderr.setEncoding('utf8').on('data',chunk=>{diagnostic=(diagnostic+chunk).slice(-4096);});
  child.stdin.on('error',()=>{}); // An unreachable host closes the input early.
  child.stdin.end(program);
  async function* stream(){
    for await(const chunk of child.stdout){
      clearTimeout(idle);
      idle=setTimeout(cancel,60000);
      yield chunk;
    }
  }
  try{
    let failure:unknown,checked:ReadonlyMap<ProfileClient,string>|undefined;
    try{
      for await(const item of receiveHistory(stream(),undefined,report=>{
        for(const harness of report.keys()){
          if(selected && (!isSSHReader(harness)||!selected.includes(harness)))invalid();
        }
        checked=report;
      })){
        if(selected && (!isSSHReader(item.harness)||!selected.includes(item.harness)))invalid();
        yield item;
      }
    }
    catch(error){failure=error;if(child.exitCode===null && !child.stdout.readableEnded)child.kill('SIGKILL');}
    const code=await closed;
    if(timedOut)throw new SourceError('timeout');
    if(unavailable)throw new SourceError('ssh-unavailable');
    if(code===127)throw new SourceError('runtime-missing');
    if(/host key verification failed|host identification has changed/i.test(diagnostic))throw new SourceError('unknown-host-key');
    if(/permission denied|authentication failed/i.test(diagnostic))throw new SourceError('authentication');
    if(/timed out/i.test(diagnostic))throw new SourceError('timeout');
    if(code===255)throw new SourceError('unreachable');
    if(failure instanceof SourceError)throw failure;
    if(code!==0||failure)throw new SourceError('interrupted');
    if(diagnostic.split(/\r?\n/).includes(setupFailed))throw new SourceError('remote-setup-failed');
    for(const [harness,profile] of checked??[])profiles.set(harness,profile);
  }finally{
    clearTimeout(idle);clearTimeout(limit);
    if(child.exitCode===null && !child.killed)child.kill();
  }
}

export function sshSources(selection:Exclude<RecallScope,'choose'|'list'>,selected?:readonly Harness[],profileClients?:readonly ProfileClient[]):Source[]{
  const {hosts,incomplete}=selection==='all'?configuredHosts():
    {hosts:Array.isArray(selection)?selection:resolveHostSelection(selection),incomplete:false};
  const remote=profileClients?.filter(isSSHReader)??(selected?[]:sshProfileReaders);
  const filter=selected || sshProfileReaders.some(id=>!remote.includes(id))?[...(selected??historyReaders),...remote]:undefined;
  // A selection is not evidence that the host checked a profile.
  const sources:Source[]=hosts.map(host=>{
    const profiles=new Map<string,string>();
    return {name:'ssh:'+host,profiles,selectedProfiles:remote,read:()=>remoteHistory(host,profiles,filter)};
  });
  if(incomplete)sources.push({name:'ssh-config',read(){throw new SourceError('ssh-config');}});
  return sources;
}
