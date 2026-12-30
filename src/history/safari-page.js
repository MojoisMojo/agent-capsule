// Only these standalone functions cross the Apple Events boundary. The
// extension's receiver, credentials and History store never enter the page.
import {captureChat,followChatLink,listChats,messageClock,needsVerification} from '../../integrations/browser/capture.js';
import {installLimitCheck} from '../../integrations/browser/limits.js';
import {followGeminiLink} from '../../integrations/browser/gemini.js';
import {observeSidebar} from '../../integrations/browser/revisions.js';

async function sidebar(key,site,{list,observe,verify}){
  const end=Date.now()+180000;
  const clock=key+'-sidebar';
  observe(site,clock);
  let result;
  try{
    while(Date.now()<end){
      const limit=window.capsuleSiteLimit();
      if(limit)return limit;
      if(!verify()){
        const ready=await list(null,null,true,null,'safari');
        if(ready?.hasSidebar && ready.count){
          result=await list(key,site+location.pathname.replace(/\/$/,''),false,null,'safari');
          return result || {error:'page'};
        }
      }
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    return {error:'login'};
  }finally{
    const items=result?.items || [];
    const stamps=window[clock]?.(items.map(item=>item.url));
    if(Array.isArray(stamps))items.forEach((item,i)=>{if(stamps[i])item.revision=stamps[i];});
  }
}

async function navigate(key,url,{list,chat,gemini,verify}){
  // Leave challenges to the person at the keyboard. A redirect may also
  // change the active Gemini account between scanning and opening a chat.
  const deadline=Date.now()+180000;
  while(verify()){
    if(Date.now()>=deadline)return {error:'login'};
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  if(location.origin+location.pathname.replace(/\/$/,'')===url)return {opened:true};
  if(location.origin==='https://chatgpt.com'){
    if(chat(url))return {opened:true};
  }else{
    const account=path=>/^\/u\/\d+\//.exec(path)?.[0];
    const allowed=()=>account(location.pathname)===account(new URL(url).pathname) &&
      !new URL(location.href).searchParams.has('authuser') && !verify();
    if(!allowed())return {error:'login'};
    // Some Gemini links have been scrolled out of a virtualized sidebar.
    const end=Date.now()+60000;
    let idle=0,previous=-1,rewind=true;
    while(Date.now()<end){
      const limit=window.capsuleSiteLimit();
      if(limit)return limit;
      const step=await list(null,null,true,url,null,rewind);
      if(!allowed())return {error:'login'};
      if(step?.error)return step;
      if(!step || step==='found')break;
      if(step.rewound)rewind=false;
      if(step.count!==previous || step.moved)idle=0;
      else if(++idle>=24)break;
      previous=step.count;
      await new Promise(resolve=>setTimeout(resolve,step.moved?120:350));
    }
    const old=[...document.querySelectorAll('user-query,model-response')].filter(el=>el.checkVisibility());
    window.capsulePreviousGeminiNodes=new WeakSet(old);
    window.capsulePreviousGemini=new Set(old.map(el=>el.parentElement?.id).filter(Boolean));
    if(gemini(url,key+'-activity'))return {opened:true};
  }
  location.assign(url);
  return {opened:true};
}

async function transcript(key,url,{capture,bind,verify}){
  const clock=key+'-message',activity=key+'-activity';
  const end=Date.now()+180000;
  let previous,started=Date.now();
  try{
    while(Date.now()-started<30000 && Date.now()<end){
      await new Promise(resolve=>setTimeout(resolve,700));
      const limit=window.capsuleSiteLimit();
      if(limit)return limit;
      if(verify()){started=Date.now();previous=undefined;continue;}
      const data=await capture(url);
      if(data.error==='size')return data;
      if(!data.messages){previous=undefined;continue;}
      const snapshot=JSON.stringify(data);
      if(snapshot===previous){
        bind(clock);
        return await capture(url,true,null,clock,activity);
      }
      previous=snapshot;
    }
    return {error:'unavailable'};
  }finally{
    for(const name of [clock,activity])document.dispatchEvent(new Event(name+'-stop'));
  }
}

// Safari's do JavaScript returns synchronously. Keep one short-lived result
// on this document and poll by a per-operation nonce. Navigation discards it.
function begin(id,site,key,target,run,install,tools){
  if(location.origin!==site || new URL(location.href).searchParams.has('authuser'))return 'changed';
  if(typeof Element.prototype.checkVisibility!=='function')return JSON.stringify({error:'unsupported'});
  const limit=install();
  if(limit)return JSON.stringify(limit);
  window[id]='pending';
  const finish=value=>{
    window[id]=JSON.stringify(value);
    setTimeout(()=>{delete window[id];},30000);
  };
  run(key,target,tools).then(finish).catch(()=>finish({error:'unavailable'}));
  return 'pending';
}

export function pageScript(action,id,site,key,url){
  const [run,tools]=action==='sidebar'?[sidebar,{list:listChats,observe:observeSidebar,verify:needsVerification}]:
    action==='navigate'?[navigate,{list:listChats,chat:followChatLink,gemini:followGeminiLink,verify:needsVerification}]:
    [transcript,{capture:captureChat,bind:messageClock,verify:needsVerification}];
  const args=[id,site,key,url || site].map(arg=>JSON.stringify(arg)).join(',');
  const functions=Object.entries(tools).map(([name,fn])=>name+':'+fn.toString()).join(',');
  return '('+begin+')('+args+','+run+','+installLimitCheck+',{'+functions+'})';
}

export function pollScript(id){
  return '(()=>{const k='+JSON.stringify(id)+';const result=window[k];if(result!=="pending")delete window[k];return result || "changed"})()';
}
