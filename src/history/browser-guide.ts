import {spawn} from 'node:child_process';
import {dirname} from 'node:path';
import {chineseUI,webSource} from './web-coverage.ts';
import type {WebClient} from './web.ts';

// Reveal only the prepared folder. The browser never supplies a command or path.
export function revealExtension(directory:string){
  const [exe,...args]=process.platform==='win32'?['explorer.exe','/select,',directory]:
    process.platform==='darwin'?['open','-R',directory]:['xdg-open',dirname(directory)];
  const child=spawn(exe,args,{detached:true,stdio:'ignore',windowsHide:true});
  return new Promise<boolean>(done=>{
    child.once('error',()=>done(false));
    child.once('spawn',()=>{child.unref();done(true);});
  });
}

export function installationGuide(directory:string,origin:string,job:string,sites:WebClient[],expires:number){
  const path=directory.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const zh=chineseUI(),t=(en:string,cn:string)=>zh?cn:en;
  const language=zh?'zh':'en';
  return `<!doctype html><html lang="${language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capsule · ${t('Web collection','网页收集')}</title>
<style nonce="${job}">
*{box-sizing:border-box}body{max-width:640px;margin:8vh auto;padding:0 22px;background:#f4f7f6;color:#18342e;font:16px/1.55 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;align-items:center;gap:14px;font-size:14px;color:#42665e}b{letter-spacing:.12em;color:#146550}
h1{font-size:27px;line-height:1.25;margin:18px 0}section{background:white;border:1px solid #dbe5df;padding:22px 24px;border-radius:16px}
ol{padding-left:22px;margin:0}li+li{margin-top:18px}li::marker,strong{color:#146550;font-weight:700}
code{display:block;overflow-wrap:anywhere;padding:10px;background:#f5f7f5;user-select:all;margin-top:8px}
button{background:#146550;color:white;border:0;border-radius:9px;padding:9px 14px;font:inherit;cursor:pointer;margin-top:8px}
button:disabled{opacity:.6}small{display:block;color:#42665e;margin-top:12px}details{margin-top:16px;font-size:14px}
summary{cursor:pointer;color:#146550}#note{padding-top:14px;border-top:1px solid #dbe5df}
</style>
<header><b>CAPSULE</b> ${sites.map(site=>webSource(site,zh)).join(' + ')}</header>
<h1 id="state" role="status">${t('Connecting to the extension…','正在连接浏览器扩展…')}</h1>
<section id="install" hidden>
<ol>
<li>${t('Paste this address into a new tab’s address bar and press Enter.','在新标签页的地址栏粘贴下方地址，按回车。')}
<code id="address"></code><button id="manage">${t('Copy address','复制管理页地址')}</button></li>
<li><strong id="developer"></strong></li>
<li><div id="drag" hidden>${t('Click Show folder. Drag the folder named extension onto the extensions page.','点击「定位文件夹」，把名为 extension 的文件夹拖入扩展管理页。')}</div>
<div id="load"></div>
<button id="show" hidden>${t('Show folder','定位文件夹')}</button>
<details id="manual" open><summary>${t('Load unpacked by folder path','通过文件夹路径加载')}</summary>
<code id="path">${path}</code>
<button id="copy">${t('Copy folder path','复制文件夹路径')}</button>
</details>
</li>
</ol>
<small id="note">${t('Keep this tab open. Installation is detected automatically. Allow access to the selected sites and sign in if asked.',
'请保留此页，安装后会自动继续。首次使用时，请允许访问所选网站，按需登录。')}</small>
</section>
<script nonce="${job}">
const t=(en,cn)=>${zh}?cn:en;
const get=id=>document.getElementById(id);
const state=get('state'),install=get('install');
const edge=navigator.userAgent.includes('Edg/');
get('address').textContent=(edge?'edge':'chrome')+'://extensions/';
get('developer').textContent=t('On the extensions page, turn on Developer mode.',
  edge?'在扩展管理页打开「开发人员模式」。':'在扩展管理页打开「开发者模式」。');
get('load').textContent=t('Choose Load unpacked and select this folder.',
  edge?'点击「加载解压缩的扩展」，选择下方文件夹。':'点击「加载未打包的扩展程序」，选择下方文件夹。');
const drag=!edge && navigator.userAgent.includes('Chrome/') && !navigator.brave;
get('drag').hidden=get('show').hidden=!drag;
get('load').hidden=drag;
get('manual').open=!drag;
get('manual').ontoggle=()=>{get('load').hidden=drag && !get('manual').open;};
for(const [id,source] of [['manage','address'],['copy','path']]){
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
  try{
    const result=await fetch(location.pathname+'/show',{method:'POST',headers:{'x-capsule-show':'folder'}});
    if(!result.ok)throw new Error();
  }catch{button.textContent=t('Use the folder path below','请使用下方路径');get('manual').open=true;get('load').hidden=false;}
  setTimeout(()=>button.disabled=false,2000);
};
const target='${origin}/launch.html';
async function connect(){
  if(Date.now()>${expires}){
    state.textContent=t('Expired. Run cap recall again.','连接过期，请重新运行 cap recall。');
    install.hidden=true;
    return;
  }
  try{
    if((await fetch(target,{cache:'no-store'})).ok){location.replace(target+'#${job}.${language}');return;}
  }catch{}
  state.textContent=t('Set up the Capsule extension','首次安装 Capsule 扩展');
  install.hidden=false;
  setTimeout(connect,1500);
}
connect();
</script></html>`;
}
