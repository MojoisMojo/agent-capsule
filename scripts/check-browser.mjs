import {mkdirSync,renameSync,cpSync,writeFileSync,mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {pageScript,pollScript} from '../src/history/safari-page.js';
import {crc32} from 'node:zlib';

// One uncompressed synthetic member for the browser file chooser.
function exportZip(name, data) {
  const path=Buffer.from(name), body=Buffer.from(JSON.stringify(data));
  const header=Buffer.alloc(30),central=Buffer.alloc(46),end=Buffer.alloc(22);
  header.writeUInt32LE(0x04034b50);
  header.writeUInt16LE(20,4);
  header.writeUInt32LE(crc32(body),14);
  header.writeUInt32LE(body.length,18);
  header.writeUInt32LE(body.length,22);
  header.writeUInt16LE(path.length,26);
  central.writeUInt32LE(0x02014b50);
  header.copy(central,6,4);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1,8);
  end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length+path.length,12);
  end.writeUInt32LE(header.length+path.length+body.length,16);
  return Buffer.concat([header,path,body,central,path,end]);
}
const root=mkdtempSync(join(tmpdir(),'cap-browser-check-'));
const folder=join(root,"extension");
cpSync(resolve('integrations/browser'),folder,{recursive:true});
const manifest=JSON.parse(readFileSync(join(folder,'manifest.json')));
// Automation has no toolbar click. Grant the fixture hosts to a
// disposable copy, never the installed extension or a signed-in profile.
delete manifest.optional_host_permissions;
manifest.permissions.push(...manifest.optional_permissions);
delete manifest.optional_permissions;
manifest.host_permissions=['https://chatgpt.com/*','https://gemini.google.com/*','https://www.doubao.com/*'];
writeFileSync(join(folder,'manifest.json'),JSON.stringify(manifest));
const chrome=spawn(process.env.CHROME || 'google-chrome',[
  '--headless=new','--user-data-dir='+root,'--no-first-run','--no-default-browser-check','--disable-background-networking',
  '--disable-sync','--disable-component-update','--disable-gpu','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-pipe',
  '--enable-unsafe-extension-debugging','--disable-dev-shm-usage'
],{env:{HOME:root,PATH:process.env.PATH},stdio:['ignore','ignore','pipe','pipe','pipe']});
chrome.stderr.on('data',s=>{if(!s.toString().includes('dbus'))process.stderr.write(s)});
let next=0,buf='';
const pending=new Map(),listeners=[];
function send(method,params={},sessionId){
  const id=++next;
  return new Promise((ok,fail)=>{
    pending.set(id,{ok,fail});
    chrome.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0');
  });
}
chrome.stdio[4].setEncoding('utf8');chrome.stdio[4].on('data',s=>{
  buf+=s.toString();
  while(buf.includes('\0')){
    const i=buf.indexOf('\0');
    const m=JSON.parse(buf.slice(0,i));
    buf=buf.slice(i+1);
    if(m.id){const r=pending.get(m.id);pending.delete(m.id);m.error?r.fail(Error(JSON.stringify(m.error))):r.ok(m.result);}
    else for(const f of listeners)f(m);
  }
});
const deadline=setTimeout(()=>chrome.kill(),600000);
const finish=once(chrome,'exit').then(()=>{
  clearTimeout(deadline);
  rmSync(root,{recursive:true,force:true});
  for(const r of pending.values())r.fail(Error('Chrome exited'));
});
try{
  console.log((await send('Browser.getVersion')).product);
  const {id}=await send('Extensions.loadUnpacked',{path:folder});
  console.log('Extension loaded:',!!id);
  const pause=ms=>new Promise(r=>setTimeout(r,ms));
  const createPage=async url=>{
    const {targetId}=await send('Target.createTarget',{url});
    return attachPage(targetId);
  };
  const attachPage=async targetId=>{
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    const call=(method,params)=>send(method,params,sessionId);
    const evaluate=async expression=>{
      let {result,exceptionDetails}=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
      return result.value;
    };
    return {call,evaluate,sessionId,targetId};
  };
  const chat=await createPage('about:blank');
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root});
  const run=(...args)=>{
    const r=spawnSync(process.execPath,['lib/cli.js',...args,'--json'],{encoding:'utf8',env:{HOME:root,CAPSULE_HOME:join(root,'cap')}});
    assert.equal(r.status,0,r.stderr);
    return JSON.parse(r.stdout);
  };
  const download=async(page,name)=>{
    await page.evaluate('document.getElementById("save").click()');
    const file=join(root,name);
    for(let n=0;n<40&&!existsSync(file);n++)await pause(100);
    const data=JSON.parse(readFileSync(file,'utf8'));
    const imported=run('recall','import',file);
    rmSync(file);
    return {data,imported};
  };
  const waitFor=async(page,condition,attempts=100)=>{
    for(let n=0;n<attempts;n++){
      if(await page.evaluate(condition))return;
      await pause(100);
    }
    throw Error('Timeout: '+condition+'\n'+await page.evaluate('document.body.innerText'));
  };
  const switchLanguage=async(page,to)=>{
    const result=await page.evaluate(`(()=>{
      const button=document.getElementById("language");
      if(!button?.getClientRects().length)throw Error("Language button not visible");
      const before=button.innerText.trim();
      button.click();
      return [before,button.innerText.trim(),document.documentElement.lang.split("-")[0]];
    })()`);
    assert.deepEqual(result,to==='zh'?['中文','English','zh']:['English','中文','en']);
  };
  // The test opens each URL in its own isolated Chrome profile. Model a
  // desktop for the receiver without dispatching URLs to a system browser.
  const desktop={HOME:root,DISPLAY:':fixture',PATH:root};
  const direct=async page=>{
    const cli=spawn(process.execPath,['lib/cli.js','recall','--web','--json'],{
      env:{...desktop,CAPSULE_HOME:join(root,'direct')},stdio:['ignore','pipe','pipe'],
    });
    let out='',err='';
    cli.stdout.on('data',chunk=>out+=chunk);
    cli.stderr.on('data',chunk=>err+=chunk);
    try{
      for(let n=0;n<80&&!/\d+\.[\w-]{32}/.test(err);n++)await pause(50);
      const code=err.match(/\d+\.[\w-]{32}/)?.[0];
      assert.ok(code,'No pairing code');
      await page.evaluate('document.getElementById("code").value='+JSON.stringify(code)+';document.querySelector("#send button").click()');
      await waitFor(page,'document.getElementById("receipt").textContent.startsWith("2 imported")');
      assert.equal(JSON.parse(out).messages,6);
      assert.ok(!out.includes(code));
    }finally{if(cli.exitCode===null)cli.kill();}
  };
  const mock={};
  let chatRequests=0;
  const verificationPages=new Set();
  const limitedPages=new Set();
  const paths=['https://chatgpt.com/*','https://gemini.google.com/*','https://www.doubao.com/*'];
  const intercept=sessionId=>send('Fetch.enable',{patterns:paths.map(urlPattern=>({urlPattern}))},sessionId);
  listeners.push(async m=>{
    if(m.method==='Target.attachedToTarget' && m.params.waitingForDebugger){
      const {sessionId}=m.params;
      await intercept(sessionId);
      await send('Runtime.runIfWaitingForDebugger',{},sessionId);
      // Chrome can start the first navigation before attaching the debugger.
      // Repeat it with interception enabled. DNS is disabled throughout.
      const url=m.params.targetInfo.url;
      if(Object.hasOwn(mock,url))await send('Page.navigate',{url},sessionId);
    }
    if(m.method==='Fetch.requestPaused'){
      chatRequests++;
      const url=m.params.request.url;
      // A resource that never completes keeps Chrome's status at loading.
      if(url==='https://chatgpt.com/slow-image')return;
      const body=typeof mock[url]==='function'?mock[url](m.params.request):mock[url]??'';
      if(body===null)return send('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'ConnectionReset'},m.sessionId);
      await send('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:limitedPages.has(url)?429:verificationPages.has(url)?403:body?200:404,
        responseHeaders:[{name:'Content-Type',value:'text/html; charset=utf-8'}],
        body:Buffer.from(body).toString('base64')},m.sessionId);
    }
  });
  await intercept(chat.sessionId);
  await send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true,filter:[{type:'page'}]});
  // Even with site permissions in place, a CLI selection only preselects
  // sites on the guide. The extension must wait for a click before collecting.
  const startGuide=async(browser,page)=>{
    const before=chatRequests;
    page??=await createPage(browser.url);
    await waitFor(page,'document.getElementById("start")?.hidden===false');
    assert.equal(await page.evaluate('location.href'),browser.url);
    assert.deepEqual(await page.evaluate('Array.from(document.querySelectorAll("#sites input"),el=>el.checked && el.value)'),browser.sites);
    assert.equal(await page.evaluate('document.getElementById("start").innerText'),browser.diagnose?'Start check':'Start collection');
    assert.equal(await page.evaluate('document.querySelectorAll("#exports a").length'),browser.diagnose?0:3);
    if(browser.range==='year')assert.match(await page.evaluate('document.querySelector(".time").innerText'),/Past year/);
    assert.equal(chatRequests,before);
    await page.evaluate('document.getElementById("start").click()');
    await waitFor(page,'location.pathname==="/auto.html"');
    return page;
  };
  const webHome=join(root,'web-history');
  const inHistory=(home,...args)=>{
    const r=spawnSync(process.execPath,['lib/cli.js',...args,'--json'],{encoding:'utf8',
      env:{...desktop,CAPSULE_HOME:home},timeout:15000});
    assert.equal(r.status,0,r.stderr);
    return JSON.parse(r.stdout);
  };
  const webCli=(...args)=>inHistory(webHome,...args);
  const launch=webCli('recall','--harness','chatgpt,gemini').browser;
  assert.equal(launch.status,'waiting-for-browser');
  const ticketManifest=join(launch.directory,'manifest.json');
  const ticket=JSON.parse(readFileSync(ticketManifest,'utf8'));
  ticket.host_permissions=ticket.optional_host_permissions;
  delete ticket.optional_host_permissions;
  writeFileSync(ticketManifest,JSON.stringify(ticket));
  const job=await createPage(launch.url);
  await waitFor(job,'document.getElementById("install")?.hidden===false');
  await switchLanguage(job,'zh');
  assert.match(await job.evaluate('document.getElementById("install").innerText'),/开发者模式|开发人员模式/);
  assert.match(await job.evaluate('document.getElementById("exports").innerText'),/已包含所有活动数据/);
  await switchLanguage(job,'en');
  assert.match(await job.evaluate('document.getElementById("address").textContent'),/^(chrome|edge):\/\/extensions\/$/);
  const steps=await job.evaluate('Array.from(document.querySelectorAll("#install ol > li"), li => li.innerText)');
  assert.match(steps[0],/extensions\//);
  assert.match(steps[1],/turn on Developer mode/i);
  assert.match(steps[2],/Show folder.*entire extension folder/s);
  assert.match(steps[2],/Copy folder path.*Load unpacked.*folder picker/s);
  assert.ok(await job.evaluate('["show","copy"].every(id => document.getElementById(id).getClientRects().length > 0)'));
  assert.equal(await job.evaluate('document.getElementById("path").textContent'),launch.directory);
  assert.ok(await job.evaluate('document.getElementById("start").hidden'));
  mock['https://chatgpt.com/']='<nav><a href="/c/select">Select</a></nav>';
  mock['https://chatgpt.com/c/select']='<main><div data-turn-key="x"><div data-message-id="own"><time datetime="2026-01-01T01:00:00+08:00"></time><div data-user-message-bubble>cli-test-first</div></div><div data-markdown-text-style="assistant-message">undated answer <time datetime="2024-10-10">quoted date</time></div></div></main>';
  // A slow second site used to leave the first work tab behind as a
  // supposed login window and create a second tab for the actual read.
  mock['https://gemini.google.com/app']=`<nav></nav><script>
    setTimeout(()=>document.querySelector('nav').innerHTML='<a href="/app/select">Select</a>',9500);
  </script>`;
  mock['https://gemini.google.com/app/select']='<user-query><span class="query-timestamp" title="2026年1月1日 13:20">13:20</span><div class="query-text">cli-test-second</div></user-query><model-response data-timestamp="1767225600"><message-content>epoch time</message-content></model-response>';
  assert.equal(chatRequests,0);
  const {id:jobId}=await send('Extensions.loadUnpacked',{path:launch.directory});
  await startGuide(launch,job);
  await waitFor(job,'document.getElementById("state")?.textContent.includes("Scanning sidebar · ChatGPT")',150);
  const workTabs=async()=> (await send('Target.getTargets')).targetInfos.filter(tab=>
    tab.type==='page' && /^https:\/\/(chatgpt\.com|gemini\.google\.com)\//.test(tab.url)).map(tab=>tab.targetId);
  const initialTabs=await workTabs();
  assert.equal(initialTabs.length,1);
  await waitFor(job,'document.getElementById("state")?.textContent.includes("Scanning sidebar · Gemini")',220);
  await switchLanguage(job,'zh');
  assert.equal(await job.evaluate('document.getElementById("stop").innerText'),'停止收集');
  assert.match(await job.evaluate('document.querySelector("main > p").innerText'),/侧栏可见的全部会话/);
  await switchLanguage(job,'en');
  assert.deepEqual(await workTabs(),initialTabs);
  assert.ok((await job.evaluate('document.querySelector("header small").textContent')).endsWith("v"+ticket.version));
  assert.match(await job.evaluate('document.getElementById("receipt").textContent'),/1 new/);
  assert.equal(webCli('history','cli-test-first').items.length,1);
  assert.match(await job.evaluate('document.querySelector("main > p").textContent'),/All visible chats/);
  await waitFor(job,'location.pathname==="/auto.html" && document.getElementById("stop")?.hidden===true',450);
  assert.deepEqual(await workTabs(),[],'no Capsule work tab may remain after either sidebar was slow');
  await switchLanguage(job,'zh');
  assert.match(await job.evaluate('document.getElementById("receipt").innerText'),/新增 2/);
  assert.match(await job.evaluate('document.getElementById("exports").innerText'),/导入 ZIP · ChatGPT/);
  await switchLanguage(job,'en');
  assert.match(await job.evaluate('document.getElementById("receipt").textContent'),/2 new/);
  assert.equal(await job.evaluate('document.getElementById("sources").hidden'),true);
  assert.equal(await job.evaluate('document.getElementById("sidebarLog").download'),'capsule-sidebar.json');
  assert.equal(webCli('history','cli-test').items.length,2);
  for(const client of ['chatgpt','gemini'])
    assert.equal(webCli('history','cli-test','--harness',client).items[0].title,'Select');
  assert.equal(webCli('history','cli-test-first','--until','2026-01-01').items[0].time,'2025-12-31T17:00:00.000Z');
  assert.equal(webCli('history','cli-test-second','--since','2026-01-01').items[0].time,'2026-01-01');
  assert.equal(webCli('history','epoch time').items[0].time,'2026-01-01T00:00:00.000Z');
  assert.equal(webCli('history','undated answer').items[0].time,null);
  assert.equal(webCli('history','--status').web.chatgpt.undated,1);
  assert.match(await job.evaluate('document.getElementById("dates").textContent'),/ChatGPT · Dated 1 \/ 2.*Gemini · Dated 2 \/ 2/);
  assert.equal(await job.evaluate('document.querySelectorAll("#dates a").length'),1);
  assert.equal(await job.evaluate('document.querySelectorAll("#exports input").length'),1);
  const file=join(root,'export.zip');
  const {root:doc}=await job.call('DOM.getDocument');
  const {nodeId}=await job.call('DOM.querySelector',{nodeId:doc.nodeId,selector:'#zip-chatgpt'});
  writeFileSync(file,exportZip('MyActivity.json',[{header:'Gemini Apps',title:'Prompted wrong site',time:'2025-01-01T00:00:00Z'}]));
  await job.call('DOM.setFileInputFiles',{nodeId,files:[file]});
  await waitFor(job,'document.querySelector("#exports").textContent.includes("not confirmed")');
  assert.equal(webCli('history','wrong site').items.length,0);
  const datedExportMessage=(role,text,when)=>({author:{role},create_time:Date.parse(when)/1000,content:{content_type:'text',parts:[text]}});
  writeFileSync(file,exportZip('conversations.json',[{id:'demo',current_node:'reply',mapping:{
    prompt:{message:datedExportMessage('user','cli-test-first','2025-12-31T17:00:00Z')},
    reply:{parent:'prompt',message:datedExportMessage('assistant','undated answer quoted date','2025-12-31T17:00:01Z')},
  }}]));
  await job.call('DOM.setFileInputFiles',{nodeId,files:[file]});
  await waitFor(job,'!document.querySelector("#zip-chatgpt")');
  assert.match(await job.evaluate('document.getElementById("dates").textContent'),/In History · Dated 2 \/ 2/);
  assert.equal(webCli('history','undated answer','--until','2026-01-01').items[0].dateSource,'matched-turn');
  assert.equal(webCli('history','--status').web.chatgpt.undated,0);
  await job.evaluate('document.getElementById("pack").click()');
  await waitFor(job,'!!document.querySelector("#dates code")');
  const archive=await job.evaluate('document.querySelector("#dates code").textContent');
  assert.ok(archive.startsWith(join(webHome,'exports','web-')) && archive.endsWith('.hcapsule'));
  const copied=join(root,'transferred');
  assert.equal(inHistory(copied,'recall','import',archive).imported,3);
  for(const year of ['2025','2026']){
    const args=['history','--status','--year',year];
    assert.deepEqual(inHistory(copied,...args).annual,webCli(...args).annual);
  }
  console.log('One-click local archive, offline import and both annual counts passed');
  console.log('Local ZIP selection, service enforcement, date matching and year filter passed');
  assert.equal(await fetch(launch.url).then(()=>false,()=>true),true);
  await job.call('Page.reload');
  await pause(500);
  await waitFor(job,'document.getElementById("sources")?.disabled===false');
  assert.equal(await job.evaluate('document.getElementById("run").hidden'),true);
  await send('Target.closeTarget',{targetId:job.targetId});
  // The Doubao sidebar renders both links and virtual rows with string IDs.
  // Use the real extension's CLI ticket, isolated fetch and local receiver.
  const doubao='https://www.doubao.com';
  const longId='9123456789123456789';
  mock[doubao+'/chat/']='<div data-testid="flow_chat_sidebar">'+
    '<div data-testid="conversation-list-v2-item" data-conversation-id="'+longId+'">'+
    '<span class="flex-1">合成会话</span><button>Menu</button></div>'+
    '<a href="/chat/'+longId+'">Duplicate</a>'+
    '<a href="/work/15"><div data-testid="conversation-list-v2-item" data-conversation-id="15">Work</div></a>'+
    '<div data-testid="conversation-list-v2-item" data-conversation-id="16"><a href="/chat/17">Mismatch</a></div>'+
    '<div data-testid="archived-section-visible"><a href="/chat/12">Private</a></div>'+
    '<a hidden href="/chat/13">Hidden</a><a href="/work/123">Work</a></div>'+
    '<main><a href="/chat/14">Message link</a></main>';
  mock[doubao+'/chat/'+longId]=mock[doubao+'/chat/'];
  const endpoint=doubao+'/im/chain/single?aid=497858&device_platform=web&version_code=20800&doubao_device_platform=web'+
    '&real_aid=497858&pkg_type=release_version&samantha_web=1&web_platform=browser&use-olympus-account=1';
  const pages=[],attempts=[];
  mock[endpoint]=request=>{
    assert.equal(request.method,'POST');
    const query=JSON.parse(request.postData).uplink_body.pull_singe_chain_uplink_body;
    assert.equal(query.conversation_id,longId);
    attempts.push(query.anchor_index);
    if(attempts.length===2)return null; // Disconnect after the first complete page.
    if(attempts.length===3)assert.equal(query.limit,20);
    pages.push(query.anchor_index);
    const overlap={message_id:'2',index_in_conv:2,sender_type:2,create_time:1767225600,
      content_block:[{content:{text_block:{text:'答复'}}}]};
    const first=query.anchor_index===Number.MAX_SAFE_INTEGER;
    const messages=first?[{message_id:'3',index_in_conv:3,user_type:1,content:'没有日期'},overlap]:
      [overlap,{message_id:'1',index_in_conv:1,sender_type:1,create_time:'1767225599',content:'{"text":"合成提问"}'}];
    return JSON.stringify({downlink_body:{pull_singe_chain_downlink_body:{messages,has_more:first}}});
  };
  const guide=webCli('recall','--local').browser;
  assert.equal(guide.standby,true);
  const doubaoPage=await createPage(guide.url);
  await waitFor(doubaoPage,'document.getElementById("start")?.hidden===false');
  assert.equal(await doubaoPage.evaluate('document.querySelectorAll("#exports a").length'),3);
  assert.deepEqual(await doubaoPage.evaluate('Array.from(document.querySelectorAll("#sites input:checked"),el=>el.value)'),['chatgpt','gemini','doubao-web']);
  await doubaoPage.evaluate('for (const el of document.querySelectorAll("#sites input:checked")) el.click()');
  assert.ok(await doubaoPage.evaluate('document.getElementById("start").disabled'));
  assert.deepEqual(await workTabs(),[]);
  assert.equal(pages.length,0);
  await doubaoPage.evaluate('document.querySelector("#sites input[value=doubao-web]").click()');
  await switchLanguage(doubaoPage,'zh');
  assert.deepEqual(await doubaoPage.evaluate('Array.from(document.querySelectorAll("#sites input:checked"),el=>el.value)'),['doubao-web']);
  assert.equal(await doubaoPage.evaluate('document.getElementById("start").innerText'),'开始收集');
  await doubaoPage.evaluate('document.getElementById("start").click()');
  await waitFor(doubaoPage,'location.pathname==="/auto.html" && document.getElementById("stop")?.hidden===true',400);
  await waitFor(doubaoPage,'!!document.getElementById("sidebarLog")',300);
  assert.match(await doubaoPage.evaluate('document.querySelector("main > p").innerText'),/^豆包 ·/);
  await switchLanguage(doubaoPage,'en');
  assert.match(await doubaoPage.evaluate('document.querySelector("main > p").innerText'),/^Doubao ·/);
  assert.deepEqual(pages,[Number.MAX_SAFE_INTEGER,2]);
  assert.equal(await doubaoPage.evaluate('document.getElementById("found").textContent'),'1');
  assert.equal(await doubaoPage.evaluate('document.querySelectorAll("#dates a,#exports input").length'),0);
  const [doubaoHit]=webCli('history','--harness','doubao-web').items;
  assert.deepEqual(attempts,[Number.MAX_SAFE_INTEGER,2,2]);
  const retry=await doubaoPage.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json()).then(log=>log.sites[0].doubao)');
  assert.deepEqual(retry,{readType3:1,retryLaterPage:1,retryFetch:1,recovered:1});
  assert.equal(doubaoHit.title,'合成会话');
  assert.deepEqual(webCli('history','--session',doubaoHit.id).items.map(m=>m.text),['合成提问','答复','没有日期']);
  assert.equal(webCli('history','--status','--year','2026').annual.clients['doubao-web'].messages,1);
  await doubaoPage.evaluate('document.getElementById("finish").click()');
  await send('Target.closeTarget',{targetId:doubaoPage.targetId});
  console.log('Doubao sidebar scope, overlapping pages, dates, titles and History passed');
  {
    const url=doubao+'/chat/'+longId;
    await chat.call('Page.navigate',{url});
    await waitFor(chat,'!!document.querySelector("[data-conversation-id]")');
    const ext=await createPage('chrome-extension://'+id+'/popup.html');
    await pause(200);
    await send('Target.activateTarget',{targetId:chat.targetId});
    await ext.evaluate('import("./popup.js?client=doubao-web").then(()=>true)');
    await ext.evaluate('document.getElementById("single").click()');
    await waitFor(ext,'!!document.getElementById("save").download');
    const single=await download(ext,'doubao-web.capchat');
    assert.equal(single.data.title,'合成会话');
    assert.equal(single.imported.imported,1);
    const source=await ext.evaluate('chrome.tabs.query({url:'+JSON.stringify(url)+'}).then(([tab])=>tab.id)');
    const batch=await createPage('chrome-extension://'+id+'/batch.html#'+source);
    await waitFor(batch,'!!document.querySelector("#choices input")');
    assert.equal(await batch.evaluate('document.querySelectorAll("#choices input").length'),1);
    await batch.evaluate('document.getElementById("all").click();document.getElementById("read").click()');
    await waitFor(batch,'!document.getElementById("result").hidden');
    const result=await download(batch,'chats.capchat');
    assert.deepEqual(result.data.chats,[single.data]);
    assert.equal(result.imported.duplicates,1);
    for(const page of [batch,ext])await send('Target.closeTarget',{targetId:page.targetId});
    await chat.call('Page.navigate',{url:'about:blank'});
    console.log('Doubao single preview, batch selection, download and re-import passed');
  }
  // Keep one receiver across signed-out and ready sites. The fixtures only
  // change the work tabs, with no extension reload or second collection.
  {
    const home=join(root,'login-history');
    const cli=(...args)=>inHistory(home,...args);
    const launch=cli('recall','--harness','chatgpt,gemini').browser;
    const path=join(launch.directory,'manifest.json');
    const manifest=JSON.parse(readFileSync(path,'utf8'));
    manifest.host_permissions=manifest.optional_host_permissions;
    delete manifest.optional_host_permissions;
    writeFileSync(path,JSON.stringify(manifest));
    await send('Extensions.loadUnpacked',{path:launch.directory});
    const gpt='https://chatgpt.com/', gem='https://gemini.google.com/app', dou=doubao+'/chat/';
    const signedOut='<button data-testid="login-button">Log in</button>';
    const sidebar='<nav><a href="/c/resume">Example</a></nav>';
    const worker=async url=>{
      const tabs=(await send('Target.getTargets')).targetInfos.filter(t=>t.type==='page' && t.url===url);
      assert.equal(tabs.length,1);
      return attachPage(tabs[0].targetId);
    };
    const waiting='document.getElementById("state")?.textContent.includes("Waiting for sign-in")';
    const finished='!!document.getElementById("sidebarLog")';
    const signIn=async(url,html)=> (await worker(url)).evaluate('document.body.innerHTML='+JSON.stringify(html));
    const close=async page=>{
      await page.evaluate('document.getElementById("finish")?.click()');
      await send('Target.closeTarget',{targetId:page.targetId});
    };
    let reads=0,opens=0;
    mock[gpt]=()=>{opens++;return signedOut};
    mock[gpt+'c/resume']='<main><div data-message-author-role="user"><div class="markdown">after-signin</div></div></main>';
    mock[gem]='<nav><a href="/app/download">Get app</a><a href="/app/abc">Example</a></nav>'+
      '<button hidden>Sign in</button><user-query><button>Sign in</button></user-query>';
    mock[gem+'/abc']=()=>{reads++;return '<model-response><message-content>before-signin</message-content></model-response>'};
    const page=await startGuide(launch);
    await waitFor(page,waiting,160);
    await waitFor(page,'document.getElementById("receipt").textContent.includes("1 new")');
    assert.match(await page.evaluate('document.getElementById("state").textContent'),/ChatGPT/);
    assert.equal(await page.evaluate('document.getElementById("stop").hidden || !!document.getElementById("finish")'),false);
    assert.equal(cli('history','before-signin').items.length,1);
    // The login button can disappear while the verification form is open.
    await signIn(gpt,'<div role="dialog"><input autocomplete="one-time-code"></div>'+sidebar);
    await pause(3300);
    assert.ok(await page.evaluate(waiting));
    await signIn(gpt,sidebar);
    await waitFor(page,finished,180);
    assert.equal(cli('history','after-signin').items.length,1);
    assert.deepEqual([opens,reads],[1,1]);
    assert.equal(await page.evaluate('document.getElementById("read").textContent'),'2');
    assert.equal(await page.evaluate('document.getElementById("warnings").textContent'),'');
    await close(page);
    console.log('Signed-out first site, live History receipt and automatic sign-in resume passed');

    // A signed-out Gemini page can advertise the download as an /app/ link.
    // Resume whichever site signs in first, and retain its selected account.
    // The real Gemini rail can stay mounted across login and verification.
    // A localized account label and an empty home page give no other ready signal.
    mock[gem]=`<nav><a href="/app/download">Get app</a></nav>
      <a data-test-id="sign-in-button">Sign in</a>
      <button aria-label="Open sidebar" onclick="window.wrong=true;document.querySelector('nav').replaceChildren()">Other</button>
      <form><button type="button" data-test-id="side-nav-menu-button" aria-expanded="false" onclick="window.wrong=true">Other</button></form>
      <main><chat-app-side-nav-menu-button><side-nav-sparkle-button>
        <button data-test-id="side-nav-sparkle-button" aria-expanded="false">Menu</button>
      </side-nav-sparkle-button></chat-app-side-nav-menu-button></main>
      <script>
        window.opens=0;
        document.querySelector('side-nav-sparkle-button button').onclick=function(){
          window.opens++;
          setTimeout(()=>{
            this.ariaExpanded='true';
            document.querySelector('nav').innerHTML='<a href="/u/2/app/abc">Selected</a><a href="/u/1/app/xyz">Other</a>';
          },2500);
        };
      </script>`;
    mock[dou]='<main aria-hidden="true"><button data-testid="to_login_button">登录</button></main><div role="dialog">Promotion</div>';
    const all=await startGuide(cli('recall','--harness','chatgpt,gemini,doubao-web').browser);
    await waitFor(all,waiting);
    assert.ok(await all.evaluate('document.getElementById("chatgptPause").hidden'));
    assert.match(await all.evaluate('document.getElementById("state").textContent'),/ChatGPT.*Gemini.*Doubao/);
    assert.equal(await all.evaluate('document.getElementById("found").textContent'),'0');
    const account='https://gemini.google.com/u/2/app';
    let resumedReads=0;
    mock[account+'/abc']=()=>{resumedReads++;return '<model-response><message-content>second-first</message-content></model-response>'};
    const gemTab=await worker(gem);
    const clicks=()=>gemTab.evaluate('[window.opens,!!window.wrong]');
    assert.deepEqual(await clicks(),[0,false]);
    await gemTab.evaluate(`history.replaceState(null,"","/u/2/app");
      document.querySelector('[data-test-id="sign-in-button"]').outerHTML=
        '<a aria-label="Compte Google"></a><div role="dialog"><input autocomplete="one-time-code"></div>'`);
    await pause(2300);
    assert.ok(await all.evaluate(waiting));
    assert.deepEqual(await clicks(),[0,false]);
    await gemTab.evaluate('document.querySelector("[role=dialog]").remove();history.replaceState(null,"","/app?authuser=2")');
    await pause(2000);
    assert.deepEqual(await clicks(),[0,false]);
    await gemTab.evaluate('history.replaceState(null,"","/u/2/app")');
    await waitFor(gemTab,'window.opens===1',55);
    await waitFor(gemTab,'!!document.querySelector("nav a[href*=abc]")');
    assert.deepEqual(await clicks(),[1,false]);
    await waitFor(all,'document.getElementById("receipt").textContent.includes("1 new")',180);
    await waitFor(all,waiting);
    assert.doesNotMatch(await all.evaluate('document.getElementById("state").textContent'),/Gemini/);
    await all.evaluate('document.getElementById("stop").click()');
    await waitFor(all,finished);
    assert.match(await all.evaluate('document.getElementById("state").textContent'),/Stopped/);
    const warning=await all.evaluate('document.getElementById("warnings").textContent');
    assert.match(warning,/ChatGPT.*incomplete.*Doubao.*incomplete/);
    assert.doesNotMatch(warning,/Gemini/);
    assert.equal(resumedReads,1);
    assert.equal(cli('history','second-first').items.length,1);
    const log=await all.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json())');
    assert.deepEqual(log.sites.map(s=>s.reason),['login','settled','login']);
    assert.equal(log.sites[1].found,1);
    assert.doesNotMatch(JSON.stringify(log),/second-first|https?:|\/u\/|sign-in-button/);
    await close(all);

    // A session can expire between two conversations. Flush the prefix,
    // then continue at the interrupted item without replaying the prefix.
    let prefix=0;
    mock[gpt]='<nav><a href="/c/before">First</a><a href="/c/again">Next</a></nav>';
    const message=text=>'<main><div data-message-author-role="user"><div class="markdown">'+text+'</div></div></main>';
    mock[gpt+'c/before']=()=>{prefix++;return message('prefix-kept')};
    mock[gpt+'c/again']=signedOut;
    const single=await startGuide(cli('recall','--harness','chatgpt').browser);
    await waitFor(single,waiting,200);
    await waitFor(single,'document.getElementById("receipt").textContent.includes("1 new")');
    await signIn(gpt+'c/again',message('resumed-tail'));
    await waitFor(single,finished,200);
    assert.equal(prefix,1);
    assert.equal(await single.evaluate('document.getElementById("read").textContent'),'2');
    assert.equal(await single.evaluate('document.getElementById("missed").textContent'),'0');
    assert.equal(cli('history','resumed-tail').items.length,1);
    await close(single);
    mock[gpt]=signedOut;
    const cancelled=await startGuide(cli('recall','--harness','chatgpt').browser);
    await waitFor(cancelled,waiting);
    await send('Target.closeTarget',{targetId:(await worker(gpt)).targetId});
    await waitFor(cancelled,finished);
    assert.equal(await cancelled.evaluate('document.getElementById("state").textContent'),'Stopped');
    assert.match(await cancelled.evaluate('document.getElementById("warnings").textContent'),/ChatGPT.*incomplete/);
    await close(cancelled);

    // A 401 can leave a fully mounted conversation on screen. Don't
    // retry it until the page actually transitions through sign-in.
    let attempts=0;
    const list='<div data-testid="flow_chat_sidebar"><a href="/chat/513">Example</a></div>';
    mock[dou]=mock[dou+'513']=list;
    mock[endpoint]=()=>++attempts===1 ? JSON.stringify({code:401,message:'登录状态验证失败'}) :
      JSON.stringify({code:0,message:'登录成功',downlink_body:{pull_singe_chain_downlink_body:{has_more:false,
        messages:[{message_id:'1',index_in_conv:1,sender_type:1,content:'signed-back-in'}]}}});
    const expired=await startGuide(cli('recall','--harness','doubao-web').browser);
    await waitFor(expired,waiting,160);
    await pause(2000);
    assert.equal(attempts,1);
    assert.ok(await expired.evaluate(waiting));
    await signIn(dou+'513','<button data-testid="to_login_button">登录</button>');
    await pause(2200);
    await signIn(dou+'513',list);
    await waitFor(expired,finished,200);
    assert.equal(attempts,2);
    assert.equal(cli('history','signed-back-in').items.length,1);
    await close(expired);
    console.log('All sites signed out, out-of-order sign-in, partial stop and single-site resume passed');
  }
  // Count conversation navigations, not just saved batches. Missing
  // revision evidence must read the page even with an unchanged title.
  const detail='https://chatgpt.com/c/annually';
  let visits=0;
  listeners.push(m=>{if(m.method==='Fetch.requestPaused' && m.params.request.url===detail)visits++;});
  const stamp=new Date(Date.now()-86400000).toISOString();
  mock['https://chatgpt.com/']=`<nav><a href="/c/annually">Same title</a></nav>
    <script>setTimeout(()=>fetch('/backend-api/conversations'),1200)</script>`;
  const version='https://chatgpt.com/backend-api/conversations';
  mock[version]=JSON.stringify({items:[{id:'annually',update_time:stamp}]});
  const dated=text=>'<main><div data-message-author-role="user"><time datetime="2010-01-01T00:00:00.000Z"></time><div class="markdown">year-excluded</div></div>'+
    '<div data-message-author-role="user"><time datetime="'+stamp+'"></time><div class="markdown">'+text+'</div></div></main>';
  mock[detail]=dated('annual-first');
  const collectYear=async()=>{
    const launch=webCli('recall','--harness','chatgpt','--web-range','year').browser;
    const page=await startGuide(launch);
    await waitFor(page,'!!document.getElementById("sidebarLog")',300);
    assert.match(await page.evaluate('document.querySelector("main > p").textContent'),/Past year/);
    assert.equal(await page.evaluate('document.getElementById("missed").textContent'),'0');
    assert.equal(await page.evaluate('document.getElementById("warnings").textContent'),'');
    const log=await page.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json())');
    assert.doesNotMatch(JSON.stringify(log),/annually|annual-first|Same title|https?:|[a-f0-9]{32}/);
    const sent=await page.evaluate('Number(document.getElementById("messages").textContent)');
    await page.evaluate('document.getElementById("finish").click()');
    await send('Target.closeTarget',{targetId:page.targetId});
    return [log.sites[0].openedAndRead,log.sites[0].unopened,sent];
  };
  assert.deepEqual(await collectYear(),[1,0,1]);
  assert.equal(webCli('history','year-excluded').items.length,0);
  assert.equal(webCli('history','annual-first').items[0].title,'Same title');
  const startVisits=visits;
  assert.ok(startVisits>0);
  assert.deepEqual(await collectYear(),[0,1,0]);
  assert.equal(visits,startVisits);
  mock[version]=JSON.stringify({items:[{id:'annually',create_time:stamp}]});
  assert.deepEqual(await collectYear(),[1,0,0]);
  assert.ok(visits>startVisits);
  mock[version]=JSON.stringify({items:[{id:'annually',update_time:new Date(Date.now()-3600000).toISOString()}]});
  mock[detail]=dated('annual-edited');
  assert.deepEqual(await collectYear(),[1,0,1]);
  assert.equal(webCli('history','annual-edited').items.length,1);
  renameSync(join(webHome,'history'),join(webHome,'prior-history'));
  assert.deepEqual(await collectYear(),[1,0,1]);
  assert.equal(webCli('history','annual-edited').items.length,1);
  console.log('Year-only CLI, no navigation on confirmed revisions, fallback comparison, changed chat and fresh History passed');
  // A blocked conversation can leave a working sidebar and a normal HTTP
  // document. Do not open subsequent chats or lose an unfilled import batch.
  {
    const site='https://chatgpt.com/', names=['accepted','paused','pending'];
    const requests=[];
    listeners.push(m=>{
      if(m.method==='Fetch.requestPaused' && m.params.request.url.startsWith(site) && m.params.resourceType==='Document')
        requests.push(m.params.request.url.slice(site.length));
    });
    // A wait beyond the automatic retry window requires a later run.
    const retry=new Date(Date.now()+7200000).toTimeString().slice(0,8);
    const card='<div>无法打开此聊天。 请在 '+retry+' 重试。<div><button disabled>再试一次</button></div></div>';
    mock[site]='<nav>'+names.map(name=>'<a href="/c/'+name+'">Example</a>').join('')+'</nav>'+
      '<script>setTimeout(()=>fetch("/backend-api/conversations"),1200)</script>';
    mock[version]=JSON.stringify({items:names.map(id=>({id,update_time:stamp}))});
    mock[site+'c/accepted']=dated('before-pause '+card)+'<div hidden role="alert">Too many requests</div>';
    mock[site+'c/paused']='<nav><a href="/c/pending">Next</a></nav><main><div data-message-author-role="assistant">'+card+'</div></main>';
    mock[site+'c/pending']=dated('after-pause');
    mock['https://gemini.google.com/app']='<nav><a href="/app/select">Select</a></nav>';
    mock['https://gemini.google.com/app/select']='<model-response data-timestamp="'+Date.parse(stamp)+'"><message-content>other-site</message-content></model-response>';
    const pausedJob=async sites=>{
      const page=await startGuide(webCli('recall','--harness',sites,'--web-range','year').browser);
      await waitFor(page,'!!document.getElementById("sidebarLog")',300);
      const raw=await page.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.text())');
      assert.doesNotMatch(raw,/before-pause|\/c\/|无法打开|https?:|[a-f0-9]{32}|\d+:\d+:\d+/);
      assert.equal(await page.evaluate('document.getElementById("missed").textContent'),'0');
      assert.match(await page.evaluate('document.getElementById("warnings").textContent'),/requested a pause/);
      assert.deepEqual(await workTabs(),[]);
      return {page,sites:JSON.parse(raw).sites};
    };
    const first=await pausedJob('chatgpt,gemini');
    const [blocked,other]=first.sites;
    assert.deepEqual([blocked.rateLimited,blocked.openedAndRead,blocked.failed,blocked.pending],[true,1,0,2]);
    assert.equal(other.openedAndRead,1);
    assert.equal(webCli('history','before-pause').items.length,1);
    assert.equal(webCli('history','other-site').items.length,1);
    assert.ok(!requests.includes('c/pending'));
    const count=requests.length;
    const yearKey='capsule.checkpoint.v2.chatgpt.import.year';
    const saved=await first.page.evaluate('JSON.parse(localStorage.getItem("'+yearKey+'.partial"))');
    assert.equal(saved.hashes.length,1);
    assert.doesNotMatch(JSON.stringify(saved),/accepted|before-pause|https?:/);
    await first.page.evaluate('document.getElementById("pack").click()');
    await waitFor(first.page,'!!document.querySelector("#dates code")');
    const file=await first.page.evaluate('document.querySelector("#dates code").textContent');
    const partialHome=join(root,'partial-history');
    inHistory(partialHome,'recall','import',file);
    assert.equal(inHistory(partialHome,'history','before-pause').items.length,1);
    await send('Target.closeTarget',{targetId:first.page.targetId});
    const second=await pausedJob('chatgpt');
    assert.equal(second.sites[0].reason,'rateLimited');
    assert.equal(requests.length,count);
    // Simulate expiry inside the disposable profile. No requests leave Chrome.
    await second.page.evaluate('localStorage.setItem("capsule.retryAfter.chatgpt",String(Date.now()-1000));document.getElementById("finish").click()');
    await send('Target.closeTarget',{targetId:second.page.targetId});
    mock[site+'c/paused']=dated('resume-here');
    assert.deepEqual(await collectYear(),[2,1,2]);
    assert.ok(!requests.slice(count).includes('c/accepted'));
    assert.equal(webCli('history','after-pause').items.length,1);
    // A short pause must preserve the in-flight index, import the prefix
    // and give the other site a turn before retrying the blocked chat.
    const paths=['c/one','c/two','c/three'];
    const attempts=[];
    listeners.push(m=>{
      if(m.method!=='Fetch.requestPaused' || m.params.resourceType!=='Document')return;
      const url=m.params.request.url;
      if(url.startsWith(site) && paths.includes(url.slice(site.length)))
        attempts.push([url.slice(site.length),Date.now()]);
      if(url==='https://gemini.google.com/app/next')attempts.push(['gemini',Date.now()]);
    });
    mock[site]='<nav>'+paths.map(path=>'<a href="/'+path+'">Example</a>').join('')+'</nav>'+
      '<script>setTimeout(()=>fetch("/backend-api/conversations"),1200)</script>';
    mock[version]=JSON.stringify({items:paths.map(path=>({id:path.slice(2),update_time:stamp}))});
    mock[site+'c/one']=dated('saved-prefix');
    mock[site+'c/two']=`<main role="alert"></main><script>
      const clock=new Date(Date.now()+12000).toTimeString().slice(0,8);
      document.querySelector('main').textContent='Unable to open this chat. Please try again at '+clock;
    </script>`;
    mock[site+'c/three']=dated('saved-tail');
    mock['https://gemini.google.com/app']='<nav><a href="/app/next">Next</a></nav>';
    mock['https://gemini.google.com/app/next']='<model-response data-timestamp="'+Date.parse(stamp)+'"><message-content>during-cooldown</message-content></model-response>';
    const resumed=await startGuide(webCli('recall','--harness','chatgpt,gemini','--web-range','year').browser);
    await waitFor(resumed,'document.getElementById("chatgptPause")?.textContent.includes("resume")',200);
    const deadline=await resumed.evaluate('Number(localStorage.getItem("capsule.retryAfter.chatgpt"))');
    assert.ok(deadline>Date.now());
    assert.equal(webCli('history','saved-prefix').items.length,1);
    mock[site+'c/two']=dated('saved-retry');
    await waitFor(resumed,'!!document.getElementById("sidebarLog")',350);
    assert.deepEqual(attempts.map(row=>row[0]),['c/one','c/two','gemini','c/two','c/three']);
    assert.ok(attempts[2][1]<deadline && attempts[3][1]>=deadline);
    const result=await resumed.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json())');
    assert.deepEqual(result.sites.map(s=>[s.openedAndRead,s.pending,s.failed]),[[3,0,0],[1,0,0]]);
    assert.equal(result.sites[0].retries,1);
    assert.equal(await resumed.evaluate('document.getElementById("chatgptPause").textContent+document.getElementById("warnings").textContent'),'');
    assert.equal(await resumed.evaluate('localStorage.getItem("'+yearKey+'.partial")'),null);
    assert.equal(await resumed.evaluate('JSON.parse(localStorage.getItem("'+yearKey+'")).hashes.length'),3);
    for(const term of ['saved-retry','saved-tail','during-cooldown'])assert.equal(webCli('history',term).items.length,1);
    await resumed.evaluate('document.getElementById("finish").click()');
    await send('Target.closeTarget',{targetId:resumed.targetId});
    // Preserve the 429 backoff but do not sit idle for a minute.
    limitedPages.add(site);
    const before=requests.length;
    const denied=await startGuide(webCli('recall','--harness','chatgpt','--web-range','year').browser);
    await waitFor(denied,'!!document.getElementById("sidebarLog")');
    assert.ok(await denied.evaluate('Number(localStorage.getItem("capsule.retryAfter.chatgpt"))-Date.now()>55000'));
    assert.match(await denied.evaluate('document.getElementById("state").textContent'),/Site paused/);
    assert.deepEqual(requests.slice(before),['']);
    assert.deepEqual(await workTabs(),[]);
    await denied.evaluate('localStorage.removeItem("capsule.retryAfter.chatgpt");document.getElementById("finish").click()');
    await send('Target.closeTarget',{targetId:denied.targetId});
    limitedPages.delete(site);
    // Repeated pauses during discovery share one retry budget and one
    // log entry. Each reload gets a fresh, short wall-clock deadline.
    mock[site]=`<main role="alert"></main><script>
      const clock=new Date(Date.now()+4000).toTimeString().slice(0,8);
      document.querySelector('main').textContent='无法打开此聊天。请在 '+clock+' 重试。';
    </script>`;
    const start=requests.length;
    const exhausted=await pausedJob('chatgpt');
    assert.deepEqual(requests.slice(start),['','','']);
    assert.deepEqual(exhausted.sites.map(s=>[s.site,s.reason,s.retries]),[['chatgpt','rateLimited',2]]);
    await exhausted.page.evaluate('localStorage.removeItem("capsule.retryAfter.chatgpt");document.getElementById("finish").click()');
    await send('Target.closeTarget',{targetId:exhausted.page.targetId});
    console.log('Site pause, partial archives, cross-site automatic resume, navigation 429 and cancellation passed');
  }
  // Sidebar-only diagnostics use a different receiver capability. The
  // second page lands after the first quiet interval, with no spinner.
  const diagnostic=webCli('recall','diagnose-web').browser;
  const marker='private-unique-example';
  let navigated=false;
  listeners.push(m=>{if(m.method==='Fetch.requestPaused'&&m.params.request.url.includes(marker))navigated=true;});
  mock['https://chatgpt.com/']=`<style>nav{height:110px;overflow:auto}nav a{height:40px;display:block}</style>
    <nav>${Array.from({length:10},(_,i)=>'<a href="/c/'+marker+i+'">'+marker+'</a>').join('')}</nav>
    <script>const n=document.querySelector('nav');n.onscroll=()=>{
      if(n.scrollTop<n.scrollHeight-n.clientHeight-1)return;
      n.onscroll=null;
      setTimeout(()=>n.insertAdjacentHTML("beforeend",'<a href="/c/${marker}-late">${marker}</a>'),3900);
    };</script>`;
  mock['https://gemini.google.com/app']=`<nav><a href="/app/${marker}">${marker}</a>
    <a href="/u/2/app/other">Other</a><div hidden><a href="/app/no">Hidden</a></div></nav>`;
  mock[doubao+'/chat/']='<div data-testid="flow_chat_sidebar"><a href="/chat/123">Example</a></div>';
  const diag=await startGuide(diagnostic);
  await waitFor(diag,'!!document.getElementById("sidebarLog")',320);
  const fileLog=join(root,'capsule-sidebar.json');
  for(let i=0;i<60&&!existsSync(fileLog);i++)await pause(100);
  const rawLog=readFileSync(fileLog,'utf8');
  assert.doesNotMatch(rawLog,/private-unique|https?:|chrome-extension:|[a-f0-9]{32}|[a-p]{32}/);
  const log=JSON.parse(rawLog);
  assert.equal(log.mode,'diagnose');
  assert.deepEqual(log.sites.map(s=>[s.site,s.found,s.reason]),[['chatgpt',11,'settled'],['gemini',1,'settled'],['doubao-web',1,'settled']]);
  assert.ok(log.sites[0].samples.some(point=>point.found===10&&point.recheck));
  assert.ok(log.sites[1].samples.some(point=>point.hidden>0&&point.otherAccount>0));
  assert.equal(navigated,false);
  assert.equal(await diag.evaluate('document.querySelector("#pack")===null'),true);
  assert.equal(await fetch(diagnostic.url).then(()=>false,()=>true),true);
  // A paused diagnostic still closes its read-only ticket before offering
  // the log. No ZIP or archive action can use this receiver.
  await diag.evaluate('for (const site of ["chatgpt","gemini","doubao-web"]) localStorage.setItem("capsule.retryAfter."+site,String(Date.now()+60000))');
  await send('Target.closeTarget',{targetId:diag.targetId});
  const pausedCheck=webCli('recall','diagnose-web').browser;
  const pausedDiag=await startGuide(pausedCheck);
  await waitFor(pausedDiag,'!!document.getElementById("sidebarLog")');
  const reasons=await pausedDiag.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json()).then(log=>log.sites.map(s=>s.reason))');
  assert.deepEqual(reasons,['rateLimited','rateLimited','rateLimited']);
  assert.equal(await pausedDiag.evaluate('document.querySelector("#exports")===null'),true);
  assert.equal(await fetch(pausedCheck.url).then(()=>false,()=>true),true);
  await pausedDiag.evaluate('for (const site of ["chatgpt","gemini","doubao-web"]) localStorage.removeItem("capsule.retryAfter."+site)');
  await send('Target.closeTarget',{targetId:pausedDiag.targetId});
  console.log('Sidebar-only diagnostic, late pagination, automatic download and privacy passed');
  await send('Extensions.uninstall',{id:jobId});
  // Installation in another tab leaves the guide waiting until the user returns.
  const fresh=webCli('recall','--harness','gemini').browser;
  const permission=await createPage(fresh.url);
  await waitFor(permission,'document.getElementById("install")?.hidden===false');
  const manager=await createPage('chrome://extensions/');
  await send('Target.activateTarget',{targetId:manager.targetId});
  await waitFor(permission,'document.hidden');
  const {id:freshId}=await send('Extensions.loadUnpacked',{path:fresh.directory});
  assert.equal(freshId,jobId);
  await waitFor(permission,'document.getElementById("start")?.hidden===false');
  assert.equal(await permission.evaluate('document.hidden'),true);
  await send('Target.activateTarget',{targetId:permission.targetId});
  await startGuide(fresh,permission);
  await waitFor(permission,'document.getElementById("authorize")?.hidden===false');
  await waitFor(permission,'!document.hidden',25);
  await switchLanguage(permission,'zh');
  assert.equal(await permission.evaluate('document.getElementById("authorize").innerText'),'授予网站访问权限');
  assert.match(await permission.evaluate('document.querySelector("main > p").innerText'),/请授权访问所选网站/);
  await switchLanguage(permission,'en');
  assert.match(await permission.evaluate('document.querySelector("main > p").textContent'),/All visible chats/);
  assert.equal(await permission.evaluate('document.getElementById("run").hidden'),true);
  await send('Target.closeTarget',{targetId:manager.targetId});
  assert.equal(await permission.evaluate('document.getElementById("sources").hidden'),true);
  await permission.evaluate('chrome.permissions.request=async access=>{window.requested=access.origins;return false};document.getElementById("authorize").click()');
  await waitFor(permission,'document.querySelector("main > p")?.textContent.includes("declined")');
  assert.deepEqual(await permission.evaluate('window.requested'),['https://gemini.google.com/*']);
  assert.equal(await permission.evaluate('document.getElementById("run").hidden'),true);
  await send('Target.closeTarget',{targetId:permission.targetId});
  console.log('CLI site choice, first install, background import, shutdown, reload and permission refusal passed');
  // Run the exact JavaScript sent through Safari Apple Events in a plain
  // document, with no extension APIs or live accounts. Exercise the async
  // result handoff, a sidebar transition and both sites' mounted clocks.
  {
    for(const client of ['chatgpt','gemini']){
      const g=client==='gemini',site=g?'https://gemini.google.com':'https://chatgpt.com';
      const url=site+(g?'/app':'/'),path=g?'/app/ab12':'/c/example';
      const body=g?'<user-query data-timestamp="1767225600"><div class="query-text">test</div></user-query>':
        '<div data-message-author-role="user" data-timestamp="1767225600"><div class="markdown">test</div></div>';
      mock[url]='<nav><a href="'+path+'">Example</a></nav><main></main><script>'+
        'document.querySelector("a").onclick=e=>{e.preventDefault();history.pushState(null,"",e.target.href);'+
        'document.querySelector("main").innerHTML='+JSON.stringify(body)+'}</script>';
      await chat.call('Page.navigate',{url});
      await waitFor(chat,'!!document.querySelector("main") && !!document.querySelector("nav")');
      const key=crypto.randomUUID();
      const task=async(action,target)=>{
        const taskId=crypto.randomUUID();
        let answer=await chat.evaluate(pageScript(action,taskId,site,key,target));
        for(let n=0;n<100 && answer==='pending';n++){
          await pause(100);
          answer=await chat.evaluate(pollScript(taskId));
        }
        assert.equal(await chat.evaluate(pollScript(taskId)),'changed');
        return JSON.parse(answer);
      };
      const scan=await task('sidebar');
      assert.equal(scan.reason,'settled');
      assert.deepEqual(scan.items.map(row=>row.url),[site+path]);
      assert.equal((await task('navigate',site+path)).opened,true);
      const result=await task('read',site+path);
      assert.equal(result.client,client);
      assert.equal(result.messages[0].postedAt,'2026-01-01T00:00:00.000Z');
      await chat.evaluate('document.querySelector("main").innerHTML="<div role=alert>Too many requests</div>"');
      assert.equal((await task('read',site+path)).error,'rateLimited');
    }
    console.log('Safari page scripts in offline Chromium: sidebar, navigation, date extraction and pause passed');
  }
  // A virtual timeline can render a reply before mounting its prompt.
  // Repaint the whole viewport, including a repeated prompt and two
  // distinct bubbles in one turn. A disconnected page must stay a gap.
  const reader=await createPage('chrome-extension://'+id+'/popup.html');
  await send('Target.activateTarget',{targetId:chat.targetId});
  // Metadata supplied by a mounted message can be absent from HTML.
  // Exercise the real extension world boundary with offline components.
  for (const site of ['chatgpt','gemini']) {
    const url=site==='chatgpt'?'https://chatgpt.com/c/clock':'https://gemini.google.com/app/clock';
    mock[url]=site==='chatgpt'?`<main>
      <div data-turn-key="a"><div data-chatgpt-selection-message-id="q"><div data-user-message-bubble>ask</div></div>
      <div data-message-id="r" data-markdown-text-style="assistant-message">reply</div></div>
      <div data-message-id="bad" data-user-message-bubble>wrong id</div>
      <div data-message-id="wrong" data-user-message-bubble>wrong role</div>
      <div data-message-id="both" data-user-message-bubble>conflict</div>
      <div data-message-id="shared"><div data-user-message-bubble>shared</div>
      <div data-markdown-text-style="assistant-message">shared reply</div></div>
      </main><script>
      for (const el of document.querySelectorAll("[data-message-id]")) {
        const key=el.dataset.messageId;
        const message={id:key==="bad"?"someone":key,author:{role:["r","wrong"].includes(key)?"assistant":"user"},create_time:1767225600};
        el.__reactProps$test={message};
        if(key==="both")el.__reactProps$test.userMessage={...message,create_time:1767225601};
      }
      document.querySelector("[data-user-message-bubble]").__reactFiber$test={return:{memoizedProps:{
        userMessage:{id:"q",role:"user",createdAt:"2025-12-31T23:59:59Z"}}}};
      </script>`:`<user-query><div class="query-text">ask</div></user-query>
      <model-response><message-content>reply</message-content></model-response>
      <user-query><div class="query-text">no clock</div></user-query>
      <script>
      document.querySelector("user-query").userMessage={createdAt:"2025-12-31T23:59:59Z"};
      window.ng={getComponent:el=>el.matches("model-response")?{messageTimestamp:1767225600}:{updatedAt:1767225600}};
      </script>`;
    await chat.call('Page.navigate',{url});
    await waitFor(chat,'document.querySelector("script") && document.readyState==="complete"');
    const rows=await reader.evaluate(`(async()=>{
      const {readChat}=await import("./capture.js");
      const [tab]=await chrome.tabs.query({url:"${url}"});
      return (await readChat(tab.id,tab.url,false)).messages;
    })()`);
    assert.equal(rows[0].postedAt,'2025-12-31T23:59:59.000Z');
    assert.equal(rows[1].postedAt,'2026-01-01T00:00:00.000Z');
    assert.ok(rows.slice(2).every(m=>!m.postedAt&&!m.postedOn));
  }
  console.log('Mounted message dates and mismatched, shared or ambiguous metadata passed');
  const grouped='https://chatgpt.com/c/grouped';
  mock[grouped]=`<main><section data-turn-key="turn">
    <div data-chatgpt-search-message-ids="q1"><div data-user-message-bubble>first</div></div>
    <div data-chatgpt-search-message-ids="q2"><div data-user-message-bubble>second</div></div>
    <div data-chatgpt-search-message-ids="a2 sub"><div data-markdown-text-style="assistant-message">final</div></div>
    <div data-message-id="wrong"><div data-user-message-bubble>unknown</div></div>
    <div data-chatgpt-search-message-ids="a2 other"><div data-markdown-text-style="assistant-message">unrelated</div></div>
    </section><script>
    document.querySelector("section").__reactFiber$test={return:{memoizedProps:{entry:{
      turnKey:"turn",turn:{items:[
        {messageId:"q1",type:"user-message"},{type:"other"},{messageId:"q2",type:"user-message"},
        {messageId:"a2",type:"assistant-message",sourceMessageIds:["a2","sub"]}]},
      timestampTurns:["user","assistant","user","assistant"].map((role,i)=>({role,sentAtMs:1767225599998.9+i}))
    }}}}
    </script>`;
  await chat.call('Page.navigate',{url:grouped});
  await waitFor(chat,'!!document.querySelector("[data-turn-key]")');
  const clockRows=await reader.evaluate(`(async()=>{
    const {readChat}=await import("./capture.js");
    const [tab]=await chrome.tabs.query({url:"${grouped}"});
    return (await readChat(tab.id,tab.url,false)).messages.map(m=>m.postedAt??null);
  })()`);
  assert.deepEqual(clockRows,['2025-12-31T23:59:59.998Z','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.001Z',null,null]);
  const gemHome='https://gemini.google.com/u/3/app';
  let api=gemHome+'/batchexecute?rpcids=MaZiqc%2ChNvQHb';
  const activity=(chat,id,s,n=0)=>[['c_'+chat,'r_'+id],null,null,null,[s,n]];
  mock[api]=JSON.stringify([['wrb.fr','MaZiqc','{}'],['wrb.fr','hNvQHb',JSON.stringify([[
    activity('abc','1f',1767225599,999999999),activity('other','2f',1767225600),
    activity('abc','3f',1767225600,1000000000),activity('abc','4f',1767225601),activity('abc','4f',1767225602),
  ]])]]);
  mock[gemHome]=`<nav><a href="${gemHome}/abc/">selected</a></nav>
    <infinite-scroller></infinite-scroller><script>
    window.before=window.fetch;
    document.querySelector('a').onclick=async e=>{
      e.preventDefault(); history.pushState(null,"",e.currentTarget.href);
      await (await fetch("${api}")).text();
      document.querySelector("infinite-scroller").innerHTML=["1f","2f","3f","4f"].map(id=>
        '<div id="'+id+'"><user-query><div class="query-text">prompt</div></user-query>'+
        '<model-response><message-content>reply</message-content></model-response></div>').join("");
    }
    </script>`;
  await chat.call('Page.navigate',{url:gemHome});
  await waitFor(chat,'!!window.before');
  const gem=await reader.evaluate(`(async()=>{
    const {readChat}=await import("./capture.js"),{visitGemini}=await import("./gemini.js");
    const [tab]=await chrome.tabs.query({url:"${gemHome}"});
    const bad=await visitGemini(tab.id,"https://gemini.google.com/u/2/app/abc",followed=>followed);
    const result=await visitGemini(tab.id,"${gemHome}/abc",async (followed,key)=>{
      if(!followed)return;
      await new Promise(resolve=>setTimeout(resolve,800));
      return readChat(tab.id,"${gemHome}/abc",false,null,key);
    });
    return {bad,result};
  })()`);
  assert.equal(gem.bad,false);
  assert.equal(await chat.evaluate('window.before===window.fetch'),true);
  assert.equal(gem.result.messages.length,8);
  assert.ok(gem.result.messages.slice(0,2).every(m=>m.postedAt==='2025-12-31T23:59:59.999Z'&&m.timeBasis==='activity'));
  assert.ok(gem.result.messages.slice(2).every(m=>!m.postedAt&&!m.timeBasis));
  console.log('Gemini activity time, mismatched conversation, invalid and conflicting clocks and cleanup passed');
  // A new work tab only has the first sidebar page. A direct page visit
  // would miss the activity clock. Late rendering also changes the text
  // of a previously visible turn while earlier messages are prepended.
  const older=gemHome+'/def';
  api=gemHome+'/batchexecute?rpcids=hNvQHb';
  mock[api]=JSON.stringify([['wrb.fr','hNvQHb',JSON.stringify([[
    activity('def','a1',1767225600),activity('def','a2',1767225601),
  ]])]]);
  mock[gemHome]=`<style>nav{height:60px;overflow:auto}nav a{height:70px;display:block}
      infinite-scroller{display:block;height:90px;overflow:auto}user-query,model-response{display:block;height:65px}</style>
    <nav><a href="${gemHome}/abc">Recent</a><a href="/u/1/app/def">Wrong account</a></nav>
    <infinite-scroller></infinite-scroller>
    <script>
    const area=document.querySelector('infinite-scroller'),nav=document.querySelector('nav');
    const turn=(id,text)=>'<div id="'+id+'"><user-query><div class="query-text">question</div></user-query>'+
      '<model-response><message-content>'+text+'</message-content></model-response></div>';
    nav.onscroll=()=>{
      nav.onscroll=null;
      nav.insertAdjacentHTML('beforeend','<a href="${older}">Older</a>');
      nav.lastChild.onclick=async e=>{
        e.preventDefault();
        history.pushState(null,'','/u/3/gem/abcd/def');
        await (await fetch("${api}")).text();
        area.innerHTML=turn('a2','pending');
        area.scrollTop=area.scrollHeight;
        area.onscroll=()=>{
          if(area.scrollTop>0)return;
          area.onscroll=null;
          area.innerHTML=turn('a1','earlier')+turn('a2','<code-block><div aria-busy="true">pending</div></code-block>');
          const code=area.querySelector('code-block div');
          const observer=new IntersectionObserver(entries=>{
            if(!entries.some(entry=>entry.isIntersecting))return;
            observer.disconnect();
            setTimeout(()=>{
              code.textContent='rendered';
              code.removeAttribute('aria-busy');
            },350);
          },{root:area});
          observer.observe(code);
        };
      };
    };
    </script>`;
  await chat.call('Page.navigate',{url:gemHome});
  await waitFor(chat,'!!document.querySelector("nav")?.onscroll');
  const recovered=await reader.evaluate(`(async()=>{
    const {readChat}=await import("./capture.js"),{visitGemini}=await import("./gemini.js");
    const [tab]=await chrome.tabs.query({url:"${gemHome}"});
    return visitGemini(tab.id,"${older}",async(followed,key)=>{
      if(!followed)return null;
      await new Promise(resolve=>setTimeout(resolve,600));
      return readChat(tab.id,"${older}",true,null,key);
    },()=>true);
  })()`);
  assert.ok(recovered,'the older chat must open through its own sidebar link');
  assert.equal(recovered.error,undefined);
  assert.equal(recovered.coverage.reason,'settled');
  assert.deepEqual(recovered.messages.map(m=>m.text),['question','earlier','question','rendered']);
  assert.ok(recovered.messages.every(m=>m.postedAt&&m.timeBasis==='activity'));
  const wrongTargets=await reader.evaluate(`(async()=>{
    const {readChat}=await import("./capture.js");
    const [tab]=await chrome.tabs.query({url:"https://gemini.google.com/u/3/gem/abcd/def"});
    return Promise.all(["/u/4/app/def","/u/3/app/abc","/app/def"].map(async path=>
      (await readChat(tab.id,"https://gemini.google.com"+path,false)).error));
  })()`);
  assert.deepEqual(wrongTargets,['page','page','page']);
  console.log('Gemini paged sidebar, offscreen code, updated rendering and activity dates passed');
  // The narrow rail keeps the list placeholders but unmounts all chat
  // anchors, even mid-collection. Only expand the actual sidebar toggle.
  mock[gemHome]=`<main><button data-test-id="side-nav-sparkle-button" aria-expanded="false" onclick="window.wrong=true"></button></main>
    <main><chat-app-side-nav-menu-button><side-nav-sparkle-button class="collapsed">
      <button data-test-id="side-nav-sparkle-button" aria-expanded="false"></button>
    </side-nav-sparkle-button></chat-app-side-nav-menu-button></main>
    <side-navigation-content class="rail"><conversations-list></conversations-list></side-navigation-content>
    <script>
    const button=document.querySelector('side-nav-sparkle-button button');
    const list=document.querySelector('conversations-list');
    window.opens=0;
    button.onclick=()=>{
      if(button.ariaExpanded==='true')window.wrong=true;
      button.ariaExpanded='true';
      window.opens++;
      list.innerHTML='<a href="${older}">Older</a>';
      list.firstChild.onclick=e=>{
        e.preventDefault();
        history.pushState(null,'',e.currentTarget.href);
      };
    };
    </script>`;
  await chat.call('Page.navigate',{url:gemHome});
  await waitFor(chat,'window.opens===0');
  const rail=await reader.evaluate(`(async()=>{
    const {listChats}=await import("./capture.js");
    const [tab]=await chrome.tabs.query({url:"${gemHome}"});
    const count=async open=>(await chrome.scripting.executeScript({target:{tabId:tab.id},
      func:listChats,args:[null,null,open]}))[0].result.items.length;
    return [await count(false),await count(true),await count(true)];
  })()`);
  assert.deepEqual(rail,[0,1,1]);
  await chat.evaluate('list.replaceChildren();button.ariaExpanded="false"');
  assert.equal(await reader.evaluate(`(async()=>{
    const {visitGemini}=await import("./gemini.js");
    const [tab]=await chrome.tabs.query({url:"${gemHome}"});
    return visitGemini(tab.id,"${older}",followed=>followed,()=>true);
  })()`),true);
  assert.equal(await chat.evaluate('window.opens===2&&!window.wrong'),true);
  console.log('Gemini collapsed sidebar at startup and between chats passed');
  for(const mode of ['virtual','missing-tail','disjoint']){
    const gap=mode==='disjoint', missingTail=mode==='missing-tail';
    const url='https://chatgpt.com/c/'+mode;
    mock[url]=`<style>main{height:120px;overflow:auto}section{height:120px}</style>
      <main></main><script>
        const area=document.querySelector("main");
        function render(key,question,reply){
          return '<section data-turn-key="'+key+'">'+question.map(q=>'<div data-user-message-bubble>'+q+'</div>').join('')+
            '<div data-markdown-text-style="assistant-message">'+reply+'</div></section>';
        }
        area.innerHTML=render(2,['repeat'],'second')+render(3,[],'third')+render(4,['last'],'');
        area.scrollTop=area.scrollHeight;
        area.onscroll=()=>{
          if(area.scrollTop>130)return;
          area.onscroll=null;
          area.innerHTML=render(1,['repeat'],'first')+${gap?"render(0,['unrelated'],'new')":"render(2,['repeat'],'second')+render(3,['part one','part two'],'third')"};
          area.querySelector('[data-turn-key="2"] [data-user-message-bubble]')?.setAttribute("data-created-at","2025-12-30");
          area.scrollTop=0;
          if(!${gap})area.onscroll=()=>{
            if(area.scrollTop<170)return;
            area.onscroll=null;
            // During the return pass, a virtual list can mount spacers
            // while the existing bubbles are being replaced.
            area.innerHTML='<div style="height:480px"></div>';
            setTimeout(()=>{
              if(${missingTail}){
                area.innerHTML=render(8,['unrelated'],'new')+render(9,['other'],'wrong');
                return;
              }
              area.innerHTML=render(2,['repeat'],'second')+render(3,[],'third')+render(4,['last'],'fourth')+
                render(5,['tail'],'late reply');
            },460);
          };
        };
      </script>`;
    await chat.call('Page.navigate',{url});
    await waitFor(chat,'document.querySelector("main")?.scrollTop===240');
    const result=await reader.evaluate(`(async()=>{
      const {captureChat}=await import("./capture.js");
      const [tab]=await chrome.tabs.query({url:"${url}"});
      const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:captureChat,args:[tab.url,true]});
      return frame.result;
    })()`);
    assert.equal(result.coverage.reason,gap||missingTail?'gap':'settled');
    const tail=['repeat','second','third','last'];
    assert.deepEqual(result.messages.map(row=>row.text),gap?tail:
      ['repeat','first','repeat','second','part one','part two','third','last',...missingTail?[]:['fourth','tail','late reply']]);
    assert.ok(result.messages.every(row=>!('key' in row)));
    if(!gap)assert.equal(result.messages[2].postedOn,'2025-12-30');
  }
  await send('Target.closeTarget',{targetId:reader.targetId});
  console.log('ChatGPT virtual turns, late prompts, repeated text and gap detection passed');
  for(const client of ['chatgpt','gemini']){
    const base=client==='chatgpt'?'https://chatgpt.com/g/g-demo/c/':'https://gemini.google.com/u/2/app/';
    const body=client==='gemini'?
      '<user-query><div class="query-text"><span class="cdk-visually-hidden">You said 你好</span><span aria-hidden="true">你好</span></div></user-query>'+
      '<model-response><model-thoughts><div class="markdown">secret</div></model-thoughts>'+
      '<message-content><div class="markdown">response<button>copy</button><div hidden>other</div><span class="sr-only">label</span></div></message-content></model-response>'+
      '<user-query><div class="query-text"><span class="sr-only">You said 继</span>续</div></user-query>':
      '<main><div data-message-author-role="user"><div class="whitespace-pre-wrap">你好</div></div>'+
      '<div data-message-author-role="assistant"><p class="markdown">response<span aria-hidden="true">other</span><button>copy</button></p></div>'+
      '<div data-message-author-role="user"><div class="whitespace-pre-wrap">继续</div></div>'+
      '<div data-message-author-role="tool"><div class="markdown">hidden</div></div>'+
      '<div hidden data-message-author-role="user"><div class="whitespace-pre-wrap">hidden</div></div></main>';
    mock[base+'first']=body+'<a href="in-body">not a sidebar</a><nav>'+
      '<a href="first"><span class="conversation-title">First title</span><span>Other controls</span></a>'+
      '<a href="second?ignored">Second</a><a href="second">duplicate</a><a href="moved">Moved</a>'+
      '<a href="https://example.org/c/other">External</a><a href="/u/5/app/other">Other account</a></nav>';
    mock[base+'second']=body.replace('response<button>', 'second<button>').replace('response<span ', 'second<span ');
    mock[base+'moved']=body+'<script>history.replaceState(null,"","elsewhere")</script>';
    await chat.call('Page.navigate',{url:base+'first'});
    await waitFor(chat,'!!document.querySelector("nav")');
    const ext=await createPage('chrome-extension://'+id+'/popup.html');
    await pause(200);
    await send('Target.activateTarget',{targetId:chat.targetId});
    await ext.evaluate('import("./popup.js?client='+client+'").then(()=>true)');
    await ext.evaluate('document.getElementById("single").click()');
    await waitFor(ext,'!!document.getElementById("save").download');
    const single=await download(ext,client+'.capchat');
    assert.deepEqual(single.data.messages.map(m=>m.text),['你好','response','继续']);
    assert.equal(single.data.title,'First title');
    assert.equal(single.imported.imported,1);
    const source=await ext.evaluate('chrome.tabs.query({url:'+JSON.stringify(base+'first')+'}).then(([tab])=>tab.id)');
    const batch=await createPage('chrome-extension://'+id+'/batch.html#'+source);
    await waitFor(batch,'!!document.querySelector("#choices input")');
    assert.equal(await batch.evaluate('document.querySelectorAll("#choices input").length'),3);
    assert.equal(await batch.evaluate('document.querySelector("#read").disabled'),true);
    // Only the disposable copy has real grants. Verify the lifecycle with synthetic permission responses.
    await batch.evaluate(`
      window.events = [];
      window.preexisting = ${client==='gemini'};
      window.grant = false;
      for(const kind of ['contains','request','remove']) {
        chrome.permissions[kind] = async ({origins}) => {
          window.events.push([kind,...origins]);
          return kind==='contains' ? window.preexisting : window.grant;
        };
      }
      document.getElementById('all').click(); true`);
    const site=new URL(base).origin+'/*';
    if(client==='chatgpt'){
      await batch.evaluate('document.getElementById("read").click()');
      await waitFor(batch,'document.getElementById("status").textContent.includes("declined")');
      assert.equal(await batch.evaluate('document.getElementById("result").hidden'),true);
      assert.deepEqual(await batch.evaluate('window.events'),[['contains',site],['request',site]]);
      await batch.evaluate('window.grant=true;window.events=[];true');
    }
    await batch.evaluate('document.getElementById("read").click()');
    await waitFor(batch,'!document.getElementById("result").hidden');
    assert.equal(await batch.evaluate('document.querySelectorAll("details").length'),2);
    await waitFor(batch,'!document.getElementById("selection").disabled');
    assert.deepEqual(await batch.evaluate('window.events'),client==='gemini' ? [['contains',site]] : [['contains',site],['request',site],['remove',site]]);
    console.log(client, 'mock permissions passed');
    const result=await download(batch,'chats.capchat');
    assert.equal(result.data.chats.length,2);
    assert.deepEqual(result.data.chats.map(chat=>chat.title),['First title','Second']);
    assert.equal(result.data.chats[1].messages[1].text,'second');
    assert.equal(result.imported.imported,1);
    assert.equal(result.imported.duplicates,1);
    await direct(batch);
    assert.equal(run('history','--harness',client,'--role','assistant').items.length,2);
    if(client==='chatgpt'){
      limitedPages.add(base+'second');
      await batch.evaluate('document.getElementById("read").click()');
      await waitFor(batch,'document.getElementById("status").textContent.includes("Resuming")');
      await batch.evaluate('document.getElementById("stop").click()');
      await waitFor(batch,'!document.getElementById("selection").disabled',30);
      assert.equal(await batch.evaluate('document.querySelectorAll("details").length'),1);
      assert.match(await batch.evaluate('document.getElementById("status").textContent'),/1 ready .* 2 unread/);
      await batch.evaluate('localStorage.removeItem("capsule.retryAfter.chatgpt")');
      limitedPages.delete(base+'second');
    }
    console.log(client,'single, sidebar, redirect, batch, file and direct CLI passed');
  }
  for(const virtual of [false,true]){
    const url='https://gemini.google.com/app/'+(virtual?'window':'prepend');
    mock[url]=`<style>infinite-scroller{display:block;height:160px;overflow-y:auto}
      model-response,user-query{display:block;height:60px}</style>
      <infinite-scroller></infinite-scroller><script>
        const area=document.querySelector("infinite-scroller");
        let first=24, loading=false;
        function rows(start,n) {
          let s="";
          for(let i=start;i<start+n;i++) {
            s+=i%2?"<model-response><message-content>"+i+"</message-content></model-response>":
              '<user-query><div class="query-text"><span class="cdk-visually-hidden">You said</span>repeat</div></user-query>';
          }
          return s;
        }
        area.innerHTML=rows(first,20);
        area.scrollTop=area.scrollHeight;
        area.onscroll=()=>{
          if(loading||!first||area.scrollTop>1)return;
          loading=true;
          setTimeout(()=>{
            first-=12;
            if(${virtual})area.innerHTML=rows(first,20);
            else area.insertAdjacentHTML("afterbegin",rows(first,12));
            area.scrollTop=${virtual?0:700};
            loading=false;
          },200);
        };
      </script>`;
    await chat.call('Page.navigate',{url});
    await waitFor(chat,'document.querySelectorAll("user-query").length===10');
    const popup=await createPage('chrome-extension://'+id+'/popup.html');
    await pause(200);
    await send('Target.activateTarget',{targetId:chat.targetId});
    await popup.evaluate('import("./popup.js?lazy").then(()=>true)');
    await popup.evaluate('document.getElementById("single").click()');
    await waitFor(popup,'document.getElementById("earlier").disabled && document.getElementById("title").textContent.includes("20")');
    assert.equal(await popup.evaluate('document.getElementById("save").hidden'),true);
    await waitFor(popup,'!document.getElementById("save").hidden');
    assert.equal(await popup.evaluate('document.querySelectorAll("article").length'),44);
    const {data,imported}=await download(popup,'gemini.capchat');
    assert.deepEqual(data.coverage,{initial:20,reason:'settled'});
    assert.deepEqual(data.messages.map(m=>m.text),Array.from({length:44},(_,i)=>i%2?String(i):'repeat'));
    assert.equal(imported.messages,44);
    console.log('Gemini',virtual?'window replacement':'prepend','automatic 20 → 44 passed');
  }
  // Use a user-owned native host manifest in the disposable Chrome profile.
  // The real Chrome process starts the same import-only executable as a user.
  assert.equal(run('setup','--browser',id).connected,true);
  const host='com.agentcapsule.history.json';
  const nativeDir=join(root,'NativeMessagingHosts');
  mkdirSync(nativeDir,{recursive:true});
  cpSync(join(root,'.config','google-chrome','NativeMessagingHosts',host),join(nativeDir,host));
  const auto=await createPage('chrome-extension://'+id+'/auto.html');
  await waitFor(auto,'document.getElementById("sources")?.disabled===false');
  const selectedSites='Array.from(document.querySelectorAll(".sites input:checked"),e=>e.id)';
  assert.deepEqual(await auto.evaluate(selectedSites),['chatgpt','gemini','doubao-web']);
  await auto.evaluate('document.getElementById("doubao-web").click()');
  const ready=await auto.evaluate('chrome.runtime.sendNativeMessage("com.agentcapsule.history",{format:"capsule.browser.ping.v1"}).catch(e=>e.message)');
  assert.deepEqual(ready,{ready:true});
  const base='https://chatgpt.com/c/';
  const message=text=>'<main><div data-message-author-role="user"><div class="markdown">'+text+'</div></div></main>';
  mock['https://chatgpt.com/']=`<style>nav{height:80px;overflow:auto}nav a{height:52px;display:block}</style>
    <nav><a href="/c/first">First</a><a href="/c/second">Second</a><a href="/c/moved">Redirect</a></nav>
    <main><a href="/c/hidden">Private</a></main><script>
    const nav=document.querySelector("nav");
    nav.onscroll=()=>{if(nav.scrollTop+nav.clientHeight<nav.scrollHeight-1)return;
      nav.onscroll=null;
      setTimeout(()=>{nav.innerHTML='<a href="/c/second">Again</a><a href="/c/third">Third</a>';},200)};
    </script>`;
  mock[base+'first']=message('automatic first').replace('<div class="markdown">','<time datetime="2025-01-01T00:00:00Z">Jan 1</time><div class="markdown">');
  // ChatGPT can canonicalize a regular link into a project URL after
  // navigation. Keep the exact chat ID, never accept another conversation.
  mock[base+'first']+='<script>history.replaceState(null,"","/g/g-demo/c/first")</script>';
  mock[base+'third']='<div role="main"><article data-turn="user"><div class="user-message-bubble-color">automatic third</div></article></div><img src="/slow-image">';
  // Current transcript markers can render without a main element, role
  // attributes or markdown classes. Ignore cached threads and disclosures.
  mock[base+'second']=`<div data-chatgpt-conversation-selection-target>
    <div data-turn-key="k"><div data-user-message-bubble>automatic second <time datetime="2025-01-01T00:00:00Z">quoted date</time></div>
    <div data-turn-section="disclosure"><p data-markdown-text-style="assistant-message">hidden</p></div>
    <div data-turn-response="answer"><div data-markdown-text-style="assistant-message">Visible answer</div></div></div>
    <div data-turn-key="h" hidden><div data-user-message-bubble>hidden</div></div></div>`;
  mock[base+'moved']=message('hidden')+'<script>history.replaceState(null,"","elsewhere")</script>';
  mock['https://gemini.google.com/app']='<nav><a href="/app/prepend">Earlier messages</a><a href="/u/5/app/other">Other account</a></nav>';
  await auto.evaluate('window.grant=chrome.permissions.request;chrome.permissions.request=async()=>false;document.getElementById("confirm").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("declined")');
  assert.equal(await auto.evaluate('document.getElementById("found").textContent'),'0');
  await auto.evaluate('chrome.permissions.request=window.grant;document.getElementById("confirm").click()');
  await waitFor(auto,'!document.getElementById("sources").disabled',700);
  const summary=await auto.evaluate('Object.fromEntries(["found","read","messages","missed","state","receipt"].map(id=>[id,document.getElementById(id).textContent]))');
  console.log('Automatic sidebar and native receipt',summary);
  console.log(await auto.evaluate('document.getElementById("warnings").textContent'));
  assert.equal(summary.found,'5');
  assert.equal(summary.read,'4');
  assert.equal(summary.missed,'1');
  assert.equal(summary.messages,'48');
  assert.equal(run('history','Visible answer','--harness','chatgpt').items.length,1);
  assert.match(await auto.evaluate('document.getElementById("failures").textContent'),/different chat/i);
  assert.equal(run('history','automatic','--harness','chatgpt').items.length,3);
  assert.equal(run('history','automatic','--harness','chatgpt','--since','2025-01-01','--until','2026-01-01').items.length,1);
  assert.equal(run('history','hidden','--harness','chatgpt').items.length,0);
  console.log('Automatic discovery, lazy sidebar, redirect rejection, earlier turns and native import passed');
  await auto.evaluate('document.getElementById("gemini").click();document.getElementById("remember").click();document.getElementById("destination").value="download";document.getElementById("destination").dispatchEvent(new Event("change",{bubbles:true}));document.getElementById("confirm").click()');
  await waitFor(auto,'!document.getElementById("sources").disabled',450);
  const path=join(root,'capsule-chats-1.capchat');
  for(let n=0;n<40&&!existsSync(path);n++)await pause(100);
  const packets=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(packets.chats.length,3);
  assert.equal(run('recall','import',path).duplicates,3);
  assert.equal(await auto.evaluate('document.getElementById("saved").hidden'),true);
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")'),null);
  assert.ok(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.gemini.import")'));
  console.log('One-click file mode passed');
  // Narrow the default selection to the site with a remembered destination. A reload of
  // the progress tab cannot repeat a collection or a download.
  await chat.call('Page.navigate',{url:base+'first'});
  await waitFor(chat,'document.body?.innerText.includes("automatic first")');
  const shortcut=await createPage('chrome-extension://'+id+'/popup.html');
  await pause(200);
  await send('Target.activateTarget',{targetId:chat.targetId});
  await shortcut.evaluate('import("./popup.js?quick").then(()=>true)');
  assert.deepEqual(await shortcut.evaluate(selectedSites),['chatgpt','gemini','doubao-web']);
  await shortcut.evaluate('document.getElementById("gemini").click(); document.getElementById("doubao-web").click()');
  assert.deepEqual(await shortcut.evaluate(selectedSites),['chatgpt']);
  assert.equal(await shortcut.evaluate('document.getElementById("destination").value'),'download');
  assert.equal(await shortcut.evaluate('document.getElementById("range").value'),'all');
  assert.equal(await shortcut.evaluate('document.getElementById("manual").hidden'),true);
  const checkpointBefore=await auto.evaluate('JSON.stringify(localStorage)');
  mock['https://chatgpt.com/g/g-demo/c/first']=mock[base+'first'];
  await shortcut.evaluate('document.getElementById("check").click()');
  let checkTarget;
  for(let n=0;n<60&&!checkTarget;n++){
    await pause(100);
    checkTarget=(await send('Target.getTargets')).targetInfos.find(t=>t.url.includes('/auto.html')&&t.targetId!==auto.targetId);
  }
  assert.ok(checkTarget);
  const check=await attachPage(checkTarget.targetId);
  await waitFor(check,'document.getElementById("copy")?.hidden===false',400);
  const report=await check.evaluate('document.getElementById("report").textContent');
  assert.match(report,/Tab · classic=1/);
  assert.match(report,/Window · classic=1/);
  assert.equal(report.split('user=1 · assistant=0').length,3);
  assert.doesNotMatch(report,/automatic first|g-demo|https:|chatgpt.com/);
  assert.equal(await check.evaluate('document.getElementById("files").children.length'),0);
  assert.equal(await check.evaluate('JSON.stringify(localStorage)'),checkpointBefore);
  await send('Target.closeTarget',{targetId:check.targetId});
  console.log('Single-page diagnostic compares the original tab and worker without storing text');
  await shortcut.evaluate('document.getElementById("confirm").click()');
  let target;
  for(let n=0;n<60&&!target;n++){
    await pause(100);
    target=(await send('Target.getTargets')).targetInfos.find(t=>t.url.includes('/auto.html') && t.targetId!==auto.targetId && t.targetId!==check.targetId);
  }
  assert.ok(target);
  const again=await attachPage(target.targetId);
  await waitFor(again,'document.getElementById("state")?.textContent.includes("Scanning sidebar")');
  assert.equal(await again.evaluate('document.getElementById("gemini").checked'),false);
  await again.evaluate('document.getElementById("stop").click()');
  await waitFor(again,'document.getElementById("state").textContent.includes("Stopped")');
  await again.call('Page.reload');
  await pause(500);
  await waitFor(again,'document.getElementById("sources")?.disabled===false');
  assert.equal(await again.evaluate('document.getElementById("run").hidden'),true);
  console.log('Remembered shortcut, stop and reload protection passed');

  const mode = to => auto.evaluate('document.getElementById("destination").value="'+to+'";document.getElementById("destination").dispatchEvent(new Event("change",{bubbles:true}))');
  await mode("import");
  // Shorten only the extension's page idle timer. Both user prompts below
  // outlast it, while the independent deadline for each prompt stays intact.
  const idleLimit = (original,shorter) => auto.evaluate(`
    window.realTimeout ??= window.setTimeout;
    window.setTimeout = (fn,ms,...args) => window.realTimeout(fn,ms===${original}?${shorter}:ms,...args);`);
  await idleLimit(35000,11000);
  mock['https://chatgpt.com/']='<p>Sign in</p><script>setTimeout(()=>{document.body.innerHTML=\'<nav><a href="/c/third">Ready</a></nav>\'},13000)</script>';
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("Waiting for the sidebar")',160);
  await waitFor(auto,'!document.getElementById("sources").disabled',350);
  await auto.evaluate('window.setTimeout=window.realTimeout');
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'1');
  assert.match(await auto.evaluate('document.getElementById("receipt").textContent'),/1 duplicates/);
  console.log('Plain text sign-in mention stays on the slow sidebar path');
  const confirm = async () => {
    await auto.evaluate('document.getElementById("confirm").click()');
    await waitFor(auto,'!document.getElementById("sources").disabled',350);
  };
  const range = () => auto.evaluate('document.getElementById("range").value');
  assert.equal(await range(),'since');
  // A changed sidebar title must reach History exactly once even when
  // the conversation body and site revision stay unchanged.
  assert.equal(run('history','automatic third').items[0].title,'Ready');
  mock['https://chatgpt.com/']='<nav><a href="/c/third">Same chat</a></nav>';
  await confirm();
  assert.equal(await auto.evaluate('document.getElementById("messages").textContent'),'1');
  assert.match(await auto.evaluate('document.getElementById("receipt").textContent'),/1 duplicates/);
  assert.deepEqual(run('history','automatic third').items.map(item=>item.title),['Same chat']);
  await confirm();
  assert.equal(await auto.evaluate('document.getElementById("messages").textContent'),'0');
  assert.match(await auto.evaluate('document.getElementById("filtered").textContent'),/Unchanged chats 1/);
  mock[base+'third']=message('edited older chat');
  await confirm();
  assert.equal(run('history','edited older chat','--harness','chatgpt').items.length,1);
  assert.equal(await auto.evaluate('document.getElementById("messages").textContent'),'1');
  const last=await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")');
  assert.ok(last && !last.includes('edited'));
  await mode("download");
  assert.equal(await range(),'all');
  const now=new Date(Date.now()-86400000).toISOString();
  mock[base+'third']=message('recent').replace('<div class="markdown">','<time datetime="'+now+'">Recent</time><div class="markdown">')+
    message('past').replace('<div class="markdown">','<time datetime="2010-01-01T00:00:00Z">Past</time><div class="markdown">')+message('undated');
  await auto.evaluate('document.getElementById("range").value="year"');
  await confirm();
  assert.match(await auto.evaluate('document.getElementById("filtered").textContent'),/Outside range 1 .* No date 1/);
  const clipped=await auto.evaluate(`fetch(document.querySelector('#files a[download$=".capchat"]').href).then(r=>r.json())`);
  assert.deepEqual(clipped.chats[0].messages.map(m=>m.text),['recent']);
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.download.year")'),null);
  await auto.evaluate('document.getElementById("saved").click()');
  assert.equal(await range(),'year');
  assert.ok(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.download.year")'));
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.download")'),null);
  await confirm();
  assert.match(await auto.evaluate('document.getElementById("filtered").textContent'),/Unchanged chats 1/);
  assert.equal(await auto.evaluate(`document.querySelectorAll('#files a[download$=".capchat"]').length`),0);
  await mode("import");
  assert.equal(await range(),'since');
  console.log('Incremental import, changed chat, strict past-year range and file acknowledgement passed');
  // A broken receipt must leave the unconfirmed batch downloadable but
  // ineligible for resuming, even when its update stamp is available.
  mock['https://chatgpt.com/']='<nav><a href="/c/unconfirmed">Example</a><a href="/c/unavailable">Next</a></nav>'+
    '<script>setTimeout(()=>fetch("/backend-api/conversations"),1200)</script>';
  mock[version]=JSON.stringify({items:[{id:'unconfirmed',update_time:stamp}]});
  mock[base+'unconfirmed']=dated('receipt-not-confirmed');
  mock[base+'unavailable']='<main role="alert">Too many requests. Try again later.</main>';
  await auto.evaluate('window.originalNative=chrome.runtime.sendNativeMessage;chrome.runtime.sendNativeMessage=async()=>({ready:true})');
  await confirm();
  await auto.evaluate('chrome.runtime.sendNativeMessage=window.originalNative');
  assert.match(await auto.evaluate('document.getElementById("warnings").textContent'),/not be confirmed/);
  assert.match(await auto.evaluate('document.getElementById("state").textContent'),/Check unsaved chats/);
  assert.ok(await auto.evaluate('Number(localStorage.getItem("capsule.retryAfter.chatgpt"))>Date.now()'));
  await auto.evaluate('localStorage.removeItem("capsule.retryAfter.chatgpt")');
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")'),last);
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import.partial")'),null);
  assert.equal(await auto.evaluate(`document.querySelectorAll('#files a[download$=".capchat"]').length`),1);
  console.log('Batch without an import receipt remains downloadable and eligible for retry');
  // A run of mismatches stops the affected site before walking the entire list.
  mock['https://chatgpt.com/']='<nav>'+[1,2,3,4,5].map(i=>'<a href="/c/wrong'+i+'">Test</a>').join('')+'</nav>';
  for(let i=1;i<=5;i++)mock[base+'wrong'+i]=mock[base+'moved'];
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'!document.getElementById("sources").disabled',400);
  assert.equal(await auto.evaluate('document.getElementById("missed").textContent'),'3');
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'0');
  assert.match(await auto.evaluate('document.getElementById("warnings").textContent'),/consecutive/);
  assert.match(await auto.evaluate('document.getElementById("warnings").textContent'),/2 chats not attempted/);
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")'),last);
  console.log('Repeated skips stop and explain the issue without importing redirects');
  // An app can change the route before replacing the previous transcript.
  // Full page loads of these two URLs would not return the selected chats.
  const home='https://chatgpt.com/';
  verificationPages.add(home);
  mock[home]=`<div id="challenge-stage">Wait</div>
    <nav hidden><a href="/c/alpha">A</a><a href="/c/beta">B</a></nav>
    <main><a href="/c/alpha" onclick="throw Error()">Not navigation</a></main>
    <div id="cached" hidden>${message("side-alpha")}</div>
    <script>
    const nav=document.querySelector('nav'), pending=document.getElementById('challenge-stage');
    pending.onclick=()=>pending.dataset.clicked='true';
    setTimeout(()=>{if(!pending.dataset.clicked){pending.remove();nav.hidden=false}},2500);
    nav.onclick=event=>{
      event.preventDefault();
      const next=event.target.pathname;
      history.pushState(null,'',next);
      setTimeout(()=>{
        const main=document.querySelector('main');
        if(next.endsWith('alpha'))main.replaceWith(document.querySelector('#cached main'));
        else main.outerHTML='${message("side-beta")}';
      },next.endsWith('alpha')?100:2200);
    };
    </script>`;
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("verification")',100);
  await waitFor(auto,'!document.getElementById("sources").disabled',300);
  verificationPages.delete(home);
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'2');
  assert.equal(await auto.evaluate('document.getElementById("missed").textContent'),'0');
  for(const keyword of ['side-alpha','side-beta'])assert.equal(run('history',keyword,'--harness','chatgpt').items.length,1);
  // A verification page can also replace a conversation after discovery.
  mock[home]='<nav><a href="/c/verify" target="_blank">Verify</a></nav>';
  verificationPages.add(base+'verify');
  await idleLimit(20000,4000);
  mock[base+'verify']=`<div id="challenge-form">Please wait</div><script>
    setTimeout(()=>{document.body.innerHTML='${message("verification-finished")}'},5600)</script>`;
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("verification")',120);
  await waitFor(auto,'!document.getElementById("sources").disabled',200);
  await auto.evaluate('window.setTimeout=window.realTimeout');
  verificationPages.delete(base+'verify');
  assert.equal(run('history','verification-finished','--harness','chatgpt').items.length,1);
  console.log('Sidebar routing, delayed transcript replacement and verification resume passed');
  // Delayed navigation can leave a loaded shell at the previous address
  // before it commits the new route. A hidden spinner is not pending work.
  mock[home]=`<nav><a href="/c/delayed">Delayed</a><span role="progressbar" hidden></span></nav>
    <script>document.querySelector('a').onclick=event=>{
      event.preventDefault();
      setTimeout(()=>{
        history.pushState(null,'','/c/delayed');
        document.body.innerHTML='${message("delayed-verified")}';
      },3800);
    }</script>`;
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("Opening chat")',100);
  await waitFor(auto,'!document.getElementById("sources").disabled',420);
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'1');
  assert.equal(await auto.evaluate('document.getElementById("warnings").textContent'),'');
  assert.equal(run('history','delayed-verified','--harness','chatgpt').items.length,1);
  console.log('Hidden sidebar spinner and delayed navigation to a verified chat passed');
  // A disjoint snapshot is available in manual preview above. It must
  // never create a second version or advance the automatic checkpoint.
  const point=await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")');
  mock[home]='<nav><a href="/c/disjoint">Gap</a></nav>';
  await confirm();
  assert.equal(await auto.evaluate('document.getElementById("missed").textContent'),'1');
  assert.equal(await auto.evaluate('document.getElementById("messages").textContent'),'0');
  assert.match(await auto.evaluate('document.getElementById("failures").textContent'),/Incomplete chat.*adjacent message groups/);
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")'),point);
  console.log('Incomplete snapshots excluded from automatic History and checkpoints');
  // A separate work window might require verification even while a tab
  // already shows a signed-in sidebar. Only use it on an explicit click.
  const ownURL=base+'owned';
  mock[ownURL]='<nav><a href="/c/next">Next</a></nav>'+message("explicitly-selected")+
    `<script>document.querySelector('a').onclick=e=>{
      e.preventDefault();history.pushState(null,"",e.currentTarget.href);
      document.querySelector('main').outerHTML='${message("borrowed-next")}';
    }</script>`;
  await chat.call('Page.navigate',{url:ownURL});
  await waitFor(chat,'location.pathname==="/c/owned" && !!document.querySelector("nav")');
  await auto.evaluate(`(async()=>{
    const tabs=await chrome.tabs.query({url:'https://chatgpt.com/*'});
    for(const tab of tabs)if(tab.url!==${JSON.stringify(ownURL)})await chrome.tabs.remove(tab.id);
  })()`);
  verificationPages.add(home);
  mock[home]='<div id="challenge-stage">Wait</div>';
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'!document.getElementById("existingTab").hidden',100);
  assert.equal(await chat.evaluate('location.href'),ownURL);
  await chat.evaluate('document.querySelector("nav").hidden=true');
  await auto.evaluate('document.getElementById("useTab").click()');
  await waitFor(auto,'document.getElementById("state").textContent.includes("sidebar open")');
  assert.equal(await chat.evaluate('location.href'),ownURL);
  await chat.evaluate('document.querySelector("nav").hidden=false');
  await auto.evaluate('document.getElementById("useTab").click()');
  await waitFor(auto,'!document.getElementById("sources").disabled',300);
  assert.equal(await chat.evaluate('location.pathname'),'/c/next');
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'2');
  assert.equal(run('history','borrowed-next','--harness','chatgpt').items.length,1);
  // A one-chat account has only a link to the current conversation.
  await auto.evaluate('document.getElementById("confirm").click()');
  await waitFor(auto,'!document.getElementById("existingTab").hidden',100);
  await auto.evaluate('document.getElementById("useTab").click()');
  await waitFor(auto,'!document.getElementById("sources").disabled',200);
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'1');
  assert.equal(await chat.evaluate('location.pathname'),'/c/next');
  verificationPages.delete(home);
  console.log('Explicit use of a signed-in sidebar preserves the original tab');
  // A broken first site must neither block the second nor give it the
  // first site's progress. A stale reply must not affect the next run.
  const beforeRecovery=await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")');
  mock[home]='<nav><a href="/c/recover">First</a></nav>';
  mock[base+'recover']=message('unsent-synthetic');
  mock['https://gemini.google.com/app']='<nav><a href="/app/abc123">Second</a></nav>';
  mock['https://gemini.google.com/app/abc123']='<model-response><message-content>healthy-synthetic</message-content></model-response>';
  await auto.evaluate(`document.getElementById("gemini").click();
    chrome.runtime.sendNativeMessage=(host,data)=>data.chats?.[0]?.client==='chatgpt' ?
      new Promise(()=>{}) : window.originalNative(host,data)`);
  await confirm();
  await auto.evaluate('chrome.runtime.sendNativeMessage=window.originalNative');
  assert.equal(await auto.evaluate('document.getElementById("read").textContent'),'2');
  assert.equal(await auto.evaluate('localStorage.getItem("capsule.checkpoint.v2.chatgpt.import")'),beforeRecovery);
  assert.equal(run('history','healthy-synthetic','--harness','gemini').items.length,1);
  const pending=await auto.evaluate(`fetch(document.querySelector('#files a[download$=".capchat"]').href).then(r=>r.json())`);
  assert.deepEqual(pending.chats.map(c=>c.client),['chatgpt']);
  const reportData=await auto.evaluate('fetch(document.getElementById("sidebarLog").href).then(r=>r.json())');
  assert.equal(reportData.sites[0].imports.unconfirmed,1);
  assert.equal(reportData.sites[1].imports.ok,1);
  assert.doesNotMatch(JSON.stringify(reportData),/synthetic|abc123|https?:|[a-f0-9]{32}/);
  console.log('A stalled import preserved recoverable data and the next site reached History');
  // Closing the popup should stop the automatic read and restore the
  // original position, even if the site is still waiting on a response.
  const abortURL='https://chatgpt.com/c/interrupt';
  mock[abortURL]=`<main style="height:120px;overflow:auto" aria-busy="true">
    <div data-message-author-role="user"><div class="markdown" style="height:800px">Sample</div></div>
    </main><script>document.querySelector('main').scrollTop=500</script>`;
  await chat.call('Page.navigate',{url:abortURL});
  await waitFor(chat,'document.querySelector("main")?.scrollTop===500');
  const closing=await createPage('chrome-extension://'+id+'/popup.html');
  await pause(200);
  await send('Target.activateTarget',{targetId:chat.targetId});
  await closing.evaluate('import("./popup.js?close").then(()=>true)');
  await closing.evaluate('document.getElementById("single").click()');
  await waitFor(chat,'document.querySelector("main").scrollTop===0');
  await send('Target.closeTarget',{targetId:closing.targetId});
  await waitFor(chat,'document.querySelector("main").scrollTop===500');
  console.log('Closing popup stopped the read and restored scroll position');
}finally{
  chrome.kill();
  await finish;
}
