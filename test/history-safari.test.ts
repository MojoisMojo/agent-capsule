import {afterEach,beforeEach,expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {runInNewContext,Script} from 'node:vm';
import {collectSafari,safariReceipt} from '../src/history/safari.ts';
import {safariSite,type RunScript} from '../src/history/safari-automation.ts';
import {pageScript,pollScript} from '../src/history/safari-page.js';
import {searchHistory} from '../src/history/search.ts';
import {historyStatus} from '../src/history/status.ts';
import {exportHistory,importHistory} from '../src/history/transfer.ts';
import type {SafariClient} from '../src/history/clients.ts';

let root:string,home:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'browser-synthetic-'));
  home=join(root,'history-home');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));

const start=Date.parse('2026-06-01T12:00:00.000Z');
const recent='2026-05-01T12:00:00.000Z';
const route=(site:SafariClient,id:string)=>safariSite[site]+(site==='chatgpt'?'/c/':'/app/')+id;
function chat(site:SafariClient,id:string,dates:(string|undefined)[]=[recent]){
  return {format:'capsule.browser.v1',client:site,conversation:createHash('sha256').update(site+':'+id).digest('hex'),
    coverage:{reason:'settled'},messages:dates.map((postedAt,i)=>({role:i%2?'assistant':'user',text:'fixture-'+i,postedAt,
      ...(site==='gemini' && postedAt?{timeBasis:'activity'}:{})}))};
}

// Mock the stdin/stdout contract of osascript, not the collector. Compile
// every JS payload to catch broken serialization or quoting in a build.
function mockSafari(){
  let now=start,site:SafariClient='chatgpt',next:unknown;
  const opened:SafariClient[]=[],closed:SafariClient[]=[],visits:string[]=[],notices:string[]=[];
  const pages=new Map<string,unknown[]>();
  const lists:Record<SafariClient,unknown>={chatgpt:[],gemini:[]};
  const add=(client:SafariClient,id:string,responses:unknown[],revision?:string)=>{
    const url=route(client,id);
    (lists[client] as unknown[]).push({url,revision});
    pages.set(url,responses);
  };
  const execute:RunScript=async source=>{
    if(source.includes('make new document')){
      site=source.includes(safariSite.gemini)?'gemini':'chatgpt';
      opened.push(site);
      return '314';
    }
    expect(source).toContain('window id 314');
    expect(source).toContain('count of tabs of workWindow');
    expect(source).toContain(safariSite[site]+'/');
    if(source.includes('close workWindow')){closed.push(site);return '';}
    const chunks=source.match(/set sourceText to (.*)/)![1].match(/"(?:[^"\\]|\\.)*"/g)!;
    expect(chunks.every(chunk=>chunk.length<10000)).toBe(true);
    const script=chunks.map(chunk=>JSON.parse(chunk)).join('');
    new Script(script);
    if(script.includes('delete window[k]'))return JSON.stringify(next);
    if(script.includes('capsulePreviousGemini') && script.includes('location.assign(')){
      const url=[...pages.keys()].find(url=>script.includes(JSON.stringify(url)))!;
      expect(url).toBeDefined();
      visits.push(url);
      next={opened:true};
    }else if(script.includes('capsulePreviousBubbles')){
      const responses=pages.get(visits.at(-1)!)!;
      next=responses.length>1?responses.shift():responses[0];
    }else{
      expect(script).toContain('capsule-sidebar');
      next={reason:'settled',items:lists[site]};
    }
    return 'pending';
  };
  const options={home,execute,delay:async(ms:number)=>{now+=ms;},now:()=>now,notify:(s:string)=>notices.push(s)};
  return {options,visits,opened,closed,notices,lists,add};
}

test('Safari clips dates, writes History, resumes and exports both sites with existing archive tools',async()=>{
  const f=mockSafari();
  for(const site of ['chatgpt','gemini'] as const){
    const stamp=site==='gemini'?(Date.parse(recent)/1000)+'.000000001':recent;
    f.add(site,'abc',[chat(site,'abc')],stamp);
    f.add(site,'abc2',[chat(site,'abc2',['2023-01-01T00:00:00.000Z',recent,undefined])]);
  }
  const first=await collectSafari(['chatgpt','gemini'],'year',f.options);
  expect(first.complete).toBe(true);
  for(const row of first.sites)expect(row).toMatchObject({read:2,messages:2,imported:2,undated:1,outside:1});
  expect(f.closed).toEqual(['chatgpt','gemini']);
  const again=await collectSafari(['chatgpt','gemini'],'year',f.options);
  for(const row of again.sites)expect(row).toMatchObject({read:1,unchanged:2,imported:0});
  expect(f.visits).toHaveLength(6);
  const all=await collectSafari(['chatgpt'],'all',f.options);
  expect(all.sites[0].read).toBe(2);
  const incremental=await collectSafari(['chatgpt'],'since',f.options);
  expect(incremental.sites[0]).toMatchObject({read:1,unchanged:2,imported:0});
  const status=historyStatus(home,undefined,2026);
  expect(status.web.chatgpt?.undated).toBe(1);
  expect(status.annual?.clients.gemini?.messages).toBe(2);
  const {file}=await exportHistory('synthetic.hcapsule',root,home,process.env,false,'chatgpt,gemini');
  const other=join(root,'copy');
  await importHistory(file,true,other);
  expect(historyStatus(other,undefined,2026).annual).toEqual(status.annual);
  const progress=readdirSync(join(home,'browser')).map(name=>readFileSync(join(home,'browser',name),'utf8')).join('');
  expect(progress+JSON.stringify(again)+safariReceipt(first)+f.notices.join('')).not.toMatch(/https?:|fixture-|\/app\/|\/c\//);
  expect(existsSync(join(home,'browser','extension'))).toBe(false);
});

test('Safari collects both sidebar titles and detects a rename without saving names in checkpoints',async()=>{
  const f=mockSafari();
  const sites=['chatgpt','gemini'] as const;
  for(const site of sites){
    f.add(site,'abc',[chat(site,'abc')],site==='gemini'?(Date.parse(recent)/1000)+'.000000001':recent);
    (f.lists[site] as {title:string}[])[0].title='Draft '+site;
  }
  const first=await collectSafari([...sites],'year',f.options);
  expect(first.complete).toBe(true);
  expect(f.visits).toHaveLength(2);
  for(const harness of sites)expect(searchHistory([],{harness},home).items[0].title).toBe('Draft '+harness);
  (f.lists.chatgpt as {title:string}[])[0].title='Final draft';
  const second=await collectSafari([...sites],'year',f.options);
  expect(f.visits).toHaveLength(3);
  expect(second.sites[0]).toMatchObject({duplicates:1,imported:0});
  const {file}=await exportHistory('titled.hcapsule',root,home,process.env,false,'chatgpt,gemini');
  const other=join(root,'copy');
  await importHistory(file,true,other);
  for(const dir of [home,other]){
    expect(searchHistory([],{harness:'chatgpt'},dir).items).toMatchObject([{title:'Final draft',count:1}]);
    expect(searchHistory([],{harness:'gemini'},dir).items).toMatchObject([{title:'Draft gemini',count:1}]);
  }
  const progress=readdirSync(join(home,'browser')).map(name=>readFileSync(join(home,'browser',name),'utf8')).join('');
  expect(progress+JSON.stringify([first,second])+f.notices.join('')).not.toMatch(/draft/i);
});

test('Safari stops a rate-limited site before the next chat, finishes the other site, then resumes',async()=>{
  const f=mockSafari();
  f.add('chatgpt','first',[chat('chatgpt','first')],recent);
  f.add('chatgpt','paused',[{error:'rateLimited'},chat('chatgpt','paused')]);
  f.add('chatgpt','last',[chat('chatgpt','last')]);
  f.add('gemini','abc',[chat('gemini','abc')]);
  const result=await collectSafari(['chatgpt','gemini'],'since',f.options);
  expect(result.complete).toBe(true);
  expect(f.opened).toEqual(['chatgpt','gemini','chatgpt']);
  expect(f.closed).toEqual(f.opened);
  expect(f.visits.map(url=>url.split('/').pop())).toEqual(['first','paused','abc','paused','last']);
  expect(f.options.now()-start).toBeGreaterThanOrEqual(60000);
  expect(historyStatus(home).web.chatgpt?.sessions).toBe(3);
});

test('Safari bounds retries, keeps only confirmed progress and respects the remaining cooldown',async()=>{
  const f=mockSafari();
  f.add('chatgpt','saved',[chat('chatgpt','saved')],recent);
  f.add('chatgpt','later',[{error:'rateLimited'}]);
  const first=await collectSafari(['chatgpt'],'year',f.options);
  expect(first.complete).toBe(false);
  expect(first.sites[0]).toMatchObject({status:'rateLimited',imported:1});
  expect(f.opened).toHaveLength(3);
  expect(historyStatus(home).web.chatgpt?.sessions).toBe(1);
  const resume=mockSafari();
  resume.add('chatgpt','saved',[chat('chatgpt','saved')],recent);
  resume.add('chatgpt','later',[chat('chatgpt','later')]);
  const retry=await collectSafari(['chatgpt'],'year',resume.options);
  expect(retry.complete).toBe(true);
  expect(resume.options.now()).toBeGreaterThanOrEqual(first.sites[0].retryAt);
  expect(resume.visits).toEqual([route('chatgpt','later')]);
});

test('Safari rejects unrelated sidebar destinations, mismatched conversations and incomplete transcripts',async()=>{
  const f=mockSafari();
  f.lists.chatgpt=[{url:'https://example.invalid/c/unrelated'}];
  expect((await collectSafari(['chatgpt'],'all',f.options)).complete).toBe(false);
  expect(f.visits).toHaveLength(0);
  f.lists.chatgpt=[];
  f.add('chatgpt','abc',[chat('gemini','abc')]);
  f.add('chatgpt','def',[{...chat('chatgpt','def'),coverage:{reason:'gap'}}]);
  f.add('chatgpt','ghi',[chat('chatgpt','different')]);
  const result=await collectSafari(['chatgpt'],'all',f.options);
  expect(result.sites[0]).toMatchObject({status:'partial',failed:3,imported:0});
  expect(historyStatus(home).web.chatgpt).toBeUndefined();
  expect(f.closed).toEqual(f.opened);
});

test('Safari stops navigation on a Gemini account change and reports missing browser support',async()=>{
  const site=safariSite.gemini;
  const context={Element:class {},location:new URL(site+'/u/1/app'),URL,
    performance:{getEntriesByType:()=>[]},document:{querySelectorAll:()=>[]},window:{},setTimeout:()=>{}};
  const source=pageScript('navigate','task',site,'clock',site+'/u/0/app/abc');
  expect(JSON.parse(runInNewContext(source,context))).toEqual({error:'unsupported'});
  Object.assign(context.Element.prototype,{checkVisibility:()=>true});
  expect(runInNewContext(source,context)).toBe('pending');
  await new Promise(resolve=>setImmediate(resolve));
  expect(JSON.parse(runInNewContext(pollScript('task'),context))).toEqual({error:'login'});
  const f=mockSafari();
  await expect(collectSafari(['gemini'],'all',{...f.options,execute:source=>source.includes('do JavaScript')?
    Promise.resolve(JSON.stringify({error:'unsupported'})):f.options.execute(source)})).rejects.toThrow(/ZIP/);
  expect(f.closed).toEqual(['gemini']);
});

test('cancelling Safari closes the work window and keeps confirmed imports without advancing past an unread chat',async()=>{
  const f=mockSafari(),controller=new AbortController();
  for(const id of ['first','second'])f.add('chatgpt',id,[chat('chatgpt',id)],recent);
  await expect(collectSafari(['chatgpt'],'since',{...f.options,signal:controller.signal,
    delay:async ms=>{
      if(ms>350)controller.abort(new Error('cancel'));
      await f.options.delay(ms);
    }})).rejects.toThrow('cancel');
  expect(f.closed).toEqual(['chatgpt']);
  expect(historyStatus(home).web.chatgpt?.sessions).toBe(1);
  const retry=await collectSafari(['chatgpt'],'since',f.options);
  expect(retry.sites[0]).toMatchObject({unchanged:1,imported:1});
  expect(f.visits).toEqual([route('chatgpt','first'),route('chatgpt','second')]);
});

test.skipIf(process.platform==='win32')('mock osascript permission errors provide recovery steps without echoing diagnostics',()=>{
  const mock=join(root,'osascript');
  writeFileSync(mock,'#!/bin/sh\nwhile read line; do :; done\necho "fixture-sensitive $DENIED" >&2\nexit 1\n',{mode:0o700});
  for(const [code,pattern] of [['(-1743)',/Privacy & Security.*Automation/],['(8)',/Advanced.*Allow JavaScript from Apple Events/]] as const){
    const r=spawnSync(process.execPath,['-e',`import {runAppleScript} from './src/history/safari-automation.ts';
      await runAppleScript('test').catch(e=>console.log(e.message));`],{encoding:'utf8',cwd:join(import.meta.dir,'..'),
      env:{HOME:root,PATH:root,LANG:'en_US.UTF-8',DENIED:code}});
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(pattern);
    expect(r.stdout+r.stderr).not.toContain('fixture-sensitive');
  }
});

test('the packaged CLI documents Safari and rejects incompatible combinations before launching',()=>{
  const run=(...args:string[])=>spawnSync(process.execPath,[join(import.meta.dir,'../lib/cli.js'),'recall',...args],
    {env:{HOME:root,CAPSULE_HOME:home,LANG:'en_US.UTF-8',SSH_TTY:'test',CAPSULE_NO_UPDATE_CHECK:'1'},encoding:'utf8'});
  const help=run('--help').stdout.replace(/\s+/g,' ');
  expect(help).toContain('Chrome, Chromium, Edge or Brave');
  expect(help).toContain('--safari');
  expect(help).toContain('Allow JavaScript from Apple Events');
  for(const args of [['--local'],['--web'],['--web-range','month'],['--safari'],['--harness','gemini']])
    expect(run('--safari',...args).status).not.toBe(0);
  for(const clients of ['codex','workbuddy','qwenwork,gemini','all']){
    const bad=run('--safari','--harness',clients);
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toContain('Use cap recall --safari');
  }
  for(const folder of ['history','browser'])expect(existsSync(join(home,folder))).toBe(false);
});
