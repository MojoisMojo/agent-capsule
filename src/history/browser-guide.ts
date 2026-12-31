import {launch} from './browser-opener.ts';
import {dirname} from 'node:path';
import {chineseUI,deepseekExportSteps,webName,webSource,webZipSources} from './web-coverage.ts';
import {defaultWebClients,isSafariClient,type WebClient} from './clients.ts';

// Reveal only the prepared folder. The browser never supplies a command or path.
export function revealExtension(directory:string){
  const [exe,...args]=process.platform==='win32'?['explorer.exe','/select,',directory]:
    process.platform==='darwin'?['open','-R',directory]:['xdg-open',dirname(directory)];
  return launch([exe,...args]);
}

// Keep one set of controls and links. Only their labels change language.
function t(en:string,zh:string){
  return en===zh?en:`<span lang="en">${en}</span><span lang="zh">${zh}</span>`;
}

function zipGuide(){
  const steps={
    deepseek:t(deepseekExportSteps(false),deepseekExportSteps(true)),
    chatgpt:t('Open Settings → Data Controls → Export Data. Confirm, then use the download link in your email.',
      '进入「设置」→「数据控制」→「导出数据」。确认后，从邮件里的链接下载 ZIP。'),
    gemini:t('In Google Takeout, click Deselect all, check My Activity and click All activity data included. In the dialog, click Deselect all again, select only Gemini Apps and click OK. Choose HTML if available. Capsule imports only prompts from JSON. Click Next step, create the export and download the ZIP.',
      '在 Google Takeout 点「取消全选」，勾选「我的活动记录」，点「已包含所有活动数据」。在弹窗中再次取消全选，只勾选「Gemini 应用」并确定。活动格式优先选 HTML，JSON 只能导入提问。点「下一步」，创建导出并下载 ZIP。'),
  };
  return `<aside id="exports" aria-labelledby="zipTitle">
<h2 id="zipTitle">${t('Import an official ZIP','导入官方 ZIP')}</h2>
<p class="intro">${t('No extension needed. Choose a site to export your chats. ZIP imports keep all available dates.',
  '无需安装扩展。点网站名称前往官方导出页面，导入时保留 ZIP 中各个年份的记录。')}</p>
${(['deepseek','chatgpt','gemini'] as const).map(site=>`<div class="source">
<a href="${webZipSources[site]}" target="_blank" rel="noopener noreferrer">${webName(site,false)} <span aria-hidden="true">↗</span></a>
<p>${steps[site]}</p></div>`).join('')}
<div class="return">
<strong>${t('After downloading, give the ZIP to your agent','下载完成后，把 ZIP 交给 Agent')}</strong>
<p>${t('Return to your chat. If the agent is on this computer, send the local ZIP path. You can also attach the original ZIP without unzipping it.',
  '回到刚才的对话。如果 Agent 在这台电脑上，发 ZIP 的本机路径即可。也可以直接附上原始 ZIP，无需解压。')}</p>
</div>
</aside>`;
}

export function installationGuide(directory:string,origin:string,job:string,sites:WebClient[],expires:number,platform=process.platform,
  {diagnose=false,standby:picker=false,range}:{diagnose?:boolean;standby?:boolean;range?:'year'|'all'}={}){
  const path=directory.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const language=chineseUI()?'zh':'en';
  const mac=platform==='darwin',safari=sites.filter(isSafariClient);
  const sources=(zh:boolean)=>sites.map(site=>webSource(site,zh)).join(' + ');
  const siteName=(site:WebClient)=>t(webName(site,false),webName(site,true));
  const time=range==='year'?t('Past year · Dated messages only','近一年 · 只保存有日期的消息'):
    range==='all'?t('All visible chats','全部可见会话'):
    t('Since last collection · All on first run','上次收集后 · 首次收集全部');
  const choices=picker?`<fieldset id="sites">
<legend>${t('Choose websites','选择网站')}</legend>
${sites.map(site=>`<label><input type="checkbox" name="site" value="${site}"${defaultWebClients.includes(site)?' checked':''}>${siteName(site)}</label>`).join('')}
</fieldset>`:'';
  let alternatives='';
  if(picker){
    if(mac && safari.length)alternatives+='<p>'+t('Ask your agent to use Safari on this Mac for ','也可请 Agent 在本机用 Safari 收集 ')+safari.map(siteName).join(' / ')+t('.','。')+'</p>';
  }else if(!diagnose){
    if(mac && safari.length)alternatives+='<p>'+t('Only signed in through Safari? Run this command in Terminal.','只在 Safari 登录了？在终端运行以下命令。')+
      '<code>cap recall --safari --harness '+safari.join(',')+(range?' --web-range '+range:'')+'</code></p>';
  }
  const hint=mac?t('In the folder picker, press Cmd + Shift + G, paste the path and press Return. Choose the hidden extension folder.',
    '在弹出的文件夹选择框按 Cmd + Shift + G，粘贴路径，按回车，确认选择隐藏目录中的 extension 文件夹。'):
    platform==='win32'?t('Paste the path into the folder picker’s address bar, press Enter, then click Select Folder.',
    '把路径粘贴到弹出的文件夹选择框的地址栏，按回车，再点「选择文件夹」。'):
    t('In the folder picker, press Ctrl + L, paste the path and press Enter. Confirm the extension folder.',
    '在弹出的文件夹选择框按 Ctrl + L，粘贴路径，按回车，确认选择 extension 文件夹。');
  const title=diagnose?{en:'Check chat sidebars',zh:'检查聊天侧栏'}:{en:'Collect web chats',zh:'收集网页聊天'};
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capsule · ${title[language]}</title>
<style nonce="${job}">
*{box-sizing:border-box}
[hidden],html[lang=en] span[lang=zh],html[lang=zh] span[lang=en]{display:none!important}
body{--ink:#153b34;--green:#09664e;--muted:#4d6b63;--line:#dae5df;color:var(--ink);background:#f4f7f3;
  max-width:1120px;padding:0 28px;margin:34px auto 52px;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif}
header,.heading,.action,.run,.subhead{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
header{color:var(--muted);gap:14px;font-size:14px}
header b{letter-spacing:.16em;color:var(--green);font-size:14px;display:flex;gap:9px;align-items:center}
header b:before{content:"";width:21px;height:9px;border:2px solid;border-radius:10px;transform:rotate(-42deg);background:linear-gradient(90deg,currentColor 50%,transparent 50%)}
#language{display:flex;align-items:center;gap:6px;margin-left:auto;background:white;color:var(--green);border:1px solid var(--line);padding:6px 11px}
#language:hover{background:#eef9f3;border-color:#80bba4}
@media(max-width:680px){header>span{order:1;flex-basis:100%}}
.heading{justify-content:space-between;margin:14px 0 22px}
h1,h2,p,ol{margin:0}
h1{font-size:clamp(27px,4vw,34px);letter-spacing:-.025em;line-height:1.25}
h2{font-size:21px;line-height:1.3;letter-spacing:-.01em}
main{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(0,1fr);gap:20px;align-items:start}
main.single{display:block;max-width:710px}
article,aside{background:white;border:1px solid var(--line);border-radius:18px;padding:24px 26px;min-width:0;box-shadow:0 3px 8px #12332605}
article{border-color:#bfd6ca}
.subhead{justify-content:space-between}
.time{background:#e8f5ee;color:#115a47;padding:4px 10px;border-radius:7px;font-size:13px;font-weight:600}
p,small,.intro{color:var(--muted)}
small{display:block;font-size:13px}
.intro{margin:9px 0 0}
fieldset{margin:16px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px;min-width:0;border:0}
legend{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
label{display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:9px;cursor:pointer;padding:8px 13px;font-weight:600}
label:has(:checked){background:#eef9f3;border-color:#80bba4;color:var(--green)}
input{width:17px;height:17px;accent-color:var(--green);margin:0}
.run{margin:16px 0 0;justify-content:space-between}
#state{flex:1 1 200px;color:var(--green);font-weight:600}
#install,#handoff{margin-top:16px;border-top:1px solid var(--line);padding-top:16px}
ol{padding-left:22px}li{padding-left:3px}li+li{margin-top:13px}li::marker,strong{color:var(--green);font-weight:700}
code{display:block;overflow-wrap:anywhere;padding:8px 10px;background:#f2f5f2;user-select:all;font-size:13px;line-height:1.45;border-radius:6px}
button{background:var(--green);color:white;font:inherit;font-weight:600;font-size:14px;cursor:pointer;border:0;border-radius:8px;padding:9px 14px}
button:hover{background:#064d3b}button:disabled{opacity:.55;cursor:default}
button:focus-visible,a:focus-visible,input:focus-visible,#copy:focus{outline:3px solid #64bda2;outline-offset:3px}
.action{margin-top:9px}.action code{flex:1 1 208px;min-width:0}
#show{float:right;margin-left:12px}#path{background:white}
.method{background:#f3f7f4;margin-top:9px;border-radius:11px;padding:13px 15px;font-size:14px;display:flow-root}
.method p{margin-top:6px}.method p:empty{display:none}
#fallback{color:#934600}#note,#handoff p,#handoff small{margin-top:12px}
a{font-size:17px;font-weight:700;text-decoration:none;color:var(--green)}
a:hover{text-decoration:underline}a span{margin-left:4px;font-size:15px}
.source{border-top:1px solid var(--line);margin-top:17px;padding-top:15px}
.source p,.return p{margin-top:5px}
.return{border-radius:12px;margin-top:19px;background:#eaf5ed;padding:15px 17px}
@media(min-width:861px){
  main:has(#start:not([hidden])){grid-template-columns:1fr}
  article:has(#start:not([hidden])){display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:12px}
  .subhead,.intro{grid-column:1/-1}
  .run:has(#start:not([hidden])){max-width:340px;flex-wrap:nowrap}
  .run:has(#start:not([hidden])) #state{flex:0 1 auto}
  #start{flex-shrink:0}
  main:has(#start:not([hidden])) aside{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));column-gap:26px}
  aside h2,.return{grid-column:1/-1}
}
@media(max-width:860px){main{grid-template-columns:1fr}body{max-width:700px;margin-top:22px;padding:0 16px}}
@media(max-width:510px){article,aside{padding:18px 16px}.heading{margin-bottom:16px}fieldset{gap:6px}label{padding:7px 8px;gap:5px;font-size:14px}#show{float:none;display:block;margin:0 0 8px}.action code{flex-basis:100%}ol{padding-left:17px}}
</style>
<header><b>CAPSULE</b>${picker?'':t(sources(false),sources(true))}
<button id="language" type="button" lang="${language==='zh'?'en':'zh'}">
<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
<span id="languageName"></span></button></header>
<div class="heading"><h1>${t(title.en,title.zh)}</h1><small>${t('Local link · Valid for 5 minutes','仅限本机使用 · 连接有效期 5 分钟')}</small></div>
<main${diagnose?' class="single"':''}>
<article>
<div class="subhead"><h2>${t('Browser extension','浏览器扩展采集')}</h2>${diagnose?'':`<span class="time">${time}</span>`}</div>
<p class="intro">${diagnose?t('Checks sidebars only. No chats are opened or saved.','仅检查侧栏，不打开会话或保存聊天。'):
  t('Signed-in sites go first. Sign in when prompted to continue saving chats to local History.','先收集已登录网站的聊天，保存到本机 History。其他网站按提示登录后会自动续收。')}</p>
${choices}
<div class="run"><span id="state" role="status">${t('Checking for the extension…','正在检测扩展…')}</span>
${picker?`<button id="start" hidden>${t('Start collection','开始收集')}</button>`:''}</div>
<section id="handoff" hidden>
<strong>${t('Open this link on this computer in','请在这台电脑上用以下浏览器打开链接')} Chrome / Chromium / Edge / Brave</strong>
<div class="action"><code id="link"></code><button id="copyLink"></button></div>
<small>${t('Paste it into the address bar. This private link expires in five minutes.','粘贴到地址栏后按回车。此链接仅限本机使用，五分钟后过期。')}</small>
${alternatives}
</section>
<section id="install" hidden>
<ol>
<li>${t('Keep this tab open. Copy this address into the address bar of a new tab and press Enter.',
'保留本页，复制下方地址，在新标签页的地址栏粘贴并按回车。')}
<div class="action"><code id="address"></code><button id="manage"></button></div></li>
<li><strong id="developer"></strong></li>
<li><strong>${t('Choose one way to install the extension','任选一种方式安装扩展')}</strong>
<div class="method" id="drag">
<button id="show">${t('Show folder','定位文件夹')}</button>
<strong>${t('A · Drag the whole folder','A · 拖入整个文件夹')}</strong>
<p>${t('Drag the entire <strong>extension</strong> folder from '+(mac?'Finder':'the file manager')+' onto the extensions page. If dragging doesn’t work, use B.',
'点「定位文件夹」，从'+(mac?' Finder ':'文件管理器')+'把名为 <strong>extension</strong> 的整个文件夹拖到扩展管理页。拖不进去就用方法 B。')}</p>
<p id="fallback" role="status"></p>
</div>
<div class="method" id="manual">
<strong>${t('B · Load the folder by path','B · 复制路径加载')}</strong>
<p><span id="load"></span> ${hint}</p>
<div class="action"><code id="path">${path}</code><button id="copy"></button></div>
</div>
</li>
</ol>
<small id="note">${picker?t('After installation, return here and click Start collection. Allow access to the selected sites when asked.',
'安装完成后回到本页，点「开始收集」。首次使用时，请允许访问所选网站。'):
  t('Keep this tab open. Installation is detected automatically. Allow access to the selected sites and sign in if asked.',
'请保留此页，安装后会自动继续。首次使用时，请允许访问所选网站，按需登录。')}</small>
</section>
</article>
${diagnose?'':zipGuide()}
</main>
<script nonce="${job}">
const get=id=>document.getElementById(id);
const language=get('language'),messages=new Map();
let lang=document.documentElement.lang;
function text(node,en,zh){
  const message={en,zh};
  messages.set(node,message);
  node.textContent=message[lang];
}
text(get('languageName'),'中文','English');
language.onclick=()=>{
  language.lang=lang;
  lang=lang==='zh'?'en':'zh';
  document.documentElement.lang=lang;
  document.title='Capsule · '+${JSON.stringify(title)}[lang];
  for(const [node,message] of messages)node.textContent=message[lang];
};
const state=get('state'),install=get('install');
const ua=navigator.userAgent;
const edge=ua.includes('Edg/'),brave=!!navigator.brave || ua.includes('Brave/');
const supported=!/(Firefox|FxiOS|Android|Mobile|OPR[/]|Vivaldi[/]|CriOS)/i.test(ua) &&
  (edge || brave || /(?:Chrome|Chromium)[/]/.test(ua));
get('link').textContent=location.origin+location.pathname;
if(supported)get('address').textContent=(edge?'edge':brave?'brave':'chrome')+'://extensions/';
text(get('developer'),'On the extensions page, turn on Developer mode.',
  edge?'在扩展管理页打开「开发人员模式」。':'在扩展管理页打开「开发者模式」。');
text(get('load'),'Click Copy folder path, then go back to the extensions page and click Load unpacked.',
  '点「复制文件夹路径」，回到扩展管理页，点「'+(edge?'加载解压缩的扩展':'加载未打包的扩展程序')+'」。');
for(const [id,source,en,zh] of [
  ['copyLink','link','Copy this link','复制本页链接'],
  ['manage','address','Copy extensions address','复制管理页地址'],
  ['copy','path','Copy folder path','复制文件夹路径'],
]){
  const button=get(id);
  text(button,en,zh);
  let timer;
  button.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(get(source).textContent);
      text(button,'Copied','已复制');
    }catch{
      window.getSelection().selectAllChildren(get(source));
      text(button,'Copy the selected text','请复制已选文字');
    }
    clearTimeout(timer);
    timer=setTimeout(()=>text(button,en,zh),3000);
  };
}
get('show').onclick=async()=>{
  const button=get('show');
  button.disabled=true;
  text(get('fallback'),'','');
  try{
    const result=await fetch(location.pathname+'/show',{method:'POST',headers:{'x-capsule-show':'folder'},signal:AbortSignal.timeout(3000)});
    if(!result.ok)throw new Error();
  }catch{
    text(get('fallback'),'Couldn’t open the folder. Click Copy folder path below and follow B.',
      '未能打开文件夹。请点下方「复制文件夹路径」，按方法 B 安装。');
    get('copy').focus();
  }
  setTimeout(()=>button.disabled=false,2000);
};
const target='${origin}/launch.html';
const launch=()=>location.replace(target+'#${job}.'+lang);
const picker=${picker},start=get('start'),sites=get('sites');
const selected=()=>Array.from(sites.querySelectorAll('input:checked'),item=>item.value);
let ready=false;
function expire(){
  text(state,'This link expired. Return to your chat for a new link or restart collection.',
    '连接已过期，请回到刚才的聊天获取新链接，或重新启动收集。');
  install.hidden=get('handoff').hidden=true;
  if(picker)sites.hidden=start.hidden=true;
}
if(picker){
  sites.hidden=!supported;
  sites.onchange=()=>{
    if(!ready)return;
    start.disabled=!selected().length;
    if(start.disabled)text(state,'Select at least one website.','请至少选择一个网站。');
    else text(state,'Extension connected.','扩展已连接。');
  };
  start.onclick=async()=>{
    if(!ready || start.disabled || !selected().length)return;
    if(Date.now()>=${expires})return expire();
    start.disabled=sites.disabled=true;
    try{
      const result=await fetch(location.pathname+'/select',{method:'POST',headers:{'x-capsule-sites':selected().join(',')},signal:AbortSignal.timeout(4000)});
      if(result.status===409 || result.status===403){
        text(state,'This link is already in use. Return to the first tab or restart collection.',
          '链接已在使用中，请回到先前的标签页，或重新启动收集。');
        return;
      }
      if(!result.ok)throw new Error();
      launch();
    }catch{
      text(state,'Couldn’t reach Capsule. Retry or restart collection.','未能连接本机 Capsule，请重试或重新启动收集。');
      start.disabled=sites.disabled=false;
    }
  };
}
async function connect(){
  if(Date.now()>=${expires})return expire();
  if(!supported){
    text(state,'This browser can’t use the Capsule extension','此浏览器无法使用 Capsule 扩展');
    get('handoff').hidden=false;
    setTimeout(expire,${expires}-Date.now());
    return;
  }
  try{
    if((await fetch(target,{cache:'no-store',signal:AbortSignal.timeout(2000)})).ok){
      if(!picker)return launch();
      ready=true;
      install.hidden=true;
      start.hidden=false;
      sites.onchange();
      setTimeout(expire,${expires}-Date.now());
      return;
    }
  }catch{}
  text(state,'Set up the Capsule extension in three steps','首次使用，按以下 3 步安装 Capsule 扩展');
  install.hidden=false;
  setTimeout(connect,1500);
}
connect();
</script></html>`;
}
