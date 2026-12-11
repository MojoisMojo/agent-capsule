import {spawn} from 'node:child_process';
import {accessSync,constants,mkdirSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {isIP} from 'node:net';
import {basename,dirname,isAbsolute,join,resolve} from 'node:path';
import {grab} from './chat-pull.ts';
import {createBundle} from './bundle.ts';
import {capsuleHome,resumeCommand,restoreDestination,storeDirectory,storePath} from './cli-paths.ts';
import {attachAntigravityWorkspace} from './harnesses/antigravity/attach.ts';
import {harnessCatalog,harnessHomes,registeredHarnesses,type Harness} from './harnesses/catalog.ts';
import {hostLocation,executable} from './host-locations.ts';
import {save,type load} from './image.ts';
import {assertSessionUnchanged,recentSessions,resolveWorkspace,type DiscoveredSession} from './session-discovery.ts';
import {Store} from './store.ts';
import {inside} from './paths.ts';
import {canonicalDirectory} from './worktree-roots.ts';
import {runBatchWizard} from './cli-batch.ts';
import {inspectSessionMigration} from './migration-preview.ts';
import {writeAtomic} from './integration-files.ts';
import {syncSSH,type TransferResult} from './ssh.ts';
import type {WorkspaceMode} from './workspace-mode.ts';
import {assertReceivingProject,captureReceivingProject} from './receiving-project.ts';

type Prompts=typeof import('@clack/prompts');
const chinese=()=>Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
const clean=(value:string,max=90)=>value.replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,max);
class Cancelled extends Error {}
async function answer<T>(pending:Promise<T>):Promise<Exclude<T,symbol>>{
  const value=await pending;
  if(typeof value==='symbol')throw new Cancelled();
  return value as Exclude<T,symbol>;
}

const normalize=(value:string)=>value.normalize('NFKC').toLowerCase();
const matches=(search:string,text:string)=>normalize(search).trim().split(/\s+/u).every(term=>text.includes(term));
const sessionTitle=(row:DiscoveredSession)=>row.title?.trim()||row.firstMessage||basename(row.workspace);
type Choice={value:string;label:string;hint?:string};
type SourceAction='import'|'setup';
interface BatchPick {batchRows:DiscoveredSession[]}

// Only this in-memory index is searched. Original discovery objects, including
// their sealed source fingerprints, stay intact through every filter and Back.
async function chooseSession(rows:DiscoveredSession[],ui:Prompts,actions:Choice[]=[],allowBatch=false,
  accept?:(row:DiscoveredSession)=>Promise<boolean>):Promise<DiscoveredSession|SourceAction|BatchPick>{
  if(!rows.length&&!actions.length)throw new Error(chinese()?'没有找到会话。':'No conversations were found.');
  const indexed=rows.map((row,index)=>({row,value:'session:'+index,title:sessionTitle(row),
    search:normalize([sessionTitle(row),row.firstMessage??''].join(' '))}));
  let client:Harness|undefined,project:string|undefined,title='',selected:string|undefined;
  const scoped=()=>indexed.filter(item=>(!client||item.row.harness===client)&&(!project||item.row.workspace===project));
  const visible=()=>scoped().filter(item=>matches(title,item.search));
  const allClients=()=>chinese()?'所有客户端':'All clients';
  const allProjects=()=>chinese()?'所有工程':'All projects';
  const allTitles=()=>chinese()?'所有标题':'All titles';
  const back=()=>chinese()?'返回会话列表':'Back to conversations';
  const chooseFacet=async(message:string,choices:Choice[],selected:string|undefined,all:string)=>{
    let previous='',unmatched=false,navigating=false;
    return answer(ui.autocomplete({message,initialValue:selected??choices[0]?.value??'all',
      validate:()=>unmatched&&!navigating?'No matches. Edit the search, or use arrow keys to choose All or Back.':undefined,
      placeholder:chinese()?'输入以搜索':'Type to search',filter:()=>true,options:function(){
        const query=this.userInput,found=choices.filter(choice=>matches(query,normalize(choice.value+' '+choice.label+' '+(choice.hint??''))));
        unmatched=!!query.trim()&&!found.length;navigating=this.isNavigating;
        if(query!==previous){
          previous=query;
          if(!found.some(choice=>choice.value===this.focusedValue))this.focusedValue=found[0]?.value??'all';
        }
        return [{value:'all',label:all},{value:'back',label:back()},...found];
      },maxItems:8,output:process.stderr}));
  };
  for(;;){
    const first=visible().find(item=>!item.row.skipped)??visible()[0];
    const source=await answer(ui.autocomplete({
      get message(){
        const found=visible(),unavailable=found.filter(item=>item.row.skipped).length;
        return (chinese()?'选择要继续的会话':'Which conversation would you like to continue?')+'\n'+
          (chinese()?'客户端：':'Client: ')+(client?harnessCatalog[client].displayName:allClients())+' · '+
          (chinese()?'工程：':'Project: ')+(project?clean(basename(project),45):allProjects())+'\n'+
          (chinese()?'标题：':'Title: ')+(title?clean(title,60):allTitles())+' · '+
          (chinese()?found.length+' 条会话':found.length+' conversation'+(found.length===1?'':'s'))+
          (unavailable?(chinese()?'（'+unavailable+' 条不可用）':' ('+unavailable+' unavailable)'):'');
      },
      initialValue:visible().some(item=>item.value===selected)?selected:first?.value??actions[0]?.value??'client',initialUserInput:title,
      placeholder:chinese()?'搜索标题或首句；也可单独筛选客户端和工程':'Search titles or first messages; Client and Project filter separately',filter:()=>true,
      options:function(){
        const changed=title!==this.userInput;title=this.userInput;
        const found=visible();
        if(changed&&!found.some(item=>item.value===this.focusedValue))this.focusedValue=(found.find(item=>!item.row.skipped)??found[0])?.value??'title';
        return [
          {value:'client',label:(chinese()?'客户端：':'Client: ')+(client?harnessCatalog[client].displayName:allClients())+' · '+(chinese()?'更改':'Change')},
          {value:'project',label:(chinese()?'工程：':'Project: ')+(project?clean(basename(project),45):allProjects())+' · '+(chinese()?'更改':'Change')},
          {value:'title',label:(chinese()?'标题：':'Title: ')+(title?clean(title,45):allTitles())+' · '+(chinese()?'更改':'Change')},
          {value:'reset',label:chinese()?'重置所有筛选':'Reset all filters'},
          ...found.map(item=>({value:item.value,label:(item.row.skipped?(chinese()?'不可用 · ':'Unavailable · '):'')+
            harnessCatalog[item.row.harness].displayName+' · '+clean(basename(item.row.workspace),40)+' · '+clean(item.title,80),hint:clean(item.row.workspace,item.row.workspace.length)})),
          ...(allowBatch&&found.length?[{value:'batch',label:'Move several matching conversations…'}]:[]),...actions,
        ];
      },maxItems:8,output:process.stderr}));
    if(source==='client'){
      const selected=await chooseFacet(chinese()?'按客户端筛选':'Filter by client',registeredHarnesses.filter(id=>rows.some(row=>row.harness===id))
        .map(id=>({value:id,label:harnessCatalog[id].displayName})),client,allClients());
      if(selected!=='back')client=selected==='all'?undefined:selected as Harness;
    }else if(source==='project'){
      const projects=[...new Set(indexed.filter(item=>!client||item.row.harness===client).map(item=>item.row.workspace))];
      const selected=await chooseFacet(chinese()?'按工程筛选':'Filter by project',projects.map(path=>({value:path,label:clean(basename(path)),hint:clean(path,path.length)})),project,allProjects());
      if(selected!=='back')project=selected==='all'?undefined:selected;
    }else if(source==='title'){
      let draft=title;
      const selected=await answer(ui.autocomplete({message:chinese()?'按标题或首句筛选':'Filter by title or first message',
        initialValue:title?'apply':'all',initialUserInput:title,placeholder:chinese()?'输入标题或首句中的词':'Type words from a title or first message',filter:()=>true,
        options:function(){
          if(draft!==this.userInput){draft=this.userInput;this.focusedValue=draft?'apply':'all';}
          const seen=new Set<string>();
          const titles=scoped().filter(item=>{
            if(!matches(draft,item.search)||seen.has(item.title))return false;
            seen.add(item.title);return true;
          });
          return [
            ...(draft?[{value:'apply',label:(chinese()?'使用搜索：':'Use title search: ')+clean(draft,80)}]:[]),
            {value:'all',label:allTitles()},{value:'back',label:back()},
            ...titles.map(item=>({value:item.value,label:clean(item.title),hint:item.row.title&&item.row.firstMessage?clean(item.row.firstMessage,100):undefined})),
          ];
        },maxItems:8,output:process.stderr}));
      if(selected==='all')title='';
      else if(selected==='apply')title=draft.trim();
      else if(selected!=='back')title=indexed.find(item=>item.value===selected)!.title;
    }else if(source==='reset'){client=undefined;project=undefined;title='';}
    else if(source==='batch')return {batchRows:visible().map(item=>item.row)};
    else if(source==='import'||source==='setup')return source;
    else{
      const row=indexed.find(item=>item.value===source)?.row;
      if(!row)continue;
      if(!row.skipped){
        selected=source;
        if(accept&&!await accept(row))continue;
        return row;
      }
      ui.note(clean(row.skipped,500),chinese()?'会话不可用':'Conversation unavailable',{output:process.stderr});
      await answer(ui.select({message:chinese()?'此会话无法导入':'This conversation cannot be imported',options:[{value:'back',label:back()}],output:process.stderr}));
    }
  }
}

export async function selectSession(rows:DiscoveredSession[],ui?:Prompts):Promise<DiscoveredSession|undefined>{
  ui??=await import('@clack/prompts');
  try{return await chooseSession(rows,ui) as DiscoveredSession;}
  catch(error){if(error instanceof Cancelled)return;throw error;}
}

async function target(ui:Prompts,allowExport:boolean,allowSSH:true):Promise<Harness|'export'|'ssh'|'back'>;
async function target(ui:Prompts,allowExport:boolean,allowSSH?:false):Promise<Harness|'export'>;
async function target(ui:Prompts,allowExport:boolean,allowSSH=false):Promise<Harness|'export'|'ssh'|'back'>{
  const options:Array<{value:Harness|'export'|'ssh'|'back';label:string;hint?:string}>=registeredHarnesses.map(id=>{
    const location=hostLocation(id);
    return {value:id,label:harnessCatalog[id].displayName,
      hint:id==='antigravity'?(chinese()?'项目规则、技能和最多六条摘录；在新对话中使用':'Project rules, skills and up to six excerpts for a new chat'):
        location.binary||location.app?undefined:chinese()?'未找到启动程序；可准备会话，需安装后打开':'Launcher not found; prepare now and open after installing'};
  });
  if(allowSSH)options.push({value:'back',label:chinese()?'返回会话列表':'Back to conversations',hint:'Keep Client, Project and Title filters'});
  if(allowExport)options.push({value:'export',label:chinese()?'保存为 .capsule 文件':'Save as a .capsule file'});
  if(allowSSH)options.push({value:'ssh',label:'Continue on another machine over SSH',hint:'Choose its client and receiving project'});
  return answer(ui.select({message:chinese()?'接下来在哪里继续？':'Where would you like to continue?',options,maxItems:allowSSH?8:6,output:process.stderr}));
}

async function migrationPreview(ui:Prompts,row:DiscoveredSession,destination:Harness){
  const progress=ui.spinner({output:process.stderr});progress.start('Inspecting migration differences…');
  try{
    await new Promise<void>(complete=>setImmediate(complete));
    const inspection=inspectSessionMigration(row,destination),counts=inspection.counts;
    progress.stop('Migration preview ready.');
    ui.note([
      `Current source messages: ${counts.messages} (host context: ${counts.hostContextMessages})`,
      `Historical tool calls / results: ${counts.toolCalls} / ${counts.toolResults}`,
      `Reasoning blocks: ${counts.readableReasoning} readable / ${counts.opaqueReasoning} opaque`,
      `Unsupported media / non-text blocks: ${counts.unsupportedMedia}`,
      `Selected native archive records: ${counts.rawArchiveRows??'unavailable'}`,
      'Native archive record counts are separate from current source messages.',
      ...inspection.differences.map(item=>`${item.count} ${item.code==='tools-history-only'?'tool kinds':item.code==='host-context-rebuilt'?'messages':'blocks'}: ${item.text}`),
    ].join('\n'),'Migration preview',{output:process.stderr});
  }catch(error){progress.stop('Migration preview failed.');throw error;}
}

interface SSHDestination {endpoint:string;project:string;target:Exclude<Harness,'antigravity'>;mode:WorkspaceMode}
const remoteProject=(value:string)=>isAbsolute(value)&&!/[\p{Cc}\p{Cf}]/u.test(value);
function sshEndpoint(value:string):boolean {
  try{
    const url=new URL(value),user=decodeURIComponent(url.username),host=url.hostname,literal=host.startsWith('[')&&host.endsWith(']')?host.slice(1,-1):'';
    return value.startsWith('ssh://')&&url.protocol==='ssh:'&&!url.password&&!url.search&&!url.hash&&
      (/^[a-z0-9][a-z0-9._-]*$/i.test(host)||isIP(literal)===6)&&(!user||/^[a-z0-9_][a-z0-9._-]*$/i.test(user))&&
      (!url.port||Number(url.port)>0)&&remoteProject(decodeURIComponent(url.pathname))&&!/[\p{Cc}\p{Cf}]/u.test(value);
  }catch{return false;}
}
function recentSSHDestination():SSHDestination|undefined {
  try{
    const value=JSON.parse(readFileSync(join(capsuleHome(),'interactive-ssh.json'),'utf8'));
    if(typeof value.endpoint==='string'&&sshEndpoint(value.endpoint)&&typeof value.project==='string'&&remoteProject(value.project)&&
      registeredHarnesses.includes(value.target)&&value.target!=='antigravity'&&['none','skeleton','full'].includes(value.mode))return value;
  }catch{/* Missing or obsolete defaults do not prevent a new destination. */}
}
async function sshHandoff(ui:Prompts,row:DiscoveredSession){
  const previous=recentSSHDestination();
  const endpoint=(await answer(ui.text({message:'SSH endpoint (ssh://[user@]host[:port]/absolute/store)',initialValue:previous?.endpoint,
    validate:value=>value&&sshEndpoint(value.trim())?undefined:'Enter an SSH endpoint with an absolute Capsule store path and no password.',output:process.stderr}))).trim();
  const project=(await answer(ui.text({message:'Absolute receiving project path on that machine',initialValue:previous?.project,
    validate:value=>value&&remoteProject(value.trim())?undefined:'Enter an absolute receiving project path.',output:process.stderr}))).trim();
  const destination=await answer(ui.select({message:'Which client should receive the conversation on that machine?',
    initialValue:previous?.target??(row.harness==='antigravity'?'pi':row.harness),
    options:registeredHarnesses.filter(id=>id!=='antigravity').map(id=>({value:id,label:harnessCatalog[id].displayName})),output:process.stderr}));
  const mode=await answer(ui.select({message:'Files to restore if the receiving project is new',initialValue:previous?.mode??'none',options:[
    {value:'none' as const,label:'Conversation history and skills only'},
    {value:'skeleton' as const,label:'Project instructions and skills'},
    {value:'full' as const,label:'Project files, instructions and skills',hint:'Uses the existing private-backup exclusions'},
  ],output:process.stderr}));
  ui.note(harnessCatalog[row.harness].displayName+' · '+clean(sessionTitle(row))+'\n'+clean(row.workspace,200),'Source on this machine',{output:process.stderr});
  ui.note(clean(endpoint,250)+'\n'+harnessCatalog[destination].displayName+' · '+clean(project,250)+
    '\nThe receiver uses its own profile, settings and installed client.'+
    '\nIf the receiving project already exists, attach only history and missing skills; preserve its project files.'+
    '\nNew project file scope: '+(mode==='none'?'history and skills only':mode==='skeleton'?'project instructions and skills':'project files, instructions and skills'),
    'Receiving machine and project',{output:process.stderr});
  await migrationPreview(ui,row,destination);
  if(!await answer(ui.confirm({message:'Migrate this conversation over SSH to the receiving project?',initialValue:true,output:process.stderr})))throw new Cancelled();
  assertSessionUnchanged(row);
  const store=new Store(storeDirectory(undefined)),progress=ui.spinner({output:process.stderr});progress.start('Preparing and migrating the conversation over SSH…');
  let restored:NonNullable<TransferResult['restored']>;
  try{
    const saved=save(store,{harness:row.harness,session:row.session,workspace:row.workspace,workspaceMode:mode,statCache:false,
      verifySelection:()=>assertSessionUnchanged(row),workspaceAlias:row.association!=='runtime_workspace_roots'&&row.nativeCwd!==row.workspace?row.nativeCwd:undefined});
    const transfer=await syncSSH(store,endpoint,saved.image,{into:project,target:destination,native:true});restored=transfer.restored!;
    progress.stop('SSH migration processed.');
  }catch(error){progress.stop('SSH migration did not complete.');throw error;}
  try{
    mkdirSync(capsuleHome(),{recursive:true,mode:0o700});
    writeAtomic(join(capsuleHome(),'interactive-ssh.json'),JSON.stringify({endpoint,project,target:destination,mode})+'\n');
  }catch{ui.log.warn('Migration completed, but the recent SSH destination could not be saved.',{output:process.stderr});}
  ui.note(harnessCatalog[restored.harness].displayName+' · '+clean(restored.workspace,250)+'\nNative status: '+restored.status+
    '\nApplied file scope: '+(restored.workspaceScope==='history-only'?'history and missing skills only':restored.workspaceScope==='unchanged'?'existing migration reused; target unchanged':mode==='none'?'history and skills only':mode==='skeleton'?'project instructions and skills':'project files, instructions and skills'),
    'Receiving result',{output:process.stderr});
  if(restored.status==='queued')ui.log.warn('Queued. Open the receiving DeepSeek Harness interface and its Capsule plugin to register the conversation.',{output:process.stderr});
  else if(restored.status==='pending')ui.log.warn('The receiving conversation was written; native listing is not yet confirmed.',{output:process.stderr});
  if(restored.launcher?.message)ui.log.info(restored.launcher.message,{output:process.stderr});
  if(restored.sshResume){ui.log.info('Run this command to continue on the receiving machine:',{output:process.stderr});process.stdout.write(restored.sshResume+'\n');}
  else if(restored.resume)ui.note(restored.resume,'Continue on the receiving machine',{output:process.stderr});
  await finishSSH(ui,endpoint,restored);
}

const clipboardProgram=()=>process.platform==='darwin'?executable('pbcopy'):executable('wl-copy')||executable('xclip');
async function copyCommand(command:string,clipboard:string){
  await new Promise<void>((complete,reject)=>{
    const child=spawn(clipboard,basename(clipboard)==='xclip'?['-selection','clipboard']:[],{stdio:['pipe','ignore','pipe']});
    child.on('error',reject);child.stdin.on('error',reject);child.on('close',code=>code===0?complete():reject(new Error('Could not access the clipboard. Copy the command printed above.')));child.stdin.end(command);
  });
}
async function openClient(program:string,args:string[],cwd:string,env:NodeJS.ProcessEnv,failure:string){
  await new Promise<void>((complete,reject)=>{
    const child=spawn(program,args,{cwd,env,stdio:'inherit'});
    child.on('error',reject);child.on('close',code=>code===0?complete():reject(new Error(failure)));
  });
}
async function finishSSH(ui:Prompts,endpoint:string,restored:NonNullable<TransferResult['restored']>){
  const command=restored.sshResume,clipboard=clipboardProgram(),ssh=executable('ssh');
  const action=await ui.select({message:'Next step on the receiving machine',initialValue:'done',options:[
    ...(command&&ssh&&restored.resume&&restored.launcher?.available?[{value:'open',label:'Open over SSH'}]:[]),
    ...(command&&clipboard?[{value:'copy',label:'Copy command'}]:[]),
    {value:'done',label:'Done; continue later'},
  ],output:process.stderr});
  const saved='The migrated conversation is saved on the receiving machine.';
  if(typeof action==='symbol'||action==='done'){ui.log.info(saved,{output:process.stderr});return;}
  try{
    if(action==='copy'&&command&&clipboard){await copyCommand(command,clipboard);ui.log.info('Continuation command copied.',{output:process.stderr});}
    if(action==='open'&&ssh&&restored.resume){
      const url=new URL(endpoint),host=url.hostname.startsWith('[')?url.hostname.slice(1,-1):url.hostname;
      const args=['-t',...(url.port?['-p',url.port]:[]),...(url.username?['-l',decodeURIComponent(url.username)]:[]),'--',host,restored.resume];
      await openClient(ssh,args,process.cwd(),process.env,'Could not open the receiving client over SSH.');
    }
  }catch(error){ui.log.warn((error instanceof Error?error.message:'The continuation action did not complete.')+' '+saved,{output:process.stderr});}
}

async function destinationProject(ui:Prompts,current:string,source:string,rows:DiscoveredSession[],forceChoice=false,
  sourceLabel=chinese()?'来源工程':'Source project'):Promise<string>{
  // Missing state directories still reserve their location. Resolve their existing
  // ancestors so a symlink cannot make HOME or a state parent look like a project.
  const physical=(path:string):string=>{
    const absolute=resolve(path),canonical=canonicalDirectory(absolute);
    if(canonical)return canonical;
    const parent=dirname(absolute);
    return parent===absolute?absolute:join(physical(parent),basename(absolute));
  };
  const home=process.env.HOME||homedir();
  const protectedRoots=[storePath(),join(home,'.gemini'),...registeredHarnesses.flatMap(id=>harnessHomes(id,process.env,home))].map(physical);
  const problem=(project:string):'directory'|'state'|undefined=>{
    try{
      if(!statSync(project).isDirectory())return 'directory';
      accessSync(project,constants.R_OK|constants.X_OK);
    }catch{return 'directory';}
    const canonical=canonicalDirectory(resolve(project));
    if(!canonical)return 'directory';
    if(protectedRoots.some(root=>inside(root,canonical)||inside(canonical,root)))return 'state';
  };
  const explain=(label:'current'|'source',reason:'directory'|'state')=>ui.log.warn(chinese()
    ?(label==='current'?'当前目录':sourceLabel)+(reason==='state'?'包含会话状态或胶囊存储，或位于其中。请选择独立的工程目录。':'不是可读取的工程目录。请选择其他工程。')
    :(label==='current'?'Current directory':sourceLabel)+(reason==='state'?' contains or is inside session or capsule state. Choose a separate project.':' is not a readable project directory. Choose another project.'),{output:process.stderr});
  const currentProblem=problem(current),sourceProblem=problem(source);
  if(currentProblem)explain('current',currentProblem);
  if(sourceProblem&&source!==current)explain('source',sourceProblem);
  if(!forceChoice&&!currentProblem&&!sourceProblem&&physical(current)===physical(source))return physical(source);
  const projects=[...new Set([current,source,...rows.map(row=>row.workspace)].filter(project=>!problem(project)).map(physical))];
  const browse=async()=>physical(await answer(ui.path({message:chinese()?'选择已有工程目录':'Choose an existing project directory',
    directory:true,initialValue:projects[0],validate:value=>{
      const reason=value?problem(value):'directory';
      return reason==='state'?(chinese()?'请选择独立于会话状态和胶囊存储的工程目录。':'Choose a project separate from session state and the capsule store.'):
        reason==='directory'?(chinese()?'请选择已有且可读取的工程目录。':'Choose an existing readable project directory.'):undefined;
    },output:process.stderr})));
  if(!projects.length)return browse();
  const selected=await answer(ui.select({message:chinese()?'选择接收会话的工程':'Which project should receive this conversation?',
    initialValue:!sourceProblem?physical(source):projects[0],options:[...projects.map(project=>({value:project,
      label:(project===physical(source)?sourceLabel+' · ':project===physical(current)?(chinese()?'当前工程 · ':'Current project · '):'')+clean(basename(project)),
      hint:clean(project,180)})),{value:'browse',label:chinese()?'选择其他工程目录':'Choose another project directory'}],maxItems:8,output:process.stderr}));
  return selected==='browse'?browse():selected;
}

async function run(args:string[]):Promise<void>{
  const code=await new Promise<number>((complete,reject)=>{
    const child=spawn(process.execPath,[process.argv[1],...args],{stdio:'inherit',env:process.env});
    child.on('error',reject);child.on('close',code=>complete(code??1));
  });
  if(code!==0)throw new Error(chinese()?'操作未完成，请按上面的提示处理。':'The operation did not complete. Follow the message above.');
}

async function cliJSON<T>(args:string[]):Promise<T>{
  return new Promise((complete,reject)=>{
    const child=spawn(process.execPath,[process.argv[1],...args],{stdio:['ignore','pipe','pipe'],env:process.env});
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
      try{complete(JSON.parse(stdout));}catch{reject(new Error('Could not read the capsule result.'));}
    });
  });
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
  let project=cwd,historyOnly=false,projectProof=captureReceivingProject(cwd,storePath());
  if(!await answer(ui.confirm({message:(chinese()?'导入到当前工程：':'Import into this project: ')+clean(cwd,180),initialValue:true,output:process.stderr})))throw new Cancelled();
  assertReceivingProject(projectProof,storePath());
  // Existing import commands validate the source once. Every attempt then uses
  // its immutable image, even if the selected file or URL changes while waiting.
  const preparation=ui.spinner({output:process.stderr});preparation.start('Reading the selected capsule…');
  let image:string;
  try{
    const imported=await cliJSON<{image:string}>(/^https?:\/\//.test(selected)
      ?['pull','--json','--',selected]:['bundle','unbundle','--json','--',selected]);
    if(!imported||typeof imported.image!=='string'||!/^[a-f0-9]{64}$/.test(imported.image))throw new Error('Could not identify the imported capsule.');
    image=imported.image;preparation.stop('Capsule source verified.');
  }catch(error){preparation.stop('Could not read the selected capsule.');throw error;}
  let result:Recovery & {image:string;resume:string};
  for(;;){
    assertReceivingProject(projectProof,storePath());
    const progress=ui.spinner({output:process.stderr});progress.start(chinese()?'正在打开胶囊…':'Opening the capsule…');
    try{
      result=await cliJSON(['load','--attach',project,'--to',destination,'--json',
        ...(historyOnly?['--on-conflict','skip-workspace']:[]),'--',image]);
      progress.stop(chinese()?'胶囊已打开。':'Capsule opened.');break;
    }catch(error){
      const conflict=error instanceof Error?/^Attach (?:file\/directory )?conflict: (.+)$/.exec(error.message):null;
      if(!conflict){progress.stop(chinese()?'操作未完成。':'Operation did not complete.');throw error;}
      progress.stop('Import paused; project files were not replaced.');
      ui.log.warn('A capsule file conflicts with this project: '+clean(conflict[1],160),{output:process.stderr});
      const action=await answer(ui.select({message:'Project files conflict. How would you like to continue?',
        initialValue:destination==='antigravity'?'project':'history',options:[
          ...(destination!=='antigravity'?[{value:'history',label:'History and missing skills only',hint:'Keep existing project files, rules and skills'}]:[]),
          {value:'project',label:'Choose another receiving project'},
          {value:'cancel',label:'Cancel; keep this project unchanged'},
        ],output:process.stderr}));
      if(action==='cancel')throw new Cancelled();
      if(action==='history'){
        historyOnly=true;ui.log.info('Attach history and missing skills only. Existing project files and rules will stay in place.',{output:process.stderr});continue;
      }
      const rows=await recentSessions(undefined,Number.POSITIVE_INFINITY,undefined,{includeSkipped:true});
      project=await destinationProject(ui,cwd,project,rows,true,chinese()?'已选接收工程':'Selected receiving project');
      projectProof=captureReceivingProject(project,storePath());historyOnly=false;
      if(!await answer(ui.confirm({message:(chinese()?'导入到当前工程：':'Import into this project: ')+clean(project,180),initialValue:true,output:process.stderr})))throw new Cancelled();
    }
  }
  if(destination==='antigravity')ui.note(result.resume,chinese()?'项目规则、技能和最多六条历史摘录已挂载':'Project rules, skills and up to six history excerpts attached',{output:process.stderr});
  else await finish(ui,result,result.image,new Store(storePath()));
  ui.outro(chinese()?'完成。':'Done.',{output:process.stderr});
}

type Recovery=Pick<ReturnType<typeof load>,'harness'|'workspace'|'session'|'sessionId'|'codexHome'|'claudeHome'|'piHome'> & {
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
  const clipboard=clipboardProgram();
  const action=await ui.select({message:chinese()?'下一步':'Next step',options:[
    ...(launchable?[{value:'open',label:chinese()?'现在打开目标客户端':'Open the destination now'}]:[]),
    ...(clipboard&&command?[{value:'copy',label:chinese()?'复制继续命令':'Copy the continuation command'}]:[]),
    {value:'done',label:chinese()?'完成，稍后继续':'Done; continue later'},
  ],output:process.stderr});
  const saved=chinese()?'导入的会话已保存。':'Your imported conversation is saved.';
  if(typeof action==='symbol'||action==='done'){ui.log.info(saved,{output:process.stderr});return;}
  try{
    if(action==='copy'&&clipboard&&command){
      await copyCommand(command,clipboard);
      ui.log.info(chinese()?'已复制继续命令。':'Continuation command copied.',{output:process.stderr});
    }
    if(action==='open'&&program){
      const env={...process.env};
      let args:string[];
      if(recovery.harness==='pi'){if(recovery.piHome)env.PI_CODING_AGENT_DIR=recovery.piHome;args=['--session',recovery.session];}
      else if(recovery.harness==='codex'){env.CODEX_HOME=recovery.codexHome;args=['resume',recovery.sessionId];}
      else {env.CLAUDE_CONFIG_DIR=recovery.claudeHome;args=['--resume',recovery.sessionId];}
      await openClient(program,args,recovery.workspace,env,'Could not open the destination client.');
    }
  }catch(error){
    ui.log.warn((error instanceof Error?error.message:'The continuation action did not complete.')+' '+saved,{output:process.stderr});
    if(command)ui.log.info(chinese()?'可使用上面的继续命令稍后打开。':'Use the continuation command printed above to continue later.',{output:process.stderr});
  }
}

export async function runInteractive(options:{action?:'export'|'import';input?:string}={}){
  const ui=await import('@clack/prompts');
  let progress:ReturnType<Prompts['spinner']>|undefined;
  try{
    ui.intro(chinese()?'Agent Capsule · 选一条会话，接着做':'Agent Capsule · Pick a conversation. Keep working.',{output:process.stderr});
    const cwd=resolveWorkspace().workspace;
    if(options.action==='import'){await openCapsule(ui,cwd,options.input);return;}
    progress=ui.spinner({output:process.stderr});progress.start(chinese()?'正在查找会话…':'Finding conversations…');
    const snapshot=await recentSessions(undefined,Number.POSITIVE_INFINITY,undefined,{includeSkipped:true});
    progress.stop(chinese()?'会话查找完成。':'Conversations found.');progress=undefined;
    const seen=new Set<string>();
    const currentRows=snapshot.filter(row=>row.workspace===cwd).sort((a,b)=>Number(!!a.skipped)-Number(!!b.skipped)||b.completedAtMs-a.completedAtMs||a.id.localeCompare(b.id));
    const rows=[...currentRows,...snapshot.filter(row=>row.workspace!==cwd)].filter(row=>{
      const key=JSON.stringify([row.harness,row.workspace,row.id]);
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    // Keep the discovered object itself: its sealed fingerprint is checked at confirmation.
    if(options.action==='export'&&!rows.length)throw new Error(chinese()?'没有已完成的可保存会话。请先完成一轮对话。':'No completed conversation is available. Finish a turn first.');
    const selectedTarget:{destination:Harness|'export'|'ssh'}={destination:'export'};
    const source=await chooseSession(rows,ui,options.action==='export'?[]:[
        {value:'import',label:chinese()?'打开 .capsule 文件或链接':'Open a .capsule file or URL'},
        {value:'setup',label:chinese()?'配置客户端':'Connect installed clients'},
      ],options.action!=='export',options.action==='export'?undefined:async()=>{
        const selected=await target(ui,true,true);
        if(selected==='back')return false;
        selectedTarget.destination=selected;return true;
      });
    if(source==='import'){await openCapsule(ui,cwd);return;}
    if(source==='setup'){
      if(!await answer(ui.confirm({message:chinese()?'为已安装客户端配置 Capsule 集成？':'Configure Capsule integrations for installed clients?',initialValue:true,output:process.stderr})))throw new Cancelled();
      await run(['setup']);
      ui.outro(chinese()?'完成。':'Done.',{output:process.stderr});return;
    }
    if('batchRows' in source){
      const code=await runBatchWizard(ui,source.batchRows,sourceProject=>destinationProject(ui,cwd,sourceProject,rows),async(result,manifest)=>{
        const ready=result.items.filter(item=>item.recovery&&['succeeded','already-migrated','pending','queued'].includes(item.status));
        if(!ready.length)return;
        const choice=await ui.select({message:'Open one of the migrated conversations?',initialValue:'done',options:[
          {value:'done',label:'Done; continue later'},...ready.map(item=>({value:item.key,label:clean(sessionTitle(manifest.items.find(source=>source.key===item.key)!.source))})),
        ],maxItems:8,output:process.stderr});
        if(typeof choice==='symbol'||choice==='done')return;
        const selected=ready.find(item=>item.key===choice)!;
        await finish(ui,selected.recovery!,selected.image!,new Store(storeDirectory(undefined)),sessionTitle(manifest.items.find(item=>item.key===choice)!.source));
      });
      ui.outro(code===0?'Batch migration finished.':code===130?'Cancelled.':'Batch saved. Review the results above.',{output:process.stderr});return;
    }
    const row=source;
    if(!row)throw new Error(chinese()?'没有已完成的可保存会话。请先完成一轮对话。':'No completed conversation is available. Finish a turn first.');
    const destination=selectedTarget.destination;
    if(destination==='ssh'){await sshHandoff(ui,row);ui.outro('Done.',{output:process.stderr});return;}
    let destinationWorkspace=destination==='export'?row.workspace:await destinationProject(ui,cwd,row.workspace,rows);
    let projectProof=destination==='export'?undefined:captureReceivingProject(destinationWorkspace,storePath());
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
    ui.note(harnessCatalog[row.harness].displayName+' · '+clean(sessionTitle(row))+'\n'+clean(row.workspace,200),chinese()?'来源':'Source',{output:process.stderr});
    const explainScope=()=>ui.log.info(destination==='antigravity'
      ?(chinese()?'带入技能和最多六条历史摘录，来源工程文件会留在原处。':'Bring skills and up to six history excerpts. Source project files will stay in place.')
      :(chinese()?'带入会话历史和技能，来源工程文件会留在原处。':'Bring conversation history and skills. Source project files will stay in place.'),{output:process.stderr});
    if(destinationWorkspace!==row.workspace)explainScope();
    if(destination!=='export'&&destination!=='antigravity')await migrationPreview(ui,row,destination);
    if(destination==='export'){
      if(!await answer(ui.confirm({message:(chinese()?'保存私人备份（包含工程文件）到：':'Save a private backup including project files to: ')+output,initialValue:true,output:process.stderr})))throw new Cancelled();
    }else for(;;){
      const choice=await answer(ui.selectKey({
        message:(chinese()?'在此工程中接给 ':'Continue in this project with ')+harnessCatalog[destination].displayName+' · '+clean(destinationWorkspace,150),
        initialValue:'y',options:[
          {value:'y',label:chinese()?'是，在此工程继续':'Yes; continue here'},
          {value:'p',label:chinese()?'选择其他接收工程':'Choose another receiving project'},
          {value:'n',label:chinese()?'否，取消':'No; cancel'},
        ],output:process.stderr}));
      if(choice==='n')throw new Cancelled();
      if(choice!=='p')break;
      destinationWorkspace=await destinationProject(ui,cwd,row.workspace,rows,true);
      projectProof=captureReceivingProject(destinationWorkspace,storePath());
      if(destinationWorkspace!==row.workspace)explainScope();
    }
    assertSessionUnchanged(row);
    if(projectProof)assertReceivingProject(projectProof,storePath());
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
