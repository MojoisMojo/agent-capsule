import {spawn} from 'node:child_process';
import {lstatSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {terminalAnswer,promptChoice} from './cli-confirm.ts';
import {byteSize} from './cli-progress.ts';
import {clip,displayText,theme,type Display} from './cli-ui.ts';
import {incompleteHosts,remoteSetupNotice,type HostList} from './history/hosts.ts';
import {defaultWebClients,webFileClients,isWebClient,type WebFileClient,localReaders,isProfileClient,officeName} from './history/clients.ts';
import {harnessCatalog} from './harnesses/catalog.ts';
import {desktopAvailable,webRanges,isWebRange,type WebRange} from './history/browser-launch.ts';
import {historyStatus} from './history/status.ts';
import {importHistory,transferText} from './history/transfer.ts';
import {chineseUI as zh,deepseekExportSteps,webZipSources as sites,webClients,webNames,webSource,type WebCoverage} from './history/web-coverage.ts';
import {rowNumbers} from './row-numbers.ts';

export function recallChoices(hosts:string[],web:WebCoverage,chinese=zh(),desktop=desktopAvailable()){
  const services=webFileClients.map(client=>{
    const row=web[client];
    const when=row?.last?.slice(0,10);
    const state=!row?(chinese?'导入官方 ZIP':'Import official ZIP'):
      when?(chinese?'已有记录，最近一条 ':'Latest indexed date ')+when:
      (chinese?'仅有无日期消息':'Only undated messages');
    return {label:'ZIP · '+webNames[client]+' · '+state,client};
  });
  // Append opt-in sites after file-only sources to preserve existing numbers.
  const local=localReaders.map(reader=>({reader,label:isProfileClient(reader)?officeName(reader,chinese):harnessCatalog[reader].displayName}));
  const browser=desktop?webClients.map(reader=>({reader,label:webSource(reader,chinese)})):[];
  return [...hosts.map(host=>({label:'SSH · '+host,host})),...services.filter(s=>isWebClient(s.client)),
    ...local,...browser.filter(s=>defaultWebClients.includes(s.reader)),...services.filter(s=>!isWebClient(s.client)),
    ...browser.filter(s=>!defaultWebClients.includes(s.reader))];
}

function defaultSources(choices:ReturnType<typeof recallChoices>){
  return choices.filter(entry=>'reader' in entry)
    .filter(({reader})=>!isWebClient(reader) || defaultWebClients.includes(reader));
}

export function recallSelection(choices:ReturnType<typeof recallChoices>,numbers:Iterable<number>){
  const hosts:string[]=[],web:WebFileClient[]=[],readers:string[]=[];
  for(const number of numbers){
    const choice=choices[number-1];
    if(!choice)throw new Error('Choose source numbers from the displayed list.');
    if('host' in choice)hosts.push(choice.host);
    else if('reader' in choice)readers.push(choice.reader);
    else web.push(choice.client);
  }
  // SSH, file imports and opt-in sites require an explicit selection.
  if(!readers.length){
    if(hosts.length)readers.push(...localReaders);
    else if(!web.length)for(const choice of defaultSources(choices))readers.push(choice.reader);
  }
  return {hosts,web,readers};
}

export function webRangeLabel(range:WebRange,chinese:boolean){
  if(range==='year')return chinese?'近一年':'Past year';
  if(range==='all')return chinese?'全部重读':'Re-read all';
  return chinese?'上次收集后（首次全部）':'Since last collection (all on first run)';
}

export async function selectRecallSources({hosts,incomplete}:HostList,view:Display,fixedRange?:WebRange,readCoverage=true){
  const output=process.stderr,chinese=zh();
  if(incomplete)output.write((chinese?'部分 SSH 配置无法读取，主机列表可能不完整。':incompleteHosts)+'\n');
  if(hosts.length)output.write((chinese?'所选 SSH 主机将按需安装或升级 Capsule 并运行 cap setup，可能下载独立的 Node.js 或 Bun 并更新 PATH。已有的更高版本将保留。':remoteSetupNotice)+'\n');
  const choices=recallChoices(hosts,readCoverage?historyStatus().web:{},chinese);
  const hasBrowser=(readers:string[])=>webClients.some(site=>readers.includes(site));
  const defaults=defaultSources(choices);
  const available=hasBrowser(defaults.map(entry=>entry.reader));
  const label=chinese?'网页范围':'Web range';
  let range:WebRange=fixedRange??'since';
  function selection(numbers:Iterable<number>){
    const picked=[...numbers];
    const result=recallSelection(choices,picked);
    return {...result,implicit:!picked.length,range:hasBrowser(result.readers)?range:undefined};
  }
  const names=defaults.map(entry=>entry.label).join(', ');
  const webHint=available ? (chinese?'默认附上网页收集链接，单独选择网站时打开浏览器。':
    'Use the optional web link or select a site to open the browser.') :
    (chinese?'请在有桌面的电脑收集网页聊天，或导入 ZIP 或 .hcapsule。':
    'Collect web chats on a desktop or import a ZIP or .hcapsule.');
  output.write((chinese?'默认来源 · ':'Default sources · ')+names+'\n'+
    (chinese?'回车开始。SSH 和 ZIP 只在勾选时使用。':'Enter starts collection. SSH and ZIP require selection. ')+webHint+'\n');
  const options=choices.map(({label},i)=>({value:i+1,label}));
  if(view.rich && (view.columns??0)>=40 && output.columns){
    const {AutocompletePrompt,CANCEL_SYMBOL}=await import('@clack/core');
    const {limitOptions}=await import('@clack/prompts');
    const colors=theme(view.color),start=choices.findIndex(c=>'reader' in c);
    // Tab narrows the default scope. Render the same effective set that
    // recallSelection sends to the collector, including implicit SSH readers.
    const selected=await promptChoice<number[]>(async signal=>{
      let searching=false;
      const picker=new AutocompletePrompt({
        output,signal,multiple:true,options:[...options.slice(start),...options.slice(0,start)],
        validate(value){
          if(searching && Array.isArray(value) && !value.length)return chinese?
            '按 Tab 勾选来源，或清空搜索后收集全部。':'Press Tab to select a source or clear the search to collect all.';
        },
        render(){
          if(this.state==='cancel')return '';
          const {readers,web,hosts:remote}=recallSelection(choices,this.selectedValues);
          const count=readers.length+web.length+remote.length;
          const summary=chinese?'已选 '+count+' 个来源':count+(count===1?' source selected':' sources selected');
          const implicit=!this.selectedValues.length;
          const browser=hasBrowser(readers);
          const scope=browser?label+' · '+webRangeLabel(range,chinese):'';
          if(this.state==='submit')return colors.ok('✓ '+summary+(scope?' · '+scope:''));
          const title=chinese?'选择来源':'Choose sources';
          const hint=chinese?'↑↓ 移动 · Tab 自选 · 回车开始 · Esc 退出':'↑↓ Move · Tab to toggle · Enter to start · Esc to exit';
          const rangeLine=!browser?[]:fixedRange?[scope]:[
            label+' '+(searching?'F2':'←→')+'  '+webRanges.map(value=>{
              const text=value==='since'?(chinese?'上次收集后':'Since last collection'):webRangeLabel(value,chinese);
              return value===range?colors.accent('['+text+']'):text;
            }).join('  '),
            ...(range==='since'?[colors.dim(chinese?'没有完整收集进度的网站首次收集全部。':
              'Sites without a full checkpoint start with all visible chats.')]:[]),
          ];
          const list=limitOptions({options:this.filteredOptions,cursor:this.cursor,output,maxItems:10,rowPadding:browser?7:5,
            style:(item,active)=>{
              const entry=choices[item.value-1];
              const mark=this.selectedValues.includes(item.value)?'[x]':
                'reader' in entry && readers.includes(entry.reader)?(chinese?'默认':'auto'):'[ ]';
              const line=(active?'> ':'  ')+mark+'  '+item.label;
              return active?colors.accent(line):line;
            }});
          return [colors.heading(title)+' · '+summary+(implicit?(chinese?'（默认来源）':' (default sources)'):''),
            (chinese?'搜索  ':'Search  ')+clip(displayText(this.userInput),output.columns-10),
            ...(list.length?list:[chinese?'无匹配来源':'No matching sources']),
            ...rangeLine,...(this.state==='error'?[colors.warn(this.error)]:[]),colors.dim(hint)].join('\n');
        },
      });
      picker.on('userInput',input=>{searching=!!input;});
      picker.on('key',(_,key)=>{
        // Leave cursor movement in the search field alone while editing.
        if(fixedRange || key.ctrl || key.meta || key.shift)return;
        if(key.name!=='f2' && (searching || (key.name!=='left' && key.name!=='right')))return;
        if(!hasBrowser(recallSelection(choices,picker.selectedValues).readers))return;
        const step=key.name==='left'?-1:1;
        range=webRanges[(webRanges.indexOf(range)+step+webRanges.length)%webRanges.length];
      });
      const result=await picker.prompt();
      return Array.isArray(result)?result:CANCEL_SYMBOL;
    });
    return selection(selected);
  }
  output.write(options.map(o=>o.value+'  '+o.label).join('\n')+'\n');
  if(available)output.write(fixedRange?label+' · '+webRangeLabel(fixedRange,chinese)+'\n':chinese?
    '网页范围可在编号后加 since（默认，上次收集后，首次全部）、year（近一年）或 all（全部重读）。\n':
    'After the numbers, optionally add since (default, all on first run), year (past year) or all (re-read all).\n');
  let answer=await terminalAnswer(chinese?'输入来源编号（例如 1,3），直接回车收集默认来源 ':
    'Add sources by number (1,3-5) or press Enter for defaults › ');
  // A bare "all" continues to mean all sources with the default policy.
  const suffix=available && /^(.*?)\s+([a-z]+)$/i.exec(answer);
  if(suffix){
    const value=suffix[2].toLowerCase();
    if(!isWebRange(value))throw new Error(chinese?'请选择 since、year 或 all。':'Choose since, year or all.');
    if(fixedRange && value!==fixedRange)throw new Error(chinese?'网页范围与命令行选项冲突。':'Conflicting web ranges.');
    range=value;
    answer=suffix[1];
  }
  const result=selection(answer && answer.toLowerCase()!=='all'?rowNumbers(answer.replace(/\s*[,，]\s*/g,','),'source'):[]);
  if(suffix && !result.range)throw new Error(chinese?'请先选择网页来源。':'Select a web source to use a web range.');
  return result;
}

// Match likely export names only after opt-in. Never inspect ZIP contents to
// guess the account or follow a link to another directory.
const patterns={
  chatgpt:/^(?:chatgpt|openai|[a-f0-9]{32,64}-\d{4}-\d\d-\d\d)[\w .()-]*\.zip$/i,
  deepseek:/^deepseek[\w .()-]*\.zip$/i,
  gemini:/^(?:takeout|gemini)[\w .()-]*\.zip$/i,
};
export function suggestedExports(client:WebFileClient,home=homedir()){
  const folder=join(home,'Downloads');
  try{
    if(!lstatSync(folder).isDirectory())return [];
    const matches=[];
    for(const name of readdirSync(folder)){
      if(!patterns[client].test(name))continue;
      const path=join(folder,name);
      const state=lstatSync(path,{throwIfNoEntry:false});
      if(state?.isFile() && state.size)matches.push({name,path,size:state.size,time:state.mtimeMs});
    }
    return matches.sort((a,b)=>b.time-a.time).slice(0,3);
  }catch{return [];}
}

export function droppedPath(input:string){
  let path=input.trim();
  if(/^&\s+['"]/.test(path))path=path.slice(1).trim();
  if(path.length>1 && (path[0]==='"'||path[0]==="'") && path.at(-1)===path[0])path=path.slice(1,-1);
  else if(process.platform!=='win32')path=path.replace(/\\([ ()])/g,'$1');
  if(!path.trim())throw new Error('Choose a file.');
  if(/^file:\/\//i.test(path))return fileURLToPath(path);
  return resolve(path.startsWith('~/')?join(homedir(),path.slice(2)):path);
}

// Only fixed HTTPS destinations, on explicit request, without invoking a shell.
function openSite(client:WebFileClient){
  const opener=process.platform==='darwin'?'open':process.platform==='win32'?'explorer.exe':'xdg-open';
  const child=spawn(opener,[sites[client]],{stdio:'ignore',detached:true});
  child.on('error',()=>process.stderr.write(sites[client]+'\n'));
  child.unref();
}

export async function guideWebImport(client:WebFileClient){
  const output=process.stderr,chinese=zh(),chat=client==='chatgpt';
  const remote=!desktopAvailable();
  output.write('\n'+webNames[client]+' · '+sites[client]+'\n');
  output.write((chinese?'如需登录，请在官网完成。':'If asked, sign in on the official site. ')+
    (client==='deepseek'?deepseekExportSteps(chinese):
    chat?(chinese?'设置 → 数据控制 → 导出数据，从邮件下载 ZIP。':'Settings → Data Controls → Export Data. Download the ZIP from your email.'):
      (chinese?'取消全选 → 我的活动 → Gemini 应用 → 创建导出，下载 ZIP。':'Deselect all → My Activity → Gemini Apps → Create export. Download the ZIP.'))+'\n');
  if(remote)output.write(chinese?'当前没有本机桌面，文件需要在运行 Cap 的机器上。\n':
    'No local desktop. Use a file on the computer running Capsule.\n');
  while(true){
    const files=suggestedExports(client);
    for(const [i,file] of files.entries())output.write((i+1)+'  '+file.name+' · '+byteSize(file.size)+' · '+
      new Date(file.time).toLocaleDateString()+'\n');
    const question=chinese?
      (files.length?'输入编号、':'')+'拖入 ZIP 或粘贴路径。'+(remote?'':'O 打开官网，')+'R 刷新，回车稍后再说 › ':
      (files.length?'Enter a number, drop':'Drop')+' a ZIP or paste a path. '+(remote?'':'O opens site, ')+'R refreshes, Enter skips › ';
    const answer=await terminalAnswer(question);
    if(!answer){
      output.write(webNames[client]+(chinese?' 已跳过。下载完成后运行 ':' skipped. Once downloaded, run ')+
        'cap recall import "export.zip" --harness '+client+'\n');
      return;
    }
    if(!remote && /^o$/i.test(answer)){openSite(client);continue;}
    if(/^r$/i.test(answer))continue;
    try{
      const path=/^\d+$/.test(answer)?files[Number(answer)-1]?.path:droppedPath(answer);
      if(!path)throw new Error('Choose a listed number.');
      const receipt=await importHistory(path,false,undefined,client);
      if(chinese){
        const {messages,skipped,duplicates,conflicts}=receipt;
        const row=receipt.web?.[client];
        output.write(webNames[client]+' · 新增 '+messages+' 条消息'+(skipped?'，跳过 '+skipped+' 条记录':'')+
          (duplicates?'，已有 '+duplicates+' 个会话':'')+(conflicts?'，保留原版本 '+conflicts+' 个':'')+'。\n');
        if(row)output.write('可按日期检索 '+(row.messages-row.undated)+' 条消息'+
          (row.undated?'，另有 '+row.undated+' 条无日期消息':'')+(row.promptOnly?'，'+row.promptOnly+' 条仅有提问':'')+
          (row.singleTurn?'，'+row.singleTurn+' 组单轮问答':'')+'。\n');
      }else output.write(transferText(receipt)+'\n');
      return;
    }catch(error){
      const reason=(error as NodeJS.ErrnoException).code==='ENOENT'?
        (chinese?'这台机器上找不到该文件。':'File not found on this computer.'):displayText((error as Error).message);
      output.write(reason+(chinese?' 请重试或回车跳过。':' Try again or press Enter to skip.')+'\n');
    }
  }
}
