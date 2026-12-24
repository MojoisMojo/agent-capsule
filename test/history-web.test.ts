import {afterEach,beforeEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {searchHistory} from '../src/history/search.ts';
import {importHistory} from '../src/history/transfer.ts';
import {registeredHarnesses} from '../src/harnesses/catalog.ts';

let root:string,home:string,folder:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'web-export-'));
  home=join(root,'private');
  folder=join(root,'extracted');
  mkdirSync(folder);
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
function file(name:string,rows:unknown[]){
  const path=join(folder,name);
  writeFileSync(path,'\ufeff'+JSON.stringify(rows,null,1));
  return path;
}
function node(parent:string|null,role:string,text:string,extra={}){
  return {parent,message:{author:{role},create_time:1735689600,recipient:'all',content:{content_type:'text',parts:[text]},...extra}};
}
function thread(id:string,prompt:string){
  return {conversation_id:id,current_node:'answer',mapping:{
    root:node(null,'system','PRIVATE'),
    first:node('root','user',prompt),
    old:node('first','assistant','PRIVATE'),
    internal:node('first','assistant','PRIVATE',{recipient:'python'}),
    tool:node('internal','tool','PRIVATE'),
    hidden:node('tool','assistant','PRIVATE',{metadata:{is_visually_hidden_from_conversation:true}}),
    thinking:node('hidden','assistant','PRIVATE',{channel:'analysis'}),
    answer:node('thinking','assistant','',{content:{content_type:'multimodal_text',parts:['response',{url:'PRIVATE'}]}}),
  }};
}
test('ChatGPT follows only the displayed branch across split files and excludes archived conversations',async()=>{
  const text='first } { "\\ \n'+ '字'.repeat(66000);
  file('conversations-001.json',[thread('one',text),{...thread('old','PRIVATE'),is_archived:true}]);
  file('conversations-002.json',[thread('two','another')]);
  file('user.json',[thread('outside','PRIVATE')]);
  expect(await importHistory(folder,false,home)).toMatchObject({imported:2,messages:4,skipped:1});
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
  const entry=searchHistory(['first'],{harness:'chatgpt',source:'import:chatgpt',since:'2025-01-01'},home).items[0];
  expect(searchHistory([],{session:entry.id},home).items.map(m=>m.role)).toEqual(['user','assistant']);
  expect(await importHistory(folder,false,home)).toMatchObject({duplicates:2});
  expect(registeredHarnesses.map(String)).not.toContain('chatgpt');
});
test('Gemini activity is prompt-only, skips unrelated events and never invents replies or threads',async()=>{
  const activity={header:'Gemini Apps',time:'2025-01-01T00:00:00Z',title:'Prompted test me',safeHtmlItem:[{html:'PRIVATE'}]};
  const path=file('MyActivity.json',[activity,{...activity,title:'提示词：中文消息'},
    {...activity,header:'Search'}, {...activity,title:'Visited a website'}]);
  expect(await importHistory(path,false,home)).toMatchObject({imported:2,messages:2,partial:2,skipped:2});
  expect(searchHistory([],{harness:'gemini',role:'assistant'},home).items).toHaveLength(0);
  expect(searchHistory(['中文消息'],{},home).items[0]).toMatchObject({role:'user',gaps:['prompt-only']});
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
});
test('untrusted JSON cannot publish partial batches, follow a parent cycle, or change an existing version',async()=>{
  const path=file('conversations.json',[thread('known','old')]);
  await importHistory(path,false,home);
  const cycle=thread('bad','cycle');
  cycle.mapping.answer.parent='answer';
  file('conversations.json',[cycle,thread('known','different')]);
  expect(await importHistory(path,false,home)).toMatchObject({skipped:1,conflicts:1});
  for(const value of ['['+JSON.stringify(thread('new','added'))+',]', '[{}]','{}','[{"title":"other"}]']){
    writeFileSync(path,value);
    await expect(importHistory(path,false,home)).rejects.toThrow();
  }
  expect(searchHistory([],{},home).items.map(m=>m.text)).toEqual(['old']);
});
test('packaged CLI indexes web JSON without authentication and without a client installation',()=>{
  const path=file('conversations.json',[thread('stable','visible')]);
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8'});
  const load=run('recall','import',path);
  expect(load.status,load.stderr).toBe(0);
  expect(load.stdout).not.toContain('visible');
  expect(JSON.parse(run('history','--harness','chatgpt').stdout).items[0].text).toBe('visible');
});
