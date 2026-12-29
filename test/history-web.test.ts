import {droppedPath,recallChoices,recallSelection,suggestedExports} from '../src/cli-recall.ts';
import {pathToFileURL} from 'node:url';
import {historyStatus,historyStatusText} from '../src/history/status.ts';
import {collectHistory,historyText} from '../src/history/collect.ts';
import {crc32,deflateRawSync} from 'node:zlib';
import {afterEach,beforeEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {searchHistory} from '../src/history/search.ts';
import {exportHistory,importHistory} from '../src/history/transfer.ts';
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
  file('conversations-001.json',[{...thread('one',text),title:'First topic'},{...thread('old','PRIVATE'),is_archived:true}]);
  file('conversations-002.json',[thread('two','another')]);
  file('user.json',[thread('outside','PRIVATE')]);
  expect(await importHistory(folder,false,home)).toMatchObject({imported:2,messages:4,skipped:1});
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
  const entry=searchHistory(['first'],{harness:'chatgpt',source:'import:chatgpt',since:'2025-01-01'},home).items[0];
  expect(entry.title).toBe('First topic');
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
  expect(searchHistory([],{harness:'gemini'},home).items.every(item=>!item.title)).toBe(true);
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

// Synthetic ZIP with independently corruptible members, no external archiver.
function archive(entries:[string,string,('crc'|'link'|'encrypted'|'large')?][]){
  const local:Buffer[]=[],central:Buffer[]=[];
  let offset=0;
  for(const [path,text,issue] of entries){
    const name=Buffer.from(path),data=Buffer.from(text),compressed=deflateRawSync(data);
    const header=Buffer.alloc(30),index=Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(issue==='encrypted'?0x801:0x800,6);
    header.writeUInt16LE(8,8);
    header.writeUInt32LE(issue==='crc'?0:crc32(data),14);
    header.writeUInt32LE(compressed.length,18);
    header.writeUInt32LE(issue==='large'?0x30000000:data.length,22);
    header.writeUInt16LE(name.length,26);
    index.writeUInt32LE(0x02014b50);
    header.copy(index,6,4);
    if(issue==='link')index.writeUInt16LE(0xa000,40);
    index.writeUInt32LE(offset,42);
    local.push(header,name,compressed);
    central.push(index,name);
    offset+=header.length+name.length+compressed.length;
  }
  const end=Buffer.alloc(22),directory=Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length,8);
  end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(directory.length,12);
  end.writeUInt32LE(offset,16);
  const path=join(folder,'test export.ZIP');
  writeFileSync(path,Buffer.concat([...local,directory,end]));
  return path;
}
const prompt=JSON.stringify([{header:'Gemini Apps',time:'2025-01-01T00:00:00Z',title:'Prompted web activity'}]);
const html='<html><body><div class="outer-cell"><div class="header-cell">Gemini Apps</div>'+
  '<div class="content-cell">Prompted example<br>Jan 2, 2025, 3:04:05 PM UTC<br>reply</div></div></body></html>';

test('ZIP selects just the requested service and streams numbered exports and dated Takeout replies',async()=>{
  const path=archive([
    ['folder/conversations-001.json',JSON.stringify([thread('a','one'),...JSON.parse(prompt)])],
    ['folder/conversations_2.json',JSON.stringify([thread('b','two')])],
    ['folder/user.json','unrelated','crc'],
    ['Takeout/My Activity/Search/MyActivity.html',html,'crc'],
    ['Takeout/我的活动/Gemini 应用/MyActivity.json',prompt],
    ['Takeout/我的活动/Gemini 应用/MyActivity.html',html],
  ]);
  expect(await importHistory(path,false,home,'chatgpt')).toMatchObject({imported:2,messages:4,skipped:1});
  expect(searchHistory([],{harness:'gemini'},home).items).toHaveLength(0);
  expect(await importHistory(path,false,home,'gemini')).toMatchObject({imported:1,messages:2,partial:1});
  expect(searchHistory(['reply'],{harness:'gemini',since:'2025-01-01'},home).items).toHaveLength(1);
  expect(await importHistory(path,false,home)).toMatchObject({duplicates:3,imported:0});
  const json=archive([['Takeout/My Activity/Gemini Apps/MyActivity.json',prompt]]);
  await expect(importHistory(json,false,home,'chatgpt')).rejects.toThrow('No matching');
  expect(await importHistory(json,false,home)).toMatchObject({imported:1,partial:1,messages:1});
});
test('unsafe or damaged ZIP members roll back the whole batch without exposing private names',async()=>{
  const data=JSON.stringify([thread('a','first')]);
  for(const issue of ['crc','encrypted','link','large'] as const){
    const path=archive([['conversations.json',data],['Gemini Apps/MyActivity.html',html,issue]]);
    await expect(importHistory(path,false,home)).rejects.toThrow('ZIP');
  }
  await expect(importHistory(archive([['../PRIVATE/conversations.json',data]]),false,home)).rejects.toThrow('Invalid, encrypted');
  expect(await importHistory(archive([['conversations.json',data]]),false,home)).toMatchObject({imported:1,duplicates:0});
});
test('packaged CLI reads an official ZIP with spaces without an unzip executable',()=>{
  const path=archive([['conversations.json',JSON.stringify([thread('a','PRIVATE')])]]);
  const result=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall','import',path,'--json'],
    {cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8'});
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout).not.toContain('PRIVATE');
  expect(JSON.parse(result.stdout)).toMatchObject({imported:1,messages:2});
});

test('dated coverage changes only its own download hint and never refreshes the local scan',async()=>{
  const local={name:'local',read:()=>[]};
  expect(historyStatus(home).web).toEqual({});
  const preview=join(folder,'chat.capchat');
  writeFileSync(preview,JSON.stringify({format:'capsule.browser.v1',client:'chatgpt',conversation:'a'.repeat(64),
    messages:[{role:'user',text:'PRIVATE'}]}));
  await expect(importHistory(preview,false,home,'gemini')).rejects.toThrow('selected service');
  await importHistory(preview,false,home);
  expect(historyStatus(home)).toMatchObject({needsRecall:true,lastLocalScanAt:null,
    web:{chatgpt:{sessions:1,messages:1,dated:0,first:null,last:null,undated:1,partial:1}}});
  expect(historyStatusText(historyStatus(home))).toContain('excluded from date filters');
  expect(historyStatusText(historyStatus(home))).toContain('Imported or remote chats are available.');
  expect(historyStatusText(historyStatus(home))).not.toContain('recall --local');
  expect(historyStatusText(historyStatus(home))).toContain('ZIP · ChatGPT');
  expect(historyStatusText(historyStatus(home))).not.toContain('Google Takeout');
  expect(historyText(await collectHistory([],home,local))).toContain('Data Controls');
  const chat=file('conversations.json',[thread('a','PRIVATE')]);
  await expect(importHistory(chat,false,home,'gemini')).rejects.toThrow();
  await importHistory(chat,false,home);
  const first=historyText(await collectHistory([],home,local));
  expect(first).not.toContain('Data Controls');
  expect(first).toContain('Google Takeout');
  const before=historyStatus(home);
  const result=await importHistory(archive([['MyActivity.json',prompt]]),false,home);
  expect(result.web).toMatchObject({gemini:{promptOnly:1,partial:1,undated:0}});
  const status=historyStatus(home);
  expect(status).toMatchObject({lastLocalScanAt:before.lastLocalScanAt,hasLocalHistory:false,
    web:{chatgpt:{messages:3,dated:2,undated:1,first:'2025-01-01T00:00:00.000Z'},gemini:{messages:1,undated:0}}});
  expect(JSON.stringify(status)).not.toMatch(/PRIVATE|web activity|import:|extracted/);
  const both=historyText(await collectHistory([],home,local));
  expect(both).not.toContain('Optional');
  expect(both).toContain('prompt-only');
});

test('the source selector keeps SSH aliases and web services distinct with or without hosts',()=>{
  const choices=recallChoices(['gemini','chatgpt','lab'],{},false,true);
  expect(choices.slice(-3).map(item=>item.label)).toEqual(['ChatGPT (Web)','Gemini (Web)','Doubao (Web)']);
  expect(recallChoices([],{},true,true).slice(-3).map(item=>item.label)).toEqual(['ChatGPT（网页端）','Gemini（网页端）','豆包（网页端）']);
  expect(recallChoices([],{},false,false).some(item=>item.label.includes('(Web)'))).toBeFalse();
  expect(recallSelection(choices,[1,3,4,5])).toEqual({hosts:['gemini','lab'],web:['chatgpt','gemini'],readers:['pi','dsh','codex','claude','antigravity','workbuddy','qwenwork','dumate']});
  expect(recallSelection(choices,[])).toEqual({hosts:[],web:[],readers:['pi','dsh','codex','claude','antigravity','workbuddy','qwenwork','dumate','chatgpt','gemini']});
  expect(recallSelection(choices,[16])).toEqual({hosts:[],web:[],readers:['doubao-web']});
  expect(choices.filter(item=>item.label.startsWith('ZIP · '))).toHaveLength(2);
  expect(recallSelection(choices,[8,14])).toEqual({hosts:[],web:[],readers:['codex','chatgpt']});
  expect(()=>recallSelection(choices,[99])).toThrow('displayed list');
  const local=recallChoices([],{},true);
  expect(recallSelection(local,[2])).toEqual({hosts:[],web:['gemini'],readers:[]});
  expect(local[0].label).toContain('导入官方 ZIP');
});

test('suggestions use only matching ZIP names and drops handle spaces without executing shell syntax',()=>{
  const dir=join(root,'Downloads');
  mkdirSync(dir);
  const name='chatgpt demo (1).zip';
  for(const item of [name,'takeout-20251225T000000Z-001.zip','other.zip','chatgpt.zip.crdownload'])
    writeFileSync(join(dir,item),'not opened');
  mkdirSync(join(dir,'chatgpt-dir.zip'));
  expect(suggestedExports('chatgpt',root).map(f=>f.name)).toEqual([name]);
  expect(suggestedExports('gemini',root).map(f=>f.name)).toEqual(['takeout-20251225T000000Z-001.zip']);
  const path=join(dir,name);
  for(const drag of ['"'+path+'"',"& '"+path+"'",pathToFileURL(path).href])
    expect(droppedPath(drag)).toBe(path);
  expect(()=>droppedPath('""')).toThrow('Choose a file');
});

test('matching dated turns enrich the original browser threads across an offline transfer without counting twice',async()=>{
  const question='Which parts of the project should we release first?';
  const bundle=file('both.capchat',[]);
  writeFileSync(bundle,JSON.stringify({format:'capsule.browser.batch.v1',chats:['chatgpt','gemini'].map(client=>({
    format:'capsule.browser.v1',conversation:'f'.repeat(64),client,messages:[
      {role:'user',text:question},{role:'assistant',text:'response'},{role:'user',text:'not present in export'},
    ],
  }))}));
  const activity='<html><body><div class="outer-cell"><div class="header-cell">Gemini Apps</div>'+
    '<div class="content-cell">Prompted '+question+'<br>Jan 2, 2025, 3:04:05 PM UTC<br>response</div></div></body></html>';
  const chat=thread('stable',question);
  chat.mapping.answer.message.create_time+=30;
  const zip=archive([['conversations.json',JSON.stringify([chat])],['MyActivity.html',activity]]);
  const preview=await importHistory(bundle,false,home);
  expect(preview.web?.chatgpt?.undated).toBe(3);
  const original=searchHistory([question],{harness:'chatgpt'},home).items[0].id;
  const dated=await importHistory(zip,false,home);
  expect(dated.imported).toBe(2);
  const period={since:'2025-01-01',until:'2026-01-01'};
  expect(searchHistory([],{session:original,...period},home).items.map(m=>m.time)).toEqual([
    '2025-01-01T00:00:00.000Z','2025-01-01T00:00:30.000Z']);
  const path=join(root,'year.hcapsule'),target=join(root,'destination');
  const exported=await exportHistory(path,root,home,{HOME:root},false,'chatgpt,gemini');
  expect(exported.web).toEqual(dated.web!);
  expect((await importHistory(path,false,target)).web).toEqual(dated.web!);
  const reversed=join(root,'export-first');
  await importHistory(zip,false,reversed);
  await importHistory(bundle,false,reversed);
  for(const dir of [home,target,reversed]){
    expect(searchHistory([],{...period,role:'assistant'},dir).items).toHaveLength(2);
    expect(searchHistory([],{year:'2025',role:'assistant'},dir).items)
      .toEqual(searchHistory([],{...period,role:'assistant'},dir).items);
    const counts={sessions:1,messages:2,user:1,assistant:1};
    expect(historyStatus(dir,undefined,2025).annual).toEqual({year:2025,clients:{chatgpt:counts,gemini:counts}});
    expect(historyStatus(dir,undefined,2024).annual?.clients).toEqual({});
    expect(searchHistory(['not present'],period,dir).items).toHaveLength(0);
    for(const harness of ['chatgpt','gemini'] as const){
      expect(historyStatus(dir).web[harness]).toMatchObject({sessions:1,dated:2,undated:1});
      const rows=searchHistory([question],{harness,...period},dir).items;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({dateSource:'matched-turn',gaps:['visible-only']});
      expect(rows[0].timeBasis).toBe(harness==='gemini'?'activity':undefined);
      expect(searchHistory([],{session:rows[0].id,...period,role:'assistant'},dir).items[0].timeBasis).toBe(rows[0].timeBasis);
    }
  }
  // A second source containing the same exchange makes the match ambiguous.
  const another=thread('different',question);
  another.mapping.first.message.create_time+=10000;
  another.mapping.answer.message.create_time+=10001;
  await importHistory(file('copy.json',[another]),false,home);
  expect(searchHistory([],{session:original,...period},home).items).toHaveLength(0);
  expect(historyStatus(home).web.chatgpt?.undated).toBe(3);
});

test('explicit web import restricts the service and plain JSON recall never picks a file or an SSH alias',()=>{
  const path=archive([['conversations.json',JSON.stringify([thread('a','test')])],['MyActivity.json',prompt]]);
  mkdirSync(join(root,'Downloads'));
  writeFileSync(join(root,'Downloads','chatgpt-demo.zip'),'unreadable');
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall',...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8'});
  expect(JSON.parse(run().stdout)).toMatchObject({web:{},sources:[{source:'local'}]});
  for(const args of [['import',path,'--harness','pi'],['--harness','unknown'],['import',path,'--host','lab']])
    expect(run(...args).status).not.toBe(0);
  const result=run('import',path,'--harness','gemini');
  expect(result.status,result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({sources:['import:gemini'],imported:1});
  expect(historyStatus(home).web.chatgpt).toBeUndefined();
});

test('scoped CLI scans leave unselected clients searchable and retire only missing selected sessions',()=>{
  const logs=join(root,'.codex','sessions','2026','02','01');
  const pi=join(root,'.pi','agent','sessions','--demo--');
  mkdirSync(logs,{recursive:true});
  mkdirSync(pi,{recursive:true});
  const rollout=join(logs,'rollout-one.jsonl');
  writeFileSync(rollout,[{type:'session_meta',payload:{id:'test'}},
    {type:'event_msg',payload:{type:'user_message',message:'codex-visible'}}].map(x=>JSON.stringify(x)+'\n').join(''));
  const chat=join(pi,'sample.jsonl');
  writeFileSync(chat,[{type:'session',version:3,id:'test'},
    {type:'message',id:'a',message:{role:'user',content:'pi-visible'}}].map(x=>JSON.stringify(x)+'\n').join(''));
  const cli=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall',...args,'--json'],{env:{HOME:root,CAPSULE_HOME:home},cwd:root,encoding:'utf8'});
  for(const value of ['','all,pi','codex,','t3code','invalid'])expect(cli('--harness',value).status).not.toBe(0);
  expect(cli('--harness','pi','--harness','codex').status).not.toBe(0);
  expect(cli('--harness','codex','--list-hosts').status).not.toBe(0);
  expect(JSON.parse(cli('--harness','codex,pi').stdout).complete).toBe(2);
  rmSync(chat);
  expect(JSON.parse(cli('--harness','codex').stdout).complete).toBe(1);
  expect(searchHistory(['pi-visible'],{},home).items).toHaveLength(1);
  expect(historyStatus(home)).toMatchObject({status:'scoped',needsRecall:true});
  expect(historyStatusText(historyStatus(home))).toContain('only the selected local clients');
  expect(historyStatusText(historyStatus(home))).not.toContain('gaps');
  expect(JSON.parse(cli('--harness','pi').stdout).complete).toBe(0);
  expect(searchHistory(['pi-visible'],{},home).items).toHaveLength(0);
  expect(searchHistory(['codex-visible'],{},home).items).toHaveLength(1);
});
