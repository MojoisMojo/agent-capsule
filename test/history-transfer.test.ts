import {afterEach,beforeEach,expect,test} from 'bun:test';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {gzipSync,gunzipSync} from 'node:zlib';
import {byteSize} from '../src/presentation/format.ts';
import {exportHistory,importHistory,importSessions,transferText} from '../src/history/transfer.ts';
import {collectHistory,historyText} from '../src/history/collect.ts';
import {readHistory} from '../src/history/read.ts';
import {searchHistory} from '../src/history/search.ts';
import {planTree} from '../src/tree.ts';

let root:string,source:string,home:string,file:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'offline-'));
  source=join(root,'first');home=join(root,'second');file=join(root,'local.hcapsule');
  log(source,'original');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
function log(dir:string,text:string,id='stable'){
  const path=join(dir,'.pi','agent','sessions','--demo--');
  mkdirSync(path,{recursive:true});
  writeFileSync(join(path,id+'.jsonl'),[
    {type:'session',version:3,id,cwd:join(dir,'demo')},
    {type:'message',id:'one',message:{role:'user',content:text}},
    {type:'message',id:'tool',message:{role:'toolResult',content:'DO_NOT_SEND'}},
    {type:'message',id:'two',message:{role:'assistant',content:'reply'}},
  ].map(m=>JSON.stringify(m)+'\n').join(''));
}
const pack=(dest=file,origin=source)=>exportHistory(dest,root,origin,{HOME:origin});
const find=(q:string,opts={})=>searchHistory(q?[q]:[],opts,home).items;
function addWeb(){
  const path=join(root,'sample.capchat');
  writeFileSync(path,JSON.stringify({format:'capsule.browser.batch.v1',chats:['chatgpt','gemini'].map((client,i)=>({
    format:'capsule.browser.v1',client,conversation:String(i).repeat(64),messages:[
      {role:'user',text:'prior-'+client,postedAt:'2024-12-31T23:59:59.000Z'},
      {role:'assistant',text:'current-'+client,postedOn:'2025-01-01'},
      {role:'user',text:'undated-'+client},
    ],
  }))}));
  return importHistory(path,false,source);
}

test('web and native messages round trip through both portable exports without losing calendar precision',async()=>{
  await addWeb();
  const range={since:'2025-01-01',until:'2026-01-01'};
  for(const index of [false,true]){
    const path=join(root,String(index)+'.hcapsule');
    const packed=await exportHistory(path,root,source,{HOME:source},index);
    expect(packed).toMatchObject({sessions:3,messages:8,web:{chatgpt:{dated:2,undated:1},gemini:{dated:2,undated:1}}});
    expect(transferText(packed)).toContain('Included in this archive');
    expect(gunzipSync(readFileSync(path)).toString()).not.toContain(source);
    const receipt=await importHistory(path,false,home);
    expect(receipt).toMatchObject(index?{imported:0,duplicates:3}:{imported:3,duplicates:0});
    for(const harness of ['chatgpt','gemini']){
      const [line]=find('current',{harness,...range});
      expect(line.time).toBe('2025-01-01');
      expect(find('',{harness,session:line.id,...range}).map(m=>m.text)).toEqual(['current-'+harness]);
      expect(find('',{harness,session:line.id}).map(m=>m.time)).toEqual(['2024-12-31T23:59:59.000Z','2025-01-01',null]);
      expect(find('undated',{harness,...range})).toHaveLength(0);
      expect(searchHistory(['current'],{source:'local',harness},source).items).toHaveLength(0);
    }
  }
  const again=await pack(file,home);
  expect(again.sessions).toBe(2);
  expect(await importHistory(file,false,source)).toMatchObject({duplicates:2,imported:0});
});

test('web-only CLI archives can select one service, including when the machine has no native history',async()=>{
  await addWeb();
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall','export',...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:source,PATH:root},encoding:'utf8'});
  const single=run('--harness','gemini','-o',file);
  expect(single.status,single.stderr).toBe(0);
  expect(JSON.parse(single.stdout).sessions).toBe(1);
  expect(await importHistory(file,false,home)).toMatchObject({imported:1,messages:3});
  expect(find('current-chatgpt')).toHaveLength(0);
  const both=run('--index','-o',join(root,'both.hcapsule'));
  expect(both.status,both.stderr).toBe(0);
  expect(JSON.parse(both.stdout).sessions).toBe(2);
  const history=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'history',...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:source,PATH:root},encoding:'utf8'});
  const summary=history('--status','--year','2025');
  expect(summary.status,summary.stderr).toBe(0);
  const counts={sessions:1,messages:1,user:0,assistant:1};
  expect(JSON.parse(summary.stdout).annual).toEqual({year:2025,clients:{chatgpt:counts,gemini:counts}});
  expect(summary.stdout).not.toContain('current-');
  expect(JSON.parse(history('--harness','gemini','--year','2024').stdout).items.map((r:{text:string})=>r.text)).toEqual(['prior-gemini']);
  expect(history('--year','20xx').status).not.toBe(0);
  expect(history('--year','2025','--until','2026-01-01').status).not.toBe(0);
  expect(run('--harness','other').status).not.toBe(0);
});

test('changed web transcripts fail the export without publishing a partial archive',async()=>{
  await addWeb();
  const [item]=searchHistory(['prior-chatgpt'],{},source).items;
  writeFileSync(join(source,'history',item.path),'not archived');
  await expect(pack()).rejects.toThrow('Web history');
  expect(existsSync(file)).toBeFalse();
  const native=await exportHistory(file,root,source,{HOME:source},false,'pi');
  expect(native).toMatchObject({sessions:1,web:{}});
});
test('collection and export suggest separate web imports only in human receipts',async()=>{
  const collected=await collectHistory([],home,{name:'local',read:()=>readHistory({HOME:source},source)});
  const exported=await pack();
  const indexed=await exportHistory(join(root,'indexed.hcapsule'),root,source,{HOME:source},true);
  const imported=await importHistory(file,false,home);
  for(const command of ['cap','/cap']){
    const archive=transferText(exported,command);
    const packed=transferText(indexed,command);
    expect(packed).toContain(command==='cap'?'cap history. No import needed here.':'ask about earlier chats here. No import needed here.');
    expect(archive).not.toContain('No import needed');
    for(const [text,path] of [[archive,file],[packed,indexed.file]]){
      expect(text).toContain(path);
      expect(text).toContain(byteSize(statSync(path).size));
      expect(text).toContain('unencrypted');
      expect(text).toContain(command==='cap'?'cap recall import "<path to .hcapsule>"':'agent on that device');
    }
    for(const text of [historyText(collected,command),historyText({...collected,status:'partial'},command),archive,packed]){
      if(command==='/cap'){
        expect(text).toContain('chats');
        expect(text).not.toMatch(/\/cap |--[a-z]/);
        continue;
      }
      expect(text).toContain('conversations.json');
      expect(text).toContain('MyActivity.json');
      expect(text).toContain('prompts only');
      expect(text).toContain(' '+command+' recall import "<path to ZIP>"');
    }
    expect(transferText(imported,command)).not.toContain('Google Takeout');
  }
  expect(historyText({...collected,status:'failed',complete:0})).not.toContain('Google Takeout');
  expect(JSON.stringify([collected,exported,indexed])).not.toContain('Google Takeout');
});
test('portable history is local only, private, searchable, and survives a local rescan',async()=>{
  const result=await pack();
  expect(result).toMatchObject({sessions:1,messages:2,encrypted:false});
  expect(existsSync(join(source,'history'))).toBeFalse();
  expect(statSync(file).mode&0o777).toBe(0o600);
  const data=gunzipSync(readFileSync(file)).toString();
  expect(data).not.toContain('DO_NOT_SEND');
  expect(data).not.toContain(source);
  await expect(pack()).rejects.toThrow();
  expect(planTree(root,10,'workspace').excluded).toContainEqual({path:'local.hcapsule',reason:'private-history'});
  const first=await importHistory(file,false,home);
  expect(first).toMatchObject({imported:1,duplicates:0,conflicts:0,messages:2});
  expect(JSON.stringify(first)).not.toContain('original');
  expect(find('original',{source:first.sources[0]})).toHaveLength(1);
  expect(find('',{session:find('original')[0].id}).map(x=>x.text)).toEqual(['original','reply']);
  expect(await importHistory(file,false,home)).toMatchObject({duplicates:1,imported:0});
  log(home,'second chat');
  await collectHistory([],home,{name:'local',read:()=>readHistory({HOME:home},home)});
  expect(find('original')[0].retained).toBeUndefined();
  expect(find('')).toHaveLength(2);
  const next=join(root,'next.hcapsule');
  expect(await pack(next,home)).toMatchObject({sessions:1});
  expect(gunzipSync(readFileSync(next)).toString()).not.toContain('original');
  expect(existsSync(join(home,'store'))).toBeFalse();
});
test('stable device identity preserves conflicts, opt-in copies and repeat imports are idempotent',async()=>{
  await pack();await importHistory(file,false,home);
  const old=find('original')[0];
  const next=join(root,'next.hcapsule');
  log(source,'edited');
  await pack(next);
  expect(await importHistory(next,false,home)).toMatchObject({conflicts:1,conflictIds:[old.id],imported:0});
  expect(find('edited')).toHaveLength(0);
  expect(await importHistory(next,true,home)).toMatchObject({conflicts:1,keptBoth:1,imported:1});
  expect(await importHistory(next,true,home)).toMatchObject({duplicates:1,imported:0});
  expect(find('original')[0].id).toBe(old.id);
  expect(find('edited')).toHaveLength(1);
  const third=join(root,'third.hcapsule');
  const device=join(root,'another');
  log(device,'elsewhere');await pack(third,device);
  expect(await importHistory(third,false,home)).toMatchObject({imported:1,conflicts:0});
  expect(find('')).toHaveLength(3);
});
test('broken gzip tails, injected clients and trailing frames publish no sessions',async()=>{
  log(source,'bad'.repeat(13000),'more');
  await pack();
  const original=readFileSync(file),data=gunzipSync(original);
  const injected=Buffer.from(data);
  injected.write('..',injected.indexOf('"harness":"pi"')+11);
  for(const bytes of [original.subarray(0,-4),gzipSync(injected),gzipSync(Buffer.concat([data,Buffer.from('x')]))]){
    writeFileSync(file,bytes);
    await expect(importHistory(file,false,home)).rejects.toThrow();
    expect(readdirSync(join(home,'history','sessions'),{recursive:true}).filter(n=>String(n).endsWith('.jsonl'))).toHaveLength(0);
  }
  writeFileSync(file,original);
  expect(await importHistory(file,false,home)).toMatchObject({imported:2});
});
test('late storage errors roll back additions and preserve previous sessions',async()=>{
  await pack();await importHistory(file,false,home);
  log(source,'later','new');
  await expect(importSessions(home,false,async add=>{
    for(const result of readHistory({HOME:source},source))add('import:later',result);
    throw Object.assign(new Error('disk full'),{code:'ENOSPC'});
  })).rejects.toThrow('disk full');
  expect(find('original')).toHaveLength(1);
  expect(find('later')).toHaveLength(0);
  expect(readdirSync(join(home,'history','sessions'),{recursive:true}).filter(n=>String(n).endsWith('.jsonl'))).toHaveLength(1);
});
test('packaged CLI offline operations need neither SSH nor a previous collection',()=>{
  const run=(dir:string,...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall',...args,'--json'],{cwd:root,env:{HOME:dir,PATH:root},encoding:'utf8'});
  const out=run(source,'export','-o',file);
  expect(out.status,out.stderr).toBe(0);
  expect(JSON.parse(out.stdout).file).toBe(file);
  const into=run(home,'import',file);
  expect(into.status,into.stderr).toBe(0);
  expect(JSON.parse(into.stdout).imported).toBe(1);
  expect(searchHistory(['original'],{},join(home,'.capsule')).items).toHaveLength(1);
  expect(run(home,'import',file,'--on-conflict','overwrite').status).not.toBe(0);
  expect(run(home,'export','--host','laptop').status).not.toBe(0);
  for(const args of [['--index'],['import',file,'--index'],['export','--index','--host','laptop']])
    expect(run(home,...args).status).not.toBe(0);
  const packed=run(source,'export','--index');
  expect(packed.status,packed.stderr).toBe(0);
  const receipt=JSON.parse(packed.stdout);
  expect(receipt.file).toStartWith(join(source,'.capsule','exports'));
  expect(receipt.history.sources).toMatchObject([{source:'local',clients:{pi:{sessions:1,messages:2}}}]);
  expect(packed.stdout).not.toContain('original');
  expect(searchHistory(['original'],{source:'local'},join(source,'.capsule')).items).toHaveLength(1);
});

test('one indexed export refreshes local history and leaves earlier files and other sources alone',async()=>{
  const indexed=(path:string)=>exportHistory(path,root,source,{HOME:source},true);
  const existing=join(root,'other.hcapsule');
  log(home,'not from this device','elsewhere');
  await pack(existing,home);
  await importHistory(existing,false,source);
  const archive=await indexed(file);
  expect(archive.history?.sources[0]).toMatchObject({source:'local',complete:1});
  expect(gunzipSync(readFileSync(file)).toString()).not.toContain('not from this device');
  expect(searchHistory(['not from this device'],{},source).items).toHaveLength(1);
  const first=readFileSync(file);
  log(source,'new decision');
  await expect(indexed(file)).rejects.toThrow();
  expect(readFileSync(file)).toEqual(first);
  expect(searchHistory(['original'],{},source).items).toHaveLength(1);
  const next=join(root,'next.hcapsule');
  await indexed(next);
  expect(searchHistory(['original'],{},source).items).toHaveLength(0);
  const query=searchHistory(['new decision'],{source:'local'},source);
  expect(query.items).toHaveLength(1);
  await importHistory(next,false,home);
  expect(find('new decision').map(x=>x.text)).toEqual(query.items.map(x=>x.text));
  const empty=join(root,'empty.hcapsule');
  await expect(exportHistory(empty,root,source,{HOME:join(root,'absent')},true)).rejects.toThrow('No readable');
  expect(existsSync(empty)).toBeFalse();
  expect(searchHistory(['new decision'],{},source).items).toHaveLength(1);
});

test('byte sizes promote when rounding reaches the next unit',()=>{
  expect(byteSize(1024**2-1)).toBe('1.0 MiB');
  expect(byteSize(1024**2-51)).toBe('1.0 MiB');
  expect(byteSize(1024**2-52)).toBe('1023.9 KiB');
  expect(byteSize(1024**2/2)).toBe('512.0 KiB');
});
