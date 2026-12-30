import {afterEach,beforeEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {receiveBrowser} from '../src/history/receive-browser.ts';
import {importHistory,exportHistory} from '../src/history/transfer.ts';
import {historyStatus} from '../src/history/status.ts';
import {exportWebRecap} from '../src/history/web-recap.ts';
import {searchHistory} from '../src/history/search.ts';
import {planTree} from '../src/tree.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {withHistory} from '../src/history/collect.ts';

let root:string,home:string,file:string;
beforeEach(()=>{
  root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'browser-'));
  home=join(root,'private');
  file=join(root,'sample.capchat');
});
afterEach(()=>rmSync(root,{recursive:true,force:true}));
function sample(client='gemini'){
  return {format:'capsule.browser.v1',client,conversation:'a'.repeat(64),messages:[
    {role:'user',text:'哪个方案？'},{role:'assistant',text:'Plan A'},{role:'user',text:'改用 B'},
  ]};
}
function save(value:unknown){writeFileSync(file,JSON.stringify(value));}

test('a single preview reads only the matching sidebar name and diagnostics read none',async()=>{
  const {listChats}=await import(join(import.meta.dir,'../integrations/browser/capture.js'));
  const location=new URL('https://gemini.google.com/u/1/app/abc');
  const reads:string[]=[];
  class Anchor {
    constructor(public href:string,public label:string,public hidden=false){}
    closest(){return null;}
    checkVisibility(){return !this.hidden;}
    querySelector(){return null;}
    get innerText(){reads.push(this.label);return this.label;}
  }
  const links=[new Anchor('https://gemini.google.com/u/2/app/abc','wrong account'),
    new Anchor(location.href,'hidden',true),new Anchor(location.href+'d','other'),
    new Anchor(location.href,'Current\nchat'),new Anchor(location.href,'second link')];
  const document={title:'Generic page',querySelectorAll:()=>links};
  const scan=runInNewContext('('+listChats.toString()+')',{document,location,HTMLAnchorElement:Anchor,
    URL,innerHeight:900,innerWidth:1200});
  const diagnostic=await scan(null,null,false,null,'diagnose');
  expect(diagnostic.items).toBeUndefined();
  expect(reads).toEqual([]);
  const result=await scan(null,location.href,false,null,'current');
  expect(result.items).toMatchObject([{url:location.href,current:true,title:'Current chat'}]);
  expect(reads).not.toContain('other');
  expect(reads).not.toContain('hidden');
  expect(reads).not.toContain('wrong account');
  links.length=0;
  expect((await scan(null,location.href,false,null,'current')).items[0].title).toBeUndefined();
});

test('browser titles can be backfilled without adding messages or leaking into receipts',async()=>{
  for(const client of ['gemini','chatgpt','doubao-web']){
    const data=sample(client);
    save(data);
    await importHistory(file,false,home);
    const lookup=()=>searchHistory([],{harness:client},home).items;
    const [original]=lookup();
    expect(original).not.toHaveProperty('title');
    for(const title of [42,' '.repeat(12),'a'.repeat(4097)]){
      save({...data,title});
      await importHistory(file,false,home);
      expect(lookup()).toEqual([original]);
    }
    save({...data,title:'Plan\n\u202eReview Bearer '+'a'.repeat(24)});
    const receipt=await importHistory(file,false,home);
    expect(receipt).toMatchObject({imported:0,duplicates:1,messages:0});
    expect(JSON.stringify(receipt)).not.toContain('Review');
    expect(lookup()).toEqual([{...original,title:'Plan Review [REDACTED]'}]);
    save({...data,title:'改名'});
    await importHistory(file,false,home);
    expect(lookup()).toEqual([{...original,title:'改名'}]);
  }
});

test('browser previews keep conversation order without inventing message dates or exporting raw identifiers',async()=>{
  for(const client of ['gemini','chatgpt','doubao-web']){
    const data=sample(client);
    save(data);
    const result=await importHistory(file,false,home);
    expect(result).toMatchObject({sources:['import:browser'],imported:1,partial:1,messages:3});
    expect(JSON.stringify(result)).not.toContain('Plan A');
    expect(await importHistory(file,false,home)).toMatchObject({imported:0,duplicates:1});
    const [hit]=searchHistory(['方案'],{harness:client,role:'user'},home).items;
    expect(hit).toMatchObject({time:null,source:'import:browser',gaps:['visible-only']});
    expect(searchHistory([],{session:hit.id},home).items.map(m=>m.text)).toEqual(data.messages.map(m=>m.text));
    expect(readFileSync(join(home,'history',hit.path),'utf8')).not.toContain(data.conversation);
    data.messages[2].text='改用 C';
    save(data);
    expect(await importHistory(file,false,home)).toMatchObject({conflicts:1,imported:0});
    expect(searchHistory(['改用 C'],{harness:client},home).items).toHaveLength(0);
    expect(await importHistory(file,true,home)).toMatchObject({keptBoth:1,imported:1});
    expect(searchHistory(['改用 C'],{harness:client},home).items).toHaveLength(1);
    expect(searchHistory(['改用 B'],{harness:client},home).items).toHaveLength(1);
  }
  expect(searchHistory([],{since:'2020-01-01'},home).items).toHaveLength(0);
  expect(planTree(root,10,'workspace').excluded).toContainEqual({path:'sample.capchat',reason:'private-history'});
});

test('Doubao web keeps dated and undated turns separate from office files across archive round trips',async()=>{
  const full={...sample('doubao-web'),title:'测试对话',messages:[
    {role:'user',text:'没有时间的消息'},
    {role:'assistant',text:'按天记录',postedOn:'2026-04-05'},
    {role:'user',text:'本年消息',postedAt:'2026-05-07T10:11:12.000Z'},
  ]};
  save({...full,messages:full.messages.slice(1),positions:[1,2]});
  await importHistory(file,false,home,'doubao-web');
  save(full);
  await importHistory(file,true,home,'doubao-web');
  const {file:archive}=await exportHistory('web.hcapsule',root,home,{HOME:root},false,'doubao-web');
  const copy=join(root,'copy');
  await importHistory(archive,true,copy);
  for(const dir of [home,copy]){
    const status=historyStatus(dir,undefined,2026);
    expect(status.web['doubao-web']).toMatchObject({messages:3,dated:2,undated:1});
    expect(status.annual?.clients['doubao-web']).toMatchObject({messages:2,user:1,assistant:1});
    expect(searchHistory(['按天记录'],{harness:'doubao-web'},dir).items).toMatchObject([{title:'测试对话',time:'2026-04-05'}]);
    expect(searchHistory([],{harness:'doubao'},dir).items).toEqual([]);
  }
  await expect(importHistory(file,true,home,'gemini')).rejects.toThrow('selected service');
  const html=join(root,'MyActivity.html');
  writeFileSync(html,'<div>unrelated</div>');
  await expect(importHistory(html,false,home,'doubao-web')).rejects.toThrow('.capchat');
});

test('Recap projects only timed prompts from one website without changing the local scan',async()=>{
  save({...sample('doubao-web'),messages:[{role:'user',text:'No time'},{role:'user',text:'Day only',postedOn:'2026-01-01'}]});
  await importHistory(file,false,home);
  expect(()=>exportWebRecap('doubao-web',home)).toThrow('No timestamped');
  const current=join(home,'history','manifest.json');
  writeFileSync(current,'local scan');
  const timed={role:'user',text:'Visible prompt',postedAt:'2026-01-02T00:00:00.000Z'};
  const full={...sample('doubao-web'),conversation:'b'.repeat(64),title:'Omitted title',messages:[
    timed,{...timed,role:'assistant',text:'Omitted answer'},{role:'user',text:'No date'}]};
  for(const data of [{...full,client:'chatgpt'}, {...full,messages:[timed]}, full]){
    save(data);
    await importHistory(file,true,home);
  }
  const receipt=exportWebRecap('doubao-web',home);
  expect(receipt).toMatchObject({prompts:1,client:'doubao-web',encrypted:false});
  const output=join(receipt.directory,'history');
  const manifest=JSON.parse(readFileSync(join(output,'manifest.json'),'utf8'));
  expect(manifest).toMatchObject({version:1,selected:['doubao-web'],sessions:[{harness:'doubao-web',count:1}]});
  expect(JSON.stringify(manifest)).not.toMatch(/Omitted|Visible prompt/);
  expect(JSON.parse(readFileSync(join(output,manifest.sessions[0].path),'utf8')))
    .toMatchObject({role:'user',text:timed.text,time:timed.postedAt});
  expect(readFileSync(current,'utf8')).toBe('local scan');
  expect(planTree(receipt.directory,10,'workspace').excluded).toContainEqual({path:'history',reason:'private-history'});
});

test('browser import rejects unknown clients, roles, broken and empty previews',async()=>{
  for(const data of [sample('codex'),{...sample(),format:'other'},{...sample(),conversation:'..'},
    {...sample(),messages:[]},{...sample(),messages:[{role:'user',text:'visible'},{role:'tool',text:'other'}]},null]){
    save(data);
    await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule chat preview');
  }
  writeFileSync(file,'{"text":"private body"');
  await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule chat preview');
  save(sample());
  expect(await importHistory(file,false,home)).toMatchObject({imported:1,duplicates:0});
});

test('only explicit ISO message timestamps participate in annual review filters',async()=>{
  const data=sample();
  const timed=(postedAt:string)=>({...data,messages:[{...data.messages[0],postedAt},data.messages[1]]});
  for(const invalid of ['today','2025-01-01','2025-02-30T10:30:00.000Z']){
    save(timed(invalid));
    await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule chat preview');
  }
  save(timed('2025-01-01T00:00:00.000Z'));
  expect((await importHistory(file,false,home)).web?.gemini).toMatchObject({messages:2,undated:1});
  expect(searchHistory([],{harness:'gemini',role:'user',since:'2025-01-01',until:'2026-01-01'},home).items).toHaveLength(1);
  expect(searchHistory([],{harness:'gemini',role:'assistant',since:'2025-01-01'},home).items).toHaveLength(0);
});

test('batch previews are atomic and share identities with single downloads',async()=>{
  const a=sample(),b=sample('chatgpt');
  for(const chats of [[],[a,null],[a,{...b,messages:[]}],[a,{format:'capsule.browser.batch.v1',chats:[b]}],Array(101).fill(a)]){
    save({format:'capsule.browser.batch.v1',chats});
    await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule chat preview');
  }
  save({format:'capsule.browser.batch.v1',chats:[a,b]});
  expect(await importHistory(file,false,home)).toMatchObject({imported:2,messages:6,partial:2,duplicates:0});
  expect(await importHistory(file,false,home)).toMatchObject({imported:0,duplicates:2});
  save(b);
  expect(await importHistory(file,false,home)).toMatchObject({imported:0,duplicates:1});
});

test('preview import works through the packaged launcher without any browser or SSH',()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8'});
  save(sample('chatgpt'));
  const result=run('recall','import',file);
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout).not.toContain('Plan A');
  const lookup=run('history','--harness','chatgpt','--role','assistant');
  expect(lookup.status,lookup.stderr).toBe(0);
  expect(JSON.parse(lookup.stdout).items[0].text).toBe('Plan A');
});

test('the extension has no background script and only optional access to the three chat sites',()=>{
  const manifest=JSON.parse(readFileSync(join(import.meta.dir,'../integrations/browser/manifest.json'),'utf8'));
  expect(manifest.permissions).toEqual(['activeTab','scripting']);
  expect(manifest.optional_permissions).toEqual(['nativeMessaging']);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.optional_host_permissions).toEqual(['https://chatgpt.com/*','https://gemini.google.com/*','https://www.doubao.com/*']);
  expect(manifest.content_scripts).toBeUndefined();
  expect(manifest.background).toBeUndefined();
  expect(manifest.content_security_policy.extension_pages).toContain("default-src 'none'");
  expect(manifest.content_security_policy.extension_pages.split('connect-src ')[1]).toBe("'self' http://127.0.0.1:*");
  expect(manifest.web_accessible_resources).toEqual([{resources:['launch.html'],matches:['http://127.0.0.1/*']}]);
});

test('setup locates the bundled extension and web mode never falls through to other sources',()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),...args,'--json'],{cwd:root,env:{HOME:root,CAPSULE_HOME:home,PATH:root},encoding:'utf8',timeout:3000});
  const setup=run('setup','--browser');
  expect(setup.status,setup.stderr).toBe(0);
  const {directory,steps}=JSON.parse(setup.stdout);
  expect(directory).toBe(join(home,'browser','extension'));
  expect(steps[1]).toMatch(/Developer mode|开发者模式/);
  expect(steps[2]).toMatch(/Load unpacked|加载未打包/);
  const file=join(home,'browser','extension','manifest.json');
  const before=readFileSync(file,'utf8');
  expect(run('setup','--browser').status).toBe(0);
  expect(readFileSync(file,'utf8')).toBe(before);
  expect(planTree(root,10,'workspace').excluded).toContainEqual({path:'private/browser',reason:'private-history'});
  for(const args of [['setup','--browser','--skills'],['setup','--pi','--browser'],['setup','--browser','--pi-roam'],
    ['setup','--browser','--dsh-profile','web'],['setup','--browser','extra'],['recall','--web','--local'],
    ['recall','import','test','--web'],['recall','--web','--index'],['recall','--web','-o','archive.hcapsule'],
    ['recall','--web','--host','remote'],['recall','--web','--on-conflict','replace']]){
    const bad=run(...args);
    expect(bad.status).toBeGreaterThan(0);
    expect(bad.stderr).not.toContain('private code');
  }
});

function withDisplay<T>(start:()=>T){
  const display=process.env.DISPLAY;
  process.env.DISPLAY=':fixture';
  try{return start();}
  finally{if(display===undefined)delete process.env.DISPLAY;else process.env.DISPLAY=display;}
}

test('one-time receipt rejects websites, wrong codes and replays and only returns counts',async()=>{
  let ready!:(code:string)=>void;
  const code=new Promise<string>(resolve=>ready=resolve);
  const receipt=withDisplay(()=>receiveBrowser(ready,false,home,4000));
  const [port,secret]=(await code).split('.');
  const base='http://127.0.0.1:'+port;
  const origin='chrome-extension://'+'b'.repeat(32);
  const post=(source:string,key:string)=>fetch(base+'/import',{
    method:'POST',headers:{origin:source,'x-capsule-web':key},body:JSON.stringify(sample()),
  });
  const denied=await post('https://example.org',secret);
  expect(denied.status).toBe(403);
  expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  expect((await post(origin,'invalid')).status).toBe(403);
  expect((await fetch(base+'/history',{headers:{origin}})).status).toBe(404);
  const pair=await fetch(base+'/pair',{headers:{origin}});
  expect(await pair.json()).toEqual({proof:createHash('sha256').update(secret).digest('hex')});
  const response=await post(origin,secret);
  expect(await response.json()).toEqual({imported:1,messages:3,duplicates:0,conflicts:0,keptBoth:0});
  expect(await receipt).toMatchObject({imported:1,messages:3,partial:1});
  expect(await post(origin,secret).then(r=>r.ok,()=>false)).toBe(false);
});

test('the web receiver expires even when no extension connects',async()=>{
  await expect(withDisplay(()=>receiveBrowser(()=>{},false,home,40))).rejects.toThrow('expired');
});

test.skipIf(process.platform!=='linux')('local Chrome connection only accepts its registered origin and disconnect leaves history intact',()=>{
  const node=process.env.CAPSULE_NODE24??Bun.which('node')!;
  const id='e'.repeat(32),origin='chrome-extension://'+id+'/';
  const env={HOME:root,CAPSULE_HOME:join(home,"Cap's 临时库"),XDG_CONFIG_HOME:root,PATH:root};
  const setup=(arg:string)=>spawnSync(node,[join(import.meta.dir,'../lib/cli.js'),'setup','--browser',arg,'--json'],
    {env,cwd:root,encoding:'utf8'});
  expect(setup('abc').status).not.toBe(0);
  const result=setup(id);
  expect(result.status,result.stderr).toBe(0);
  const file=join(root,'google-chrome','NativeMessagingHosts','com.agentcapsule.history.json');
  const manifest=JSON.parse(readFileSync(file,'utf8'));
  expect(manifest.allowed_origins).toEqual([origin]);
  function send(data:unknown,source=origin,extra=0){
    const input=Buffer.from(JSON.stringify(data));
    const size=new Uint32Array([input.length+extra]);
    const reply=spawnSync(manifest.path,[source],{env,cwd:root,input:Buffer.concat([Buffer.from(size.buffer),input]),timeout:3000});
    expect(reply.status,reply.stderr.toString()).toBe(0);
    const bytes=reply.stdout;
    expect(new Uint32Array(Uint8Array.from(bytes.subarray(0,4)).buffer)[0]).toBe(bytes.length-4);
    expect(bytes.toString()).not.toContain('Plan A');
    return JSON.parse(bytes.subarray(4).toString());
  }
  expect(send({format:'capsule.browser.ping.v1'})).toEqual({ready:true});
  expect(send(sample(),'chrome-extension://'+'a'.repeat(32)+'/')).toEqual({error:'Import failed'});
  expect(send(sample(),origin,2)).toEqual({error:'Import failed'});
  expect(send(sample(),origin,64*1024**2)).toEqual({error:'Import failed'});
  expect(send(sample())).toEqual({imported:1,messages:3,duplicates:0,conflicts:0,keptBoth:0});
  expect(send(sample())).toMatchObject({duplicates:1,imported:0});
  const bad={...sample(),messages:[{role:'user',text:''}]};
  expect(send({format:'capsule.browser.batch.v1',chats:[sample(),bad]})).toEqual({error:'invalid',index:1});
  const longer=sample();
  longer.messages.unshift({role:'user',text:'earlier'});
  expect(send(longer)).toMatchObject({keptBoth:1,messages:4});
  expect(setup('disconnect').status).toBe(0);
  expect(()=>readFileSync(file)).toThrow();
  expect(()=>readFileSync(manifest.path)).toThrow();
  expect(searchHistory(['earlier'],{},env.CAPSULE_HOME).items).toHaveLength(1);
});

const scopes = await import(join(import.meta.dir,'../integrations/browser/scope.js'));
const limits = await import(join(import.meta.dir,'../integrations/browser/limits.js'));
const pacing = await import(join(import.meta.dir,'../integrations/browser/pacing.js'));

test('chat pacing spaces openings and rests after each ten attempts on the same site',()=>{
  const site=pacing.sitePace(), other=pacing.sitePace();
  for(let i=1;i<=21;i++){
    const start=site.readyAt();
    site.record(start,start+500,true);
    expect(site.readyAt()-start).toBe(i%10===0?15500:3000);
  }
  expect(other.readyAt()).toBe(0);
});

test('slow and failed reads back off, then sustained healthy reads restore normal pacing',()=>{
  const site=pacing.sitePace();
  site.record(0,8000,true);
  expect(site.readyAt()).toBe(11000);
  for(const [i,expected] of [12000,12000,12000,12000,6000,6000,6000,3000].entries()){
    const start=site.readyAt();
    site.record(start,start+100,i>=2);
    expect(site.readyAt()-start).toBe(expected);
  }
});

test('site cooldowns respect later deadlines, cap automatic retries and persist a final backoff',()=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const values=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(k:string)=>values.get(k),setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k),
  }});
  try {
    const start=new Date(2026,2,14,14,0).getTime();
    const pace=pacing.sitePace();
    const blocked={error:'rateLimited'};
    expect(pace.retry('chatgpt',blocked,start)).toBe(start+60000);
    expect(limits.cooldown('gemini',start)).toBeUndefined();
    expect(limits.cooldown('chatgpt',start+60000)).toBeUndefined();
    expect(pace.retry('chatgpt',blocked,start+60000)).toBe(start+180000);
    expect(pace.retry('chatgpt',blocked,start+180000)).toBeUndefined();
    expect(limits.cooldown('chatgpt',start+180000).until).toBe(start+420000);
    const other=pacing.sitePace();
    expect(other.retry('gemini',{clock:'14:15'},start)).toBe(start+900000);
    expect(limits.rememberLimit('gemini',{clock:'14:02'},start)).toBe(start+900000);
    expect(other.retry('gemini',{clock:'16:00'},start)).toBeUndefined();
    expect(limits.cooldown('gemini',start).until).toBe(start+7200000);
  } finally {
    if(old)Object.defineProperty(globalThis,'localStorage',old);
    else Reflect.deleteProperty(globalThis,'localStorage');
  }
});

test('stopping an ordinary pacing wait or a long cooldown prevents the next opening',async()=>{
  const site=pacing.sitePace(), controller=new AbortController();
  site.record(Date.now(),Date.now(),true);
  let notices=0, opens=0;
  const read=()=>pacing.pacedRead('gemini',site,controller.signal,()=>notices++,async()=>opens++);
  const pending=read(), cooling=pacing.waitUntil(Date.now()+60000,controller.signal);
  controller.abort();
  await Promise.all([pending,cooling]);
  expect(notices).toBe(1);
  expect(opens).toBe(0);
});

test('site retry clocks use local time, allow midnight rollover and reject expired or malformed times',()=>{
  const local=(hour:number,minute:number,second=0,day=14)=>new Date(2026,2,day,hour,minute,second).getTime();
  expect(limits.retryTime('14:23:09',local(14,1))).toBe(local(14,23,9));
  expect(limits.retryTime('2:23:09 PM',local(14,1))).toBe(local(14,23,9));
  expect(limits.retryTime('下午 2:23',local(14,1))).toBe(local(14,23));
  expect(limits.retryTime('12:03 AM',local(23,58))).toBe(local(0,3,0,15));
  expect(limits.retryTime('00:03:04',local(23,58))).toBe(local(0,3,4,15));
  for(const clock of ['13:58','14:01:00','25:10','12:90','12:00:60','15:32 PM','later',undefined])
    expect(limits.retryTime(clock,local(14,1))).toBeUndefined();
});

test('partial reads can resume on verified updates only, without weakening all or the full checkpoint',async()=>{
  const now=Date.parse('2026-05-20T13:00:00Z');
  const revision='2026-05-20T10:00:00.000Z';
  const item={url:'https://chatgpt.com/c/confirmed',revision};
  const data={...sample('chatgpt'),conversation:createHash('sha256').update('chatgpt:confirmed').digest('hex'),
    messages:[{role:'user',text:'example',postedAt:revision}],coverage:{reason:'settled'}};
  for(const range of ['since','year']){
    const read=scopes.scopeFilter(range==='since'?'all':range,now);
    await read.select(data,item);
    const next=scopes.scopeFilter(range,now+1,undefined,undefined,read.point);
    expect(await next.skip(item)).toBe(true);
    expect(await next.skip({...item,revision:'2026-05-20T11:00:00.000Z'})).toBe(false);
    expect(await next.skip({url:item.url})).toBe(false);
    expect(await next.select(data,{url:item.url})).toBeUndefined();
    expect(await scopes.scopeFilter('all',now+1,undefined,undefined,read.point).skip(item)).toBe(false);
    expect(await scopes.scopeFilter(range,now-1,undefined,undefined,read.point).skip(item)).toBe(false);
    expect(await scopes.scopeFilter(range,now+2,next.point).skip(item)).toBe(true);
  }
  const old=scopes.scopeFilter('year',now);
  expect(await old.select({...data,messages:[{...data.messages[0],postedAt:'2023-05-20T10:00:00.000Z'}]},item)).toBeUndefined();
  expect(await scopes.scopeFilter('year',now+1,undefined,undefined,old.point).skip(item)).toBe(true);
  expect(await scopes.scopeFilter('year',now+1,undefined,undefined,old.point).skip({...item,revision:'2026-05-20T12:00:00.000Z'})).toBe(false);
  const undated=scopes.scopeFilter('year',now);
  await undated.select({...data,messages:[{role:'user',text:'no clock'}]},item);
  expect(await scopes.scopeFilter('year',now+1,undefined,undefined,undated.point).skip(item)).toBe(false);
});

test('rolling year clips the saved body at both ends and counts undated turns separately',async()=>{
  const now=new Date(2024,1,29,13,15).getTime();
  const start=new Date(2023,1,28,13,15).getTime();
  expect(scopes.yearStart(now)).toBe(start);
  const filter=scopes.scopeFilter('year',now);
  const chat={...sample(),coverage:{initial:6},messages:[...([start-1,start,now,now+1].map((ms,i)=>({
    text:String(i),role:'user',postedAt:new Date(ms).toISOString(),
  }))),{text:'no date',role:'user'},{text:'bad date',role:'assistant',postedAt:'unknown'}]};
  const result=await filter.select(chat);
  expect(result.messages).toEqual(chat.messages.slice(1,3));
  expect(result.coverage).toBeUndefined();
  expect(filter.counts).toEqual({unchanged:0,outside:2,undated:2});
  expect(await filter.select(sample())).toBeUndefined();
  expect(chat.messages.length).toBe(6);
});

test('a year checkpoint skips repeated saves without claiming that the full history was saved',async()=>{
  const now=Date.parse('2026-06-01T00:00:00Z');
  const chat={...sample(),messages:[
    {role:'user',text:'old',postedOn:'2024-01-01'},
    {role:'user',text:'new',postedOn:'2026-01-01'},
    {role:'assistant',text:'answer',postedOn:'2026-01-02'},
  ]};
  const first=scopes.scopeFilter('year',now);
  expect((await first.select(chat)).messages).toHaveLength(2);
  const again=scopes.scopeFilter('year',now+1000,first.point);
  expect(await again.select(chat)).toBeUndefined();
  expect(again.counts.unchanged).toBe(1);
  expect(await again.select({...chat,messages:[...chat.messages,{role:'user',text:'continued',postedOn:'2026-04-03'}]})).toBeDefined();
  expect(scopes.checkpointKey('gemini','import','year')).not.toBe(scopes.checkpointKey('gemini','import','all'));
  expect(await scopes.scopeFilter('since',now+2000,first.point).select(chat)).toEqual(chat);
});

test('only a confirmed dated revision can skip opening a chat across repeated runs',async()=>{
  const now=Date.parse('2026-06-01T00:00:00Z');
  const postedAt='2026-05-01T00:00:00.123Z';
  for(const client of ['chatgpt','gemini']){
    const revision=client==='gemini'?String(Date.parse(postedAt)/1000)+'456789':postedAt;
    const url=client==='gemini'?'https://gemini.google.com/u/1/app/abc':'https://chatgpt.com/c/abc';
    const data={...sample(client),conversation:createHash('sha256').update(client+':abc').digest('hex'),
      coverage:{reason:'settled'},messages:[{role:'user',text:'sensitive text',postedAt,timeBasis:client==='gemini'?'activity':undefined}]};
    const item={url,revision};
    for(const range of ['since','year']){
      const first=scopes.scopeFilter(range==='year'?'year':'all',now);
      expect(await first.skip(item)).toBe(false);
      await first.select(data,item);
      if(range==='since'){
        const year=scopes.scopeFilter('year',now+1,undefined,first.point);
        expect(await year.skip(item)).toBe(true);
        expect(await year.select(data)).toBeUndefined();
        expect(await scopes.scopeFilter('year',now+1).select(data)).toBeDefined();
      }
      const stored=JSON.stringify(first.point);
      for(const raw of [url,revision,data.conversation,'sensitive text'])expect(stored).not.toContain(raw);
      const next=scopes.scopeFilter(range,now+1,JSON.parse(stored));
      for(const other of [{url},{url,revision:'yesterday'},{url:url+'1',revision},
        {url,revision:client==='gemini'?revision.slice(0,-1)+'1':postedAt.replace('123','124')}]){
        expect(await next.skip(other)).toBe(false);
      }
      expect(await next.skip(item)).toBe(true);
      expect(await scopes.scopeFilter(range,now+2,next.point).skip(item)).toBe(true);
      expect(await scopes.scopeFilter('all',now+2,next.point).skip(item)).toBe(false);
      expect(await scopes.scopeFilter(range,now+2,next.point).select(data)).toBeUndefined();
      expect(await scopes.scopeFilter(range,now+2,next.point).select({...data,
        messages:[...data.messages,{role:'assistant',text:'continued',postedAt}]})).toBeDefined();
    }
    for(const invalid of [{...data,coverage:{reason:'gap'}},{...data,conversation:'b'.repeat(64)},sample(client),
      {...data,messages:[...data.messages,{role:'assistant',text:'missing'}]},
      {...data,messages:[{...data.messages[0],postedAt:'2026-05-02T00:00:00.000Z'}]}]){
      const first=scopes.scopeFilter('all',now);
      await first.select(invalid,item);
      expect(await scopes.scopeFilter('since',now+1,first.point).skip(item)).toBe(false);
    }
  }
});

test('a moving year does not save a subset again, but picks up newly eligible turns',async()=>{
  const when=Date.parse('2026-05-10T10:00:00Z');
  const chat={...sample(),messages:['2025-05-11','2026-04-10','2026-06-01'].map(postedOn=>({role:'user',text:'turn',postedOn}))};
  const first=scopes.scopeFilter('year',when);
  await first.select(chat);
  const second=scopes.scopeFilter('year',when+7*86400000,first.point);
  expect(await second.select(chat)).toBeUndefined();
  const third=scopes.scopeFilter('year',when+30*86400000,second.point);
  expect((await third.select(chat)).positions).toEqual([1,2]);
});

test('a title-only year import renames the visible browser chat without saving another copy',async()=>{
  const {exportHistory}=await import('../src/history/transfer.ts');
  const now=Date.parse('2026-05-10T10:00:00Z');
  for(const client of ['chatgpt','gemini'] as const){
    const chat={...sample(client),messages:['2025-05-11','2026-03-01','2026-04-10'].map(postedOn=>
      ({role:'user',text:'repeat',postedOn}))};
    const range=client==='chatgpt'?'all':'year';
    const first=scopes.scopeFilter(range,now);
    save(await first.select(client==='gemini'?{...chat,title:'Old name'}:chat));
    await importHistory(file,true,home);
    const lookup=(location=home)=>searchHistory([],{harness:client},location).items;
    const [original]=lookup();
    const year=scopes.scopeFilter('year',now+7*86400000,range==='year'?first.point:null,range==='all'?first.point:null);
    const clipped=await year.select({...chat,title:'New name'});
    expect(clipped.positions).toEqual([1,2]);
    save(clipped);
    expect(await importHistory(file,true,home)).toMatchObject({imported:0,duplicates:1,conflicts:0,messages:0});
    expect(lookup()).toEqual([{...original,title:'New name'}]);
    const archive=join(root,client+'.hcapsule'),dest=join(root,'copy');
    expect(await exportHistory(archive,root,home,{HOME:root},false,client)).toMatchObject({sessions:1,messages:3});
    await importHistory(archive,false,dest);
    expect(lookup(dest)).toMatchObject([{count:3,title:'New name'}]);

    for(const change of [{text:'edited'},{postedOn:'2026-04-11'}]){
      save({...clipped,title:'Different version',messages:[clipped.messages[0],{...clipped.messages[1],...change}]});
      expect(await importHistory(file,false,home)).toMatchObject({conflicts:1,duplicates:0});
    }
    save({...clipped,conversation:'b'.repeat(64),title:'Different chat'});
    expect(await importHistory(file,true,home)).toMatchObject({imported:1});
    expect(lookup().find(item=>item.id===original.id)?.title).toBe('New name');
  }
});

test('switching between year and all keeps the original message positions across transfers',async()=>{
  const {exportHistory}=await import('../src/history/transfer.ts');
  const {historyStatus}=await import('../src/history/status.ts');
  for(const client of ['chatgpt','gemini'] as const){
    const full={...sample(client),messages:[
      {role:'user',text:'old',postedOn:'2023-05-01'},
      {role:'user',text:'repeated',postedOn:'2026-01-01'},
      {role:'assistant',text:'missing date'},
      {role:'user',text:'repeated',postedOn:'2026-01-01'},
    ]};
    const year=await scopes.scopeFilter('year',Date.parse('2026-06-01T00:00:00Z')).select(full);
    expect(year.positions).toEqual([1,3]);
    for(const data of client==='chatgpt'?[year,full]:[full,year]){
      save(data);
      await importHistory(file,true,home);
    }
    const archive=join(root,client+'.hcapsule'),dest=join(root,'copy');
    await exportHistory(archive,root,home,{HOME:root},false,client);
    await importHistory(archive,false,dest);
    for(const location of [home,dest]){
      const result=historyStatus(location,new Date(),2026);
      expect(result.annual?.clients[client]).toMatchObject({sessions:1,messages:2});
      expect(result.web[client]).toMatchObject({messages:4,dated:3,undated:1});
      expect(searchHistory(['repeated'],{harness:client},location).items).toHaveLength(2);
    }
    for(const positions of [[1],[1,1],[2,1],[-1,3],[1,10000],[1,2.1]]){
      save({...year,positions});
      await expect(importHistory(file,true,home)).rejects.toThrow('Invalid Capsule chat preview');
    }
  }
});

test('a dated year subset supplies a missing clock only for one unambiguous full message',async()=>{
  const {historyStatus}=await import('../src/history/status.ts');
  const full=sample();
  save(full);
  await importHistory(file,true,home);
  const dated=(day:string)=>({...full,positions:[1,2],messages:[
    {...full.messages[1],postedAt:'2026-01-01T00:00:00.000Z',timeBasis:'activity'},
    {...full.messages[2],postedOn:day},
  ]});
  save(dated('2026-01-02'));
  await importHistory(file,true,home);
  expect(historyStatus(home).web.gemini).toMatchObject({sessions:1,messages:3,dated:2});
  expect(searchHistory(['Plan A'],{},home).items.map(m=>m.timeBasis)).toEqual(['activity']);
  expect(searchHistory(['改用'],{},home).items.map(m=>m.time)).toEqual(['2026-01-02']);
  save(dated('2026-01-03'));
  await importHistory(file,true,home);
  expect(historyStatus(home).web.gemini).toMatchObject({messages:5,dated:3});
  expect(searchHistory(['改用'],{},home).items.map(m=>m.time)).toContain(null);
});

test('a checkpoint compares content including edits, not chat order, coverage or last click time',async()=>{
  const first=scopes.scopeFilter('all',1);
  const a=sample(),b={...a,conversation:'b'.repeat(64)};
  expect(await first.select(a)).toEqual(a);
  await first.select(b);
  const serialized=JSON.stringify(first.point);
  expect(serialized).not.toContain(a.conversation);
  expect(serialized).not.toContain('Plan A');
  const next=scopes.scopeFilter('since',2,JSON.parse(serialized));
  expect(await next.select({...b,coverage:{initial:1}})).toBeUndefined();
  const edit={...a,messages:[...a.messages,{role:'assistant',text:'later'}]};
  expect(await next.select(edit)).toEqual(edit);
  const fresh={...a,conversation:'c'.repeat(64)};
  expect(await next.select(fresh)).toEqual(fresh);
  expect(next.counts.unchanged).toBe(1);
  expect(scopes.checkpointKey('chatgpt','download')).not.toBe(scopes.checkpointKey('chatgpt','import'));
  expect(scopes.checkpointKey('chatgpt','import')).not.toBe(scopes.checkpointKey('gemini','import'));
  expect(()=>scopes.scopeFilter('since',3)).toThrow();
});

test.skipIf(process.platform!=='linux')('headless and SSH scans never start a browser receiver or print loopback links',()=>{
  for(const display of [{},{DISPLAY:':test',SSH_TTY:'tty'},{WAYLAND_DISPLAY:'test',SSH_CONNECTION:'remote'},{DISPLAY:':test',SSH_CLIENT:'remote'}]){
    for(const args of [['--local'],['--harness','all'],['--harness','gemini'],['diagnose-web'],['--web']]){
      const r=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
        [join(import.meta.dir,'../lib/cli.js'),'recall',...args,'--json'],{
          env:{HOME:root,CAPSULE_HOME:home,PATH:root,...display},cwd:root,encoding:'utf8',timeout:3000});
      expect(r.status,r.stderr).toBe(args.includes('all') || args.includes('--local')?0:1);
      expect(r.stdout+r.stderr).not.toContain('127.0.0.1');
      expect(existsSync(join(home,'browser'))).toBeFalse();
    }
  }
},20000);

test.skipIf(process.platform!=='linux')('desktop local scans leave a live five-minute optional link after exit without invoking an opener',async()=>{
  const marker=join(root,'opened');
  writeFileSync(join(root,'xdg-open'),'#!'+Bun.which('sh')+'\necho called > "$HOME/opened"\n',{mode:0o700});
  for(const json of [true,false]){
    const r=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
      [join(import.meta.dir,'../lib/cli.js'),'recall','--local',...json?['--json']:[]],{
        env:{HOME:root,CAPSULE_HOME:home,DISPLAY:':test',PATH:root,LANG:'en_US.UTF-8'},cwd:root,encoding:'utf8',timeout:10000});
    expect(r.status,r.stderr).toBe(0);
    if(json)expect(JSON.parse(r.stdout)).toMatchObject({status:'complete',browser:{standby:true,opened:false,expiresInSeconds:300},
      webZipSources:{deepseek:'https://chat.deepseek.com/'}});
    else expect(r.stdout).toContain('within 5 minutes');
    const url=new URL(json?JSON.parse(r.stdout).browser.url:r.stdout.split('\n').find(line=>line.startsWith('http://'))!);
    expect(url.hostname).toBe('127.0.0.1');
    const dir=join(home,'browser','extension');
    const {key}=JSON.parse(readFileSync(join(dir,'manifest.json'),'utf8'));
    const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32)
      .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
    const {secret}=JSON.parse(readFileSync(join(dir,'requests',url.pathname.slice(1)+'.json'),'utf8'));
    const post=(path:string)=>fetch(new URL(path,url),{method:'POST',
      headers:{origin:'chrome-extension://'+id,'x-capsule-web':secret}});
    try{
      const page=await fetch(url).then(r=>r.text());
      expect(page).toContain('Copy this link');
      expect(page).toContain('href="https://chat.deepseek.com/"');
      expect(page).toContain('href="https://chatgpt.com/#settings/DataControls"');
      expect(page).toContain('href="https://takeout.google.com/"');
      expect(page).toContain('value="chatgpt" checked');
      expect(page).toContain('value="gemini" checked');
      expect(page).toContain('value="doubao-web" checked');
      expect(page).not.toContain('value="deepseek"');
      expect(page).toContain('local ZIP path');
      expect(page).toContain('Data Management');
      expect(page).toContain('button to change to Download');
      expect(page).toContain('Chrome / Chromium / Edge / Brave');
      expect(page).toContain('Return to your chat');
      expect(page).not.toContain('cap recall');
      expect(existsSync(marker)).toBeFalse();
      const select=(sites:string,origin=url.origin,source='same-origin')=>fetch(url.href+'/select',{method:'POST',
        headers:{origin,'sec-fetch-site':source,'x-capsule-sites':sites}});
      expect((await post('/claim')).status).toBe(409);
      expect((await select('gemini','https://example.org')).status).toBe(403);
      expect((await select('gemini',url.origin,'cross-site')).status).toBe(403);
      for(const invalid of ['','chatgpt,chatgpt','deepseek','doubao-web,other'])
        expect((await select(invalid)).status).toBe(400);
      const sites=json?['doubao-web']:['chatgpt','gemini'];
      expect((await select(sites.join(','))).status).toBe(204);
      expect((await select(sites.join(','))).status).toBe(204);
      expect((await select('gemini')).status).toBe(409);
      expect(await post('/claim').then(r=>r.json())).toMatchObject({sites});
      expect((await select('gemini')).status).toBe(403);
      expect((await post('/zip/doubao-web')).status).toBe(409);
      if(json)expect((await post('/zip/chatgpt')).status).toBe(409);
    }finally{await post('/done');}
  }
},20000);

test('sidebar diagnostics cannot open History, import chats or export an archive',async()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall','diagnose-web',...args,'--json'],{
      env:{HOME:root,CAPSULE_HOME:home,DISPLAY:':test',PATH:root},cwd:root,encoding:'utf8',timeout:10000});
  for(const extra of ['--local','--web','--index','extra'])expect(run(extra).status).not.toBe(0);
  const result=run();
  expect(result.status,result.stderr).toBe(0);
  const {browser}=JSON.parse(result.stdout);
  expect(browser).toMatchObject({diagnose:true,opened:false,sites:['chatgpt','gemini','doubao-web']});
  const url=new URL(browser.url);
  const manifest=JSON.parse(readFileSync(join(browser.directory,'manifest.json'),'utf8'));
  const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  const {secret}=JSON.parse(readFileSync(join(browser.directory,'requests',url.pathname.slice(1)+'.json'),'utf8'));
  const post=(path:string)=>fetch(new URL(path,url),{method:'POST',
    headers:{origin:'chrome-extension://'+id,'x-capsule-web':secret}});
  try{
    expect(await post('/claim').then(r=>r.json())).toEqual({sites:[],diagnose:['chatgpt','gemini','doubao-web']});
    for(const path of ['/import','/export','/zip/chatgpt','/zip/gemini'])expect((await post(path)).status).toBe(403);
    expect(existsSync(join(home,'history'))).toBeFalse();
  }finally{await post('/done');}
},15000);

test('web-only year launch enforces the requested dates, even for an old or mismatched sender',async()=>{
  const run=(...args:string[])=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'recall',...args,'--web-range','year','--json'],{
      env:{HOME:root,CAPSULE_HOME:home,DISPLAY:':test',PATH:root},cwd:root,encoding:'utf8',timeout:10000});
  for(const args of [['--harness','codex'],['diagnose-web'],['import','file'],['export'],['--list-hosts'],
    ['--web'],['--harness','chatgpt','--web-range','all']])expect(run(...args).status).not.toBe(0);
  const job=run('--harness','chatgpt,gemini');
  expect(job.status,job.stderr).toBe(0);
  const {browser}=JSON.parse(job.stdout);
  expect(browser).toMatchObject({range:'year',sites:['chatgpt','gemini'],opened:false});
  const manifest=JSON.parse(readFileSync(join(browser.directory,'manifest.json'),'utf8'));
  const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  const url=new URL(browser.url);
  const {secret}=JSON.parse(readFileSync(join(browser.directory,'requests',url.pathname.slice(1)+'.json'),'utf8'));
  const post=(path:string,data?:unknown)=>fetch(new URL(path,url),{method:'POST',
    headers:{origin:'chrome-extension://'+id,'x-capsule-web':secret},body:JSON.stringify(data)});
  try{
    const claim=await post('/claim').then(r=>r.json()) as {collectedAt:number};
    expect(claim).toMatchObject({sites:[],selected:['chatgpt','gemini'],range:'year',empty:['chatgpt','gemini']});
    const now=claim.collectedAt;
    const make=(ms:number)=>({...sample(),messages:[{role:'user',text:'dated',postedAt:new Date(ms).toISOString()}]});
    for(const data of [sample(),make(scopes.yearStart(now)-1),make(now+1),{...make(now),client:'doubao-web'}]){
      expect((await post('/import',{format:'capsule.browser.batch.v1',chats:[make(now),data]})).status).toBe(400);
    }
    expect((await post('/zip/gemini',{})).status).toBe(403);
    expect(await post('/import',make(now)).then(r=>r.json())).toMatchObject({imported:1,messages:1});
    expect(await post('/import',make(now)).then(r=>r.json())).toMatchObject({duplicates:1,imported:0});
  }finally{await post('/done');}
},20000);

test('a per-run receiver starts during another write, accepts only its selected site and first launch, then exits',async()=>{
  await withHistory(home,async(_root,_folder,_started,index)=>index.finish());
  const job=await withHistory(home,async(_root,_folder,_started,index)=>{
    index.db.exec('DELETE FROM state');
    const result=spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
      [join(import.meta.dir,'../lib/cli.js'),'recall','--harness','gemini','--json'],{
        env:{HOME:root,CAPSULE_HOME:home,DISPLAY:':test',PATH:root,LANG:'en_US.UTF-8'},cwd:root,encoding:'utf8',timeout:10000});
    expect(existsSync(join(home,'history','index.sqlite-journal'))).toBeTrue();
    return result;
  });
  expect(job.status,job.stderr).toBe(0);
  const {browser}=JSON.parse(job.stdout);
  expect(browser).toMatchObject({sites:['gemini'],opened:false,status:'waiting-for-browser'});
  const manifest=JSON.parse(readFileSync(join(browser.directory,'manifest.json'),'utf8'));
  const id=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
    .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
  const url=new URL(browser.url);
  const ticket=join(browser.directory,'requests',url.pathname.slice(1)+'.json');
  const {secret}=JSON.parse(readFileSync(ticket,'utf8'));
  const origin='chrome-extension://'+id;
  const post=(path:string,data?:unknown,source=origin,auth=secret)=>fetch(new URL(path,url),{
    method:'POST',headers:{origin:source,'x-capsule-web':auth},body:JSON.stringify(data)});
  try{
    expect(job.stdout).not.toContain(secret);
    const guide=await fetch(url).then(r=>r.text());
    expect(guide).not.toContain(secret);
    expect(guide).toContain('Gemini (Web)');
    expect(guide).not.toContain('ChatGPT (Web)');
    expect(guide).toContain('href="https://chat.deepseek.com/"');
    expect(guide).not.toContain('id="sites"');
    expect((await fetch(browser.url+'/select',{method:'POST',
      headers:{origin:url.origin,'sec-fetch-site':'same-origin','x-capsule-sites':'doubao-web'}})).status).toBe(403);
    const reveal=(origin:string)=>fetch(browser.url+'/show',{method:'POST',
      headers:{origin,'x-capsule-show':'folder','sec-fetch-site':'same-origin'}});
    expect((await reveal('https://example.org')).status).toBe(403);
    expect((await reveal(url.origin)).status).toBe(503);
    expect((await reveal(url.origin)).status).toBe(429);
    expect((await post('/claim',null,'https://example.org')).status).toBe(403);
    expect((await post('/claim',null,origin,'wrong')).status).toBe(403);
    expect((await post('/import',sample())).status).toBe(409);
    expect((await post('/export')).status).toBe(409);
    expect(await post('/claim').then(r=>r.json())).toEqual({sites:['gemini'],empty:['gemini']});
    expect(()=>readFileSync(ticket)).toThrow();
    expect((await post('/claim')).status).toBe(409);
    expect((await post('/zip/chatgpt',{})).status).toBe(409);
    expect((await post('/zip/gemini',{})).status).toBe(415);
    expect((await fetch(new URL('/zip/gemini',url),{method:'POST',body:'not a zip',
      headers:{origin,'x-capsule-web':secret,'content-type':'application/zip'}})).status).toBe(400);
    expect((await post('/import',{format:'capsule.browser.batch.v1',chats:[sample(),sample('chatgpt')]})).status).toBe(400);
    const bad={...sample(),messages:[{role:'user',text:''}]};
    const rejected=await post('/import',{format:'capsule.browser.batch.v1',chats:[sample(),bad]});
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({error:'invalid',index:1});
    const lock=new DatabaseSync(join(home,'history','.capsule-history'));
    try{
      lock.exec('BEGIN EXCLUSIVE');
      const busy=await post('/import',sample());
      expect(busy.status).toBe(409);
      expect(await busy.json()).toEqual({error:'busy'});
    }finally{lock.close();}
    expect(await post('/import',sample()).then(r=>r.json())).toMatchObject({imported:1,messages:3});
    expect(await post('/import',sample()).then(r=>r.json())).toMatchObject({imported:0,duplicates:1});
    expect(searchHistory(['Plan A'],{},home).items.map(row=>row.harness)).toEqual(['gemini']);
    expect((await post('/export',{sites:['chatgpt']})).status).toBe(409);
    expect((await post('/export',undefined,'https://example.org')).status).toBe(403);
    const archive=await post('/export').then(r=>r.json()) as {file:string;bytes:number};
    expect(archive.file.startsWith(join(home,'exports','web-'))).toBeTrue();
    expect(archive.bytes).toBeGreaterThan(0);
    expect((await post('/export')).status).toBe(409);
    expect(await importHistory(archive.file,false,join(root,'archive-copy'))).toMatchObject({imported:1,messages:3});
  }finally{await post('/done');}
  expect(await fetch(url).then(()=>true,()=>false)).toBeFalse();
},15000);

test('explicit day-only previews survive import and date filtering without inventing a clock time',async()=>{
  const data=sample();
  const row=(postedOn:unknown,postedAt?:unknown)=>({...data,messages:[{...data.messages[0],postedOn,postedAt}]});
  for(const bad of [row('2025-02-29'),row('2026-01'),row('today'),row(20260101),
      row('2025-01-01','2025-01-01T00:00:00.000Z')]){
    save(bad);
    await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule chat preview');
  }
  save(row('2024-02-29'));
  const result=await importHistory(file,false,home);
  expect(result.web?.gemini).toMatchObject({messages:1,undated:0});
  const items=searchHistory([],{role:'user',since:'2024-02-29',until:'2024-03-01'},home).items;
  expect(items.map(item=>item.time)).toEqual(['2024-02-29']);
  expect(searchHistory([],{until:'2024-02-29'},home).items).toHaveLength(0);
  expect(searchHistory([],{since:'2024-03-01'},home).items).toHaveLength(0);
});

test('Gemini activity time is scoped to the service and survives transfer',async()=>{
  const activity={role:'user',text:'which year',postedAt:'2025-12-31T23:59:59.999Z',timeBasis:'activity'};
  save({...sample('chatgpt'),messages:[activity]});
  await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule');
  save({...sample('gemini'),messages:[{...activity,postedAt:undefined}]});
  await expect(importHistory(file,false,home)).rejects.toThrow('Invalid Capsule');
  save({...sample('gemini'),messages:[activity,{...activity,role:'assistant',text:'answer'}]});
  await importHistory(file,false,home);
  const {exportHistory}=await import('../src/history/transfer.ts');
  const path=join(root,'dated.hcapsule'),dest=join(root,'new');
  await exportHistory(path,root,home,{HOME:root},false,'gemini');
  await importHistory(path,false,dest);
  for(const origin of [home,dest]){
    const [hit]=searchHistory([],{harness:'gemini',role:'assistant',year:'2025'},origin).items;
    expect(hit).toMatchObject({time:activity.postedAt,timeBasis:'activity'});
    expect(searchHistory([],{year:'2026'},origin).items).toHaveLength(0);
  }
});

test('a dated retry of the same browser transcript counts once locally and after transfer',async()=>{
  const {exportHistory}=await import('../src/history/transfer.ts');
  const {historyStatus}=await import('../src/history/status.ts');
  const stamp={postedAt:'2026-06-12T08:00:00.000Z',timeBasis:'activity'};
  const preview=sample();
  save({...preview,messages:preview.messages.map((m,i)=>i?m:{...m,...stamp})});
  await importHistory(file,true,home);
  const prior=searchHistory([],{harness:'gemini'},home).items[0].id;
  const dated={...preview,messages:preview.messages.map(m=>({...m,...stamp}))};
  save(dated);
  await importHistory(file,true,home);
  const path=join(root,'retry.hcapsule'),dest=join(root,'second');
  await exportHistory(path,root,home,{HOME:root},false,'gemini');
  await importHistory(path,false,dest);
  for(const location of [home,dest]){
    const result=historyStatus(location,new Date(),2026);
    expect(result.annual?.clients.gemini).toMatchObject({sessions:1,messages:3});
    expect(result.web.gemini).toMatchObject({messages:3,dated:3,undated:0});
    expect(searchHistory([],{harness:'gemini'},location).items.map(s=>s.count)).toEqual([3]);
  }
  expect(searchHistory([],{session:prior},home).items).toHaveLength(3);
  save({...dated,conversation:'b'.repeat(64)});
  await importHistory(file,true,home);
  expect(historyStatus(home,new Date(),2026).annual?.clients.gemini?.messages).toBe(6);
  save({...dated,messages:dated.messages.map((m,i)=>i?m:{...m,postedAt:'2026-07-01T00:00:00.000Z'})});
  await importHistory(file,true,home);
  expect(historyStatus(home,new Date(),2026).annual?.clients.gemini?.messages).toBe(9);
});

test('browser conversations growing from 20 to 30 messages count once across machines and import order',async()=>{
  const {exportHistory}=await import('../src/history/transfer.ts');
  const {historyStatus}=await import('../src/history/status.ts');
  for(const client of ['chatgpt','gemini'] as const){
    const chat=sample(client);
    const messages=Array.from({length:30},(_,i)=>({
      role:i%2?'assistant':'user',text:'Same words again',
      postedAt:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),
      ...(client==='gemini'?{timeBasis:'activity'}:{}),
    }));
    const short={...chat,messages:messages.slice(0,20)},long={...chat,messages};
    const reverse=client==='gemini';
    save(reverse?long:short);
    await importHistory(file,true,home);
    const first=searchHistory([],{harness:client},home).items[0].id;
    save(reverse?short:long);
    await importHistory(file,true,home);
    expect(await importHistory(file,true,home)).toMatchObject({imported:0,duplicates:1});
    expect(searchHistory([],{session:first,limit:100},home).items).toHaveLength(reverse?30:20);
    const archive=join(root,client+'.hcapsule'),dest=join(root,'second');
    expect(await exportHistory(archive,root,home,{HOME:root},false,client)).toMatchObject({sessions:2,messages:50});
    await importHistory(archive,false,dest);
    for(const location of [home,dest]){
      const result=historyStatus(location,new Date(),2026);
      expect(result.annual?.clients[client]).toEqual({sessions:1,messages:30,user:15,assistant:15});
      expect(result.web[client]).toMatchObject({sessions:1,messages:30,dated:30});
      expect(searchHistory([],{harness:client},location).items.map(s=>s.count)).toEqual([30]);
      expect(searchHistory(['Same words'],{harness:client,limit:100},location).items).toHaveLength(30);
    }
  }
});

test('a web launch upgrades existing previews without needing a new chat or mutating old files',async()=>{
  const {upgradeBrowserHistory}=await import('../src/history/transfer.ts');
  const {DatabaseSync}=await import('../src/sqlite.ts');
  const chat=sample();
  await upgradeBrowserHistory(home);
  expect(existsSync(home)).toBeFalse();
  for(const length of [2,3]){
    save({...chat,messages:chat.messages.slice(0,length)});
    await importHistory(file,true,home);
  }
  const db=new DatabaseSync(join(home,'history','index.sqlite'));
  try{
    db.exec('DROP TABLE web_preview_lines; DELETE FROM web_dates; CREATE TABLE web_previews (sid TEXT PRIMARY KEY,body TEXT,dated INTEGER)');
  }finally{db.close();}
  const before=searchHistory([],{harness:'gemini'},home).items;
  expect(before).toHaveLength(2);
  await upgradeBrowserHistory(home);
  await upgradeBrowserHistory(home);
  expect(searchHistory([],{harness:'gemini'},home).items.map(row=>row.count)).toEqual([3]);
  for(const row of before)expect(searchHistory([],{session:row.id},home).items).toHaveLength(row.count!);
});

test('an extended preview keeps earlier dates and preserves edits after the common prefix',async()=>{
  const {historyStatus}=await import('../src/history/status.ts');
  const chat=sample();
  const head=[{role:'user',text:'calendar day',postedOn:'2025-12-31'},
    {role:'assistant',text:'activity clock',postedAt:'2026-01-01T00:00:00.123Z',timeBasis:'activity'}];
  save({...chat,messages:head});
  await importHistory(file,true,home);
  const undated=head.map(({role,text})=>({role,text}));
  save({...chat,messages:[...undated,{role:'user',text:'new text',postedOn:'2026-01-02'}]});
  await importHistory(file,true,home);
  expect(historyStatus(home,new Date(),2025).annual?.clients.gemini?.messages).toBe(1);
  expect(historyStatus(home,new Date(),2026).annual?.clients.gemini?.messages).toBe(2);
  expect(searchHistory(['calendar day'],{},home).items.map(x=>x.time)).toEqual(['2025-12-31']);
  expect(searchHistory(['activity clock'],{},home).items.map(x=>x.timeBasis)).toEqual(['activity']);
  save({...chat,messages:[...head,{role:'user',text:'edited text',postedOn:'2026-01-03'}]});
  await importHistory(file,true,home);
  expect(searchHistory(['activity clock'],{},home).items).toHaveLength(1);
  expect(searchHistory(['text'],{},home).items).toHaveLength(2);
  expect(historyStatus(home,new Date(),2026).annual?.clients.gemini?.messages).toBe(3);
});

test('past year compares calendar labels as days including the leap year boundary',async()=>{
  const now=new Date(2024,1,29,13,15).getTime(),filter=scopes.scopeFilter('year',now);
  const result=await filter.select({...sample(),messages:['2023-02-27','2023-02-28','2024-02-29','2024-03-01','2023-02-29']
    .map(postedOn=>({role:'user',text:'sample',postedOn}))});
  expect(result.messages.map((m:{postedOn:string})=>m.postedOn)).toEqual(['2023-02-28','2024-02-29']);
  expect(filter.counts).toEqual({unchanged:0,outside:2,undated:1});
});

test('web status names the missing date source in English and Chinese',async()=>{
  save(sample('gemini'));
  await importHistory(file,false,home);
  const receipt=(lang:string)=>spawnSync(process.env.CAPSULE_NODE24??Bun.which('node')!,
    [join(import.meta.dir,'../lib/cli.js'),'history','--status'],{cwd:root,
      env:{HOME:root,CAPSULE_HOME:home,LANG:lang},encoding:'utf8'}).stdout;
  const english=receipt('en_US.UTF-8');
  expect(english).toContain('Gemini (Web) · 0 / 3 dated');
  expect(english).toContain('Google Takeout');
  expect(english).not.toContain('ChatGPT');
  if(process.platform==='linux'){
    const chinese=receipt('zh_CN.UTF-8');
    expect(chinese).toContain('Gemini（网页端） · 0 / 3 条有日期');
    expect(chinese).toContain('不计入年度筛选');
    expect(chinese).not.toContain('ChatGPT');
  }
});
