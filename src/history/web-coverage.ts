import type {DatabaseSync} from '../sqlite.ts';
import {acceptsWebFile,webClients,webFileClients,webHistoryClients,type WebFileClient,type WebHistoryClient} from './clients.ts';
import {historyMessages} from './web-dates.ts';

export const chineseUI=()=>/^zh(?:-|$)/i.test(Intl.DateTimeFormat().resolvedOptions().locale);
export const webNames:Record<WebHistoryClient,string>={chatgpt:'ChatGPT',gemini:'Gemini',deepseek:'DeepSeek','doubao-web':'Doubao'};
export {webClients};
export const webZipSources:Record<WebFileClient,string>={
  chatgpt:'https://chatgpt.com/#settings/DataControls',gemini:'https://takeout.google.com/',deepseek:'https://chat.deepseek.com/',
};
export function deepseekExportSteps(zh:boolean){
  return zh?'点左下角头像 → 系统设置 → 数据管理。在「导出所有历史对话」一栏点「导出」，稍等片刻，按钮变成「下载」后点它保存 ZIP。已有「下载」按钮时可直接点击。':
    'Click your avatar at the bottom left, then open System Settings → Data Management. Under Export all conversations, click Export. Wait for the button to change to Download, then click it to save the ZIP. If Download is already available, click it directly.';
}
export const webName=(site:WebHistoryClient,chinese=chineseUI())=>chinese && site==='doubao-web'?'豆包':webNames[site];
export const webSource=(site:WebHistoryClient,chinese=chineseUI())=>webName(site,chinese)+(chinese?'（网页端）':' (Web)');
export type WebCoverage=Partial<Record<WebHistoryClient,{
  sessions:number;messages:number;dated:number;undated:number;partial:number;promptOnly:number;singleTurn:number;
  first:string|null;last:string|null;
}>>;

// Count only visible messages. A scan date or a browser download date is
// never evidence that a chat took place in a particular year.
export function webCoverage(db:DatabaseSync){
  const web:WebCoverage={};
  const rows=db.prepare(`
    SELECT harness,count(*) sessions,sum(total) messages,sum(undated) undated,
      sum(gaps<>'[]') partial,sum(instr(gaps,'"prompt-only"')>0) prompts,
      sum(instr(gaps,'"single-turn"')>0) turns,min(first) first,max(last) last
    FROM (
      SELECT s.harness,s.gaps,count(*) total,count(*)-count(m.at) undated,min(m.at) first,max(m.at) last
      FROM sessions s JOIN ${historyMessages(db)} m ON m.sid=s.id
      WHERE s.harness IN (${webHistoryClients.map(()=>'?').join(',')}) AND s.agent=0 AND m.side=0
      GROUP BY s.id
    ) GROUP BY harness`).all(...webHistoryClients);
  for(const row of rows){
    const iso=(ms:unknown)=>typeof ms==='number' && ms>0 && ms<=8640000000000000?new Date(ms).toISOString():null;
    web[row.harness as WebHistoryClient]={sessions:Number(row.sessions),messages:Number(row.messages),
      dated:Number(row.messages)-Number(row.undated),undated:Number(row.undated),partial:Number(row.partial),promptOnly:Number(row.prompts),singleTurn:Number(row.turns),
      first:iso(row.first),last:iso(row.last)};
  }
  return web;
}

export function webLabel(client:WebHistoryClient,web:WebCoverage){
  const data=web[client];
  if(!data)return webNames[client];
  const first=data.first?.slice(0,10),last=data.last?.slice(0,10);
  const dated=data.dated;
  if(chineseUI())return [webSource(client),dated+' / '+data.messages+' 条有日期',
    first===last?first:first+' 至 '+last,
    data.undated?data.undated+' 条无日期（不计入年度筛选）':'',
    data.promptOnly?data.promptOnly+' 条仅有提问':'',data.singleTurn?data.singleTurn+' 组单轮问答':'',
    data.partial>data.promptOnly+data.singleTurn?'可能不完整':''].filter(Boolean).join(' · ');
  return [webSource(client),dated+' / '+data.messages+' dated',data.messages+' messages indexed',
    first===last?first:first+' to '+last,
    data.undated?data.undated+' undated (excluded from date filters)':'',
    data.promptOnly?data.promptOnly+' prompt-only':'',data.singleTurn?data.singleTurn+' single-turn':'',
    data.partial>data.promptOnly+data.singleTurn?'partial':''].filter(Boolean).join(' · ');
}

export function webLines(web:WebCoverage){
  return webHistoryClients.filter(client=>web[client]).map(client=>webLabel(client,web));
}

export function webDateHelp(command:string,web:WebCoverage){
  const chinese=chineseUI();
  return webClients.filter(site=>acceptsWebFile(site) && web[site]?.undated).map(site=>{
    const label=site==='chatgpt'?'ChatGPT':'Gemini';
    const activity=site==='chatgpt'?(chinese?'ChatGPT 数据控制':'ChatGPT Data Controls'):'Google Takeout';
    if(command==='/cap')return chinese?'如需补充日期，可以从 '+activity+' 下载 ZIP 并让我导入。':
      'For dated records, download the ZIP from '+activity+' and ask me to import it.';
    return chinese?'如需补充日期，从 '+activity+' 下载官方导出，运行 '+command+' recall，选择 ZIP · '+label+'。':
      'For dated records, export from '+activity+', then run '+command+' recall and choose ZIP · '+label+'.';
  });
}

export function webImportHint(command:string,web:WebCoverage){
  const zh=chineseUI();
  const missing=webFileClients.filter(site=>!web[site]?.first);
  if(!missing.length)return '';
  if(command==='/cap'){
    const names=missing.map(site=>webNames[site]).join(' / ');
    const link=missing.includes('deepseek')?'\nDeepSeek · '+webZipSources.deepseek+' '+deepseekExportSteps(zh):'';
    return (zh?'还可导入 '+names+' 的网页记录。把官方 ZIP 的本机路径或附件发到这里即可，也可以稍后再加。':
      'You can also add '+names+' web chats. Share the official ZIP’s local path or attach it here, now or later.')+link;
  }
  const tips=[
    !web.chatgpt?.first && '  ChatGPT → Settings → Data Controls → Export Data (conversations.json)',
    !web.deepseek?.first && '  DeepSeek (Web) · '+webZipSources.deepseek+' '+deepseekExportSteps(false),
    !web.gemini?.first && '  Gemini → Google Takeout → My Activity → Gemini Apps (MyActivity.html or MyActivity.json for prompts only)',
  ].filter(Boolean);
  if(zh){
    const sources=[!web.chatgpt?.first && 'ChatGPT 数据控制',!web.gemini?.first && 'Google Takeout（Gemini）'].filter(Boolean);
    return [
      sources.length>0 && '可从 '+sources.join('、')+' 下载官方 ZIP。',
      !web.deepseek?.first && 'DeepSeek 网页版 · '+webZipSources.deepseek+' '+deepseekExportSteps(true),
      '无需解压，运行 '+command+' recall import "export.zip" 即可导入。',
    ].filter(Boolean).join('\n');
  }
  return tips.length?[
    'Optional · Add dated web chats on the device where you want to search.',
    ...tips,
    'Import the original ZIP directly with '+command+' recall import "<path to ZIP>".',
  ].join('\n'):'';
}
