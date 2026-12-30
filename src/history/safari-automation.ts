import {execFile} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {pageScript,pollScript,type PageAction} from './safari-page.js';
import {chineseUI} from './web-coverage.ts';
import type {SafariClient} from './clients.ts';

const t=(en:string,zh:string)=>chineseUI()?zh:en;
export const safariSite={chatgpt:'https://chatgpt.com',gemini:'https://gemini.google.com'};

// Never include script source, a web address, stdout or AppleScript diagnostics
// in an error. Even a syntax error can quote a private conversation URL.
function failure(reason:string){
  if(reason==='unsupported')return new Error(t(
    'Update Safari to use web collection, or import an official ZIP with cap recall import "export.zip".',
    '请更新 Safari 后再收集，或用 cap recall import "export.zip" 导入官方导出文件。'));
  if(reason==='automation')return new Error(t(
    'Allow this app to control Safari in System Settings → Privacy & Security → Automation. Then run the command again.',
    '请在「系统设置 → 隐私与安全性 → 自动化」中，允许运行命令的应用控制 Safari，然后重试。'));
  if(reason==='javascript')return new Error(t(
    'In Safari → Settings → Advanced, turn on Show features for web developers. In the Develop menu, enable Allow JavaScript from Apple Events. Safari remembers this setting. Only allow trusted apps to control Safari, then retry.',
    '打开 Safari → 设置 → 高级，勾选「显示网页开发者功能」。在菜单栏「开发」中勾选「允许来自 Apple 事件的 JavaScript」。勾选一次后会保留，直到你关闭它。只允许可信应用控制 Safari，然后重试。'));
  if(reason==='window')return new Error(t(
    'The Safari work window changed or closed. Run again and keep that window open with one tab.',
    'Safari 收集窗口已变更或关闭。请重新运行，保持该窗口打开且只保留一个标签页。'));
  return new Error(t('Could not run Safari automation. Check Safari and try again.',
    '无法控制 Safari，请检查 Safari 是否可用后重试。'));
}

export type RunScript=(source:string)=>Promise<string>;

// Feed code via stdin. Neither a private URL nor message content appears
// in the process arguments, and no temporary transcript is written.
export const runAppleScript:RunScript=source=>new Promise((resolve,reject)=>{
  const proc=execFile('osascript',['-'],{timeout:60000,maxBuffer:64*1024**2},(error,stdout,stderr)=>{
    if(error){
      const reason=/-1743|-1744|-10004/.test(stderr)?'automation':
        /JavaScript from Apple Events|Apple 事件|\(8\)/i.test(stderr)?'javascript':'failed';
      reject(failure(reason));
    }else resolve(stdout.trim());
  });
  proc.stdin?.on('error',()=>reject(failure('failed')));
  proc.stdin?.end(source);
});

export type Delay=(ms:number)=>Promise<void>;
export function safariWindow(client:SafariClient,execute:RunScript,delay:Delay){
  const site=safariSite[client],home=site+(client==='gemini'?'/app':'/');
  let windowId='';
  function tell(body:string){
    return execute('tell application id "com.apple.Safari"\n'+body+'\nend tell');
  }
  async function open(){
    const id=await tell(`activate
set existingIds to id of every window
make new document with properties {URL:"${home}"}
set newId to id of front window
if existingIds contains newId then return "window"
if (count of tabs of front window) is not 1 then return "window"
return newId as text`);
    if(!/^\d{1,16}$/.test(id))throw failure('window');
    windowId=id;
  }

  function selected(){
    if(!windowId)throw failure('window');
    return `if not (exists window id ${windowId}) then return "window"
set workWindow to window id ${windowId}
if (count of tabs of workWindow) is not 1 then return "window"
set workTab to current tab of workWindow
set currentAddress to URL of workTab
if currentAddress is missing value then return "away"
if currentAddress does not start with "${site}/" then return "away"`;
  }
  async function close(){
    if(!windowId)return;
    // Never close the active window by position or an unrelated login page.
    await tell(selected()+'\nclose workWindow').catch(()=>{});
    windowId='';
  }

  async function evaluate(script:string){
    // Long readers exceed the size of a single AppleScript string literal.
    // Quote *each* fragment, including any backslashes in the JS source.
    const chunks=script.match(/[\s\S]{1,6000}/gu)!.map(chunk=>JSON.stringify(chunk));
    const text=await tell(selected()+'\nset sourceText to '+chunks.join(' & ')+
      '\nreturn do JavaScript sourceText in workTab');
    if(text==='window')throw failure('window');
    return text;
  }
  async function task(action:PageAction,key:string,url?:string):Promise<Record<string,unknown>>{
    const id=randomUUID();
    const start=pageScript(action,id,site,key,url);
    const poll=pollScript(id);
    const deadline=Date.now()+(action==='sidebar'?800000:action==='read'?390000:245000);
    let pending=false;
    let away=0;
    while(Date.now()<deadline){
      const result=await evaluate(pending?poll:start);
      if(result==='pending')pending=true;
      else if(result==='changed' || result==='away' || result==='missing value' || !result){
        // A normal navigation destroys the outgoing document. Never click
        // the same sidebar link again after its document has disappeared.
        if(action==='navigate' && pending)return {opened:true};
        if(!away)away=Date.now();
        if(Date.now()-away>=180000)return {error:'login'};
        pending=false;
      }else{
        let data;
        try{data=JSON.parse(result);}
        catch{throw failure('failed');}
        if(!data || typeof data!=='object' || Array.isArray(data))throw failure('failed');
        if(data.error==='unsupported')throw failure('unsupported');
        return data as Record<string,unknown>;
      }
      await delay(350);
    }
    return {error:'timeout'};
  }

  return {
    open,close,
    sidebar:()=>task('sidebar',randomUUID()),
    async read(url:string){
      const key=randomUUID();
      const result=await task('navigate',key,url);
      if(!result?.opened)return result;
      return task('read',key,url);
    },
  };
}
