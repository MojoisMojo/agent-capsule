import {test,expect} from 'bun:test';
import {runInNewContext} from 'node:vm';
import {win32} from 'node:path';
import {openCollection} from '../src/history/browser-opener.ts';
import {installationGuide} from '../src/history/browser-guide.ts';

const link='http://127.0.0.1:12345/example';
async function open(platform:NodeJS.Platform,handler:string,match:RegExp,ok=true){
  const attempts:string[][]=[];
  const env={ProgramFiles:win32.resolve('C:','\\','Programs')};
  const launched=await openCollection(link,{platform,env,home:'user',
    query:async()=>platform==='win32'?'   ProgId    REG_SZ    '+handler:handler,
    exists:path=>match.test(path),
    launch:async args=>{
      attempts.push(args);
      expect(args.at(-1)).toBe(link);
      return ok && (match.test(args[0]) || ['open','xdg-open','explorer.exe'].includes(args[0]));
    },
  });
  return {attempts,launched};
}

test('supported system associations keep the default profile on each OS',async()=>{
  for(const [platform,handler,exe] of [
    ['win32','MSEdgeHTM','explorer.exe'],['win32','BraveHTML','explorer.exe'],
    ['darwin','com.brave.Browser','open'],['darwin','com.google.Chrome','open'],
    ['linux','microsoft-edge.desktop','xdg-open'],['linux','chromium_chromium.desktop','xdg-open'],
    ['linux','brave-browser.desktop','xdg-open'],['linux','google-chrome.desktop','xdg-open'],
    ['linux','','xdg-open'],
  ] as const)expect((await open(platform,handler,/./)).attempts).toEqual([[exe,link]]);
});

test('unsupported handlers select installed browsers, then keep the guide available if none is found',async()=>{
  for(const name of ['chrome','brave','msedge']){
    const {attempts}=await open('win32','FirefoxURL',new RegExp(name+'[.]exe$'));
    expect(attempts).toHaveLength(1);
    expect(attempts[0][0].endsWith(name+'.exe')).toBe(true);
  }
  for(const app of ['Google Chrome','Microsoft Edge','Brave Browser','Chromium']){
    const {attempts}=await open('darwin','com.apple.Safari',new RegExp('^user/Applications/'+app+'[.]app$'));
    expect(attempts).toEqual([['open','-a','user/Applications/'+app+'.app',link]]);
  }
  for(const cmd of ['google-chrome','chromium','chromium-browser','microsoft-edge','brave-browser']){
    const {attempts}=await open('linux','firefox.desktop',new RegExp('^'+cmd+'$'));
    expect(attempts.at(-1)).toEqual([cmd,link]);
    expect(attempts.some(([exe])=>exe==='xdg-open')).toBe(false);
  }
  expect((await open('darwin','com.apple.Safari',/^$/)).attempts).toEqual([['open',link]]);
  expect((await open('linux','firefox.desktop',/^$/)).attempts.at(-1)).toEqual(['xdg-open',link]);
  expect((await open('win32','FirefoxURL',/^$/,false)).launched).toBe(false);
});

test('a failed default dispatch tries another installed browser without modifying the association',async()=>{
  for(const platform of ['darwin','linux','win32'] as const){
    const attempts:string[][]=[];
    const result=await openCollection(link,{platform,home:'user',env:{ProgramFiles:win32.resolve('C:','\\','Apps')},
      query:async()=>({darwin:'com.microsoft.edgemac',linux:'google-chrome.desktop',win32:'ProgId REG_SZ ChromeHTML'})[platform],
      exists:()=>true,launch:async args=>{attempts.push(args);return attempts.length===2;}});
    expect(result).toBe(true);
    expect(attempts[0]).toEqual([{darwin:'open',linux:'xdg-open',win32:'explorer.exe'}[platform],link]);
    expect(attempts[1]).not.toEqual(attempts[0]);
  }
});

async function render(ua:string,platform:NodeJS.Platform='linux',brave=false,expired=false){
  const html=installationGuide('folder<&>','chrome-extension://example','example',['gemini'],expired?0:Date.now()+10000,platform,{range:'year'});
  const elements=new Map<string,{hidden:boolean;textContent:string;focus:()=>void;onclick?:()=>Promise<void>}>();
  let focused='';
  for(const tag of html.matchAll(/<[^>]* id="(\w+)"[^>]*>/g))
    elements.set(tag[1],{hidden:tag[0].includes(' hidden'),textContent:'',focus:()=>{focused=tag[1];}});
  const get=(name:string)=>elements.get(name)!;
  const document={getElementById:get,documentElement:{lang:html.match(/<html lang="(\w+)"/)![1]},title:''};
  let copied='',probes=0;
  let restoreCopyLabel=()=>{};
  await runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)![1],{
    navigator:{userAgent:ua,brave,clipboard:{writeText:(s:string)=>{copied=s;}}},
    document,location:new URL(link),AbortSignal,clearTimeout:()=>{},
    setTimeout:(fn:()=>void,delay:number)=>{if(delay===3000)restoreCopyLabel=fn;},
    fetch:async()=>{probes++;return {ok:false};},
  });
  if(!get('handoff').hidden)await get('copyLink').onclick!();
  return {get,html,document,restoreCopyLabel,get copied(){return copied;},get focused(){return focused;},get probes(){return probes;}};
}

test('switching languages preserves the current guide status, clipboard feedback and probe count',async()=>{
  for(const [ua,expired,en,zh] of [
    ['Chrome/130 Edg/130',false,'Set up the Capsule extension','首次使用'],
    ['Version/18 Safari/605',false,'This browser','此浏览器'],
    ['Chrome/130',true,'This link expired','连接已过期'],
  ] as const){
    const view=await render(ua,'darwin',false,expired);
    const {get,document,probes}=view;
    for(let i=0;i<2;i++){
      const toChinese=document.documentElement.lang==='en';
      await get('language').onclick!();
      expect(document.documentElement.lang).toBe(toChinese?'zh':'en');
      expect(document.title).toBe('Capsule · '+(toChinese?'收集网页聊天':'Collect web chats'));
      expect(get('languageName').textContent).toBe(toChinese?'English':'中文');
      expect(get('state').textContent).toStartWith(toChinese?zh:en);
      expect(view.probes).toBe(probes);
      if(ua.includes('Edg'))expect(get('load').textContent).toContain(toChinese?'加载解压缩的扩展':'Load unpacked');
      if(!get('handoff').hidden){
        expect(get('copyLink').textContent).toBe(toChinese?'已复制':'Copied');
        view.restoreCopyLabel();
        expect(get('copyLink').textContent).toBe(toChinese?'复制本页链接':'Copy this link');
        await get('copyLink').onclick!();
      }
    }
  }
});
test('Chrome, Edge, Chromium and Brave see their manager, developer mode and folder button',async()=>{
  for(const [ua,scheme,brave] of [['Chrome/133','chrome',false],['Chromium/130','chrome',false],
    ['Chrome/130 Edg/130','edge',false],['Chrome/135','brave',true]] as const){
    const {get,probes,html}=await render(ua,'linux',brave);
    expect(get('address').textContent).toBe(scheme+'://extensions/');
    expect(get('developer').textContent).toMatch(/Developer mode|开发/);
    expect(get('install').hidden).toBe(false);
    expect(get('handoff').hidden).toBe(true);
    for(const id of ['drag','show','manual','load','path','copy'])expect(get(id).hidden).toBeFalse();
    expect(html).not.toContain('<details');
    expect(html).toMatch(/Drag the entire <strong>extension|整个文件夹拖到扩展管理页/);
    expect(get('load').textContent).toMatch(scheme==='edge'?/Copy folder path.*Load unpacked|复制文件夹路径.*加载解压缩的扩展/:
      /Copy folder path.*Load unpacked|复制文件夹路径.*加载未打包的扩展程序/);
    expect(probes).toBe(1);
  }
});
test('a failed folder reveal directs users to copy the folder path, separate from the manager address',async()=>{
  const view=await render('Chrome/130 Edg/130','win32');
  const {get,html}=view;
  expect(html).toMatch(/picker’s address bar.*Select Folder|文件夹选择框的地址栏.*选择文件夹/);
  await get('manage').onclick!();
  expect(view.copied).toBe('edge://extensions/');
  await get('show').onclick!();
  expect(get('fallback').textContent).toMatch(/Copy folder path|复制文件夹路径/);
  expect(view.focused).toBe('copy');
  get('path').textContent='folder<&>';
  await get('copy').onclick!();
  expect(view.copied).toBe('folder<&>');
});
test('Firefox and Safari offer the local URL and ZIP instead of probing an extension',async()=>{
  for(const ua of ['Firefox/110','Version/17.5 Safari/605.1.15','Mobile Chrome/131']){
    const {get,copied,probes,html}=await render(ua,'darwin');
    expect(get('install').hidden).toBe(true);
    expect(get('address').textContent).toBe('');
    expect(get('handoff').hidden).toBe(false);
    expect(copied).toBe(link);
    expect(probes).toBe(0);
    expect(html).toContain('id="exports"');
    expect(html).not.toContain('cap recall import');
    expect(html).toContain('cap recall --safari --harness gemini --web-range year');
    expect(html).toContain('Cmd + Shift + G');
    expect(html).toContain('folder&lt;&amp;&gt;');
  }
  expect((await render('Firefox/110')).html).toContain('Ctrl + L');
  expect((await render('Firefox/110','win32')).html).toMatch(/picker’s address bar|文件夹选择框的地址栏/);
});

test('Mac browsers can reveal the extension in Finder and expired links send users back to chat',async()=>{
  const chrome='Chrome/130 Safari/537.36',safari='Version/18 Safari/605';
  for(const [ua,brave] of [[chrome,false],[chrome+' Edg/130',false],[chrome,true],['Chromium/130',false]] as const){
    const {get,probes,html}=await render('Mozilla/5.0 (Macintosh) '+ua,'darwin',brave);
    expect(probes).toBe(1);
    expect(get('install').hidden).toBeFalse();
    expect(get('show').hidden).toBeFalse();
    expect(html).toContain('Finder');
  }
  for(const ua of [chrome,safari]){
    const {get,probes}=await render(ua,'darwin',false,true);
    expect(probes).toBe(0);
    expect(get('handoff').hidden).toBeTrue();
    expect(get('install').hidden).toBeTrue();
    expect(get('state').textContent).toMatch(/Return to your chat|回到刚才的聊天/);
    expect(get('state').textContent).not.toContain('cap recall');
  }
});

test('the guide explains first and later collections only for the default range',()=>{
  const guide=installationGuide.bind(null,'extension','chrome-extension://example','example',['gemini'],Date.now()+10000,'linux');
  for(const standby of [true,false]){
    const page=guide({standby});
    expect(page).toContain('首次收集全部可见会话，之后只收集新增或有变化的会话。');
    expect(page).toContain('all visible chats the first time, then only new or updated chats');
  }
  for(const range of ['year','all'] as const)
    expect(guide({range})).not.toMatch(/首次收集|the first time/);
});

test('optional Mac links keep the Safari fallback in chat and diagnostics only offer a supported browser',()=>{
  const guide=installationGuide.bind(null,'extension','chrome-extension://example','example',['gemini'],Date.now()+10000,'darwin');
  const optional=guide({standby:true,range:'year'});
  expect(optional).toMatch(/Past year|近一年/);
  expect(optional).toContain('id="start"');
  expect(optional).not.toContain('value="doubao-web"');
  expect(optional).toMatch(/agent.*Safari|Agent.*Safari/);
  expect(optional).toContain('ZIP');
  expect(optional).not.toContain('cap recall');
  expect(guide({diagnose:true})).not.toMatch(/--safari|ZIP/);
});

test('Windows, macOS and Linux send official ZIPs back to the agent without a platform launcher',()=>{
  const panels=new Set<string>();
  for(const platform of ['win32','darwin','linux'] as const){
    const html=installationGuide('extension','chrome-extension://example','example',['chatgpt','gemini','doubao-web'],
      Date.now()+10000,platform,{standby:true,range:'year'});
    const panel=html.match(/<aside id="exports"[^>]*>([\s\S]*?)<\/aside>/)?.[1]??'';
    panels.add(panel);
    expect(panel.match(/<a href=/g)).toHaveLength(3);
    for(const url of ['https://chat.deepseek.com/','https://chatgpt.com/#settings/DataControls','https://takeout.google.com/'])
      expect(panel).toContain('href="'+url+'" target="_blank" rel="noopener noreferrer"');
    expect(panel).toMatch(/Data Management|数据管理/);
    expect(panel).toMatch(/Data Controls|数据控制/);
    expect(panel).toContain('Google Takeout');
    expect(panel).toMatch(/give the ZIP to your agent|把 ZIP 交给 Agent/i);
    expect(panel).toMatch(/local ZIP path|本机路径/);
    expect(panel).toMatch(/attach the original ZIP|附上原始 ZIP/i);
    expect(panel).toMatch(/without unzipping|无需解压/);
    expect(html).not.toMatch(/[.]cmd|cap recall import|value="deepseek"/i);
    expect(panel).not.toMatch(/<input|<button|<script|<form/);
  }
  expect(panels.size).toBe(1);
});
