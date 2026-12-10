import {spawn} from 'node:child_process';
import {mkdirSync,readdirSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {grab} from './chat-pull.ts';
import {createBundle} from './bundle.ts';
import {resumeCommand,restoreDestination,storeDirectory,storePath} from './cli-paths.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {harnessCatalog,registeredHarnesses,type Harness} from './harnesses/catalog.ts';
import {hostLocation,executable} from './host-locations.ts';
import {save,type load} from './image.ts';
import {assertSessionUnchanged,discoverSessions,recentSessions,resolveWorkspace,type DiscoveredSession} from './session-discovery.ts';
import {Store} from './store.ts';

type Prompts=typeof import('@clack/prompts');
const chinese=()=>Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
const clean=(value:string,max=90)=>value.replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,max);
class Cancelled extends Error {}
async function answer<T>(pending:Promise<T>):Promise<Exclude<T,symbol>>{
  const value=await pending;
  if(typeof value==='symbol')throw new Cancelled();
  return value as Exclude<T,symbol>;
}

// Search the displayed discovery snapshot only. Typing never reads transcripts or rescans homes.
function matchesSession(search:string,row:DiscoveredSession):boolean{
  const harness=(row.harness+' '+harnessCatalog[row.harness].displayName).normalize('NFKC').toLowerCase();
  const project=row.workspace.normalize('NFKC').toLowerCase();
  const metadata=[row.firstMessage??'',project,harness].join(' ').normalize('NFKC').toLowerCase();
  return search.normalize('NFKC').toLowerCase().trim().split(/\s+/u).every(term=>
    term.startsWith('harness:')?harness.includes(term.slice(8)):
    term.startsWith('project:')?project.includes(term.slice(8)):metadata.includes(term));
}
const searchHint=()=>chinese()?'输入标题、工程或客户端名，例如 Pi':'Type a title, project or client, e.g. Pi';

export async function selectSession(rows:DiscoveredSession[],ui?:Prompts):Promise<DiscoveredSession|undefined>{
  ui??=await import('@clack/prompts');
  const ready=rows.filter(row=>!row.skipped);
  if(!ready.length)throw new Error(chinese()?'没有已完成的可迁移会话。请先完成一轮对话。':'No completed conversation is available. Finish a turn first.');
  const value=await ui.autocomplete({message:chinese()?'选择要继续的会话':'Which conversation would you like to continue?',
    placeholder:searchHint(),filter:(search,option)=>matchesSession(search,ready[option.value]),
    options:ready.map((row,index)=>({value:index,label:harnessCatalog[row.harness].displayName+' · '+clean(row.firstMessage||basename(row.workspace)),
      hint:clean(row.workspace,120)})),maxItems:8,output:process.stderr});
  return typeof value==='symbol'?undefined:ready[value];
}

async function target(ui:Prompts,allowExport:boolean):Promise<Harness|'export'>{
  const options:Array<{value:Harness|'export';label:string;hint?:string}>=registeredHarnesses.map(id=>{
    const location=hostLocation(id);
    return {value:id,label:harnessCatalog[id].displayName,
      hint:id==='antigravity'?(chinese()?'项目规则、技能和最多六条摘录；在新对话中使用':'Project rules, skills and up to six excerpts for a new chat'):
        location.binary||location.app?undefined:chinese()?'未找到启动程序；可准备会话，需安装后打开':'Launcher not found; prepare now and open after installing'};
  });
  if(allowExport)options.push({value:'export',label:chinese()?'保存为 .capsule 文件':'Save as a .capsule file'});
  return answer(ui.select({message:chinese()?'接下来在哪里继续？':'Where would you like to continue?',options,maxItems:6,output:process.stderr}));
}

async function destinationProject(ui:Prompts,current:string,source:string,rows:DiscoveredSession[]):Promise<string>{
  if(current===source)return source;
  const projects=[...new Set([current,source,...rows.map(row=>row.workspace)])];
  return answer(ui.select({message:chinese()?'选择接收会话的工程':'Which project should receive this conversation?',
    initialValue:current,options:projects.map(project=>({value:project,
      label:(project===current?(chinese()?'当前工程 · ':'Current project · '):project===source?(chinese()?'来源工程 · ':'Source project · '):'')+clean(basename(project)),
      hint:clean(project,180)})),maxItems:8,output:process.stderr}));
}

async function run(args:string[]):Promise<void>{
  const code=await new Promise<number>((complete,reject)=>{
    const child=spawn(process.execPath,[process.argv[1],...args],{stdio:'inherit',env:process.env});
    child.on('error',reject);child.on('close',code=>complete(code??1));
  });
  if(code!==0)throw new Error(chinese()?'操作未完成，请按上面的提示处理。':'The operation did not complete. Follow the message above.');
}

async function openCapsule(ui:Prompts,cwd:string,providedInput?:string){
  let selected=providedInput;
  if(selected===undefined){
    const files:string[]=[];
    const home=process.env.HOME||homedir();
    for(const directory of new Set([cwd,join(home,'Desktop'),join(home,'Downloads')])){
      if(!statSync(directory,{throwIfNoEntry:false})?.isDirectory())continue;
      try{
        for(const item of readdirSync(directory,{withFileTypes:true}))
          if(item.isFile()&&/\.(capsule|agb)$/i.test(item.name)&&files.length<40)files.push(join(directory,item.name));
      }catch(error){
        if(!['EACCES','EPERM'].includes((error as NodeJS.ErrnoException).code??''))throw error;
      }
    }
    const starter='https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/docs/samples/systems-paper-reviewer.capsule';
    const input=await answer(ui.select({message:chinese()?'选择胶囊':'Choose a capsule',options:[
      ...files.map(file=>({value:file,label:clean(basename(file)),hint:clean(dirname(file),100)})),
      {value:starter,label:chinese()?'试用：论文审阅工作流':'Try the paper reviewer workflow',hint:chinese()?'公开样例，从 URL 打开':'Public sample, opened from its URL'},
      {value:'paste',label:chinese()?'粘贴文件路径或公开链接':'Paste a file path or public URL'},
    ],maxItems:8,output:process.stderr}));
    selected=input==='paste'?(await answer(ui.text({message:chinese()?'文件路径或 HTTP(S) 链接':'File path or HTTP(S) URL',output:process.stderr,
      validate:value=>value?.trim()?undefined:chinese()?'请输入路径或链接':'Enter a path or URL'}))).trim():input;
  }
  const destination=await target(ui,false);
  if(!await answer(ui.confirm({message:(chinese()?'导入到当前工程：':'Import into this project: ')+clean(cwd,180),initialValue:true,output:process.stderr})))throw new Cancelled();
  // The existing open branch owns file/URL validation, overlays and recovery.
  const progress=ui.spinner({output:process.stderr});
  progress.start(chinese()?'正在打开胶囊…':'Opening the capsule…');
  let result:Recovery & {image:string;resume:string};
  try{
    result=await new Promise((complete,reject)=>{
      const child=spawn(process.execPath,[process.argv[1],'open','--attach',cwd,'--to',destination,'--json','--',selected],
        {stdio:['ignore','pipe','pipe'],env:process.env});
      let stdout='',stderr='';
      child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
      child.stdout.on('data',chunk=>stdout+=chunk);child.stderr.on('data',chunk=>stderr+=chunk);
      child.on('error',reject);
      child.on('close',code=>{
        if(code!==0){
          let message=stderr.trim();
          try{message=JSON.parse(message).error??message;}catch{/* Keep a non-JSON runtime error. */}
          reject(new Error(message||'Could not open the capsule.'));return;
        }
        try{complete(JSON.parse(stdout));}catch{reject(new Error('The import completed but its recovery output could not be read.'));}
      });
    });
    progress.stop(chinese()?'胶囊已打开。':'Capsule opened.');
  }catch(error){progress.stop(chinese()?'操作未完成。':'Operation did not complete.');throw error;}
  if(destination==='antigravity')ui.note(result.resume,chinese()?'项目规则、技能和最多六条历史摘录已挂载':'Project rules, skills and up to six history excerpts attached',{output:process.stderr});
  else await finish(ui,result,result.image,new Store(storePath()));
  ui.outro(chinese()?'完成。':'Done.',{output:process.stderr});
}

type Recovery=Pick<ReturnType<typeof load>,'harness'|'workspace'|'session'|'sessionId'|'codexHome'|'claudeHome'> & {
  registration?:{status:string};registrationReceipt?:string;codexIndex?:{status:string};attachReceipt?:unknown;
};
async function finish(ui:Prompts,recovery:Recovery,image:string,store:Store,title?:string){
  const command=recovery.harness==='dsh'?undefined:resumeCommand(recovery,image,store.root);
  const queued=recovery.registration?.status==='queued';
  const pending=recovery.codexIndex && recovery.codexIndex.status!=='indexed';
  ui.note(clean(recovery.workspace,200),chinese()?'目标工程':'Destination project',{output:process.stderr});
  if(queued)ui.log.warn(chinese()?'已排队；DSH 的 Capsule 插件运行后才会登记会话。':'Queued. The DSH Capsule plugin will register the conversation when running.',{output:process.stderr});
  else if(pending)ui.log.warn(chinese()?'会话已写入，列表登记尚未确认；可用下面的命令直接打开。':'Conversation written; listing is not confirmed. Open it with the command below.',{output:process.stderr});
  else ui.log.success(chinese()?'会话已准备好。':'Conversation prepared.',{output:process.stderr});
  if(command){
    ui.log.info(chinese()?'继续命令已含完整会话标识，可直接复制：':'Copy the complete continuation command:',{output:process.stderr});
    // Keep the shell command on one undecorated line so terminal selection also works.
    process.stdout.write(command+'\n');
  }
  else ui.note((chinese()?'在 DeepSeek Harness 中打开此工程，选择':'Open this project in DeepSeek Harness and select ')+(title?'“'+clean(title)+'”':chinese()?'新导入的会话。':'the newly imported conversation.'),chinese()?'从会话列表继续':'Continue from the conversation list',{output:process.stderr});
  const program=hostLocation(recovery.harness).binary;
  const launchable=program&&['pi','codex','claude'].includes(recovery.harness);
  const clipboard=process.platform==='darwin'?executable('pbcopy'):executable('wl-copy')||executable('xclip');
  const action=await answer(ui.select({message:chinese()?'下一步':'Next step',options:[
    ...(launchable?[{value:'open',label:chinese()?'现在打开目标客户端':'Open the destination now'}]:[]),
    ...(clipboard&&command?[{value:'copy',label:chinese()?'复制继续命令':'Copy the continuation command'}]:[]),
    {value:'done',label:chinese()?'完成，稍后继续':'Done; continue later'},
  ],output:process.stderr}));
  if(action==='copy'&&clipboard&&command){
    await new Promise<void>((complete,reject)=>{
      const child=spawn(clipboard,basename(clipboard)==='xclip'?['-selection','clipboard']:[],{stdio:['pipe','ignore','pipe']});
      child.on('error',reject);child.stdin.on('error',reject);child.on('close',code=>code===0?complete():reject(new Error('Could not access the clipboard. Copy the command printed above.')));child.stdin.end(command);
    });
  }
  if(action==='open'&&program){
    const env={...process.env};
    let args:string[];
    if(recovery.harness==='pi')args=['--session',recovery.session];
    else if(recovery.harness==='codex'){env.CODEX_HOME=recovery.codexHome;args=['resume',recovery.sessionId];}
    else {env.CLAUDE_CONFIG_DIR=recovery.claudeHome;args=['--resume',recovery.sessionId];}
    await new Promise<void>((complete,reject)=>{
      const child=spawn(program,args,{cwd:recovery.workspace,env,stdio:'inherit'});
      child.on('error',reject);child.on('close',code=>code===0?complete():reject(new Error('The destination client exited with an error. Your imported conversation is saved.')));
    });
  }
}

export async function runInteractive(options:{action?:'export'|'import';input?:string}={}){
  const ui=await import('@clack/prompts');
  let progress:ReturnType<Prompts['spinner']>|undefined;
  try{
    ui.intro(chinese()?'Agent Capsule · 选一条会话，接着做':'Agent Capsule · Pick a conversation. Keep working.',{output:process.stderr});
    const cwd=resolveWorkspace().workspace;
    if(options.action==='import'){await openCapsule(ui,cwd,options.input);return;}
    const [projectRows,recentRows]=await Promise.all([discoverSessions(cwd),recentSessions(undefined,50)]);
    const seen=new Set<string>();
    const rows=[...projectRows,...recentRows].filter(row=>{
      if(row.skipped)return false;
      const key=JSON.stringify([row.harness,row.workspace,row.id]);
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    // Keep the discovered object itself: its sealed fingerprint is checked at confirmation.
    if(options.action==='export'&&!rows.length)throw new Error(chinese()?'没有已完成的可保存会话。请先完成一轮对话。':'No completed conversation is available. Finish a turn first.');
    const source=await answer(ui.autocomplete({message:chinese()?'选择要继续的会话':'Which conversation would you like to continue?',
      placeholder:searchHint(),filter:(search,option)=>{
        const row=rows[Number(option.value)];
        if(row)return matchesSession(search,row);
        return search.toLowerCase().trim().split(/\s+/u).every(term=>(option.label??'').toLowerCase().includes(term));
      },options:[
      ...rows.map((row,index)=>({value:String(index),label:harnessCatalog[row.harness].displayName+' · '+clean(row.firstMessage||basename(row.workspace)),
        hint:clean(row.workspace,120)})),
      ...(options.action==='export'?[]:[
        {value:'import',label:chinese()?'打开 .capsule 文件或链接':'Open a .capsule file or URL'},
        {value:'setup',label:chinese()?'配置客户端':'Connect installed clients'},
      ]),
    ],maxItems:8,output:process.stderr}));
    if(source==='import'){await openCapsule(ui,cwd);return;}
    if(source==='setup'){
      if(!await answer(ui.confirm({message:chinese()?'为已安装客户端配置 Capsule 集成？':'Configure Capsule integrations for installed clients?',initialValue:true,output:process.stderr})))throw new Cancelled();
      await run(['setup']);
      ui.outro(chinese()?'完成。':'Done.',{output:process.stderr});return;
    }
    const row=rows[Number(source)];
    if(!row)throw new Error(chinese()?'没有已完成的可保存会话。请先完成一轮对话。':'No completed conversation is available. Finish a turn first.');
    const destination=options.action==='export'?'export':await target(ui,true);
    const destinationWorkspace=destination==='export'?row.workspace:await destinationProject(ui,cwd,row.workspace,rows);
    let output:string|undefined;
    if(destination==='export'){
      const home=process.env.HOME||homedir();
      const directory=await answer(ui.select({message:chinese()?'保存位置':'Save location',options:[
        {value:join(home,'Desktop'),label:chinese()?'桌面':'Desktop'},
        {value:cwd,label:chinese()?'当前目录':'Current directory'},
      ],output:process.stderr}));
      const name=(basename(row.workspace).replace(/[^\p{L}\p{N}._-]/gu,'-')||'session')+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.capsule';
      output=join(directory,name);
    }
    ui.note(harnessCatalog[row.harness].displayName+' · '+clean(row.firstMessage||basename(row.workspace))+'\n'+clean(row.workspace,200),chinese()?'来源':'Source',{output:process.stderr});
    if(destinationWorkspace!==row.workspace)ui.log.info(destination==='antigravity'
      ?(chinese()?'带入技能和最多六条历史摘录，来源工程文件会留在原处。':'Bring skills and up to six history excerpts. Source project files will stay in place.')
      :(chinese()?'带入会话历史和技能，来源工程文件会留在原处。':'Bring conversation history and skills. Source project files will stay in place.'),{output:process.stderr});
    const message=destination==='export'?(chinese()?'保存私人备份（包含工程文件）到：':'Save a private backup including project files to: ')+output:
      (chinese()?'在此工程中接给 ':'Continue in this project with ')+harnessCatalog[destination].displayName+' · '+clean(destinationWorkspace,150);
    if(!await answer(ui.confirm({message,initialValue:true,output:process.stderr})))throw new Cancelled();
    assertSessionUnchanged(row);
    const store=new Store(storeDirectory(undefined));
    progress=ui.spinner({output:process.stderr});progress.start(chinese()?'正在准备会话…':'Preparing the conversation…');
    if(destination==='export'||destination==='antigravity'){
      const saved=save(store,{harness:row.harness,session:row.session,workspace:row.workspace,workspaceMode:destination==='export'?'full':'none',
        localHandoff:destination!=='export',statCache:false,verifySelection:()=>assertSessionUnchanged(row),
        workspaceAlias:row.association!=='runtime_workspace_roots'&&row.nativeCwd!==row.workspace?row.nativeCwd:undefined});
      if(output){
        mkdirSync(dirname(output),{recursive:true});await createBundle(store,saved.image,output);
        progress.stop(chinese()?'已保存私人备份。':'Private backup saved.');
        ui.note(output,chinese()?'文件位置':'File location',{output:process.stderr});
        ui.log.info(chinese()?'包含会话和工程文件。公开分享前请先选轮并审计。':'Includes the conversation and project files. Select turns and audit before sharing.',{output:process.stderr});
      }else{
        const result=attachAntigravityWorkspace(store,saved.image,destinationWorkspace,restoreDestination(saved.image));
        progress.stop(chinese()?'项目上下文已挂载。':'Project context attached.');
        ui.note(result.resume,chinese()?'在 Antigravity 新对话中继续，使用项目规则、技能和最多六条摘录':'Continue in a new Antigravity chat with project rules, skills and up to six excerpts',{output:process.stderr});
      }
    }else{
      const result=await grab(store,row.workspace,destination,cwd,{selected:row,destinationWorkspace});
      progress.stop(chinese()?'交接已处理。':'Handoff processed.');
      await finish(ui,result.restored,result.image,store,result.title);
    }
    ui.outro(chinese()?'完成。':'Done.',{output:process.stderr});
  }catch(error){
    if(error instanceof Cancelled){progress?.stop();ui.cancel(chinese()?'已取消。':'Cancelled.',{output:process.stderr});return;}
    progress?.stop(chinese()?'操作未完成。':'Operation did not complete.');throw error;
  }
}
