import {createHash} from 'node:crypto';
import {lstatSync,realpathSync} from 'node:fs';
import {basename,dirname,isAbsolute,join} from 'node:path';
import {inside} from '../../paths.ts';
import {historyTitle} from '../../history/messages.ts';
import {SessionChangedError,stamp} from '../../session-io.ts';
import {entries} from '../session-files.ts';
import {hasWorkspaceNames,serverTables,snapshot,workerTables,type Snapshot} from './chord.ts';
import {activeTranscript,check,decode,id} from './durable.ts';
import {readWorker,readWorkerHistory,readWorkerInputs} from './worker.ts';

const serverPath=(instance:string)=>join(instance,'server','store.sqlite');
const sessionPattern=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/;

export function* instances(home:string){
  if(lstatSync(serverPath(home),{throwIfNoEntry:false})){
    yield realpathSync(home);
    return;
  }
  for(const item of entries(home)){
    if(!item.isDirectory())continue;
    const instance=join(home,item.name);
    if(lstatSync(serverPath(instance),{throwIfNoEntry:false}))yield realpathSync(instance);
  }
}

export function locator(path:string){
  const worker=dirname(path),sessionId=basename(worker),instance=dirname(dirname(worker));
  check(sessionPattern.test(sessionId) && join(instance,'workers',sessionId,'store.sqlite')===path,'invalid worker locator');
  return {instance,sessionId};
}

function selection(instance:string,sessionId:string,key:unknown){
  check(typeof key==='string' && /^[1-9]\d*$/.test(key) && id(Number(key)),'invalid main conversation');
  return sessionId+'@'+encodeURIComponent(basename(instance))+':'+key;
}

export function listMain(instance:string,history=false){
  return snapshot(serverPath(instance),serverTables,({db})=>{
    const result=[];
    // Roam archives the workspace by stamping its agent Thing. The main
    // conversation can still report archived=0. Only retire confirmed rows.
    const visible=history?` WHERE NOT EXISTS (SELECT 1 FROM "pi.sessions.store:pi.sessions.conversations" c
      WHERE c.agentThing=a.agentThing AND c.conversation=a.main AND c."$v"=1 AND (c.archived=1 OR c.subagent=1))
      AND NOT EXISTS (SELECT 1 FROM "pi.things.store:pi.things.things" t WHERE t.thing=a.agentThing
        AND a."$v"=1 AND t."$v"=1 AND t.kind='pi.sessions.agent' AND t.archivedAt>0)`:'';
    const title=hasWorkspaceNames(db)?`(SELECT w.name FROM "pi.things.store:pi.things.workspaces" w
      WHERE w.workspace=a.session AND w.kind='pi.sessions.session' AND w."$v"=1 AND w.archivedAt=0 AND w.archived=0
      AND typeof(w.name)='text' AND length(CAST(w.name AS BLOB))<=4096)`:'NULL';
    const rows=db.prepare(`SELECT session,main,lastMessageAt,${title} AS title FROM "pi.sessions.store:pi.sessions.agents" a`+visible);
    for(const row of rows.iterate()){
      if(typeof row.session!=='string' || !sessionPattern.test(row.session))continue;
      // A broken main is diagnosed on discovery without dropping its siblings.
      let key:string;
      try{key=selection(instance,row.session,row.main);}
      catch(error){
        if(history)throw error; // Cannot safely retire an unidentified family.
        key=row.session+'@'+encodeURIComponent(basename(instance))+':unknown';
      }
      const name=historyTitle(row.title);
      result.push({session:join(instance,'workers',row.session,'store.sqlite'),
        id:key,modified:Number(row.lastMessageAt),title:name && !/^Capsule [a-f0-9]{12}$/.test(name)?name:undefined});
    }
    return result;
  });
}

function location(json:unknown){
  check(typeof json==='string','invalid location');
  if(json==='null')return null;
  const {machine,folder}=decode(json);
  check(typeof machine==='string' && machine && typeof folder==='string' && folder && !folder.includes('\0'),'invalid location');
  return {machine,folder};
}

function agent(path:string,history=false){
  const {instance,sessionId}=locator(path);
  return snapshot(serverPath(instance),serverTables,({db,identity})=>{
    const rows=db.prepare(`SELECT agentThing,session,incarnation,seq,main,location,machine,busy,pending,active,run,wakeAt,
      lastMessageAt,answeredAt,"$v","location$v","run$v" FROM "pi.sessions.store:pi.sessions.agents" WHERE session=? LIMIT 2`).all(sessionId);
    check(rows.length===1,'unknown or ambiguous session');
    const a=rows[0],key=selection(instance,sessionId,a.main);
    check(a.$v===1 && a['location$v']===1 && a['run$v']===1 && typeof a.agentThing==='string','unsupported agent row');
    const thing=db.prepare(`SELECT kind,archivedAt,"$v" FROM "pi.things.store:pi.things.things"
      WHERE thing=?`).get(a.agentThing);
    check(thing && thing.$v===1 && thing.kind==='pi.sessions.agent','invalid session agent');
    check(thing.archivedAt===0,'archived session agent');
    const c=db.prepare(`SELECT location,run,archived,subagent,lastActivityAt,"$v","location$v","run$v"
      FROM "pi.sessions.store:pi.sessions.conversations" WHERE agentThing=? AND conversation=?`).get(a.agentThing,String(a.main));
    check(c && c.$v===1 && c['location$v']===1 && c['run$v']===1 && c.archived===0 && c.subagent===0,'invalid main conversation');
    check(a.busy===0 && a.pending===0 && a.active===0 && a.wakeAt===0 && decode(a.run).kind==='idle' &&
      decode(c.run).kind==='idle','session is busy or has pending work');

    const setting=db.prepare(`SELECT session,location,machine,name,"$v","location$v"
      FROM "pi.sessions.store:pi.sessions.settings" WHERE agentThing=? AND conversation=?`).get(a.agentThing,String(a.main));
    let desired=location(a.location);
    check(a.machine===(desired?.machine??''),'inconsistent agent location');
    if(setting){
      check(setting.session===sessionId && setting.name==='' && setting.$v===1 && setting['location$v']===1,'invalid main settings');
      const choice=decode(setting.location);
      check(choice.kind==='set' || choice.kind==='unset','unknown location choice');
      const own=choice.kind==='set'?location(JSON.stringify(choice.value)):null;
      check(setting.machine===(own?.machine??''),'inconsistent conversation location');
      desired=own??desired;
    }
    const actual=location(c.location);
    check(actual?.machine===desired?.machine && actual?.folder===desired?.folder,'location report is stale');
    const machine=actual && db.prepare(`SELECT kind,archivedAt,"$v" FROM "pi.things.store:pi.things.things"
      WHERE thing=?`).get(actual.machine);
    check(!machine || machine.$v===1,'unsupported machine record');
    const local=machine?.kind==='pi.environments.this-device' && machine.archivedAt===0;
    // Other sessions share this store. Bind the report fence and selected
    // rows, since unrelated commits also advance the store-wide sequence.
    const alternatives=history?db.prepare(`SELECT c.conversation,c.forked,c.run,c.lastActivityAt,c."$v",c."run$v",
      s.session,s.name,s."$v" AS settingsVersion FROM "pi.sessions.store:pi.sessions.conversations" c
      LEFT JOIN "pi.sessions.store:pi.sessions.settings" s
      ON s.agentThing=c.agentThing AND s.conversation=c.conversation
      WHERE c.agentThing=? AND c.conversation<>? AND c.archived=0 AND c.subagent=0
      ORDER BY c.lastActivityAt DESC,c.conversation LIMIT 257`).all(a.agentThing,a.main):[];
    const proof=JSON.stringify([identity,a,c,setting,machine,...alternatives]);
    const forks:number[]=[];
    let partial=alternatives.length>256;
    for(const row of alternatives.slice(0,256)){
      try{
        check(row.$v===1 && row['run$v']===1 && decode(row.run).kind==='idle');
        check(row.settingsVersion===null || row.settingsVersion===1 && row.session===sessionId && row.name==='');
        check(typeof row.conversation==='string' && /^[1-9]\d*$/.test(row.conversation));
        check(row.forked===0 || row.forked===1);
        forks.push(id(Number(row.conversation)));
      }catch{partial=true;}
    }
    return {key,main:Number(a.main),actual,local,proof,modified:Number(a.lastMessageAt),forks,partial};
  });
}

function physicalWorkspace(path:string,source:ReturnType<typeof agent>){
  const folder=source.actual?.folder;
  if(!source.local || !folder || !isAbsolute(folder) || folder===dirname(folder))return;
  const {instance}=locator(path);
  if(inside(folder,instance) || inside(instance,folder))return;
  try{
    if(realpathSync(folder)!==folder)return;
    const info=lstatSync(folder,{bigint:true});
    if(info.isDirectory())return {folder,identity:info.dev+':'+info.ino};
  }catch{/* The workspace can be unavailable while its history is intact. */}
}

function readStable<T>(path:string,history:boolean,roots:Set<string>|undefined,
  read:(source:Snapshot,before:ReturnType<typeof agent>)=>T){
  const before=agent(path,history);
  const directory=physicalWorkspace(path,before),workspace=directory?.folder;
  if(roots)check(workspace && roots.has(workspace),'outside selected workspace');
  const generation=()=>JSON.stringify([stamp(path),lstatSync(path+'-wal',{throwIfNoEntry:false})?stamp(path+'-wal'):null]);
  const initial=generation();
  const worker=snapshot(path,workerTables,source=>({
    identity:[source.identity,source.seq,source.next],value:read(source,before),
  }));
  const after=agent(path,history);
  if(before.proof!==after.proof || directory?.identity!==physicalWorkspace(path,after)?.identity ||
    initial!==generation())throw new SessionChangedError();
  const revision=createHash('sha256').update(JSON.stringify([path,before.proof,worker.identity,directory,initial])).digest('hex');
  return {id:before.key,revision,workspace,modified:before.modified,
    machine:before.actual?.machine,folder:before.actual?.folder,value:worker.value};
}

export function readMain(path:string,full:boolean,roots?:Set<string>){
  const {value,...meta}=readStable(path,false,roots,(source,before)=>full?readWorker(source,before.main):undefined);
  return {...meta,transcript:value && activeTranscript(value)};
}

export function readRoamHistory(path:string){
  const {id,workspace,value}=readStable(path,true,undefined,(source,before)=>{
    const result=readWorkerHistory(source,before.main,before.forks);
    return {...result,partial:before.partial || result.partial};
  });
  return {id,workspace,...value};
}

export function readRoamInputs(path:string){
  const {id,value}=readStable(path,false,undefined,(source,before)=>readWorkerInputs(source,before.main));
  return {id,...value};
}
