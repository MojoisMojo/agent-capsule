import {desktopAvailable,launchBrowser,requireDesktop,type WebRange} from './browser-launch.ts';
import {defaultWebClients,type WebClient} from './clients.ts';
import {upgradeBrowserHistory} from './transfer.ts';
import {isHistoryBusy} from './browser-failure.ts';
import {chineseUI,webName} from './web-coverage.ts';

// An ordinary machine scan offers a link. Only an explicit web selection
// opens a browser. A headless "all" still collects every local reader.
export function browserPlan(sites:WebClient[],optional:boolean,range?:WebRange){
  if(!desktopAvailable()){
    if(!optional && sites.length)requireDesktop();
    return;
  }
  if(!sites.length && !optional)return;
  return {sites:sites.length?sites:defaultWebClients,range,standby:optional};
}

// Run only after the writer has released the History lock. A failed optional
// receiver must not hide a successful machine scan.
export async function startBrowser(plan:ReturnType<typeof browserPlan>){
  if(!plan)return {};
  try{
    // Another run may still be writing. A browser import will reconcile
    // old previews under its own lock, so the tab can start reading now.
    try{await upgradeBrowserHistory();}
    catch(error){if(!isHistoryBusy(error))throw error;}
    const browser=await launchBrowser(plan.sites,plan.range,plan.standby);
    const zh=chineseUI();
    const names=browser.sites.map(site=>webName(site,zh)).join(' / ');
    const text=plan.standby?
      (zh?'想收集 '+names+' 的网页聊天，点开以下链接即可。5 分钟内有效，不需要可以忽略。':
        'To include '+names+' web chats, open this optional link within 5 minutes.') :
      (zh?'请在本机浏览器完成 '+names+' 收集。链接 5 分钟内有效。':
        'Finish collecting '+names+' in your local browser. The link expires in 5 minutes.');
    return {browser,text:text+'\n'+browser.url};
  }catch(error){
    if(!plan.standby)throw error;
    const browserError=chineseUI()?'未能生成网页收集链接。请检查本机权限后重试。':
      'Could not create a web collection link. Check local permissions and retry.';
    return {browserError,text:browserError};
  }
}
