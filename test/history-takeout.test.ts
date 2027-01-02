import {afterEach,beforeEach,expect,test} from 'bun:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from '../src/sqlite.ts';
import {prepareSession} from '../src/history/collect.ts';
import {digest} from '../src/history/messages.ts';
import {readTakeout} from '../src/history/takeout.ts';
import {exportHistory,importHistory,importSessions,upgradeBrowserHistory} from '../src/history/transfer.ts';
import {historyStatus} from '../src/history/status.ts';
import {searchHistory} from '../src/history/search.ts';

let root:string,home:string,file:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'takeout-'));
  home=join(root,'private');file=join(root,'MyActivity.html');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));

function card(text:string,heading='Gemini Apps'){
  return '<div class="outer-cell"><div class="header-cell"><p>'+heading+'<br></p></div>'+
    '<div class="content-cell mdl-typography--text-right">PRIVATE</div>'+
    '<div class="content-cell">'+text+'</div>'+
    '<div class="content-cell mdl-typography--caption">PRIVATE</div></div>';
}
const wrap=(cards:string)=>'<html><head><title>My Activity History</title></head><body>'+cards+'</body></html>';
const date='Jan 2, 2025, 3:04:05 PM UTC';
const read=()=>importHistory(file,false,home);

test('a prompt-only HTML copy does not split a matched Takeout activity',async()=>{
  const json=join(root,'MyActivity.json'),bare=join(root,'bare.html');
  writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>answer')));
  writeFileSync(bare,wrap(card('Prompted continue<br>'+date)));
  writeFileSync(json,JSON.stringify([{header:'Gemini Apps',title:'Prompted continue',time:'2025-01-02T15:04:05.123Z'}]));
  const orders=[[file,json,bare],[file,bare,json],[json,file,bare],[json,bare,file],[bare,json,file],[bare,file,json]];
  const pair={sessions:1,messages:2,user:1,assistant:1};
  for(const [i,order] of orders.entries()){
    const dir=join(home,String(i));
    for(const path of order){
      expect(await importHistory(path,false,dir)).toMatchObject({conflicts:0});
      expect(searchHistory(['continue'],{role:'user'},dir).items).toHaveLength(1);
    }
    for(const path of order)expect(await importHistory(path,false,dir)).toMatchObject({duplicates:1,imported:0});
    expect(historyStatus(dir,undefined,2025).annual?.clients.gemini).toEqual(pair);
  }
  const {file:archive}=await exportHistory('year.hcapsule',root,join(home,'0'),{HOME:root},false,'gemini');
  const target=join(root,'destination');
  expect(await importHistory(archive,false,target)).toMatchObject({imported:3});
  expect(historyStatus(target,undefined,2025).annual?.clients.gemini).toEqual(pair);
});

test('a bare Takeout card preserves precise repeats when more JSON arrives',async()=>{
  const json=join(root,'MyActivity.json');
  const ask=(ms:string)=>({header:'Gemini Apps',title:'Prompted continue',time:'2025-01-02T15:04:05.'+ms+'Z'});
  writeFileSync(json,JSON.stringify([ask('450')]));
  await importHistory(json,false,home);
  const db=new DatabaseSync(join(home,'history','index.sqlite'));
  try{db.exec('ALTER TABLE gemini_activities DROP COLUMN rounded');}finally{db.close();}
  writeFileSync(file,wrap(card('Prompted continue<br>'+date)));
  await read();
  const times=()=>searchHistory(['continue'],{role:'user'},home).items.map(m=>m.time);
  expect(times()).toEqual([ask('450').time]);
  writeFileSync(json,JSON.stringify([ask('000')]));
  expect(await importHistory(json,false,home)).toMatchObject({imported:1,conflicts:0});
  expect(times()).toEqual([ask('450').time,ask('000').time]);
  writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>answer')));
  expect(await read()).toMatchObject({imported:1,conflicts:0});
  expect(times()).toEqual([ask('450').time,ask('000').time]);
  expect(historyStatus(home,undefined,2025).annual?.clients.gemini).toEqual({sessions:2,messages:3,user:2,assistant:1});
});

test('Takeout keeps repeated prompts at distinct instants and other prompts at the same instant',async()=>{
  const json=join(root,'MyActivity.json');
  const ask=(time:string,text='继续')=>({header:'Gemini Apps',title:'Prompted '+text,time:'2025-01-02T15:04:'+time+'Z'});
  writeFileSync(json,JSON.stringify([ask('05'),ask('05.450'),ask('06'),ask('05','换个例子')]));
  writeFileSync(file,wrap(card('提示词：继续<br>2025年1月2日 下午11:04:05 GMT+8<br>好的','Gemini 应用')));
  for(const [first,second] of [[file,json],[json,file]]){
    const dir=first===file?home:join(root,'json-first');
    await importHistory(first,false,dir);
    await importHistory(second,false,dir);
    expect(historyStatus(dir,undefined,2025).annual?.clients.gemini).toEqual({sessions:4,messages:5,user:4,assistant:1});
    expect(searchHistory(['继续'],{role:'user'},dir).items.map(m=>m.time)).toEqual([
      '2025-01-02T15:04:06.000Z','2025-01-02T15:04:05.450Z','2025-01-02T15:04:05.000Z']);
  }
});

test('Takeout repairs existing copies on upgrade and after offline transfer without deleting the originals',async()=>{
  const json=join(root,'MyActivity.json');
  writeFileSync(json,JSON.stringify([{header:'Gemini Apps',title:'Prompted continue',time:'2025-01-02T15:04:05Z'}]));
  await importHistory(json,false,home);
  const [original]=searchHistory([],{harness:'gemini'},home).items;
  writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>answer')));
  await read();
  const db=new DatabaseSync(join(home,'history','index.sqlite'));
  try{db.exec('DROP TABLE gemini_activities; DELETE FROM web_dates');}finally{db.close();}
  const counts=(dir:string)=>historyStatus(dir,undefined,2025).annual?.clients.gemini;
  expect(counts(home)?.user).toBe(2);
  await upgradeBrowserHistory(home);
  await upgradeBrowserHistory(home);
  expect(searchHistory([],{session:original.id},home).items).toMatchObject([{text:'continue'}]);
  const {file:archive}=await exportHistory('year.hcapsule',root,home,{HOME:root},false,'gemini');
  const target=join(root,'destination');
  await importHistory(archive,false,target);
  for(const dir of [home,target])expect(counts(dir)).toEqual({sessions:1,messages:2,user:1,assistant:1});
});

test('an edited Takeout reply still conflicts after upgrading a kept version or adding a complement',async()=>{
  const json=join(root,'MyActivity.json');
  writeFileSync(json,JSON.stringify([{header:'Gemini Apps',title:'Prompted continue',time:'2025-01-02T15:04:05.000Z'}]));
  for(const legacy of [true,false]){
    const dir=join(home,legacy?'old':'new');
    await importHistory(json,false,dir);
    writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>original reply')));
    if(legacy){
      // Before complements, keep-both stored the HTML under a version of the JSON path.
      await importSessions(dir,false,async add=>readTakeout(file,session=>{
        const {entry}=prepareSession(root,'import:gemini',session);
        add('import:gemini',{...session,id:digest(session.id,entry.sha256)});
      }));
      const db=new DatabaseSync(join(dir,'history','index.sqlite'));
      try{db.exec('DROP TABLE gemini_activities; DELETE FROM web_dates');}finally{db.close();}
      await upgradeBrowserHistory(dir);
    }else expect(await importHistory(file,false,dir)).toMatchObject({imported:1,conflicts:0});
    expect(await importHistory(file,false,dir)).toMatchObject({duplicates:1,imported:0,conflicts:0});
    writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>edited reply')));
    expect(await importHistory(file,false,dir)).toMatchObject({imported:0,conflicts:1,keptBoth:0});
    expect(historyStatus(dir,undefined,2025).annual?.clients.gemini).toEqual({sessions:1,messages:2,user:1,assistant:1});
    expect(await importHistory(file,true,dir)).toMatchObject({imported:1,conflicts:1,keptBoth:1});
    expect(await importHistory(file,true,dir)).toMatchObject({imported:0,duplicates:1,conflicts:0});
    expect(searchHistory(['reply'],{role:'assistant'},dir).items).toHaveLength(2);
  }
});

test('a second spelling of a precise Takeout time does not undo a unique match or hide a changed reply',async()=>{
  const json=join(root,'MyActivity.json');
  writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>original reply')));
  await read();
  for(const time of ['2025-01-02T15:04:05.123Z','2025-01-02T16:04:05.123+01:00']){
    writeFileSync(json,JSON.stringify([{header:'Gemini Apps',title:'Prompted continue',time}]));
    await importHistory(json,false,home);
  }
  expect(historyStatus(home,undefined,2025).annual?.clients.gemini).toEqual({sessions:1,messages:2,user:1,assistant:1});
  writeFileSync(file,wrap(card('Prompted continue<br>'+date+'<br>edited reply')));
  expect(await read()).toMatchObject({imported:0,conflicts:1});
  expect(searchHistory(['edited reply'],{},home).items).toHaveLength(0);
});

test('Takeout activity keeps dated pairs separate, ignores unrelated product cards and drops active markup',async()=>{
  const long='字'.repeat(25000);
  writeFileSync(file,wrap(
    card('Prompted&nbsp;What &amp; why?<br>'+long+'<br>'+date+
      '<br><p>Use <a href="missing">the link</a></p><pre>  one\n  two</pre>'+
      '<script>PRIVATE</script><style>PRIVATE</style><span hidden>PRIVATE</span><img src="missing">')+
    card('Prompted next<br>Jan 3, 2025, 12:04:05 AM GMT+08:00<br>')+
    card('Prompted PRIVATE<br>'+date+'<br>PRIVATE','Search')+card('Visited PRIVATE<br>'+date)));
  expect(await read()).toMatchObject({imported:2,skipped:1,messages:3,partial:2});
  const [match]=searchHistory(['What & why'],{role:'user',harness:'gemini'},home).items;
  expect(match).toMatchObject({gaps:['single-turn'],time:'2025-01-02T15:04:05.000Z'});
  expect(searchHistory([],{session:match.id},home).items.map(m=>m.timeBasis)).toEqual(['activity','activity']);
  expect(searchHistory([],{session:match.id},home).items.map(m=>m.role)).toEqual(['user','assistant']);
  expect(searchHistory(['the link'],{},home).items[0].text).toContain('  one\n  two');
  expect(searchHistory(['next'],{},home).items[0]).toMatchObject({gaps:['prompt-only'],time:'2025-01-02T16:04:05.000Z'});
  expect(searchHistory(['PRIVATE'],{},home).items).toHaveLength(0);
  expect(await read()).toMatchObject({duplicates:2,imported:0});
});

test('recognized Chinese activity and numeric zones never depend on the local calendar',async()=>{
  writeFileSync(file,wrap(card('提示词：继续<br>2025年1月1日 上午12:30:00 GMT+8<br><p>好的</p>','Gemini 应用')));
  expect(await read()).toMatchObject({imported:1,messages:2});
  const [hit]=searchHistory(['好的'],{role:'assistant',until:'2025-01-01'},home).items;
  expect(hit.time).toBe('2024-12-31T16:30:00.000Z');
});

test('ambiguous boundaries, unknown time zones, invalid dates and truncated documents publish nothing',async()=>{
  const good=card('Prompted hello<br>'+date+'<br>answer');
  for(const html of [wrap(good).slice(0,-7),wrap(card('Prompted no date<br>text')),
    wrap(card('Prompted example<br>'+date+'<br>'+date+'<br>text')),
    wrap(card('Prompted example<br>Feb 31, 2025, 3:04:05 PM UTC<br>text')),
    wrap(card('Prompted example<br>Feb 20, 2025, 3:04:05 PM CST<br>text'))]){
    writeFileSync(file,html);
    await expect(read()).rejects.toThrow('MyActivity.html');
  }
  writeFileSync(file,wrap(good));
  expect(await read()).toMatchObject({imported:1,duplicates:0});
});
