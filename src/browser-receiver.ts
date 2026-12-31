// A private, per-run inbox. Only the local extension can read the ticket.
// Starting a second tab, reloading or visiting a copied link cannot replay it.
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from './capsule-paths.ts';
import {yearStart,localDay} from '../integrations/browser/calendar.js';
import {previewLimit} from './history/browser.ts';
import {browserFailure} from './history/browser-failure.ts';
import {exportHistory,importBrowserChats,importSessions} from './history/transfer.ts';
import {exportDirectory} from './history/collect.ts';
import {readWebZip} from './history/web-zip.ts';
import {installationGuide,revealExtension} from './history/browser-guide.ts';
import {desktopAvailable,requireDesktop} from './history/browser-launch.ts';
import {historyStatus} from './history/status.ts';
import {acceptsWebFile,webClients} from './history/clients.ts';

requireDesktop();
const [id,...requested]=process.argv.slice(2);
const diagnose=requested[0]==='--diagnose';
const range=requested[0]==='--year'?'year':requested[0]==='--all'?'all':undefined;
if(diagnose||range)requested.shift();
const standby=requested[0]==='--standby';
if(standby)requested.shift();
let collectedAt=0;
const available=webClients.filter(site=>requested.includes(site));
if(!/^[a-p]{32}$/.test(id)||!available.length||available.length!==requested.length||standby && diagnose)
  throw new Error('Invalid browser selection.');
// The CLI limits which sites the guide can offer. Only Start commits a selection.
let sites:typeof available=[];
const home=capsuleHome(),directory=join(home,'browser','extension');
const job=randomBytes(16).toString('hex'),secret=randomBytes(32).toString('base64url');
const proof=createHash('sha256').update(secret).digest('hex');
const ticket=join(directory,'requests',job+'.json');
const origin='chrome-extension://'+id;
let host='',claimed=false,busy=false,packed=false;
const expires=Date.now()+5*60*1000;
let shown=0;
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
    res.writeHead(200,{'content-type':'text/html; charset=utf-8',
      'content-security-policy':"default-src 'none'; script-src 'nonce-"+job+"'; style-src 'nonce-"+job+"'; connect-src 'self' "+origin+"; frame-ancestors 'none'"});
    res.end(installationGuide(directory,origin,job,available,expires,process.platform,{diagnose,standby,range}));
    return;
  }
  // A link can be opened in two tabs. Lock the selection on the first
  // successful click and allow only identical retries before the claim.
  if(!claimed && req.method==='POST' && req.url==='/'+job+'/select'){
    if(req.headers.origin!=='http://'+host || req.headers['sec-fetch-site']!=='same-origin')return reply(403);
    const header=req.headers['x-capsule-sites'];
    if(typeof header!=='string')return reply(400);
    const names=header.split(',');
    const selected=available.filter(site=>names.includes(site));
    if(!selected.length || selected.length!==names.length)return reply(400);
    if(sites.length && sites.join(',')!==selected.join(','))return reply(409);
    sites=selected;
    return reply(204);
  }
  if(!claimed && req.method==='POST' && req.url==='/'+job+'/show'){
    if(req.headers.origin!=='http://'+host || req.headers['x-capsule-show']!=='folder' ||
        req.headers['sec-fetch-site']!=='same-origin')return reply(403);
    if(!desktopAvailable())return reply(409);
    if(Date.now()-shown<2000)return reply(429);
    shown=Date.now();
    return reply(await revealExtension(directory)?204:503);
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
    if(!sites.length)return reply(409);
    claimed=true;
    removeTicket();
    idle.refresh();
    // An older extension sees an empty collection selection.
    collectedAt=Date.now();
    if(diagnose)return reply(200,{sites:[],diagnose:sites});
    // The browser can outlive its local History. Re-read a site if the
    // index is empty or unavailable, even if a browser checkpoint remains.
    let empty=sites;
    try{
      const {web}=historyStatus(home);
      empty=sites.filter(site=>!web[site]?.messages);
    }catch{/* An uncertain baseline cannot justify skipping a read. */}
    const selection=range?{sites:[],selected:sites,range,collectedAt}:{sites};
    return reply(200,{...selection,empty});
  }
  if(!claimed || req.url==='/claim')return reply(409);
  if(req.url==='/done'){reply(200,{});stop();return;}
  if(req.url==='/alive'){idle.refresh();return reply(200,{});}
  if(diagnose)return reply(403);
  // Only a claimed collection can extend the six-hour run while waiting
  // for sign-in. If its page disappears, the five-minute idle timer wins.
  if(req.url==='/alive/login'){
    idle.refresh();
    maximum.refresh();
    return reply(200,{});
  }
  // The extension can request one local archive. Both the path and site
  // selection come from Cap. The browser never receives archive bytes.
  if(req.url==='/export'){
    if(busy || packed || req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0)return reply(409);
    busy=true;
    try{
      const folder=exportDirectory(home);
      const name='web-'+new Date().toISOString().replace(/[:.]/g,'-')+'.hcapsule';
      const {file,bytes}=await exportHistory(name,folder,home,process.env,false,sites.join(','));
      packed=true;
      const shown=desktopAvailable() && await revealExtension(file).catch(()=>false);
      reply(200,{file,bytes,shown});
    }catch{reply(400);}
    finally{busy=false;}
    return;
  }
  // File selection is explicit. Never accept a filesystem path or a
  // service outside this job. Keep the original ZIP out of History.
  const site=sites.filter(name=>acceptsWebFile(name)).find(name=>req.url==='/zip/'+name);
  if(req.url!=='/import'&&!site)return reply(409);
  if(busy)return reply(409,{error:'busy'});
  if(site && range==='year')return reply(403);
  if(site && req.headers['content-type']!=='application/zip')return reply(415);
  const size=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(size)||size<1||size>(site?256*1024**2:previewLimit))return reply(413);
  busy=true;
  try{
    const body=Buffer.allocUnsafe(size);
    let bytes=0;
    for await(const chunk of req){
      if(bytes+chunk.length>size)throw new Error();
      chunk.copy(body,bytes);
      bytes+=chunk.length;
    }
    if(bytes!==size)throw new Error();
    const {imported,messages,duplicates,conflicts,keptBoth,web}=site?
      await importSessions(home,true,add=>readWebZip(body,add,site)):
      await importBrowserChats(body,true,home,sites,
        range==='year'?{from:yearStart(collectedAt),to:collectedAt,first:localDay(yearStart(collectedAt)),last:localDay(collectedAt)}:undefined);
    idle.refresh();
    const coverage=site && web?.[site];
    reply(200,{imported,messages,duplicates,conflicts,keptBoth,
      ...(coverage?{dated:coverage.dated,total:coverage.messages}:{})});
  }catch(error){
    const failure=browserFailure(error);
    reply(failure.error==='busy'?409:400,site?undefined:failure);
  }
  finally{busy=false;}
});
server.listen(0,'127.0.0.1',()=>{
  const address=server.address();
  if(!address||typeof address==='string')return stop();
  host='127.0.0.1:'+address.port;
  writeFileSync(ticket,JSON.stringify({port:address.port,secret}),{mode:0o600,flag:'wx'});
  process.stdout.write('http://'+host+'/'+job+'\n');
});
