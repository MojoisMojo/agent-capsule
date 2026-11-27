import {humanPreview} from './desktop-text.ts';
import {existsSync,mkdirSync,realpathSync,statSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename,join,resolve} from 'node:path';
import {createBundle,unbundle} from './bundle.ts';
import {restoreDestination} from './cli-paths.ts';
import {desktopRestore} from './desktop-restore.ts';
import {distill} from './distill.ts';
import {save} from './image.ts';
import {pullHub} from './static-hub.ts';
import {assertSessionUnchanged,discoverSessions,pickDiscovered,recentSessions,type DiscoveredSession} from './session-discovery.ts';
import type {Store} from './store.ts';
import type {Harness} from './types.ts';

const names={pi:'Pi',dsh:'DeepSeek Harness',codex:'Codex',claude:'Claude Code'};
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
    return '['+(i+1)+'] '+names[r.harness]+' · '+age+' · '+(r.firstMessage??basename(r.workspace))+' ('+readablePath(r.workspace)+')';
  });
  return [zh()?'最近可接力的会话':'Recent conversations',...lines,zh()?'输入 /cap grab 1 或 /cap grab "项目路径" 接着聊。':'Continue with /cap grab 1 or /cap grab "project path".'].join('\n');
}

// A number denotes the list shown in this conversation, even if a newer
// session arrives before the user selects it. Never resolve it by rescanning.
export class ChatSelections {
  private lists=new Map<string,DiscoveredSession[]>();
  async recent(harness:Harness,id:string){
    const rows=await recentSessions({harness,id});
    this.lists.delete(id);
    if(this.lists.size>=128)this.lists.delete(this.lists.keys().next().value!);
    this.lists.set(id,rows);return recentText(rows);
  }
  select(id:string,input:string):DiscoveredSession|undefined{
    if(!/^[1-9]\d*$/.test(input))return;
    const selected=this.lists.get(id)?.[Number(input)-1];
    if(!selected)throw new Error('Run /cap recent and choose a number from that list.');
    return selected;
  }
}

export async function grab(store:Store,input:string,target:Harness,current:string,
  options:{selected?:DiscoveredSession;pick?:string;availableTargetTools?:string[];currentId?:string}={}){
  const path=resolve(current,input==='~'?userHome():input.startsWith('~/')?join(userHome(),input.slice(2)):input);
  const url=/^https?:\/\//i.test(input);
  let workspace=current,image:string,attach=false;
  if(!options.selected && (url || /\.(capsule|agb)$/i.test(path) && statSync(path,{throwIfNoEntry:false})?.isFile())){
    if(options.pick)throw new Error('--pick selects a local session, not a shared capsule');
    image=url?(await pullHub(store,input)).image:(await unbundle(store,path)).image;
    attach=true;
  }else{
    const row=options.selected??await (async()=>{
      if(!existsSync(path)||!statSync(path).isDirectory())throw new Error('Choose a project folder, a .capsule file or a Hub URL.');
      const candidates=(await discoverSessions(realpathSync(path))).filter(r=>r.harness!==target || (options.pick && r.id!==options.currentId));
      const chosen=options.pick?pickDiscovered(candidates,options.pick):candidates.sort((a,b)=>(b.updatedAtMs??0)-(a.updatedAtMs??0))[0];
      if(!chosen)throw new Error('No completed conversation from another harness in this project. Use /cap recent to choose a session.');
      return chosen;
    })();
    assertSessionUnchanged(row);workspace=row.workspace;
    image=save(store,{harness:row.harness,workspace,session:row.session,
      workspaceAlias:row.association!=='runtime_workspace_roots' && row.nativeCwd!==workspace?row.nativeCwd:undefined,
      verifySelection:()=>assertSessionUnchanged(row)}).image;
  }
  const restored=await desktopRestore(store,image,target,workspace,attach?restoreDestination(image):undefined,true,{
    ...(attach?{attach:workspace,onConflict:'fail' as const}:{}),availableTargetTools:options.availableTargetTools});
  if('registration' in restored && restored.registration?.status==='failed')throw new Error(restored.registration.error??'Desktop import failed');
  const root=store.image(image);
  let turns=0;
  for(const key of root.view.messages){
    const msg=store.json<{role?:string;content?:unknown}>(key);
    if(msg.role==='user' && (humanPreview(msg.content) || Array.isArray(msg.content) && msg.content.some(part=>part?.type==='image' || part?.type==='input_image')))turns++;
  }
  return {image,restored,turns};
}

export function grabText(result:Awaited<ReturnType<typeof grab>>){
  const {restored,turns}=result,project=basename(restored.workspace);
  if('registration' in restored && restored.registration?.status==='queued')
    return zh()?'已排队，DSH 桌面插件启动后会登记 '+project:'Queued for '+project+'. The DSH Desktop plugin will register it when available.';
  return zh()?project+' 已接入 '+names[restored.harness]+'，含 '+turns+' 条用户消息。'+(restored.harness==='dsh'?'在左侧边栏点击会话即可继续。':''):
    project+' is ready in '+names[restored.harness]+' · '+turns+' user messages.'+(restored.harness==='dsh'?' Select it in the sidebar.':'');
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
