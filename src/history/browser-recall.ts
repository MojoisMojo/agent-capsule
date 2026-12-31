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
      (zh?'需要网页聊天时，可在 5 分钟内打开链接，勾选 '+names+' 或查看 DeepSeek 等网站的 ZIP 导出步骤。':
        'Open this optional link within 5 minutes to select '+names+' or see how to export a ZIP from DeepSeek and other sites.') :
      (zh?'请在本机引导页确认 '+names+'，点「开始收集」。链接 5 分钟内有效。':
        'Review '+names+' in the browser guide and click Start collection. The link expires in 5 minutes.');
    return {browser,text:text+'\n'+browser.url};
  }catch(error){
    if(!plan.standby)throw error;
    const browserError=chineseUI()?'未能生成网页收集链接。请检查本机权限后重试。':
      'Could not create a web collection link. Check local permissions and retry.';
    return {browserError,text:browserError};
  }
}
