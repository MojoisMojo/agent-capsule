import {harnessCatalog,requireReceiver} from './harnesses/catalog.ts';
import {humanPreview,sessionTitle} from './desktop-text.ts';
import {existsSync,mkdirSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {createBundle,unbundle} from './bundle.ts';
import {restoreDestination} from './cli-paths.ts';
import {desktopRestore,type RegisterDsh} from './desktop-restore.ts';
import type {DshProfile} from './dsh-inbox.ts';
import {assertReceivingProject,captureReceivingProject} from './receiving-project.ts';
import {distill} from './distill.ts';
import {save} from './image.ts';
import {pullHub} from './static-hub.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,recentSessions,type DiscoveredSession} from './session-discovery.ts';
import type {Store} from './store.ts';
import {withStoreActivity} from './store-activity.ts';
import type {Harness} from './types.ts';

const userHome=()=>process.env.HOME || homedir();
const zh=()=>Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh');
function readablePath(path:string){
  const home=userHome();
  return (path.startsWith(home+'/')?'~'+path.slice(home.length):path).replace(/[\p{Cc}\p{Cf}]/gu,' ');
}
export function recentText(rows:DiscoveredSession[]):string{
  if(!rows.length)return zh()?'暂无已完成的可接力会话。':'No completed conversations found.';
  const time=new Intl.RelativeTimeFormat(zh()?'zh':'en',{numeric:'auto'});
  const lines=rows.map((r,i)=>{
    const minutes=Math.max(0,Math.floor((Date.now()-(r.updatedAtMs??r.completedAtMs))/60000));
    const age=minutes<60?time.format(-minutes,'minute'):minutes<1440?time.format(-Math.floor(minutes/60),'hour'):time.format(-Math.floor(minutes/1440),'day');
    return '['+(i+1)+'] '+harnessCatalog[r.harness].displayName+' · '+age+' · '+(r.firstMessage??basename(r.workspace))+' ('+readablePath(r.workspace)+')'+
      (r.skipped?'  skipped ('+r.skipped.replace(/[\p{Cc}\p{Cf}]/gu,' ')+')':'');
  });
  return [zh()?'最近可接力的会话':'Recent conversations',...lines,zh()?'输入 /cap grab 1 或 /cap grab "项目路径" 接着聊。':'Continue with /cap grab 1 or /cap grab "project path".'].join('\n');
}

// A number denotes the list shown in this conversation, even if a newer
// session arrives before the user selects it. Never resolve it by rescanning.
export class ChatSelections {
  private lists=new Map<string,DiscoveredSession[]>();
  companionHintShown=false;
  async recent(harness:Harness,id:string,read=recentSessions){
    const rows=await read({harness,id});
    this.remember(id,rows);
    return recentText(rows);
  }
  remember(id:string,rows:DiscoveredSession[]){
    this.lists.delete(id);
    if(this.lists.size>=128)this.lists.delete(this.lists.keys().next().value!);
    this.lists.set(id,rows);
  }
  select(id:string,input:string):DiscoveredSession|undefined{
    if(!/^[1-9]\d*$/.test(input))return;
    const selected=this.lists.get(id)?.[Number(input)-1];
    if(!selected)throw new Error('Run /cap sessions and choose a number from that list.');
    if(selected.skipped)throw new Error('Session skipped: '+selected.skipped);
    return selected;
  }
}

interface GrabOptions {
  selected?:DiscoveredSession;
  destinationWorkspace?:string;
  dshProfile?:DshProfile;
  pick?:string;
  availableTargetTools?:string[];
  currentId?:string;
  registerDsh?:RegisterDsh;
}

export function grab(store:Store,input:string,target:Harness,current:string,options:GrabOptions={}){
  requireReceiver(target);
  if(options.destinationWorkspace && !options.selected)throw new Error('Choose a conversation before selecting a destination project.');
  // An unreferenced local image must stay reachable until the receiver has
  // verified it and acknowledged its session, even if another process runs GC.
  return withStoreActivity(store.root,()=>grabActive(store,input,target,current,options));
}

async function grabActive(store:Store,input:string,target:Harness,current:string,options:GrabOptions){
  const path=resolve(current,input==='~'?userHome():input.startsWith('~/')?join(userHome(),input.slice(2)):input);
  const url=/^https?:\/\//i.test(input);
  const destination=options.destinationWorkspace?captureReceivingProject(resolve(current,options.destinationWorkspace),store.root):undefined;
  let workspace=current,image:string,attach=false;
  if(!options.selected && (url || /\.(capsule|agb)$/i.test(path) && statSync(path,{throwIfNoEntry:false})?.isFile())){
    if(options.pick)throw new Error('--pick selects a local session, not a shared capsule');
    image=url?(await pullHub(store,input)).image:(await unbundle(store,path)).image;
    attach=true;
  }else{
    const row=options.selected??await (async()=>{
      if(!existsSync(path)||!statSync(path).isDirectory())throw new Error('Choose a project folder or a .capsule file.');
      const root=realpathSync(path);
      const chosen=options.pick
        ? pickDiscovered((await discoverSessions(root)).filter(r=>r.harness!==target || r.id!==options.currentId),options.pick)
        : (await recentSessions(undefined,1,{workspace:root,excludeHarness:target}))[0];
      if(!chosen)throw new Error('No completed conversation from another harness in this project. Use /cap sessions -a to choose a session.');
      return chosen;
    })();
    assertSessionUnchanged(row);
    workspace=destination?.project??row.workspace;
    attach=workspace!==row.workspace;
    image=save(store,{harness:row.harness,workspace:row.workspace,session:row.session,record:row.record,workspaceMode:'none',localHandoff:!attach,statCache:false,
      workspaceAlias:row.association!=='runtime_workspace_roots' && row.nativeCwd!==row.workspace?row.nativeCwd:undefined,
      verifySelection:()=>assertSessionUnchanged(row)}).image;
  }
  let turns=0,title='';
  if(destination)assertReceivingProject(destination,store.root);
  const restored=await desktopRestore(store,image,target,workspace,attach?restoreDestination(image):undefined,true,{
    ...(attach?{attach:workspace,onConflict:'fail' as const}:{}),
    availableTargetTools:options.availableTargetTools,registerDsh:options.registerDsh,dshProfile:options.dshProfile,
    onViewMessage:msg=>{
      if(msg.role!=='user' || msg.capsuleCompactionContext===true)return;
      if(!title)title=sessionTitle(msg.content);
      const image=Array.isArray(msg.content) && msg.content.some(part=>part && typeof part==='object' && 'type' in part && (part.type==='image'||part.type==='input_image'));
      if(humanPreview(msg.content) || image)turns++;
    },
  });
  if('registration' in restored && restored.registration?.status==='failed')throw new Error(restored.registration.error??'Desktop import failed');
  return {image,restored,turns,title:title||basename(workspace)};
}

export function grabText(result:Awaited<ReturnType<typeof grab>>){
  const {restored,turns}=result,project=basename(restored.workspace);
  if('registration' in restored && restored.registration?.status==='queued')
    return zh()?'已排队，DSH 插件启动后会登记 '+project:'Queued for '+project+'. The receiving DSH plugin will register it when available.';
  if(restored.harness==='dsh'){
    return zh()?'✅ 已将「'+result.title+'」导入侧边栏工作区 '+readablePath(restored.workspace)+'（'+turns+' 轮）':
      '✅ Imported "'+result.title+'" into sidebar workspace '+readablePath(restored.workspace)+' ('+turns+' '+(turns===1?'turn':'turns')+')';
  }
  return zh()?project+' 已接入 '+harnessCatalog[restored.harness].displayName+'，含 '+turns+' 条用户消息。':
    project+' is ready in '+harnessCatalog[restored.harness].displayName+' · '+turns+' user messages.';
}

export async function exportChat(store:Store,image:string,project:string,filename?:string){
  const supplied=filename??(basename(project)||'conversation')+'-'+new Date().toISOString().replace(/[:.]/g,'-');
  if(!supplied.trim() || /[/\\\p{Cc}]/u.test(supplied) || supplied==='.' || supplied==='..')throw new Error('Choose a filename on your Desktop');
  const desktop=join(userHome(),'Desktop'),path=join(desktop,supplied.endsWith('.capsule')?supplied:supplied+'.capsule');
  const template=distill(store,image,{workspaceMode:'skeleton'});
  mkdirSync(desktop,{recursive:true,mode:0o700});
  await createBundle(store,template.image,path,undefined,{public:true,format:'capsule'});
  return (zh()?'分享审计通过，已导出 ':'Share audit passed. Exported ')+readablePath(path);
}
