import {execFile,spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {posix,win32} from 'node:path';

type Command=[string,...string[]];
type Desktop={
  platform:NodeJS.Platform;
  home:string;
  env:NodeJS.ProcessEnv;
  exists:(file:string)=>boolean;
  query:(command:Command)=>Promise<string>;
  launch:(command:Command)=>Promise<boolean>;
};

function query([file,...args]:Command){
  return new Promise<string>(resolve=>execFile(file,args,{windowsHide:true,timeout:2000,maxBuffer:16384},
    (err,out)=>resolve(err?'':out.trim())));
}

// An opener can start successfully and then report a missing association.
// A browser launched directly may instead stay alive for the entire session.
export function launch([file,...args]:Command){
  return new Promise<boolean>(resolve=>{
    const child=spawn(file,args,{detached:true,windowsHide:true,stdio:'ignore'});
    const timer=setTimeout(()=>{child.unref();resolve(true);},1200);
    child.once('error',()=>{clearTimeout(timer);resolve(false);});
    // Explorer can return 1 after handing a URL or selection to the desktop.
    child.once('exit',code=>{clearTimeout(timer);resolve(code===0 || file==='explorer.exe' && code===1);});
  });
}

// Only classify the association. Its contents are never executed. The guide
// uses HTTP on loopback, which can have a different handler from HTTPS.
async function defaultHandler(d:Desktop){
  if(d.platform==='win32'){
    const path=String.raw`HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice`;
    const output=await d.query(['reg.exe','query',path,'/v','ProgId']);
    return /ProgId\s+REG_SZ\s+(\S+)/i.exec(output)?.[1]??'';
  }
  if(d.platform==='darwin'){
    const lookup='ObjC.import("AppKit"); const app=$.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("http://127.0.0.1/")); ObjC.unwrap($.NSBundle.bundleWithURL(app).bundleIdentifier)';
    return d.query(['osascript','-l','JavaScript','-e',lookup]);
  }
  return await d.query(['xdg-mime','query','default','x-scheme-handler/http']) ||
    d.query(['xdg-settings','get','default-web-browser']);
}

function compatible(handler:string){
  return /^(?:ChromeHTML|ChromiumHTM|MSEdgeHTM|BraveHTML)/i.test(handler) ||
    /^(?:com\.google\.Chrome|org\.chromium\.Chromium|com\.microsoft\.Edge(?:mac)?|com\.brave\.Browser)(?:[.\-]|$)/i.test(handler) ||
    /^(?:(?:google-chrome|chromium|microsoft-edge|brave-browser)(?:[-_][\w-]+)?|chromium_chromium|brave|brave_brave|com\.brave\.Browser)\.desktop$/i.test(handler);
}

function* installed(d:Desktop,url:string):Generator<Command>{
  if(d.platform==='darwin'){
    for(const app of ['Google Chrome','Microsoft Edge','Brave Browser','Chromium']){
      for(const base of [posix.join(posix.sep,'Applications'),posix.join(d.home,'Applications')]){
        const file=posix.join(base,app+'.app');
        if(d.exists(file))yield ['open','-a',file,url];
      }
    }
  }else if(d.platform==='win32'){
    const roots=new Set([d.env.ProgramFiles,d.env['ProgramFiles(x86)'],d.env.ProgramW6432,d.env.LOCALAPPDATA]);
    for(const app of ['Google/Chrome/Application/chrome.exe','BraveSoftware/Brave-Browser/Application/brave.exe',
      'Microsoft/Edge/Application/msedge.exe','Chromium/Application/chrome.exe']){
      for(const root of roots){
        if(!root || !win32.isAbsolute(root))continue;
        const file=win32.join(root,app);
        if(d.exists(file))yield [file,url];
      }
    }
  }else{
    // spawn searches PATH directly and reports missing commands without a shell.
    for(const file of ['google-chrome','google-chrome-stable','chromium','chromium-browser','microsoft-edge',
      'microsoft-edge-stable','brave-browser','brave-browser-stable','brave'])yield [file,url];
  }
}

export async function openCollection(url:string,d:Desktop={
  platform:process.platform,home:homedir(),env:process.env,exists:existsSync,query,launch,
}){
  const handler=await defaultHandler(d);
  const system:Command=[d.platform==='win32'?'explorer.exe':d.platform==='darwin'?'open':'xdg-open',url];
  // Preserve the user's profile when there is no reliable association data.
  const tryDefault=!handler || compatible(handler);
  if(tryDefault && await d.launch(system))return true;
  for(const candidate of installed(d,url))if(await d.launch(candidate))return true;
  // A browser without the extension can still display the handoff and ZIP guide.
  return !tryDefault && d.launch(system);
}
