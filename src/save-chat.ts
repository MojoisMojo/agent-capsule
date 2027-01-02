import {missingWorkspaceNote,previousTurnNote,questionsOnlyNote,unansweredNote} from './save-boundary.ts';
import {selectRoamText} from './harnesses/pi-roam/archive.ts';
import type {SaveContent} from './save-options.ts';
import {codexLineageDescriptor} from './codex-lineage.ts';
import {desktopMessages} from './desktop-text.ts';
import {projectClaudeMessage} from './claude-checkpoint.ts';
import {claudeFromView} from './claude-import.ts';
import {codexExitIndex,foldResult,resultOutputBytes} from './fold-tool-result.ts';
import {dshAuthoredView} from './dsh-authored-view.ts';
import {groupCodexCalls} from './codex-calls.ts';
import {codexFromView,codexId,codexRecord,codexTeachingMessages} from './codex-rollout.ts';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from './sqlite.ts';
import {convertSessionRows} from './convert-stream.ts';
import {relocate} from './paths.ts';
import {portableWorkspace,resourceRoot} from './portable-paths.ts';
import {jsonLines} from './session-io.ts';
import {nativeBytes, storeSessionRows} from './native-objects.ts';
import type {SessionSnapshot} from './session-plane.ts';
import type {Store} from './store.ts';
import type {Image,RecordValue} from './types.ts';

export interface ProjectionOptions {
  protectText?:(text:string)=>string;
  content?:SaveContent;
  share?:boolean;
  leaf?:string;
  turns?:string;
  maxToolOutputBytes?:number;
}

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
function* piBranch(store:Store,image:SessionSnapshot,db:DatabaseSync,requestedLeaf?:string):Generator<RecordValue> {
  db.exec('CREATE TABLE entries(seq INTEGER PRIMARY KEY,id TEXT NOT NULL UNIQUE,parent TEXT,body TEXT NOT NULL); CREATE TABLE selected(seq INTEGER PRIMARY KEY); CREATE TABLE edits(id TEXT PRIMARY KEY,body TEXT);');
  const insert=db.prepare('INSERT INTO entries VALUES(?,?,?,?)');
  const native=jsonLines(nativeBytes(store,image));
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
export function* authoredMessages(store:Store,image:SessionSnapshot,db:DatabaseSync,leaf?:string):Generator<RecordValue>{
  switch(image.harness){
    case 'codex': yield* groupCodexCalls(codexTeachingMessages(jsonLines(nativeBytes(store,image)))); return;
    case 'claude': {
      const head=store.json<RecordValue>(image.view.header).agentGoClaude;
      const selected=head && typeof head==='object' && !Array.isArray(head)?head.sourceLeaf:undefined;
      yield* claudeTeaching(jsonLines(nativeBytes(store,image)),db,typeof selected==='string'?selected:undefined);
      return;
    }
    case 'pi': yield* piBranch(store,image,db,leaf); return;
    case 'dsh': for(const {message} of dshAuthoredView(store,image,db))yield message; return;
    case 't3code':
    case 'pi-roam': yield* visibleMessages(store,image); return;
    case 'antigravity':
      // The mirror reader emits only USER_EXPLICIT inputs and model/tool output.
      for(const id of image.view.messages)yield store.json<RecordValue>(id);
  }
}

function fields(source:RecordValue,names:string[]):RecordValue {
  return Object.fromEntries(names.filter(name=>source[name]!==undefined).map(name=>[name,source[name]]));
}

type TextSelection=Pick<ProjectionOptions,'share'|'content'|'leaf'>;

export function automaticTextShare(options:TextSelection){
  return options.share && options.content?.chat==='text' && options.content.turns===undefined;
}

// Buffer the current exchange on disk. A user can add several instructions
// while the agent works. Tool-only or aborted exchanges must not contribute
// messages, file references or global skills to an automatic text export.
function answeredText({rows,codex}:ReturnType<typeof sourceMessages>,db:DatabaseSync){
  db.exec('CREATE TABLE exchange(seq INTEGER PRIMARY KEY,turn INTEGER,body TEXT)');
  const add=db.prepare('INSERT INTO exchange(turn,body) VALUES(?,?)');
  const clear=db.prepare('DELETE FROM exchange');
  const read=db.prepare('SELECT turn,body FROM exchange ORDER BY seq');
  let total=0;
  function* messages(){
    let started=false,reply=false,answered=false;
    function* flush(){
      if(answered)for(const item of read.iterate())
        yield {turn:Number(item.turn),row:JSON.parse(String(item.body)) as RecordValue};
      clear.run();
      started=reply=answered=false;
    }
    for(const row of desktopMessages(rows)){
      if(row.role==='system')continue;
      if(row.role==='user'){
        if(reply&&!(codex&&row.teachingSteer===true))yield* flush();
        total++;
        if(!reduceMessage(row,'text'))continue;
        started=true;answered=false;
      }else if(!started)continue;
      else if(codex&&row.role==='abortedCodexTurn'){
        answered=false;
        yield* flush();
        continue;
      }else{
        reply=true;
        const calls=Array.isArray(row.content)&&(row.content as RecordValue[]).some(block=>block?.type==='toolCall');
        answered=row.role==='assistant'&&!calls&&!!reduceMessage(row,'text');
      }
      add.run(total,JSON.stringify(row));
    }
    yield* flush();
  }
  return {messages:messages(),get total(){return total;}};
}

function* numbered(rows:Iterable<RecordValue>){
  let turn=0;
  for(const row of desktopMessages(rows)){
    if(row.role==='user')turn++;
    yield {turn,row};
  }
}

export function selectedChat(store:Store,source:string,image:Image,options:ProjectionOptions,db:DatabaseSync) {
  const depth=options.content?.chat;
  const workspace=depth?image.cwd:portableWorkspace;
  if(!depth&&codexLineageDescriptor(store.json(image.view.header)))throw new Error('CODEX_LINEAGE projection requires a detached teaching session; inherited private archives are not selected teaching turns');
  const limit=depth?Number.MAX_SAFE_INTEGER:options.maxToolOutputBytes??16384, ranges=turnSelection(options.turns);
  if(!Number.isSafeInteger(limit)||limit<0)throw new Error('Invalid tool output byte limit');
  if(image.harness!=='pi'&&options.leaf)throw new Error('--leaf requires a Pi source');
  const mappings=depth?[]:portableMappings(image);
  const model=fields(store.json<RecordValue>(image.view.model),['provider','modelId','model','thinkingLevel','reasoningEffort']);
  const sourceHeader=store.json<RecordValue>(image.view.header);
  const header=fields(sourceHeader,depth==='text'?[]:['agentGoToolDialect']);
  // A later save --from may need the original bindings. Never copy prompts,
  // provider metadata or unrelated roots into a reduced conversation.
  const env=sourceHeader.agentGoEnvironment;
  if(options.content?.paths==='keep'&&env&&typeof env==='object'&&!Array.isArray(env))
    header.agentGoEnvironment=fields(env,['version','home','workspaceAlias']);
  const nativeExit=!depth&&image.harness==='codex'?codexExitIndex(db,jsonLines(nativeBytes(store,image))):undefined;
  const input=sourceMessages(store,image,db,options.leaf);
  const automatic=automaticTextShare(options)?answeredText(input,db):undefined;
  const interrupted=new Set<number>(),steered=new Set<number>();
  const selectedTurns:number[]=[],messages:string[]=[];
  db.exec('CREATE TABLE teaching(seq INTEGER PRIMARY KEY,turn INTEGER NOT NULL,body TEXT NOT NULL); CREATE INDEX teaching_turn ON teaching(turn,seq)');
  const insert=db.prepare('INSERT INTO teaching VALUES(?,?,?)');
  let turn=0,keep=false,terminal=false,folded=0,lastQuestion=false;
  const pending=new Map<string,RecordValue>();
  const complete=(intermediate=false)=>{
    if(keep&&(pending.size||!terminal&&!intermediate))throw new Error('Selected turn is not a closed user/assistant/tool checkpoint');
  };
  let previousUser=false;
  for(const item of automatic?.messages??numbered(input.rows)) {
    const {row}=item;
    if(row.role==='system')continue;
    if(row.role==='user'){
      const selected=!ranges.length||ranges.some(({first,last})=>item.turn>=first&&item.turn<=last);
      if(input.codex&&row.teachingSteer===true){
        // A partial reply before a steering input cannot close a window.
        delete row.teachingSteer;
        terminal=false;
        if(keep&&selected)steered.add(item.turn);
      }
      complete(steered.has(item.turn)||interrupted.has(turn)||!!automatic&&previousUser);
      turn=item.turn;terminal=false;
      keep=selected;
      if(keep)selectedTurns.push(turn);
    }
    previousUser=row.role==='user';
    if(!keep)continue;
    // A canceled task can precede another input, but cannot supply a
    // completed answer for --turns or stand in for a final checkpoint.
    if(input.codex&&row.role==='abortedCodexTurn'){
      if(!depth||ranges.length)throw new Error('Codex turn '+turn+' was interrupted. Choose completed turns with --turns.');
      interrupted.add(turn);
      terminal=lastQuestion=false;
      continue;
    }
    lastQuestion=row.role==='user' && (typeof row.content==='string'?!!row.content.trim():
      Array.isArray(row.content) && !!row.content.length && row.content.every(item=>item && typeof item==='object' && !Array.isArray(item) &&
        item.type==='text' && typeof item.text==='string' && !!item.text.trim()));
    if(!depth && image.harness==='codex' && row.teachingMedia)throw new Error('CODEX_TEACHING_MEDIA choose a text-only teaching checkpoint');
    let message=mappings.length?relocate(row,mappings) as RecordValue:row;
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
      const bytes=depth?0:resultOutputBytes(message);
      if(bytes>limit){
        message=foldResult(image.harness,call,message,bytes,workspace,header.agentGoToolDialect as RecordValue|undefined,nativeExit?.(id));
        folded++;
      }
      terminal=false;
    }else if(message.role!=='user')throw new Error('Unsupported selected message role '+message.role);
    if(depth==='text'||depth==='calls'){
      const reduced=reduceMessage(message,depth);
      if(!reduced)continue;
      if(depth==='text'&&options.protectText)
        for(const part of reduced.content as RecordValue[])part.text=options.protectText(String(part.text));
      message=reduced;
    }
    const body=JSON.stringify(message);
    insert.run(messages.length,turn,body);messages.push(store.put(Buffer.from(body)));
  }
  // A verified last question can stand alone in a private save or an
  // explicit selection. Automatic text shares only include answered exchanges.
  const unanswered=!!depth && keep && lastQuestion && !pending.size && image.notes.includes(unansweredNote);
  if(!unanswered)complete();
  if(automatic){
    turn=automatic.total;
    if(!selectedTurns.length){
      const hint=turn===1 && image.notes.includes(unansweredNote)
        ?'Use --turns 1 to share just the submitted question.'
        :'Wait for a reply or choose another session with cap sessions.';
      throw new Error('No answered text to share. '+hint);
    }
  }
  if(!messages.length||!selectedTurns.length||ranges.some(range=>range.last>turn))throw new Error('Turn selection lies outside the teaching session');
  const messagesFor=(turn?:number)=> (function*(){
    const rows=turn===undefined?db.prepare('SELECT body FROM teaching ORDER BY seq').iterate():
      db.prepare('SELECT body FROM teaching WHERE turn=? ORDER BY seq').iterate(turn);
    for(const row of rows)yield JSON.parse(String(row.body)) as RecordValue;
  })();
  const seed=createHash('sha256').update(JSON.stringify([source,selectedTurns,options.leaf??image.leafId??null,limit,...(depth?[depth]:[])])).digest('hex');
  const session=uuid(seed);
  function* nativeRows() {
    if(image.harness==='t3code'){
      yield {type:'thread',version:1,id:session};
      for(const row of messagesFor()){
        const text=(row.content as RecordValue[]).map(part=>part.text).join('\n');
        yield {type:'message',role:row.role,text,attachments:[]};
      }
      return;
    }
    if(image.harness==='antigravity'){
      let step_index=0;
      for(const message of messagesFor()){
        const user=message.role==='user';
        yield {step_index:step_index++,created_at:'2000-01-01T00:00:00.000Z',status:'DONE',
          source:user?'USER_EXPLICIT':'MODEL',type:user?'USER_INPUT':'PLANNER_RESPONSE',message};
      }
      return;
    }
    if(image.harness==='claude'){yield* claudeFromView(messagesFor(),workspace,session,[]);return;}
    if(image.harness==='codex'){
      if(!interrupted.size&&!steered.size){yield* codexFromView(messagesFor(),workspace,session,[]);return;}
      // Keep task boundaries in the rebuilt native log. A later text share
      // must still distinguish interrupted drafts from answered exchanges.
      let turn_id='';
      for(const [i,turn] of selectedTurns.entries()){
        const rows=codexFromView(messagesFor(turn),workspace,session,[]);
        const meta=rows.next().value;
        if(!i)yield meta!;
        if(unanswered&&turn===selectedTurns.at(-1)){yield* rows;return;}
        if(!steered.has(turn)){
          turn_id=codexId(session+'-turn-'+turn);
          yield codexRecord('event_msg',{type:'task_started',turn_id});
        }
        yield* rows;
        if(!steered.has(selectedTurns[i+1]))yield codexRecord('event_msg',interrupted.has(turn)
          ?{type:'turn_aborted',turn_id,reason:'interrupted'}:{type:'task_complete',turn_id,last_agent_message:null});
      }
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
        if(unanswered && turn===selectedTurns.at(-1) && row.type==='turn/end')data.reason={kind:'interrupted'};
        yield {...row,seq:sequence++,data:'turn' in data?{...data,turn:i+1}:data};
        if(i===0&&row.type==='step/start'&&data.step===1)
          yield {type:'request/header',seq:sequence++,time:0,data:{reason:'initial',header:{config:{provider:model.provider??'import',model:model.modelId??model.model??'import'}}}};
      }
    }
  }
  const native=storeSessionRows(store,nativeRows());
  const workflow={source,sourceTurns:turn,selectedTurns,foldedToolResults:folded};
  if(image.harness==='antigravity')header.capsuleAntigravity={id:session,workspace};
  return {native,workflow,view:{header:store.put(Buffer.from(JSON.stringify(header))),model:store.put(Buffer.from(JSON.stringify(model))),messages}};
}

// File references from text-only adapters stay in memory and are scoped to selected turns.
export function* referenceMessages(references:{turn:number;path:string}[],turns?:string){
  const ranges=turnSelection(turns);
  for(const {turn,path} of references)if(!ranges.length || ranges.some(r=>turn>=r.first && turn<=r.last))
    yield {role:'assistant',content:[{type:'toolCall',arguments:{path}}]};
}

export function* selectedMessages(messages:Iterable<RecordValue>,turns?:string){
  if(turns===undefined){yield* messages;return;}
  const ranges=turnSelection(turns);
  let turn=0;
  for(const row of desktopMessages(messages)){
    if(row.role==='user')turn++;
    if(ranges.some(({first,last})=>turn>=first&&turn<=last))yield row;
  }
}

function sourceMessages(store:Store,image:SessionSnapshot,db:DatabaseSync,leaf?:string){
  const inherited=codexLineageDescriptor(store.json(image.view.header));
  const rows=inherited?visibleMessages(store,image):authoredMessages(store,image,db,leaf);
  return {rows,codex:image.harness==='codex'&&!inherited};
}

// Select evidence before reducing the chat. A tool read on a discarded branch
// or turn must not grant access to a file in the exported workspace.
export function withEvidence<T>(store:Store,image:SessionSnapshot,options:TextSelection,run:(messages:Iterable<RecordValue>)=>T){
  const {leaf,content}=options,turns=content?.turns;
  if(automaticTextShare(options))return withTrajectory(db=>{
    const selection=answeredText(sourceMessages(store,image,db,leaf),db);
    return run((function*(){for(const {row} of selection.messages)yield row;})());
  });
  if(turns===undefined&&!leaf)return run(visibleMessages(store,image));
  return withTrajectory(db=>run(selectedMessages(sourceMessages(store,image,db,leaf).rows,turns)));
}

function* visibleMessages(store:Store,image:SessionSnapshot){
  const hidden=new Set([...image.view.hiddenUserRows??[],...image.view.summaryRows??[]]);
  for(const [i,id] of image.view.messages.entries())if(!hidden.has(i))yield store.json<RecordValue>(id);
}

// Rebuild a minimal envelope. Tool details, provider replay state and metadata
// can contain the entire output even after replacing the visible text.
function reduceMessage(row:RecordValue,depth:'text'|'calls'):RecordValue|undefined {
  if(row.role==='toolResult'){
    if(depth==='text')return;
    return {...fields(row,['role','toolName','toolCallId','timestamp','isError']),content:[{type:'text',text:'[omitted]'}]};
  }
  const parts=typeof row.content==='string'?[{type:'text',text:row.content}]:row.content;
  if(!Array.isArray(parts))return;
  const content:RecordValue[]=[];
  for(const block of parts){
    if(!block||typeof block!=='object'||Array.isArray(block))continue;
    if(block.type==='text'&&typeof block.text==='string'&&block.text.trim())content.push({type:'text',text:block.text});
    if(depth==='calls'&&row.role==='assistant'&&block.type==='toolCall')
      content.push(fields(block,['type','id','name','arguments','namespace','thoughtSignature']));
  }
  if(!content.length)return;
  return {role:row.role,content,...(content.some(b=>b.type==='toolCall')?{stopReason:'toolUse'}:{})};
}

export function projectChat(store:Store,source:string,image:Image,content:SaveContent,leaf?:string,share=false,protectText?:ProjectionOptions['protectText']):Image {
  if(image.harness==='t3code'){
    if(content.chat!=='text')throw new Error('T3 Code logical threads support only -c text');
    if(!content.turns&&!leaf&&!share)return {...image,parent:undefined};
  }
  if(image.harness==='pi-roam')return selectRoamText(store,image,turnSelection(content.turns),protectText);
  if(content.chat==='full'&&content.turns===undefined&&!leaf)return image;
  const selected=withTrajectory(db=>selectedChat(store,source,image,{content,turns:content.turns,leaf,share,protectText},db));
  const notices=[missingWorkspaceNote,previousTurnNote,questionsOnlyNote];
  if(selected.workflow.selectedTurns.at(-1)===selected.workflow.sourceTurns)notices.push(unansweredNote);
  return {...image,...selected,leafId:undefined,artifacts:undefined,nativeExtensions:undefined,
    notes:image.harness==='t3code'?[...image.notes,'Text selection omits activity records and attachment files.']:notices.filter(note=>image.notes.includes(note)),
    parent:undefined,branch:undefined,externalServices:undefined};
}

export function portableMappings(image:Image){
  const mappings:[string,string][]=[[image.cwd,portableWorkspace]];
  if(image.resourceRoot && image.resourceRoot!==image.cwd)mappings.push([image.resourceRoot,resourceRoot]);
  return mappings;
}
export function withTrajectory<T>(run:(db:DatabaseSync)=>T){
  const temp=mkdtempSync(join(tmpdir(),'capsule-save-'));
  try{
    const db=new DatabaseSync(join(temp,'trajectory.sqlite'));
    try{
      db.exec('PRAGMA temp_store=FILE; PRAGMA cache_size=-2048; PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF; BEGIN');
      return run(db);
    }finally{db.close();}
  }finally{rmSync(temp,{recursive:true,force:true});}
}
