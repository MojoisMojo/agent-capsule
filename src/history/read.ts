import {lstatSync,readdirSync,realpathSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join,relative} from 'node:path';
import {ClaudeTranscript} from '../claude-checkpoint.ts';
import {milliseconds} from '../harnesses/turn-boundary.ts';
import {verifyContinuation} from '../harnesses/native-discovery.ts';
import {createHash} from 'node:crypto';
import {codexBuffers,compressedRollout} from '../codex-io.ts';
import {codexLineageProjectionRows,resolveCodexLineage} from '../codex-lineage.ts';
import {assertStamp,fileBuffers,jsonLines,prefixDigest,reverseNativeRows,rowsFromFile,SessionChangedError,stamp} from '../session-io.ts';
import {harnessHomes,type Harness} from '../harnesses/catalog.ts';
import {historyReaders,type HistoryClient} from './clients.ts';
import {getHarnessAdapter} from '../harnesses/registry.ts';
import {sqliteRows} from '../harnesses/dsh/sqlite.ts';
import {assertDshJsonlCurrent} from '../harnesses/dsh/storage.ts';
import {readHistorySummary} from '../harnesses/antigravity/index-db.ts';
import type {IndexedSession} from '../harnesses/types.ts';
import {antigravityMessages,claudeMessages,codexMessages,digest,dshMessages,historyTitle,piMessages,projectLabel,Transcript,type Message,type Gap} from './messages.ts';

export interface Session {
  harness:HistoryClient;
  profile:string;
  project?:string;
  title?:string;
  subagent?:true;
  localVersion?:string;
  localOwner?:string;
  linkedParent?:string;
  localParents?:{key:string;version:string}[];
  id:string;
  messages:Message[];
  gaps:Gap[];
}
export const problems=['permission-denied','changed','unreadable-session','unreadable-source','unsupported-database','no-visible-text'] as const;
export type Problem={harness:HistoryClient;reason:typeof problems[number];id?:string};
export type SourceResult=Session|Problem;

function failure(error:unknown,fallback:Problem['reason']):Problem['reason']{
  if(error instanceof SessionChangedError)return 'changed';
  if(['EACCES','EPERM'].includes((error as NodeJS.ErrnoException)?.code??''))return 'permission-denied';
  return fallback;
}

// Bound live JSONL to its initial length. Accept concurrent appends only
// after checking the original bytes a second time on the same file.
function* logRows(path:string,out:Transcript){
  if(!lstatSync(path).isFile())throw new Error('Not a native file');
  const before=stamp(path),size=Number(before.size),compressed=compressedRollout(path);
  const hash=createHash('sha256');
  let read=0;
  function* chunks(){
    if(compressed)yield* codexBuffers(path);
    else for(const block of fileBuffers(path)){
      const bytes=block.subarray(0,size-read);
      hash.update(bytes);
      read+=bytes.length;
      yield bytes;
      if(read===size)break;
    }
    yield Buffer.from('\n'); // A final valid JSON object need not end with LF.
  }
  try{yield* jsonLines(chunks());}
  catch(error){
    if(!(error instanceof SyntaxError) && !(error instanceof Error && /Incomplete compressed|record exceeds/.test(error.message)))throw error;
    out.gaps.add('incomplete-log');
  }
  const after=stamp(path);
  if(!compressed && read===size && size>0 && Number(after.size)>size &&
      before.dev===after.dev && before.ino===after.ino && prefixDigest(path,size)===hash.digest('hex')){
    assertStamp(path,after);
    out.gaps.add('incomplete-log');
  }else assertStamp(path,before);
}

function* codexRows(path:string,out:Transcript){
  const rows=logRows(path,out);
  const first=rows.next();
  if(first.done)return;
  try{
    if(first.value?.type!=='session_meta')throw new Error('Missing rollout header');
    if(first.value.payload?.history_base){
      let lineage;
      try{lineage=resolveCodexLineage(path,false,false);}
      catch{out.gaps.add('missing-parent');}
      if(lineage){
        out.parents=lineage.segments.slice(0,-1).map(s=>digest(s.physical));
        for(const item of codexLineageProjectionRows(lineage))yield item.row;
        lineage.verify();
        return;
      }
    }
    yield first.value;
    yield* rows;
  }finally{rows.return(undefined);}
}

function antigravity(root:string,path:string,out:Transcript){
  const rel=relative(root,path);
  if(realpathSync(path)!==join(realpathSync(root),rel))throw new Error('Unexpected mirror path');
  out.id=rel.split(/[\\/]/)[1];
  const chunk=/^\d+\.jsonl$/.test(basename(path));
  if(basename(path)!=='transcript_full.jsonl')out.gaps.add('incomplete-log');
  const dir=dirname(path);
  const paths=chunk?readdirSync(dir).filter(f=>/^\d+\.jsonl$/.test(f)).sort((a,b)=>parseInt(a)-parseInt(b)).map(f=>join(dir,f)):[path];
  function* steps(){for(const file of paths)yield* logRows(file,out);}
  let count:number|undefined;
  if(lstatSync(join(root,'conversation_summaries.db'),{throwIfNoEntry:false})){
    try{
      const summary=readHistorySummary(root,out.id);
      count=summary.count;
      out.title=historyTitle(summary.title);
      out.linkedParent=summary.parent;
      out.project=projectLabel(summary.workspace);
      out.subagent=!!summary.subagent;
    }
    catch{out.gaps.add('unreadable-index');}
  }
  antigravityMessages(steps(),out);
  if(count!==undefined && count!==out.rows)out.gaps.add('missing-steps');
}

// Automatic local and SSH collection requires a history reader for each
// format. Registering a handoff adapter alone must not expand that scope.

function project(harness:typeof historyReaders[number],root:string,source:string|IndexedSession){
  const out=new Transcript();
  if(typeof source!=='string'){
    if(harness!=='dsh' || source.record.harness!=='dsh')throw new Error('Unexpected indexed history source');
    dshMessages(sqliteRows(source.session,source.record),out);
    return out;
  }
  switch(harness){
    case 'codex':codexMessages(codexRows(source,out),out);break;
    case 'claude':
      claudeMessages(logRows(source,out),out);
      if(out.continued && !out.gaps.size){
        try{
          const transcript=new ClaudeTranscript();
          for(const row of rowsFromFile(source))transcript.observe(row);
          if(!transcript.continuedIn)throw new Error('Missing continuation');
          verifyContinuation(source,transcript);
          return; // The successor contains a verified copy of this prefix.
        }catch{out.gaps.add('incomplete-log');}
      }
      break;
    case 'pi':piMessages(logRows(source,out),out);break;
    case 'dsh':
      if(!/session\.v4\.jsonl(?:\.zstd)?$/.test(source) ||
        readdirSync(dirname(source)).filter(f=>/^session\.v\d+\.jsonl(?:\.zstd)?$/.test(f)&&Number(f.split('.')[1].slice(1))>=4).length!==1)
        throw new Error('Ambiguous generation');
      dshMessages(logRows(source,out),out);
      assertDshJsonlCurrent(source,out.id);
      break;
    case 'antigravity':antigravity(root,source,out);break;
  }
  return out;
}

// A stable Codex thread can span several physical rollouts. Group just
// their paths so an earlier segment cannot win by directory order.
function* candidates(harness:Harness,files:Iterable<string|IndexedSession>,physical:Map<string,string|null>){
  if(harness!=='codex'){for(const file of files)yield [file];return;}
  const groups=new Map<string,string[]>();
  try{
    for(const file of files){
      if(typeof file!=='string')throw new Error('Expected a rollout');
      const match=/-([0-9a-f-]{36})(?:_([0-9a-f-]{36}))?\.jsonl(?:\.zstd?)?$/i.exec(basename(file));
      const owner=match?.[1];
      if(match){
        const token=digest((match[2]??match[1]).toLowerCase());
        physical.set(token,physical.has(token)?null:file);
      }
      const key=owner?.toLowerCase()??file;
      const group=groups.get(key)??[];
      group.push(file);
      groups.set(key,group);
    }
  }finally{for(const group of groups.values())yield group.sort();}
}

// Read the append-only name index once per profile, including when
// unchanged rollout bodies are reused after a rename.
function codexTitles(root:string,profile:string){
  const titles=new Map<string,string>();
  const path=join(root,'session_index.jsonl');
  try{
    if(lstatSync(path,{throwIfNoEntry:false})?.isFile()){
      for(const {row} of reverseNativeRows(path,true)){
        if(typeof row?.id!=='string' || !row.id || row.updated_at!==undefined && milliseconds(row.updated_at)===undefined)continue;
        const id=digest(profile,row.id);
        if(titles.has(id))continue;
        const title=historyTitle(row.thread_name);
        if(title)titles.set(id,title);
      }
    }
  }catch{/* Missing or damaged display metadata must not block collection. */}
  return titles;
}

export type Reuse=(profile:string,version:string)=>Session|undefined;

// A single frozen parent may be shared by many forks. Reuse a digest
// within this walk only while the same file generation is still present.
function versionsFor(root:string,profile:string,physical:Map<string,string|null>){
  const verified=new Map<string,{version:string;stamp:ReturnType<typeof stamp>}>();
  function version(path:string){
    if(!lstatSync(path).isFile())throw new Error('Expected a regular rollout');
    const hit=verified.get(path);
    if(hit){assertStamp(path,hit.stamp);return hit.version;}
    const before=stamp(path),hash=createHash('sha256');
    for(const block of fileBuffers(path))hash.update(block);
    assertStamp(path,before);
    const version=digest('codex-visible-v2',profile,relative(root,path),hash.digest('hex'));
    verified.set(path,{version,stamp:before});
    return version;
  }
  function parent(key:string){
    const path=physical.get(key);
    if(path)try{return version(path);}catch{/* Resolve the original chain again. */}
  }
  return {version,parent};
}

export function* readHistory(env:NodeJS.ProcessEnv=process.env,workspace=process.cwd(),reuse?:Reuse,selected?:readonly Harness[],
  onClient?:(client:Harness)=>void):Generator<SourceResult>{
  const userHome=env.HOME||homedir();
  const seen=new Map<string,Map<string,string>>();
  for(const harness of historyReaders){
    if(selected && !selected.includes(harness))continue;
    onClient?.(harness);
    for(const root of harnessHomes(harness,env,userHome)){
      const profile=digest(harness,root);
      const issues:Problem[]=[];
      const historyError=(error:unknown)=>issues.push({harness,reason:failure(error,'unsupported-database')});
      try{
        const adapter=getHarnessAdapter(harness);
        const titles=harness==='codex'?codexTitles(root,profile):undefined;
        const files=adapter.files(root,true,{env,userHome,workspace,historyError});
        const physical=new Map<string,string|null>(),check=versionsFor(root,profile,physical);
        for(const group of candidates(harness,files,physical)){
          const versions:{session:Session;name:string}[]=[];
          for(const source of group){
            const name=typeof source==='string'?relative(root,source):source.record.id;
            let id=digest(profile,name.replace(/\.zstd?$/,''));
            try{
              // Hash the actual input and every parent. Missing, ambiguous
              // or changed ancestors require normal lineage validation.
              let localVersion:string|undefined;
              if(reuse && harness==='codex' && typeof source==='string'){
                try{
                  localVersion=check.version(source);
                  const copy=reuse(profile,localVersion);
                  if(copy && (!copy.localParents || copy.localParents.every(p=>check.parent(p.key)===p.version))){
                    check.version(source);
                    versions.push({session:copy,name});continue;
                  }
                }catch(error){
                  if(!(error instanceof SessionChangedError))throw error;
                  // A live chat can grow while hashing. Use the bounded reader.
                  localVersion=undefined;
                }
              }
              const out=project(harness,root,source);
              if(!out || out.archived)continue;
              if(typeof out.id==='string' && out.id)id=digest(profile,out.id);
              if(!out.messages.size && !out.piBranches?.length){
                yield {harness,id,reason:out.gaps.size?'unreadable-session':'no-visible-text'};
                continue;
              }
              const parents=localVersion?out.parents.map(key=>({key,version:check.parent(key)??''})):[];
              if(out.gaps.size || parents.some(p=>!p.version))localVersion=undefined;
              if(out.messages.size)versions.push({session:{harness,profile,id,messages:[...out.messages.values()],gaps:[...out.gaps],
                ...(localVersion?{localVersion,...(parents.length?{localParents:parents}:{})}:{}),
                ...(out.linkedParent?{linkedParent:digest(profile,out.linkedParent)}:{}),
                ...(out.title?{title:out.title}:{}),
                ...(out.project?{project:out.project}:{}),...(out.subagent?{subagent:true}:{})},name});
              // Stream the active path first, so an importer can resolve its
              // version before attaching any of the separate alternate paths.
              for(const branch of out.piBranches??[]){
                versions.push({session:{harness,profile,id:digest('pi-branch',id,branch.leaf),
                  ...(out.messages.size?{linkedParent:id}:{}),messages:branch.messages,gaps:[...out.gaps],
                  ...(out.project?{project:out.project}:{})},name});
              }
            }catch(error){yield {harness,id,reason:failure(error,'unreadable-session')};}
          }
          versions.sort((a,b)=>a.session.gaps.length-b.session.gaps.length);
          let piOwner:string|undefined;
          for(const {session,name} of versions){
            if(harness==='pi' && session.linkedParent && piOwner && session.linkedParent!==piOwner){
              session.id=digest(session.id,piOwner);
              session.linkedParent=piOwner;
            }
            const {id,messages}=session;
            // Compare the entire visible prefix including times, roles and
            // message identities. A divergent tail remains independently readable.
            if(group.length>1 && versions.some(({session:other})=>other.id===id && other.messages.length>messages.length &&
                !other.gaps.length && messages.every((m,i)=>JSON.stringify(m)===JSON.stringify(other.messages[i]))))continue;
            const copies=seen.get(id)??new Map<string,string>();
            const hash=createHash('sha256');
            for(const message of messages)hash.update(JSON.stringify(message));
            const fingerprint=hash.digest('hex');
            const copy=copies.get(fingerprint);
            const resolved=copy??(copies.size?digest(id,name):id);
            if(harness==='pi' && !messages[0].sidechain)piOwner=resolved;
            if(copy)continue;
            const title=titles?.get(id);
            if(title)session.title=title;
            if(copies.size && session.localVersion)session.localOwner=id;
            session.id=resolved;
            copies.set(fingerprint,session.id);
            seen.set(id,copies);
            yield session;
          }
        }
      }catch(error){yield {harness,reason:failure(error,'unreadable-source')};}
      yield* issues;
    }
  }
}
