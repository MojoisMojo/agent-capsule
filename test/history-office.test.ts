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
