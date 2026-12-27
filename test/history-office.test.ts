import {afterEach,beforeEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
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
  const ids=['first','second'].map(s=>digest('workbuddy',s).slice(0,12));
  const choice=run('recall','--local','--harness','workbuddy');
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
  expect(cli('history','预算','--year','2026','--role','user','--harness','workbuddy').items).toHaveLength(1);
  expect(find('',{session:find('预算')[0].id}).map(m=>m.text)).toEqual(['预算','答复','预算']);
  expect(cli('history','--status','--year','2026').coverage.workbuddy.undatedUser).toBe(1);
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
test('an office selection cannot silently fall back to native scans, SSH or a symlink',()=>{
  const {path}=buddy();
  const target=join(root,'elsewhere');
  write(target,[{sessionId:'one',id:'a',type:'message',role:'user',content:'outside'}]);
  rmSync(path);
  symlinkSync(target,path);
  const id=digest('workbuddy','first').slice(0,12);
  for(const flags of [['--local','--profile',id],['--host','unused'],['--local','--host','unused'],[]]){
    expect(run('recall','--harness','workbuddy',...flags).status).toBe(1);
  }
  expect(historyStatus(home).hasHistory).toBeFalse();
});

const load=(file:string,client='qwenwork',...rest:string[])=>cli('recall','import',file,'--harness',client,...rest);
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
test('the default native scan ignores office apps and office refresh keeps native sessions',()=>{
  const project=join(root,'.pi','agent','sessions','--example--');
  mkdirSync(project,{recursive:true});
  write(join(project,'pi.jsonl'),[{type:'session',version:3,id:'pi',cwd:root},
    {type:'message',id:'a',message:{role:'user',content:'native'}}]);
  legacy();
  cli('recall','--local');
  expect(find('会议')).toHaveLength(0);
  expect(scan('qwenwork').complete).toBe(1);
  expect(find('会议')[0]).toMatchObject({time:'2026-06-01T04:00:00.000Z',text:'会议记录'});
  expect(find('HIDDEN')).toHaveLength(0);
  expect(find('native')).toHaveLength(1);
  expect(scan('workbuddy,qwenwork').status).toBe('partial');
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
  expect(historyStatus(home,undefined,2026).annual?.clients.qwenwork).toEqual({sessions:1,user:1,assistant:1,messages:2});
  sql(file,'DROP TABLE '+m);
  const failed=run('recall','--local','--harness','qwenwork');
  expect(JSON.parse(failed.stdout).sources[0].issues['unsupported-database']).toBe(1);
  expect(find('第一段')).toHaveLength(1);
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
  expect(find('',{year:'2026'})).toHaveLength(0);
  expect(load(legacy())).toMatchObject({imported:1,messages:2});
  for(const body of ['# 示例\n## 用户\nHello\n## 助手\nBye',text.slice(0,-3),'# 千问办公']){
    writeFileSync(file,body);
    expect(run('recall','import',file,'--harness','qwenwork').status).toBe(1);
  }
});
