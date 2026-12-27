// A private, per-run inbox. Only the local extension can read the ticket.
// Starting a second tab, reloading or visiting a copied link cannot replay it.
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from './cli-paths.ts';
import {previewLimit} from './history/browser.ts';
import {importBrowserChats} from './history/transfer.ts';
import {webClients} from './history/web-coverage.ts';

const [id,...requested]=process.argv.slice(2);
const sites=webClients.filter(site=>requested.includes(site));
if(!/^[a-p]{32}$/.test(id)||!sites.length||sites.length!==requested.length)throw new Error('Invalid browser selection.');
const home=capsuleHome(),directory=join(home,'browser','extension');
const job=randomBytes(16).toString('hex'),secret=randomBytes(32).toString('base64url');
const proof=createHash('sha256').update(secret).digest('hex');
const ticket=join(directory,'requests',job+'.json');
const origin='chrome-extension://'+id;
let host='',claimed=false,busy=false;
const idle=setTimeout(stop,5*60*1000);
const maximum=setTimeout(stop,6*60*60*1000);
function removeTicket(){rmSync(ticket,{force:true});}
function stop(){
  clearTimeout(idle);
  clearTimeout(maximum);
  removeTicket();
  server.close();
  server.closeIdleConnections();
}
const server=createServer({headersTimeout:10000,requestTimeout:30000},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  const reply=(status:number,data?:unknown)=>{
    res.writeHead(status,{'content-type':'application/json',connection:'close'});
    res.end(data===undefined?'':JSON.stringify(data));
  };
  if(req.headers.host!==host)return reply(403);
  if(!claimed && req.method==='GET' && req.url==='/'+job){
    const path=directory.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    res.writeHead(200,{'content-type':'text/html; charset=utf-8',
      'content-security-policy':"default-src 'none'; script-src 'nonce-"+job+"'; style-src 'nonce-"+job+"'; connect-src "+origin+"; frame-ancestors 'none'"});
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Capsule</title>
<style nonce="${job}">
body{max-width:580px;margin:12vh auto;padding:0 24px;background:#f5f7f5;color:#18342e;font:16px/1.6 system-ui,sans-serif}
header{font-weight:700;letter-spacing:.12em;font-size:14px}h1{font-size:28px;line-height:1.25}
section{background:white;border:1px solid #dbe5df;padding:20px;border-radius:16px}
code{display:block;overflow-wrap:anywhere;padding:12px;background:#f5f7f5;user-select:all}
button{margin-top:14px;background:#146550;color:white;border:none;border-radius:9px;padding:10px 14px;font:inherit;cursor:pointer}
small{display:block;color:#526b64;margin-top:15px}
</style>
<header>CAPSULE</header><h1 id="state"></h1>
<section id="install" hidden><div id="steps"></div>
<code>${path}</code><button id="copy"></button><small id="note"></small></section>
<script nonce="${job}">
const zh=navigator.language.startsWith('zh');
const t=(en,cn)=>zh?cn:en;
const state=document.getElementById('state'), install=document.getElementById('install');
state.textContent=t('Connecting to the extension…','正在连接浏览器扩展…');
const copy=document.getElementById('copy');
copy.textContent=t('Copy folder path','复制文件夹路径');
copy.onclick=async()=>{
  try{
    await navigator.clipboard.writeText(document.querySelector('code').textContent);
    copy.textContent=t('Copied','已复制');
  }catch{copy.textContent=t('Select and copy the path above','请选中上方路径复制');}
};
document.getElementById('steps').textContent=t('In Chrome, Edge or Brave, open Extensions, enable Developer mode and select Load unpacked. Choose this folder.',
  '在 Chrome、Edge 或 Brave 的扩展管理页开启「开发者模式」，点「加载已解压的扩展程序」，选择下方文件夹。');
document.getElementById('note').textContent=t('Keep this tab open. Collection starts automatically after installation.',
  '保持本页打开，安装后将自动继续收集。');
const target='${origin}/launch.html';
async function connect(){
  if(Date.now()>${Date.now()+300000}){
    state.textContent=t('Expired. Run cap recall again.','连接过期，请重新运行 cap recall。');
    install.hidden=true;
    return;
  }
  try{
    if((await fetch(target,{cache:'no-store'})).ok){ location.replace(target+'#${job}');return; }
  }catch{}
  state.textContent=t('Install the Capsule extension','安装 Capsule 扩展');
  install.hidden=false;
  setTimeout(connect,1500);
}
connect();
</script>`);
    return;
  }
  if(req.headers.origin!==origin)return reply(403);
  res.setHeader('access-control-allow-origin',origin);
  if(req.method==='GET' && req.url==='/pair')return reply(200,{proof});
  if(req.method==='OPTIONS'){
    res.setHeader('access-control-allow-methods','POST');
    res.setHeader('access-control-allow-headers','content-type, x-capsule-web');
    return reply(204);
  }
  if(req.method!=='POST'||req.headers['x-capsule-web']!==secret)return reply(403);
  if(req.url==='/claim' && !claimed){
    claimed=true;
    removeTicket();
    idle.refresh();
    return reply(200,{sites});
  }
  if(!claimed || req.url==='/claim')return reply(409);
  if(req.url==='/done'){reply(200,{});stop();return;}
  if(req.url==='/alive'){idle.refresh();return reply(200,{});}
  if(req.url!=='/import'||busy)return reply(409);
  const size=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(size)||size<1||size>previewLimit)return reply(413);
  busy=true;
  try{
    const chunks:Buffer[]=[];
    let bytes=0;
    for await(const chunk of req){
      bytes+=chunk.length;
      if(bytes>size)throw new Error();
      chunks.push(chunk);
    }
    if(bytes!==size)throw new Error();
    const {imported,messages,duplicates,conflicts,keptBoth}=await importBrowserChats(
      Buffer.concat(chunks,bytes),true,home,sites.length===1?sites[0]:undefined);
    idle.refresh();
    reply(200,{imported,messages,duplicates,conflicts,keptBoth});
  }catch{reply(400);}
  finally{busy=false;}
});
server.listen(0,'127.0.0.1',()=>{
  const address=server.address();
  if(!address||typeof address==='string')return stop();
  host='127.0.0.1:'+address.port;
  writeFileSync(ticket,JSON.stringify({port:address.port,secret}),{mode:0o600,flag:'wx'});
  process.stdout.write('http://'+host+'/'+job+'\n');
});
