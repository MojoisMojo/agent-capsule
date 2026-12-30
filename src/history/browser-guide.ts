import {launch} from './browser-opener.ts';
import {dirname} from 'node:path';
import {chineseUI,deepseekExportSteps,webSource,webZipSources} from './web-coverage.ts';
import {acceptsWebFile,isSafariClient,type WebClient} from './clients.ts';

// Reveal only the prepared folder. The browser never supplies a command or path.
export function revealExtension(directory:string){
  const [exe,...args]=process.platform==='win32'?['explorer.exe','/select,',directory]:
    process.platform==='darwin'?['open','-R',directory]:['xdg-open',dirname(directory)];
  return launch([exe,...args]);
}

export function installationGuide(directory:string,origin:string,job:string,sites:WebClient[],expires:number,platform=process.platform,mode?:'diagnose'|'standby'|'year'|'all'){
  const path=directory.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const zh=chineseUI(),t=(en:string,cn:string)=>zh?cn:en;
  const language=zh?'zh':'en';
  const mac=platform==='darwin',safari=sites.filter(isSafariClient);
  // Optional links are part of a machine scan receipt. Keep that flow in
  // chat, and preserve the exact CLI selection for explicit web requests.
  let alternatives='';
  if(mode==='standby'){
    if(mac && safari.length)alternatives+='<p>'+t('Only signed in through Safari? Ask your agent to collect these sites in Safari on this Mac.',
      '只在 Safari 登录了？回到聊天，请 Agent 在这台 Mac 上用 Safari 收集这些网站的聊天。')+'</p>';
  }else if(mode!=='diagnose'){
    if(mac && safari.length)alternatives+='<p>'+t('Only signed in through Safari? Run this command in Terminal.','只在 Safari 登录了？在终端运行以下命令。')+
      '<code>cap recall --safari --harness '+safari.join(',')+(mode?' --web-range '+mode:'')+'</code></p>';
    if(sites.some(acceptsWebFile))alternatives+='<p>'+t('Or download the official ZIP. Run this in your downloads folder with the actual file name.',
      '也可以下载官方导出 ZIP。在下载目录运行以下命令，把文件名改成实际名称。')+'<code>cap recall import "export.zip"</code></p>';
  }
  const hint=mac?t('In the folder picker, press Cmd + Shift + G, paste the path and press Return. Choose the hidden extension folder.',
    '在弹出的文件夹选择框按 Cmd + Shift + G，粘贴路径，按回车，确认选择隐藏目录中的 extension 文件夹。'):
    platform==='win32'?t('Paste the path into the folder picker’s address bar, press Enter, then click Select Folder.',
    '把路径粘贴到弹出的文件夹选择框的地址栏，按回车，再点「选择文件夹」。'):
    t('In the folder picker, press Ctrl + L, paste the path and press Enter. Confirm the extension folder.',
    '在弹出的文件夹选择框按 Ctrl + L，粘贴路径，按回车，确认选择 extension 文件夹。');
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capsule · ${t('Web collection','网页收集')}</title>
<style nonce="${job}">
*{box-sizing:border-box}body{max-width:740px;margin:4vh auto;padding:0 18px;background:#f4f7f6;color:#18342e;font:16px/1.5 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;align-items:center;gap:14px;font-size:14px;color:#42665e}b{letter-spacing:.12em;color:#146550}
h1{font-size:27px;line-height:1.25;margin:18px 0}section{background:white;border:1px solid #dbe5df;padding:22px 24px;border-radius:16px}
ol{padding-left:22px;margin:0}li+li{margin-top:18px}li::marker,strong{color:#146550;font-weight:700}
code{display:block;overflow-wrap:anywhere;padding:10px;background:#f5f7f5;user-select:all;margin-top:8px}
button{background:#146550;color:white;border:0;border-radius:9px;padding:9px 14px;font:inherit;cursor:pointer;margin-top:8px}
button:disabled{opacity:.6}small{display:block;color:#42665e;margin-top:12px}
.action{display:flex;align-items:center;flex-wrap:wrap;gap:0 10px}.action code{flex:1 1 240px;min-width:0}
.method{background:#f4f7f6;margin-top:10px;border-radius:10px;padding:12px 16px;font-size:15px}
.method p{margin:4px 0 0}#path{background:white;font-size:14px}#note{padding-top:14px;border-top:1px solid #dbe5df}
#fallback{color:#934600}#copy:focus{outline:3px solid #96cebe;outline-offset:2px}
</style>
<header><b>CAPSULE</b> ${sites.map(site=>webSource(site,zh)).join(' + ')}</header>
<h1 id="state" role="status">${t('Connecting to the extension…','正在连接浏览器扩展…')}</h1>
${mode==='standby'?`<details class="method">
<summary>${t('Import a ZIP instead · DeepSeek, ChatGPT or Gemini','用 ZIP 导入网页聊天 · DeepSeek、ChatGPT 或 Gemini')}</summary>
<p><a href="${webZipSources.deepseek}" target="_blank" rel="noopener noreferrer">DeepSeek</a> · ${deepseekExportSteps(zh)}</p>
<p>${t('Return to this chat with the local ZIP path or attach the ZIP. You can continue now and add it later.',
'回到当前对话，发来 ZIP 的本机路径或附件即可继续。已有记录会保留，也可以稍后再加。')}</p>
</details>`:''}
<section id="handoff" hidden>
<strong>${t('Open this link on this computer in','请在这台电脑上用以下浏览器打开链接')} Chrome / Chromium / Edge / Brave</strong>
<code id="link"></code><button id="copyLink">${t('Copy this link','复制本页链接')}</button>
<small>${t('Paste it into the address bar. This private link expires in five minutes.','粘贴到地址栏后按回车。此链接仅限本机使用，五分钟后过期。')}</small>
${alternatives}
</section>
<section id="install" hidden>
<ol>
<li>${t('Keep this tab open. Copy the address below, paste it into the browser address bar in a new tab and press Enter.',
'保留本页。复制下方管理页地址，在新标签页的浏览器地址栏粘贴，按回车。')}
<div class="action"><code id="address"></code><button id="manage">${t('Copy extensions address','复制管理页地址')}</button></div></li>
<li><strong id="developer"></strong></li>
<li><strong>${t('Choose one way to install the extension','任选一种方式安装扩展')}</strong>
<div class="method" id="drag">
<strong>${t('A · Drag the whole folder','A · 拖入整个文件夹')}</strong>
<p>${t('Click Show folder. Drag the entire <strong>extension</strong> folder from '+(mac?'Finder':'the file manager')+' onto the extensions page. If dragging doesn’t work, use B.',
'点「定位文件夹」，从'+(mac?' Finder ':'文件管理器')+'把名为 <strong>extension</strong> 的整个文件夹拖到扩展管理页。拖不进去就用方法 B。')}</p>
<button id="show">${t('Show folder','定位文件夹')}</button>
<p id="fallback" role="status"></p>
</div>
<div class="method" id="manual">
<strong>${t('B · Load the folder by path','B · 复制路径加载')}</strong>
<p><span id="load"></span> ${hint}</p>
<div class="action"><code id="path">${path}</code><button id="copy">${t('Copy folder path','复制文件夹路径')}</button></div>
</div>
</li>
</ol>
<small id="note">${t('Keep this tab open. Installation is detected automatically. Allow access to the selected sites and sign in if asked.',
'请保留此页，安装后会自动继续。首次使用时，请允许访问所选网站，按需登录。')}</small>
</section>
<script nonce="${job}">
const t=(en,cn)=>${zh}?cn:en;
const get=id=>document.getElementById(id);
const state=get('state'),install=get('install');
const ua=navigator.userAgent;
const edge=ua.includes('Edg/'),brave=!!navigator.brave || ua.includes('Brave/');
const supported=!/(Firefox|FxiOS|Android|Mobile|OPR[/]|Vivaldi[/]|CriOS)/i.test(ua) &&
  (edge || brave || /(?:Chrome|Chromium)[/]/.test(ua));
get('link').textContent=location.origin+location.pathname;
if(supported)get('address').textContent=(edge?'edge':brave?'brave':'chrome')+'://extensions/';
get('developer').textContent=t('On the extensions page, turn on Developer mode.',
  edge?'在扩展管理页打开「开发人员模式」。':'在扩展管理页打开「开发者模式」。');
get('load').textContent=t('Click Copy folder path, then go back to the extensions page and click Load unpacked.',
  '点「复制文件夹路径」，回到扩展管理页，点「'+(edge?'加载解压缩的扩展':'加载未打包的扩展程序')+'」。');
for(const [id,source] of [['copyLink','link'],['manage','address'],['copy','path']]){
  const button=get(id),label=button.textContent;
  button.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(get(source).textContent);
      button.textContent=t('Copied','已复制');
    }catch{
      window.getSelection().selectAllChildren(get(source));
      button.textContent=t('Copy the selected text','请复制已选文字');
    }
    setTimeout(()=>button.textContent=label,3000);
  };
}
get('show').onclick=async()=>{
  const button=get('show');
  button.disabled=true;
  get('fallback').textContent='';
  try{
    const result=await fetch(location.pathname+'/show',{method:'POST',headers:{'x-capsule-show':'folder'},signal:AbortSignal.timeout(3000)});
    if(!result.ok)throw new Error();
  }catch{
    get('fallback').textContent=t('Couldn’t open the folder. Click Copy folder path below and follow B.',
      '未能打开文件夹。请点下方「复制文件夹路径」，按方法 B 安装。');
    get('copy').focus();
  }
  setTimeout(()=>button.disabled=false,2000);
};
const target='${origin}/launch.html';
async function connect(){
  if(Date.now()>${expires}){
    state.textContent=t('This link expired. Return to your chat and ask your agent for a new web collection link.',
      '连接已过期，请回到刚才的聊天让 Agent 重新生成网页收集链接。');
    install.hidden=get('handoff').hidden=true;
    return;
  }
  if(!supported){
    state.textContent=t('This browser can’t use the Capsule extension','此浏览器无法使用 Capsule 扩展');
    get('handoff').hidden=false;
    setTimeout(connect,Math.max(1,${expires}-Date.now()+1));
    return;
  }
  try{
    if((await fetch(target,{cache:'no-store',signal:AbortSignal.timeout(2000)})).ok){location.replace(target+'#${job}.${language}');return;}
  }catch{}
  state.textContent=t('Set up the Capsule extension','首次安装 Capsule 扩展');
  install.hidden=false;
  setTimeout(connect,1500);
}
connect();
</script></html>`;
}
