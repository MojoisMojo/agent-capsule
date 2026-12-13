import {requireReceiver} from './harnesses/catalog.ts';
import {codexLineageDescriptor} from './codex-lineage.ts';
import {desktopMessages} from './desktop-text.ts';
import {projectClaudeMessage} from './claude-checkpoint.ts';
import {claudeFromView} from './claude-import.ts';
import {codexExitIndex,foldResult,resultOutputBytes} from './fold-tool-result.ts';
import {dshAuthoredView} from './dsh-authored-view.ts';
import {groupCodexCalls} from './codex-calls.ts';
import {codexFromView,codexTeachingMessages} from './codex-rollout.ts';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from './sqlite.ts';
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

// Claude request archives contain provider-expanded context and omitted siblings.
// Only ordinary user/assistant records on the selected ancestry can teach a turn.
function* claudeTeaching(rows:Iterable<RecordValue>,db:DatabaseSync,selectedLeaf?:string):Generator<RecordValue>{
  db.exec('CREATE TABLE transcript(seq INTEGER PRIMARY KEY,id TEXT UNIQUE,parent TEXT,body TEXT); CREATE TABLE path(seq INTEGER PRIMARY KEY)');
  const add=db.prepare('INSERT INTO transcript(id,parent,body) VALUES(?,?,?)');
  let leaf='';
  for(const row of rows){
    if(row.isSidechain || typeof row.uuid!=='string' || !(row.parentUuid===null || typeof row.parentUuid==='string'))continue;
    add.run(row.uuid,row.parentUuid,JSON.stringify(row));
    if(row.type==='assistant'||row.type==='user')leaf=row.uuid;
  }
  const get=db.prepare('SELECT seq,parent FROM transcript WHERE id=?'),keep=db.prepare('INSERT INTO path VALUES(?)');
  if(selectedLeaf)leaf=selectedLeaf;
  let before=Infinity;
  while(leaf){
    const record=get.get(leaf);
    if(!record || Number(record.seq)>=before)throw new Error('Incomplete Claude teaching ancestry');
    before=Number(record.seq);keep.run(before);leaf=String(record.parent??'');
  }
  const pending=new Map<string,string>();
  for(const record of db.prepare('SELECT body FROM transcript JOIN path USING(seq) ORDER BY seq').iterate()){
    const row=JSON.parse(String(record.body));
    if(row.type!=='user' && row.type!=='assistant' || row.isMeta || row.isCompactSummary || row.isApiErrorMessage)continue;
    const message=row.message;
    const content=Array.isArray(message.content)?message.content.filter((b:RecordValue)=>!['thinking','redacted_thinking'].includes(String(b.type))):message.content;
    const projected:RecordValue[]=[];
    projectClaudeMessage({...message,content},pending,m=>projected.push(m));
    yield* projected;
  }
  if(pending.size)throw new Error('Incomplete Claude teaching tool history');
}

/** Read authored messages on the selected branch without materializing another capsule. */
export function* authoredMessages(store:Store,image:Image,db:DatabaseSync,leaf?:string):Generator<RecordValue>{
  const bytes=function*(){for(const segment of image.native)yield* verifiedObjectBuffers(store.objectPath(segment),segment);};
  switch(image.harness){
    case 'codex': yield* groupCodexCalls(codexTeachingMessages(jsonLines(bytes()))); return;
    case 'claude': {
      const head=store.json<RecordValue>(image.view.header).agentGoClaude;
      const selected=head && typeof head==='object' && !Array.isArray(head)?head.sourceLeaf:undefined;
      yield* claudeTeaching(jsonLines(bytes()),db,typeof selected==='string'?selected:undefined);
      return;
    }
    case 'pi': yield* piBranch(store,image,db,leaf); return;
    case 'dsh': for(const {message} of dshAuthoredView(store,image,db))yield message; return;
    case 'antigravity':
      // The mirror reader emits only USER_EXPLICIT inputs and model/tool output.
      for(const id of image.view.messages)yield store.json<RecordValue>(id);
  }
}

function fields(source:RecordValue,names:string[]):RecordValue {
  return Object.fromEntries(names.filter(name=>source[name]!==undefined).map(name=>[name,source[name]]));
}

function saveTemplate(store:Store,selector:string,options:DistillOptions,db:DatabaseSync) {
  const source=store.resolve(selector),image=store.image(source);
  if(codexLineageDescriptor(store.json(image.view.header)))throw new Error('CODEX_LINEAGE distill requires a detached teaching session; inherited private archives are not selected teaching turns');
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
  const nativeExit=image.harness==='codex'?codexExitIndex(db,jsonLines(codexRows())):undefined;
  const input=authoredMessages(store,image,db,options.leaf);
  const selectedTurns:number[]=[],messages:string[]=[];
  db.exec('CREATE TABLE teaching(seq INTEGER PRIMARY KEY,turn INTEGER NOT NULL,body TEXT NOT NULL); CREATE INDEX teaching_turn ON teaching(turn,seq)');
  const insert=db.prepare('INSERT INTO teaching VALUES(?,?,?)');
  let turn=0,keep=false,terminal=false,folded=0;
  const pending=new Map<string,RecordValue>();
  const complete=()=>{if(keep&&(!terminal||pending.size))throw new Error('Selected turn is not a closed user/assistant/tool checkpoint');};
  for(const row of desktopMessages(input)) {
    if(row.role==='system')continue;
    if(row.role==='user'){
      complete();turn++;terminal=false;
      keep=!ranges.length||ranges.some(({first,last})=>turn>=first&&turn<=last);
      if(keep)selectedTurns.push(turn);
    }
    if(!keep)continue;
    if(image.harness==='codex' && row.teachingMedia)throw new Error('CODEX_TEACHING_MEDIA choose a text-only teaching checkpoint');
    let message=relocate(row,mappings) as RecordValue;
    if(message.role==='assistant'){
      const calls=Array.isArray(message.content)?(message.content as RecordValue[]).filter(block=>block.type==='toolCall'):[];
      if(pending.size)throw new Error('Assistant response precedes outstanding tool results');
      for(const call of calls){
        if(typeof call.id!=='string'||pending.has(call.id))throw new Error('Invalid tool call identity in selected turn');
        pending.set(call.id,call);
      }
      terminal=!pending.size;
    }else if(message.role==='toolResult'){
      const id=String(message.toolCallId),call=pending.get(id);
      if(!call)throw new Error('Missing historical call for selected tool result');
      pending.delete(id);
      const bytes=resultOutputBytes(message);
      if(bytes>limit){
        message=foldResult(image.harness,call,message,bytes,workspace,header.agentGoToolDialect as RecordValue|undefined,nativeExit?.(id));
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
    if(image.harness==='claude'){yield* claudeFromView(messagesFor(),workspace,session,[]);return;}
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
      const rows=convertSessionRows(i===0?{effectiveSystem:''}:{},messagesFor(turn),model,'dsh',workspace,session+'/'+turn,[]);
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
  requireReceiver(store.image(store.resolve(selector)).harness);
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
