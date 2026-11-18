import {groupCodexCalls} from './codex-calls.ts';
import {codexFromView,codexTeachingMessages} from './codex-rollout.ts';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {convertSessionRows} from './convert-stream.ts';
import {relocate} from './paths.ts';
import {jsonLines,verifiedObjectBuffers} from './session-io.ts';
import {withStoreActivity} from './store-activity.ts';
import {Store} from './store.ts';
import {filterTree,skillResources,workspaceFilter,type WorkspaceMode} from './workspace-mode.ts';
import type {Image,RecordValue} from './types.ts';

export interface DistillOptions {
  ref?:string;
  workspaceMode?:WorkspaceMode;
  include?:string[];
  leaf?:string;
  turns?:string;
  maxToolOutputBytes?:number;
}

const workspace='/agent-go/workspace';
const resourceRoot='/agent-go/resources';
const uuid=(s:string)=>[s.slice(0,8),s.slice(8,12),'4'+s.slice(13,16),'8'+s.slice(17,20),s.slice(20,32)].join('-');

function turnSelection(expression?:string) {
  if(expression===undefined)return [];
  return expression.split(',').map(part=>{
    const match=/^([1-9]\d*)(?:-([1-9]\d*))?$/.exec(part);
    if(!match)throw new Error('Expected one-based turn windows such as 1,3-5');
    const first=Number(match[1]),last=Number(match[2]??match[1]);
    if(!Number.isSafeInteger(last)||first>last)throw new Error('Invalid turn window');
    return {first,last};
  });
}

/** The source Pi branch is walked on disk. Summary prose and non-conversation entries
 * are excluded because their contents can describe a branch or turn outside the selection. */
function* piBranch(store:Store,image:Image,db:DatabaseSync,requestedLeaf?:string):Generator<RecordValue> {
  db.exec('CREATE TABLE entries(seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,parent TEXT,body TEXT NOT NULL); CREATE TABLE selected(seq INTEGER PRIMARY KEY); CREATE TABLE edits(id TEXT PRIMARY KEY,body TEXT);');
  const insert=db.prepare('INSERT INTO entries VALUES(?,?,?,?)');
  const chunks=function*(){for(const id of image.native)yield* verifiedObjectBuffers(store.objectPath(id),id);};
  const native=jsonLines(chunks());
  const head=native.next().value;
  if(head?.type!=='session'||head.version!==3)throw new Error('Unsupported Pi session format');
  let tail:string|undefined,index=0;
  for(const entry of native){
    if(typeof entry.id!=='string'||!(entry.parentId===null||typeof entry.parentId==='string'))throw new Error('Malformed Pi branch identity');
    tail=entry.id;insert.run(++index,tail!,entry.parentId,JSON.stringify(entry));
  }
  let leaf=requestedLeaf??image.leafId??tail,max=index+1;
  const find=db.prepare('SELECT seq,parent FROM entries WHERE id=?'),select=db.prepare('INSERT INTO selected VALUES(?)');
  while(leaf){
    const record=find.get(leaf);
    if(!record||Number(record.seq)>=max)throw new Error('Selected Pi leaf has a missing or cyclic parent');
    max=Number(record.seq);select.run(max);leaf=record.parent as string|null??undefined;
  }
  const path=()=>db.prepare('SELECT body FROM entries JOIN selected USING(seq) ORDER BY seq').iterate();
  const edit=db.prepare('INSERT OR REPLACE INTO edits VALUES(?,?)');
  for(const record of path()){
    const entry=JSON.parse(String(record.body));
    if(entry.type==='context_edit')edit.run(entry.targetId,JSON.stringify(entry.replacement));
  }
  const replacement=db.prepare('SELECT body FROM edits WHERE id=?');
  for(const record of path()){
    const entry=JSON.parse(String(record.body));
    if(entry.type!=='message')continue;
    const value=replacement.get(entry.id);
    if(value){
      const edit=JSON.parse(String(value.body));
      if(edit===null)continue;
      if(!('content' in edit))throw new Error('Invalid Pi context edit');
      entry.message.content=typeof edit.content==='string'&&entry.message.role!=='user'?[{type:'text',text:edit.content}]:edit.content;
    }
    yield entry.message;
  }
}

/** DSH projects runtime context into role=user. Resolve genuine user turns from
 * current native surface nodes, using the pinned text projection for identity. */
function* dshTeaching(store:Store,image:Image,db:DatabaseSync):Generator<RecordValue> {
  db.exec('CREATE TABLE surface(seq INTEGER PRIMARY KEY,position INTEGER UNIQUE,author TEXT,digest TEXT); CREATE INDEX surface_user ON surface(digest,author)');
  const index=db.prepare('INSERT INTO surface VALUES(?,?,?,?)'),position=db.prepare('SELECT position FROM surface WHERE seq=?');
  const remove=db.prepare('DELETE FROM surface WHERE position BETWEEN ? AND ?');
  const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
  const text=(content:unknown)=>typeof content==='string'?content:Array.isArray(content)?content.filter(b=>b?.type==='text').map(b=>b.text).join(''):undefined;
  const bytes=function*(){for(const id of image.native)yield* verifiedObjectBuffers(store.objectPath(id),id);};
  let end=0;
  for(const row of jsonLines(bytes())){
    if(!row.surfaceOp)continue;
    let order=++end;
    if(row.surfaceOp!=='append'){
      const a=position.get(row.surfaceOp.startSeq),b=position.get(row.surfaceOp.endSeq);
      if(!a||!b||Number(a.position)>Number(b.position))throw new Error('Cannot resolve DSH teaching surface replacement');
      order=Number(a.position);remove.run(a.position,b.position);
    }
    const message=row.data?.message??row.data;
    const value=row.type==='user/message'?text(message?.content):undefined;
    const author=row.type==='user/message'&&message?.source?.kind==='user'?'user':'host';
    index.run(row.seq,order,author,value===undefined?null:hash(value));
  }
  const authors=db.prepare('SELECT DISTINCT author FROM surface WHERE digest=?');
  for(const id of image.view.messages){
    const row=store.json<RecordValue>(id);
    if(row.role==='user'){
      const value=text(row.content);
      if(value===undefined)throw new Error('Unsupported DSH teaching user content');
      const possible=authors.all(hash(value));
      if(!possible.some(record=>record.author==='user'))continue;
      if(possible.some(record=>record.author!=='user'))throw new Error('Ambiguous DSH user and runtime-context provenance');
    }
    yield row;
  }
}

function fields(source:RecordValue,names:string[]):RecordValue {
  return Object.fromEntries(names.filter(name=>source[name]!==undefined).map(name=>[name,source[name]]));
}

function saveTemplate(store:Store,selector:string,options:DistillOptions,db:DatabaseSync) {
  const source=store.resolve(selector),image=store.image(source);
  const expected=options.ref?store.readRef(options.ref):undefined;
  const mode=options.workspaceMode??'skeleton',included=workspaceFilter(mode,options.include);
  const limit=options.maxToolOutputBytes??16384, ranges=turnSelection(options.turns);
  if(!Number.isSafeInteger(limit)||limit<0)throw new Error('Invalid tool output byte limit');
  if(image.harness!=='pi'&&options.leaf)throw new Error('--leaf requires a Pi source');
  const mappings:[string,string][]=[[image.cwd,workspace]];
  if(image.resourceRoot && image.resourceRoot!==image.cwd)mappings.push([image.resourceRoot,resourceRoot]);
  const model=fields(store.json<RecordValue>(image.view.model),['provider','modelId','model','thinkingLevel','reasoningEffort']);
  const header=fields(store.json<RecordValue>(image.view.header),['agentGoToolDialect']);
  const codexRows=function*(){for(const segment of image.native)yield* verifiedObjectBuffers(store.objectPath(segment),segment);};
  const input=image.harness==='codex'?groupCodexCalls(codexTeachingMessages(jsonLines(codexRows()))):
    image.harness==='pi'?piBranch(store,image,db,options.leaf):dshTeaching(store,image,db);
  const selectedTurns:number[]=[],messages:string[]=[];
  db.exec('CREATE TABLE teaching(seq INTEGER PRIMARY KEY,turn INTEGER NOT NULL,body TEXT NOT NULL); CREATE INDEX teaching_turn ON teaching(turn,seq)');
  const insert=db.prepare('INSERT INTO teaching VALUES(?,?,?)');
  let turn=0,keep=false,terminal=false,folded=0;
  const pending=new Set<string>();
  const complete=()=>{if(keep&&(!terminal||pending.size))throw new Error('Selected turn is not a closed user/assistant/tool checkpoint');};
  for(const row of input) {
    if(row.role==='system')continue;
    if(row.role==='user'){
      complete();turn++;terminal=false;
      keep=!ranges.length||ranges.some(({first,last})=>turn>=first&&turn<=last);
      if(keep)selectedTurns.push(turn);
    }
    if(!keep)continue;
    let message=relocate(row,mappings) as RecordValue;
    if(message.role==='assistant'){
      const calls=Array.isArray(message.content)?(message.content as RecordValue[]).filter(block=>block.type==='toolCall'):[];
      if(pending.size)throw new Error('Assistant response precedes outstanding tool results');
      for(const call of calls){
        if(typeof call.id!=='string'||pending.has(call.id))throw new Error('Invalid tool call identity in selected turn');
        pending.add(call.id);
      }
      terminal=!pending.size;
    }else if(message.role==='toolResult'){
      if(!pending.delete(String(message.toolCallId)))throw new Error('Missing historical call for selected tool result');
      const bytes=Buffer.byteLength(JSON.stringify([message.content,message.details??null]));
      if(bytes>limit){
        const details=message.details as RecordValue|null;
        const exit:RecordValue=details&&typeof details.exitCode==='number'?{exitCode:details.exitCode}:{};
        message={...fields(message,['role','toolCallId','toolName','isError','timestamp']),
          content:[{type:'text',text:'[Agent Go folded '+bytes+' bytes of historical tool output]'}],details:{...exit,foldedBytes:bytes}};
        folded++;
      }
      terminal=false;
    }else if(message.role!=='user')throw new Error('Unsupported selected message role '+message.role);
    const body=JSON.stringify(message);
    insert.run(messages.length,turn,body);messages.push(store.put(Buffer.from(body)));
  }
  complete();
  if(!selectedTurns.length||ranges.some(range=>range.last>turn))throw new Error('Turn selection lies outside the teaching session');
  const messagesFor=(turn?:number)=> (function*(){
    const rows=turn===undefined?db.prepare('SELECT body FROM teaching ORDER BY seq').iterate():
      db.prepare('SELECT body FROM teaching WHERE turn=? ORDER BY seq').iterate(turn);
    for(const row of rows)yield JSON.parse(String(row.body)) as RecordValue;
  })();
  const seed=createHash('sha256').update(JSON.stringify([source,selectedTurns,options.leaf??image.leafId??null,limit])).digest('hex');
  const session=uuid(seed);
  function* nativeRows() {
    if(image.harness==='codex'){
      yield* codexFromView(messagesFor(),workspace,session,[]);
      return;
    }
    if(image.harness==='pi'){
      for(const row of convertSessionRows({},messagesFor(),model,'pi',workspace,session,[])){
        if(row.type==='message'){row.id=uuid(String(row.id));if(row.parentId)row.parentId=uuid(String(row.parentId));}
        yield row;
      }
      return;
    }
    let sequence=0;
    for(const [i,turn] of selectedTurns.entries()){
      const rows=convertSessionRows({},messagesFor(turn),model,'dsh',workspace,session+'/'+turn,[]);
      for(const row of rows){
        if(row.type==='session'){if(i===0)yield {...row,id:session};continue;}
        const data=row.data as RecordValue;
        const message=(row.type==='user/message'?data:data.message) as RecordValue|undefined;
        if(message && typeof message.id==='string')message.id=uuid(message.id);
        yield {...row,seq:sequence++,data:'turn' in data?{...data,turn:i+1}:data};
        if(i===0&&row.type==='step/start'&&data.step===1)
          yield {type:'request/header',seq:sequence++,time:0,data:{reason:'initial',header:{config:{provider:model.provider??'import',model:model.modelId??model.model??'import'}}}};
      }
    }
  }
  const native:string[]=[];let segment='',bytes=0;
  for(const row of nativeRows()){
    const line=JSON.stringify(row)+'\n',size=Buffer.byteLength(line);
    if(segment && bytes+size>1024*1024){native.push(store.put(Buffer.from(segment)));segment='';bytes=0;}
    segment+=line;bytes+=size;
  }
  if(segment)native.push(store.put(Buffer.from(segment)));
  const resources=skillResources(store,image.workspace,image.resources);
  const workflow={source,sourceTurns:turn,selectedTurns,foldedToolResults:folded};
  const template:Image={
    kind:'image',version:1,harness:image.harness,harnessVersion:image.harnessVersion,platform:image.platform,
    cwd:workspace,workspaceMode:mode,workspace:filterTree(store,image.workspace,included,mappings),
    ...(resources?{resourceRoot,resources:filterTree(store,resources,()=>true,mappings)}:{}),native,view:{header:store.put(Buffer.from(JSON.stringify(header))),model:store.put(Buffer.from(JSON.stringify(model))),messages},
    workflow,redactions:{count:0,excluded:[]},notes:['Teaching turns replay in selection order on a fresh native session branch.'],
  };
  const id=store.putJson(template);store.reachable(id);
  if(options.ref)store.publish(options.ref,id,expected);
  return {image:id,...workflow};
}

export function distill(store:Store,selector:string,options:DistillOptions={}) {
  return withStoreActivity(store.root,()=>{
    const temp=mkdtempSync(join(tmpdir(),'agent-go-distill-'));
    try{
      const db=new DatabaseSync(join(temp,'trajectory.sqlite'));
      try{
        db.exec('PRAGMA temp_store=FILE; PRAGMA cache_size=-2048; PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; BEGIN');
        return saveTemplate(store,selector,options,db);
      }finally{db.close();}
    }finally{rmSync(temp,{recursive:true,force:true});}
  });
}
