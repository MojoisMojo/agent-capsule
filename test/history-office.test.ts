import {afterEach,beforeEach,expect,test} from 'bun:test';
import {gunzipSync} from 'node:zlib';
import {importHistory} from '../src/history/transfer.ts';
import {receiveHistory} from '../src/history/ssh.ts';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from '../src/sqlite.ts';
import {digest} from '../src/history/messages.ts';
import {searchHistory} from '../src/history/search.ts';
import {historyStatus} from '../src/history/status.ts';

let home:string,root:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'office-'));
  home=join(root,'history-home');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
function run(...args:string[]){
  return spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,[join(import.meta.dir,'../lib/cli.js'),...args,'--json'],
    {cwd:root,encoding:'utf8',env:{HOME:root,USERPROFILE:root,CAPSULE_HOME:home,PATH:''}});
}
function cli(...args:string[]){
  const r=run(...args);
  if(r.status!==0)throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
function write(file:string,rows:unknown[]){
  writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n'));
}
function sql(file:string,statement:string){
  const db=new DatabaseSync(file);
  try{db.exec(statement);}finally{db.close();}
}
const find=(term:string,opts={})=>searchHistory(term?[term]:[],opts,home).items;
const scan=(client:string,...rest:string[])=>cli('recall','--local','--harness',client,...rest);
function buddy(){
  const app=join(root,'.workbuddy'),project=join(app,'projects','budget');
  mkdirSync(project,{recursive:true});
  const file=join(app,'workbuddy.db');
  sql(file,`CREATE TABLE sessions(id TEXT,user_id TEXT,deleted_at INTEGER,is_playground INTEGER DEFAULT 0,
    transport TEXT DEFAULT 'local',status TEXT DEFAULT 'completed');
    INSERT INTO sessions(id,user_id,deleted_at) VALUES ('one','first',-1),('two','second',NULL),('gone','first',1),('old','first',NULL);
    UPDATE sessions SET status='archived' WHERE id='old';`);
  for(const id of ['two','gone','old','stray'])write(join(project,id+'.jsonl'),[
    {sessionId:id,id:'a',type:'message',role:'user',content:'other '+id}]);
  const path=join(project,'one.jsonl');
  const user={sessionId:'one',type:'message',timestamp:Date.UTC(2026,5),role:'user',cwd:'demo/budget',
    content:[{type:'input_text',text:'<user_query>预算</user_query>'},{type:'file',text:'HIDDEN'}]};
  write(path,[{...user,id:'a'},{...user,id:'b',parentId:'a',role:'assistant',content:'HIDDEN old reply'},
    {id:'c',type:'reasoning',parentId:'a',content:'HIDDEN'},
    {id:'d',parentId:'c',type:'function_call_result',content:'HIDDEN'},
    {...user,role:'assistant',id:'e',parentId:'d',content:[{type:'output_text',text:'答复'}]},
    {...user,id:'f',parentId:'e',timestamp:'unknown'},{type:'ai-title',aiTitle:'HIDDEN'}]);
  return {path,file};
}
test('WorkBuddy selects one account, reads the active branch and preserves unrelated history on refresh',()=>{
  const {file,path}=buddy();
  sql(file,"ALTER TABLE sessions ADD COLUMN title TEXT; UPDATE sessions SET title='Budget' WHERE id='one'");
  const ids=['first','second'].map(s=>digest('workbuddy',s).slice(0,12));
  const choice=run('recall','--local','--harness','workbuddy','--profile','000000000000');
  expect(choice.status).toBe(1);
  expect(choice.stderr).toContain(ids[0]);
  expect(choice.stderr).not.toMatch(/first|second|预算/);
  const original=readFileSync(file);
  const first=()=>scan('workbuddy','--profile',ids[0]);
  expect(first().sources[0].clients.workbuddy).toMatchObject({sessions:1,messages:3,partial:1});
  expect(readFileSync(file)).toEqual(original);
  expect(find('other')).toEqual([]);
  expect(find('HIDDEN')).toEqual([]);
  expect(find('预算')).toHaveLength(2);
  expect(find('')[0].title).toBe('Budget');
  expect(cli('history','预算','--since','2026-01-01','--role','user','--harness','workbuddy').items).toHaveLength(1);
  expect(find('',{session:find('预算')[0].id}).map(m=>m.text)).toEqual(['预算','答复','预算']);
  expect(find('预算').filter(row=>row.time===null)).toHaveLength(1);
  scan('workbuddy','--profile',ids[1]);
  expect(historyStatus(home).status).toBe('scoped');
  cli('recall','--local');
  expect(find('other')).toHaveLength(1);
  expect(find('预算')).toHaveLength(2);
  writeFileSync(path,'{"private":');
  expect(run('recall','--local','--harness','workbuddy','--profile',ids[0]).status).toBe(1);
  expect(find('预算')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE id='one'; UPDATE sessions SET deleted_at=NULL WHERE id='gone'");
  first();
  expect(find('预算')).toHaveLength(0);
  expect(find('other')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE user_id='first'");
  first();
  expect(find('other')).toHaveLength(1);
});
test('WorkBuddy retires multiple conversations in one refresh after FTS5 deletes',()=>{
  const {file}=buddy();
  sql(file,`UPDATE sessions SET deleted_at=NULL WHERE id='gone';
    INSERT INTO sessions(id,user_id) VALUES ('stray','first');`);
  // Multiple messages per deleted chat exercise FTS5's 64-bit deletion markers.
  for(const sessionId of ['one','gone']){
    write(join(root,'.workbuddy','projects','budget',sessionId+'.jsonl'),[
      {sessionId,id:'a',type:'message',role:'user',content:'obsolete '+sessionId},
      {sessionId,id:'b',parentId:'a',type:'message',role:'assistant',content:'reply '+sessionId},
    ]);
  }
  const refresh=()=>scan('workbuddy','--profile',digest('workbuddy','first').slice(0,12));
  refresh();
  expect(find('obsolete')).toHaveLength(2);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE id IN ('one','gone')");
  refresh();
  expect(find('obsolete')).toHaveLength(0);
  expect(find('other stray')).toHaveLength(1);
});
test('WorkBuddy keeps local chats started without a project and still excludes inactive or cloud sessions',()=>{
  const {file,path}=buddy();
  sql(file,`UPDATE sessions SET is_playground=1;
    INSERT INTO sessions(id,user_id,transport,is_playground) VALUES ('remote','first','cloud',1);`);
  write(join(root,'.workbuddy','projects','budget','remote.jsonl'),[
    {sessionId:'remote',id:'a',type:'message',role:'user',content:'other remote'}]);
  write(path,[{sessionId:'one',id:'a',type:'message',role:'user',content:'临时对话'}]);
  const profile=digest('workbuddy','first').slice(0,12);
  for(let i=0;i<2;i++){
    expect(scan('workbuddy','--profile',profile).sources[0].clients.workbuddy).toMatchObject({sessions:1,messages:1});
    expect(find('临时对话')).toHaveLength(1);
    expect(find('other')).toEqual([]);
  }
});
test('an office selection cannot silently fall back to native scans, SSH or a symlink',()=>{
  const {path}=buddy();
  const target=join(root,'elsewhere');
  write(target,[{sessionId:'one',id:'a',type:'message',role:'user',content:'outside'}]);
  rmSync(path);
  symlinkSync(target,path);
  const id=digest('workbuddy','first').slice(0,12);
  for(const flags of [['--local','--profile',id],['--host','unused'],['--local','--host','unused'],['--profile',id]]){
    expect(run('recall','--harness','workbuddy',...flags).status).toBe(1);
  }
  expect(historyStatus(home).hasHistory).toBeFalse();
});

const load=(file:string,client='qwenwork',...rest:string[])=>cli('recall','import',file,'--harness',client,...rest);
test('WorkBuddy keeps both sides of compaction and ignores attachments, summaries and failed replies',()=>{
  const file=join(root,'example.jsonl');
  const message={sessionId:'example',type:'message',role:'user'};
  const compact={providerData:{agent:'compact'}};
  write(file,[
    {...message,id:'a',content:[{type:'input_text',text:'读一下 @notes.md'},
      {type:'input_text',text:'<system-reminder>\nHIDDEN\n</system-reminder>'}]},
    {...message,role:'assistant',id:'b',parentId:'a',content:'收到'},
    {...message,id:'c',parentId:'b',content:'HIDDEN request',...compact},
    {...message,role:'assistant',id:'d',parentId:'c',content:'HIDDEN summary',...compact},
    {...message,id:'e',parentId:'d',content:[{type:'input_image',text:'HIDDEN'},
      {type:'input_text',text:'描述图片'}]},
    {...message,role:'assistant',id:'f',parentId:'e',content:'HIDDEN error',providerData:{error:true}},
  ]);
  expect(load(file,'workbuddy')).toMatchObject({imported:1,messages:3,partial:1});
  const rows=find('',{session:find('图片')[0].id});
  expect(rows.map(row=>row.text)).toEqual(['读一下 @notes.md','收到','描述图片']);
  expect(rows[0].gaps).toContain('incomplete-log');
  expect(find('HIDDEN')).toHaveLength(0);
});
test('WorkBuddy desktop follows logical parents across compactions and keeps only submitted text',()=>{
  const file=join(root,'desktop.jsonl');
  const user={sessionId:'desk',type:'message',role:'user'};
  const answer={...user,role:'assistant'};
  const compact={...user,providerData:{isCompactInternal:true,isCompacted:true,isSummary:false},
    content:'<cb_summary>HIDDEN</cb_summary>'};
  write(file,[
    {...user,id:'a',content:[{type:'input_text',text:'<system-reminder>HIDDEN</system-reminder>\n<user_query>看一下配色</user_query>'},
      {type:'image_blob_ref'},{type:'input_text',text:'<image_local_path>HIDDEN</image_local_path>'}]},
    {...answer,id:'b',parentId:'a',content:'暖色'},
    {...compact,id:'c',logicalParentId:'b'},
    {...user,id:'d',parentId:'c',content:'<user_query>换成冷色</user_query>'},
    {...answer,id:'e',parentId:'d',content:'好的'},
    {...compact,id:'f',logicalParentId:'e'},
  ]);
  expect(load(file,'workbuddy')).toMatchObject({imported:1,messages:4,partial:0});
  expect(find('',{session:find('配色')[0].id}).map(m=>m.text)).toEqual(['看一下配色','暖色','换成冷色','好的']);
  expect(find('HIDDEN')).toEqual([]);
});
function legacy(){
  const project=join(root,'.qwenworkcn','projects','demo');
  mkdirSync(project,{recursive:true});
  const first={type:'user',session_id:'session',timestamp:'2026-06-01T12:00:00+08:00',uuid:'one',
    message:{content:'<workspace_context>HIDDEN</workspace_context>\n会议记录'}};
  const path=join(project,'session.jsonl');
  write(path,[first,{...first,isMeta:true,uuid:'two',parentUuid:'one',message:{content:'HIDDEN'}},
    {...first,uuid:'three',parentUuid:'two',type:'assistant',message:{content:[
      {type:'thinking',text:'HIDDEN'},{type:'text',text:'答复'},{type:'text',synthetic:true,text:'HIDDEN'}]}},
    {...first,uuid:'four',isSidechain:true,message:{content:'HIDDEN'}}]);
  return path;
}
test('QwenWork legacy logs skip marked summaries and error replies without severing the conversation',()=>{
  const file=join(root,'compact.jsonl');
  const message={sessionId:'example',type:'user'};
  write(file,[
    {...message,uuid:'a',message:{content:[{type:'text',text:'第一问'},{type:'image',text:'HIDDEN'}]}},
    {...message,uuid:'b',parentUuid:'a',type:'assistant',message:{content:'第一答'}},
    {...message,uuid:'c',parentUuid:'b',isCompactSummary:true,message:{content:'HIDDEN summary'}},
    {...message,uuid:'d',parentUuid:'c',message:{content:'第二问'}},
    {...message,uuid:'e',parentUuid:'d',type:'assistant',isApiErrorMessage:true,message:{content:'HIDDEN error'}},
    {...message,uuid:'f',parentUuid:'e',type:'assistant',message:{content:'第二答'}},
  ]);
  expect(load(file)).toMatchObject({imported:1,messages:4,partial:1});
  const rows=find('',{session:find('第一问')[0].id});
  expect(rows.map(row=>row.text)).toEqual(['第一问','第一答','第二问','第二答']);
  expect(rows[0].gaps).toContain('incomplete-log');
  expect(find('HIDDEN')).toHaveLength(0);
});
test('default and mixed local scans include desktop offices and ignore absent installations',()=>{
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  write(join(project,'pi.jsonl'),[{type:'session',version:3,id:'pi',cwd:root},
    {type:'message',id:'a',message:{role:'user',content:'native'}}]);
  legacy();
  const local=cli('recall','--local').sources[0];
  expect(local.issues).toEqual({});
  expect(local.clients.qwenwork.accounts).toBe(1);
  expect(local.clients.pi.searchable).toBeTrue();
  expect(find('会议')).toHaveLength(1);
  expect(cli('recall','--harness','pi,qwenwork').complete).toBe(2);
  expect(scan('qwenwork').complete).toBe(1);
  expect(find('会议')[0]).toMatchObject({time:'2026-06-01T04:00:00.000Z',text:'会议记录'});
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('native')).toHaveLength(1);
  expect(scan('workbuddy,qwenwork').status).toBe('complete');
  expect(scan('all').sources[0].clients).toMatchObject({pi:{sessions:1},qwenwork:{accounts:1}});
  mkdirSync(join(root,'.workbuddy'));
  writeFileSync(join(root,'.workbuddy','workbuddy.db'),'not SQLite');
  const damaged=cli('recall','--local');
  expect(damaged.status).toBe('partial');
  expect(damaged.sources[0].issues['unreadable-source']).toBe(1);
  expect(find('答复')).toHaveLength(1);
});
for(const modern of [true,false])test('QwenWork prefers a read-only SQLite partition, ordered visible parts · v'+(modern?2:1),()=>{
  legacy();
  const folder=join(root,'.qwenworkcn','.harness','personal','qwenwork');
  mkdirSync(folder,{recursive:true});
  const file=join(folder,'qwenwork.db');
  const [s,m,p]=modern?['session_v2','session_message','session_part']:['session','message','part'];
  sql(file,`CREATE TABLE ${s}(id TEXT,directory TEXT,parent_id TEXT,time_archived INTEGER);
    CREATE TABLE ${m}(id TEXT,session_id TEXT,time_created INTEGER,data TEXT${modern?',type TEXT,seq INTEGER':''});
    CREATE TABLE ${p}(id TEXT,message_id TEXT,data TEXT${modern?',ordinal INTEGER':''});
    INSERT INTO ${s} VALUES ('main','demo',NULL,NULL),('extra','demo','main',NULL),('old','demo',NULL,1);
    INSERT INTO ${m} VALUES ('a','main',${Date.UTC(2026,1)},'{"role":"user"}'${modern?",'user',1":''}),
      ('b','main',${Date.UTC(2026,2)},'{"role":"assistant","text":"回答"}'${modern?",'assistant',2":''}),
      ('c','extra',123,'{"role":"user","text":"HIDDEN"}'${modern?",'user',1":''}),
      ('d','old',123,'{"role":"user","text":"HIDDEN"}'${modern?",'user',1":''});
    INSERT INTO ${p} VALUES ('b','a','{"type":"text","text":"第二段"}'${modern?',2':''}),
      ('a','a','{"type":"text","text":"第一段"}'${modern?',1':''}),
      ('c','a','{"type":"text","text":"HIDDEN","ignored":true}'${modern?',3':''}),
      ('d','a','{"type":"reasoning","text":"HIDDEN"}'${modern?',4':''});`);
  const original=readFileSync(file);
  expect(scan('qwenwork').complete).toBe(1);
  expect(readFileSync(file)).toEqual(original);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('会议')).toHaveLength(0);
  expect(find('第一段')[0].text).toBe('第一段\n第二段');
  expect(find('',{session:find('第一段')[0].id}).map(row=>row.role)).toEqual(['user','assistant']);
  sql(file,'DROP TABLE '+m);
  const failed=run('recall','--local','--harness','qwenwork');
  expect(JSON.parse(failed.stdout).sources[0].issues['unsupported-database']).toBe(1);
  expect(find('第一段')).toHaveLength(1);
});
test('QwenWork desktop strips host context and decodes image questions without indexing cached files',()=>{
  const folder=join(root,'.qwenworkcn','.harness','demo','qwenwork');
  mkdirSync(folder,{recursive:true});
  const db=new DatabaseSync(join(folder,'qwenwork.db'));
  const context='<host_context>\n<workspace_context>HIDDEN</workspace_context>\n</host_context>\n\n';
  const literal=JSON.stringify('<user-pasted-image file="photos/icon.png" ordinal="0" /> 这个图标是什么？\n\n<system-reminder>HIDDEN</system-reminder>').replaceAll('<','\\u003c');
  try{
    db.exec("CREATE TABLE session(id TEXT,directory TEXT,parent_id TEXT); INSERT INTO session VALUES ('s','demo',NULL);"+
      'CREATE TABLE message(id TEXT,session_id TEXT,time_created INTEGER,data TEXT);'+
      'CREATE TABLE part(id TEXT,message_id TEXT,session_id TEXT,data TEXT)');
    const message=db.prepare("INSERT INTO message VALUES (?,'s',?,?)");
    const part=db.prepare("INSERT INTO part VALUES (?,?,'s',?)");
    const inputs=[
      [{type:'text',text:context+'帮我看看'}],
      [{type:'text',text:'HIDDEN/cache.png'},{type:'file',mime:'image/png',source:{path:'HIDDEN/cache.png'}},
        {type:'text',text:context+'<user_input_literal>\n'+literal+'\n</user_input_literal>'}],
      [{type:'text',text:context+'<user_input_literal>HIDDEN</user_input_literal>'}],
      [{type:'text',text:'解释 <host_context> 示例'}],
    ];
    for(const [i,parts] of inputs.entries()){
      message.run(String(i),Date.UTC(2026,2,i+1),JSON.stringify({role:'user'}));
      for(const [j,p] of parts.entries())part.run(i+'-'+j,String(i),JSON.stringify(p));
    }
  }finally{db.close();}
  expect(scan('qwenwork').partial).toBe(1);
  expect(find('HIDDEN')).toEqual([]);
  expect(find('',{session:find('图标')[0].id}).map(m=>m.text)).toEqual(['帮我看看','@icon.png 这个图标是什么？','解释 <host_context> 示例']);
});
test('explicit QwenWork transcripts keep fenced examples together and never invent dates',()=>{
  const file=join(root,'chat.md');
  const text=['# 千问办公 · 记录','## 用户','请写示例','## 千问','示例','~~~','## 用户','另一个例子','~~~'].join('\n');
  writeFileSync(file,text);
  expect(load(file)).toMatchObject({imported:1,messages:2,partial:1});
  const copy=join(root,'renamed.md');
  writeFileSync(copy,text.replaceAll('\n','\r\n'));
  expect(load(copy)).toMatchObject({imported:0,duplicates:1});
  expect(find('例子')[0].role).toBe('assistant');
  expect(find('',{since:'2026-01-01'})).toHaveLength(0);
  const plain=join(root,'chat.txt');
  writeFileSync(plain,['千问办公','用户：','纯文本','助手：','回答'].join('\n'));
  expect(load(plain)).toMatchObject({imported:1,messages:2,partial:1});
  expect(find('纯文本')[0]).toMatchObject({role:'user',time:null});
  expect(load(legacy())).toMatchObject({imported:1,messages:2});
  for(const body of ['# 示例\n## 用户\nHello\n## 助手\nBye',text.slice(0,-3),'# 千问办公']){
    writeFileSync(file,body);
    expect(run('recall','import',file,'--harness','qwenwork').status).toBe(1);
  }
});

test('doubao selects both formats and round-trips their sources without duplicating existing imports',async()=>{
  load(legacy());
  const file=join(root,'doubao.json'),archive=join(root,'both.hcapsule');
  const pack=(client:string,path=archive)=>['recall','export','--harness',client,'-o',path];
  expect(run(...pack('qwenwork,doubao')).status).toBe(1);
  writeFileSync(file,JSON.stringify([{query:'第一问',response:'第一答'},
    {query:[{type:'text',text:'第二问'},{type:'image',text:'HIDDEN'}],response:{type:'file',text:'HIDDEN'}}]));
  expect(load(file,'doubao')).toMatchObject({messages:3,sources:['import:doubao-cli']});
  expect(load(file,'doubao-cli')).toMatchObject({duplicates:1,imported:0});
  expect(cli(...pack('doubao',join(root,'only.hcapsule')))).toMatchObject({sessions:1,messages:3});
  const page={conversation_id:'work',turns:[{turn_id:'t',items:[
    {type:'message',item_id:'q',role:'user',content:'工作提问'}]}]};
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').imported).toBe(1);
  expect(load(file,'doubao')).toMatchObject({sources:['import:doubao-work'],duplicates:1,imported:0});
  const rows=cli('history','--harness','doubao','--role','user').items;
  expect(rows.map((m:any)=>m.harness).sort()).toEqual(['doubao-cli','doubao-cli','doubao-work']);
  expect(rows.every((m:any)=>m.time===null)).toBeTrue();
  expect(find('问',{harness:'doubao-cli'})).toHaveLength(2);
  expect(find('问',{harness:'doubao-work'})).toHaveLength(1);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(cli(...pack('doubao,doubao-cli'))).toMatchObject({sessions:2,messages:4});
  const other=join(root,'receiver');
  expect((await importHistory(archive,false,other)).imported).toBe(2);
  expect((await importHistory(archive,false,other)).duplicates).toBe(2);
  expect(searchHistory([],{harness:'doubao'},other).items.map(m=>m.harness).sort()).toEqual(['doubao-cli','doubao-work']);
});
test('doubao refuses mixed or ambiguous JSON and never falls back to scanning the machine',()=>{
  const file=join(root,'doubao.json'),pair={query:'PRIVATE',response:'output'};
  const page={conversation_id:'work',turns:[{turn_id:'t',items:[{type:'message',role:'user',item_id:'q',content:'PRIVATE'}]}]};
  for(const data of [[pair,page],[page,pair],{pages:[page],messages:[pair]},[{...pair,question:'extra'}],{title:'PRIVATE'}]){
    writeFileSync(file,JSON.stringify(data));
    const result=run('recall','import',file,'--harness','doubao');
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain('PRIVATE');
  }
  expect(run('recall','--local','--harness','doubao').status).toBe(1);
  expect(historyStatus(home).hasHistory).toBeFalse();
});

test('Doubao pages merge by item ID, preserve repeats and leave missing times null',()=>{
  const file=join(root,'pages.json');
  const question={type:'message',role:'user',item_id:'q1',sequence:1,content:[{type:'text',text:'继续'}],
    created_at:'2026-12-31T23:00:00+08:00'};
  const answer={item_id:'r1',type:'message',role:'assistant',sequence:2,
    content:[{type:'reasoning',text:'HIDDEN'},{type:'text',text:'答复'}]};
  const turn={turn_id:'first',sequence:1,items:[answer,question,{type:'tool',role:'user',content:'HIDDEN'}]};
  const next={turn_id:'second',sequence:3,started_at:question.created_at,
    items:[{...question,item_id:'q2',created_at:undefined},{...answer,item_id:'r2',truncated:true}]};
  const page={conversation:{id:'private-id'},turns:[turn]};
  const partial={conversation_id:'private-id',has_more:true,turns:[next,{...turn,items:[{...answer,truncated:true,content:'答'}]}]};
  writeFileSync(file,JSON.stringify({pages:[partial,page]}));
  expect(load(file,'doubao')).toMatchObject({imported:1,messages:4,partial:1});
  expect(load(file,'doubao-work')).toMatchObject({duplicates:1,imported:0});
  const all=find('',{session:find('继续')[0].id});
  expect(all.map(m=>m.text)).toEqual(['继续','答复','继续','答复']);
  expect(all[0].gaps).toContain('incomplete-log');
  expect(JSON.stringify(all)).not.toMatch(/private-id|HIDDEN/);
  expect(all.map(row=>row.time)).toEqual(['2026-12-31T15:00:00.000Z',null,null,null]);
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').conflicts).toBe(1);
  expect(find('继续')).toHaveLength(2);
});
test('malformed, ambiguous and metadata-only imports fail privately and roll back the whole file',()=>{
  const file=join(root,'pages.json');
  const prompt={item_id:'a',type:'message',role:'user',content:'PRIVATE'};
  const turn={turn_id:'t',items:[prompt]};
  const page={conversation_id:'s',turns:[turn]};
  for(const value of [null,{},[{id:'list'}],[page,{conversation_id:'new',turns:[]}],
    [page,{...page,turns:[{...turn,items:[{...prompt,content:'different'}]}]}],'PRIVATE broken']){
    writeFileSync(file,typeof value==='string'?value:JSON.stringify(value));
    const r=run('recall','import',file,'--harness','doubao-work');
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain('PRIVATE');
    expect(historyStatus(home).hasHistory).toBeFalse();
  }
  writeFileSync(file,JSON.stringify(page));
  expect(load(file,'doubao-work').imported).toBe(1);
});
function duMateDatabase(profile:string){
  const data=process.platform==='darwin'?join(root,'Library','Application Support'):join(root,'AppData','Roaming');
  const folder=join(data,'qianfan-desktop-app','qianfan_desk_xdg',profile,'data','opencode');
  mkdirSync(folder,{recursive:true});
  const file=join(folder,'opencode.db');
  sql(file,`CREATE TABLE session(id TEXT,directory TEXT,parent_id TEXT,time_deleted INTEGER,time_archived INTEGER);
    CREATE TABLE message(id TEXT,session_id TEXT,time_created INTEGER,data TEXT,time_deleted INTEGER);
    CREATE TABLE part(id TEXT,message_id TEXT,session_id TEXT,data TEXT,time_deleted INTEGER);
    INSERT INTO session VALUES ('s','demo',NULL,NULL,NULL),('child','demo','s',NULL,NULL),
      ('deleted','demo',NULL,1,NULL),('archive','demo',NULL,NULL,1);
    INSERT INTO message SELECT id,id,1700000000,'{"role":"user"}',NULL FROM session;
    INSERT INTO message VALUES ('a','s',1700000001,'{"role":"assistant"}',NULL),
      ('b','s',1700000002,'{"role":"assistant","summary":true}',NULL),
      ('c','s',1700000003,'{"role":"user"}',1),
      ('d','s',1700000004,'{"role":"user","text":"HIDDEN"}',NULL);
    INSERT INTO part SELECT id,id,session_id,'{"type":"text","text":"HIDDEN"}',NULL FROM message WHERE id NOT IN ('s','a','d');
    INSERT INTO part VALUES ('1','s','s','{"type":"text","text":"拟一个标题"}',NULL),
      ('2','s','s','{"type":"text","text":"HIDDEN","synthetic":true}',NULL),
      ('3','s','s','{"type":"file","text":"HIDDEN"}',NULL),
      ('4','a','s','{"type":"reasoning","text":"HIDDEN"}',NULL),
      ('5','a','s','{"type":"text","text":"春日见闻"}',NULL),
      ('6','a','child','{"type":"text","text":"HIDDEN"}',NULL),
      ('7','d','s','{"type":"text","text":"HIDDEN"}',1);`);
  return file;
}
test('DuMate desktop reads only visible local parts, respects profiles and leaves the source intact',()=>{
  const file=duMateDatabase('sample');
  const before=readFileSync(file);
  cli('recall','--local');
  expect(find('标题')).toHaveLength(1);
  for(let i=0;i<2;i++)expect(scan('dumate').sources[0].clients.dumate).toMatchObject({sessions:1,messages:2});
  expect(readFileSync(file)).toEqual(before);
  expect(find('HIDDEN')).toEqual([]);
  const row=find('标题',{role:'user'})[0];
  expect(row.harness).toBe('dumate');
  expect(find('',{session:row.id}).map(m=>m.text)).toEqual(['拟一个标题','春日见闻']);
  const second=duMateDatabase('second');
  const all=scan('dumate').sources[0].clients.dumate;
  const id=digest('dumate','partition','sample').slice(0,12);
  expect(all.accounts).toBe(2);
  expect(all.profileIds).toContain(id);
  expect(JSON.stringify(all)).not.toMatch(/sample|second|标题/);
  expect(find('标题')).toHaveLength(2);
  sql(file,"UPDATE session SET time_deleted=1 WHERE id='s'");
  scan('dumate','--profile',id);
  expect(find('标题')).toHaveLength(1);
  rmSync(second);
  cli('recall','--local');
  expect(find('标题')).toEqual([]);
});
test('DuMate desktop resolves only matching attachment chips and skips opening and progress messages',()=>{
  const file=duMateDatabase('sample');
  sql(file,`UPDATE part SET data='{"type":"text","text":"[目录.md](file:prt_doc)[封面 图.jpg](file:prt_pic)写一句导语"}' WHERE id='1';
    INSERT INTO message VALUES ('intro','s',1700000000,'{"role":"assistant","quickOpening":true}',NULL);
    INSERT INTO part VALUES
      ('prt_doc','s','s','{"type":"file","filename":"目录.md","url":"HIDDEN"}',NULL),
      ('prt_pic','s','s','{"type":"file","filename":"封面 图.jpg","preview":"HIDDEN"}',NULL),
      ('intro','intro','s','{"type":"text","text":"HIDDEN"}',NULL),
      ('progress','a','s','{"type":"text","phase":"commentary","text":"HIDDEN"}',NULL),
      ('other','s','s','{"type":"text","text":"[别名](file:prt_pic) [示例](file:prt_missing)"}',NULL);
    UPDATE part SET data='{"type":"text","phase":"final_answer","text":"春日见闻"}' WHERE id='5';`);
  expect(scan('dumate').sources[0].clients.dumate).toMatchObject({sessions:1,messages:2});
  const session=find('导语')[0].id;
  expect(find('',{session}).map(m=>m.text)).toEqual([
    '@目录.md @封面 图.jpg 写一句导语\n[别名](file:prt_pic) [示例](file:prt_missing)','春日见闻']);
  expect(find('HIDDEN')).toEqual([]);
});
test('Doubao CLI pairs, work trajectories and DuMate events remain distinct, text only and opt-in',()=>{
  const file=join(root,'pairs.json'),log=join(root,'trajectory.jsonl');
  writeFileSync(file,JSON.stringify({session_id:'test',turns:[
    {question:'提问',question_time:Date.UTC(2026,4)/1000,answer:{text:'结果',created_at:Date.UTC(2026,5)}},
    {question:'提问',answer:'结果',timestamp:Date.UTC(2026,5)}]}));
  expect(load(file,'doubao-cli').messages).toBe(4);
  write(log,[{role:'system',content:'HIDDEN'},{role:'user',content:'提问'},
    {role:'tool',content:'HIDDEN'},{role:'assistant',content:'结果',tool_calls:[{name:'HIDDEN'}]}]);
  expect(load(log,'doubao').messages).toBe(2);
  const event={type:'user.message',id:'sevt_sample',content:[{type:'text',text:'提问'}],processed_at:'2026-03-01T01:02:03Z'};
  writeFileSync(file,JSON.stringify({data:[event,event,{...event,id:'sevt_other',type:'agent.message'},
    {...event,id:'sevt_tool',type:'agent.tool_result'},{...event,id:'sevt_child',session_thread_id:'child'}],next_page:null}));
  expect(load(file,'dumate').messages).toBe(2);
  expect(find('提问',{role:'user'})).toHaveLength(4);
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('',{role:'user',since:'2026-01-01'}).map(row=>row.harness)).toEqual(['doubao-cli']);
  expect(find('',{role:'assistant',since:'2026-01-01'}).map(row=>row.harness)).toEqual(['doubao-cli']);
});

test('an explicit offline office snapshot round trips dated and undated messages without enabling SSH',async()=>{
  const path=legacy();
  scan('qwenwork');
  const log=join(root,'trajectory.jsonl');
  write(log,[{role:'user',content:'undated'}]);
  load(log,'doubao-work');
  rmSync(path);
  const file=join(root,'chats.hcapsule');
  const messages=(dir:string)=>searchHistory([],{role:'user'},dir).items.map(({harness,text,time})=>({harness,text,time}));
  const before=messages(home);
  expect(cli('recall','export','--harness','qwenwork,doubao-work','-o',file)).toMatchObject({sessions:2,messages:3,encrypted:false});
  const body=gunzipSync(readFileSync(file));
  expect(body.toString()).not.toContain('HIDDEN');
  expect(body.toString()).not.toContain(root);
  const reader=receiveHistory((async function*(){yield body;})());
  await expect(reader.next()).rejects.toThrow('invalid-stream');
  const other=join(root,'receiver');
  expect((await importHistory(file,false,other)).imported).toBe(2);
  expect((await importHistory(file,false,other)).duplicates).toBe(2);
  expect(messages(other)).toEqual(before);
  expect(searchHistory(['undated'],{},other).items).toHaveLength(1);
  expect(searchHistory(['会议'],{since:'2026-01-01'},other).items).toHaveLength(1);
  writeFileSync(join(home,'history',find('会议')[0].path),'corrupt');
  const broken=join(root,'broken.hcapsule');
  expect(run('recall','export','--harness','qwenwork','-o',broken).status).toBe(1);
  expect(()=>readFileSync(broken)).toThrow();
});
test('all local accounts export by default and explicit profile exports stay narrow',()=>{
  buddy();
  const ids=['first','second'].map(name=>digest('workbuddy',name).slice(0,12));
  const both=cli('recall','--local').sources[0].clients.workbuddy;
  expect(both.accounts).toBe(2);
  expect(both.profileIds.sort()).toEqual([...ids].sort());
  for(const mode of [[],['--index']]){
    const path=join(root,'both'+mode.length+'.hcapsule');
    expect(cli('recall','export',...mode,'-o',path).sessions).toBe(2);
    const text=gunzipSync(readFileSync(path)).toString();
    expect(text).toContain('预算');
    expect(text).toContain('other two');
  }
  const file=join(root,'one.hcapsule');
  const args=['recall','export','--harness','workbuddy','-o',file];
  expect(cli(...args,'--index').history.sources[0].clients.workbuddy.accounts).toBe(2);
  rmSync(file);
  expect(cli(...args,'--profile',ids[1])).toMatchObject({sessions:1,messages:1});
  expect(gunzipSync(readFileSync(file)).toString()).not.toContain('预算');
});

test('office re-export writes overlapping imported and local sessions once while refreshing both accounts',async()=>{
  buddy();
  const first=join(root,'first.hcapsule');
  cli('recall','export','-o',first);
  home=join(root,'second-device');
  expect(cli('recall','import',first).imported).toBe(2);
  for(const mode of [[],['--index'],['--harness','workbuddy']]){
    const file=join(root,'copy-'+mode.length+'.hcapsule');
    const result=cli('recall','export',...mode,'-o',file);
    const receiver=join(root,'receiver-'+mode.length);
    expect(await importHistory(file,false,receiver)).toMatchObject({imported:2,duplicates:0});
    expect(result).toMatchObject({sessions:2,messages:4,partial:1,officeAccounts:{workbuddy:2}});
    expect(searchHistory(['other two'],{},receiver).items).toHaveLength(1);
    expect(searchHistory(['预算'],{},receiver).items).toHaveLength(2);
    if(mode.includes('--index'))expect(result.history.sources[0].clients.workbuddy).toMatchObject({sessions:2,accounts:2});
  }
});

test('office re-export refuses different versions of one session without leaving a broken archive',()=>{
  const {path}=buddy();
  const first=join(root,'first.hcapsule'),copy=join(root,'copy.hcapsule');
  cli('recall','export','-o',first);
  home=join(root,'second-device');
  cli('recall','import',first);
  writeFileSync(path,readFileSync(path,'utf8').replace('答复','修订'));
  for(const mode of [[],['--index']]){
    const result=run('recall','export',...mode,'-o',copy);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Multiple versions of one office session');
    expect(existsSync(copy)).toBe(false);
  }
  expect(find('答复',{role:'assistant'})).toHaveLength(1);
});

test('a partial QwenWork refresh cannot erase a known conversation or mix different log owners',()=>{
  const file=legacy();
  scan('qwenwork');
  const first={type:'user',sessionId:'session',uuid:'one',message:{content:'PRIVATE'}};
  write(file,[{...first,account_id:'a'},{...first,account_id:'b',uuid:'two'}]);
  expect(run('recall','--local','--harness','qwenwork').status).toBe(1);
  write(file,[{...first,isMeta:true}]);
  expect(run('recall','--local','--harness','qwenwork').status).toBe(1);
  expect(find('会议')).toHaveLength(1);
  expect(find('PRIVATE')).toHaveLength(0);
});
test('undated and invalid dates remain searchable, and mixed sequence fields retain encounter order',()=>{
  const file=join(root,'page.json');
  const row={type:'message',role:'user',content:'继续'};
  writeFileSync(file,JSON.stringify({conversation_id:'office',turns:[{turn_id:'one',items:[
    {...row,item_id:'a',sequence:1,created_at:'2026-02-30T12:00:00Z'},
    {...row,item_id:'b',content:'后续',created_at:'2026-12-01T12:00:00'},
    {...row,item_id:'c',content:'外部成员',is_from_me:false}]}]}));
  expect(load(file,'doubao-work').messages).toBe(2);
  expect(find('',{session:find('继续')[0].id}).map(m=>m.text)).toEqual(['继续','后续']);
  expect(find('',{role:'user'}).map(row=>row.time)).toEqual([null,null]);
});

function indexWebSample(){
  const path=join(root,'example.capchat');
  writeFileSync(path,JSON.stringify({format:'capsule.browser.v1',client:'gemini',conversation:'7'.repeat(64),messages:[
    {role:'user',text:'web sample',postedOn:'2026-05-03'},
    {role:'assistant',text:'undated reply'},
  ]}));
  return load(path,'gemini');
}

test('scoped native and account refreshes leave each other and dated web history intact',()=>{
  const {file}=buddy();
  const account=(name:string)=>scan('workbuddy','--profile',digest('workbuddy',name).slice(0,12));
  account('first');
  account('second');
  indexWebSample();
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  const log=join(project,'sample.jsonl');
  write(log,[{type:'session',version:3,id:'test'},
    {type:'message',id:'a',message:{role:'user',content:'local sample'}}]);
  scan('pi');
  rmSync(log);
  sql(file,"UPDATE sessions SET deleted_at=1 WHERE user_id='first'");
  account('first');
  expect(find('预算')).toHaveLength(0);
  expect(find('local sample')).toHaveLength(1);
  expect(find('other two')).toHaveLength(1);
  expect(find('web sample',{year:'2026'})).toHaveLength(1);
  scan('pi');
  expect(find('local sample')).toHaveLength(0);
  expect(find('other two')).toHaveLength(1);
  expect(find('web sample')).toHaveLength(1);
  expect(historyStatus(home)).toMatchObject({status:'scoped',web:{gemini:{dated:1,undated:1}}});
});

test('all includes indexed office imports and a mixed offline archive preserves identities, dates and repeat imports',async()=>{
  indexWebSample();
  const input=join(root,'pairs.json');
  writeFileSync(input,JSON.stringify([{query:'office sample',response:'office reply'}]));
  load(input,'doubao');
  const event={type:'user.message',id:'sevt_sample',content:[{type:'text',text:'enterprise sample'}]};
  writeFileSync(input,JSON.stringify({data:[event],next_page:null}));
  expect(load(input,'dumate').messages).toBe(1);
  const path=join(root,'selected.hcapsule'),standard=join(root,'standard.hcapsule');
  expect(cli('recall','export','--index','--harness','all','-o',standard)).toMatchObject({sessions:3});
  const all=join(root,'all-receiver');
  expect(await importHistory(standard,false,all)).toMatchObject({imported:3});
  expect(searchHistory([],{harness:'dumate'},all).items[0].text).toBe('enterprise sample');
  expect(gunzipSync(readFileSync(standard)).toString()).toContain('office sample');
  expect(cli('recall','export','--harness','gemini,doubao','--index','-o',path)).toMatchObject({sessions:2,messages:4});
  const copy=join(root,'receiver');
  expect(await importHistory(path,false,copy)).toMatchObject({imported:2,duplicates:0});
  expect(await importHistory(path,false,copy)).toMatchObject({imported:0,duplicates:2});
  expect(searchHistory([],{harness:'doubao'},copy).items[0]).toMatchObject({harness:'doubao-cli',time:null});
  expect(searchHistory([],{year:'2026'},copy).items.map(m=>m.text)).toEqual(['web sample']);
  expect(historyStatus(copy,new Date(),2026)).toMatchObject({lastLocalScanAt:null,annual:{clients:{gemini:{messages:1}}}});
  const bytes=gunzipSync(readFileSync(path));
  const ssh=receiveHistory((async function*(){yield bytes;})());
  await expect(ssh.next()).rejects.toThrow('invalid-stream');
});

test('invalid selectors fail before collection or publishing an archive',()=>{
  const file=join(root,'blocked.hcapsule'),id='a'.repeat(12);
  for(const args of [
    ['--local','--harness','workbuddy','--web-range','year'],
    ['--local','--harness','codex','--profile',id],
    ['--local','--harness','workbuddy','--profile',id,'--profile',id],
    ['--host','unused','--harness','workbuddy'],
    ['export','--harness','all','--profile',id,'-o',file],
    ['export','--harness','gemini,doubao','--profile',id,'--index','-o',file],
    ['export','--harness','workbuddy','--harness','gemini','-o',file],
  ])expect(run('recall',...args).status).not.toBe(0);
  expect(historyStatus(home).status).toBe('missing');
  expect(()=>readFileSync(file)).toThrow();
});
