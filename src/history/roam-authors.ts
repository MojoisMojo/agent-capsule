import {mkdirSync,mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {capsuleHome} from '../capsule-paths.ts';
import {displayText} from '../cli-ui.ts';
import {sessionTitle} from '../desktop-text.ts';
import {listMain,locator,readRoamInputs} from '../harnesses/pi-roam/source.ts';
import {SessionChangedError} from '../session-io.ts';
import {collectHistory,type Source} from './collect.ts';
import {roamProfile} from './local.ts';
import {digest,historyTitle,Transcript} from './messages.ts';
import type {SourceResult} from './read.ts';
import {chineseUI} from './web-coverage.ts';

interface Speaker {id:string;name?:string;sessions:number;messages:number;undated:number}

// Explicit local selection is independent of the authenticated owner API.
// A nickname is only a hint in the list, never a selector or a stored label.
export async function recallRoamAuthor(selected?:string){
  const harness='pi-roam';
  const {instance,profile}=roamProfile();
  const speakers=new Map<string,Speaker>();
  let unattributed=0,partial=0;
  function* read():Generator<SourceResult>{
    let mains;
    try{mains=listMain(instance,true);}
    catch{yield {harness,reason:'unreadable-source'};return;}
    let matched=false;
    for(const main of mains){
      const id=digest(profile,locator(main.session).sessionId);
      let result;
      try{
        result=readRoamInputs(main.session);
        if(result.id!==main.id)throw new SessionChangedError();
      }catch(error){
        yield {harness,id,reason:error instanceof SessionChangedError?'changed':'unreadable-session'};
        continue;
      }
      unattributed+=result.unattributed;
      const out=new Transcript(),seen=new Set<string>();
      if(result.partial)out.gaps.add('visible-only');
      for(const {person,name,line} of result.inputs){
        const key=digest('roam-author',profile,person).slice(0,24);
        if(selected!==undefined && key!==selected)continue;
        const index=line.entry+':'+line.index;
        out.add(index,'user',line.content,line.date==='message'?line.time:null);
        const message=out.messages.get(index);
        if(!message)continue;
        if(selected===undefined){
          const speaker=speakers.get(key)??{id:key,sessions:0,messages:0,undated:0};
          speaker.messages++;
          if(message.time===null)speaker.undated++;
          if(!seen.has(key))speaker.sessions++;
          seen.add(key);
          if(name!==person)speaker.name??=historyTitle(name);
          speakers.set(key,speaker);
        }else{
          message.roam={speaker:'unknown',audience:'unknown',origin:'native',date:line.date};
        }
      }
      if(out.gaps.size)partial++;
      if(selected===undefined || !out.messages.size)continue;
      matched=true;
      // A shared sidebar label may describe somebody else's work.
      const messages=[...out.messages.values()];
      const title=historyTitle(sessionTitle(messages[0].text));
      yield {harness,id,profile,messages,gaps:[...out.gaps],...(title?{title}:{})};
    }
    if(selected!==undefined && !matched)yield {harness,reason:'no-visible-text'};
  }

  if(selected===undefined){
    let skipped=0;
    for(const row of read())if('reason' in row)skipped++;
    const authors=[...speakers.values()].sort((a,b)=>b.messages-a.messages || a.id.localeCompare(b.id));
    const status=skipped && !authors.length?'failed':skipped || partial?'partial':'complete';
    return {status,authors,unattributed,partial,skipped};
  }
  // Recap can read every session in index.sqlite, including retained rows.
  // A fresh home keeps both the index and the plaintext files single-author.
  const home=capsuleHome();
  mkdirSync(home,{recursive:true,mode:0o700});
  const isolated=mkdtempSync(join(home,'pi-roam-'));
  const source:Source={name:'local',profiles:new Map([[harness,profile]]),authorOnly:true,read};
  const receipt=await collectHistory([],isolated,source,process.cwd(),[]);
  return {...receipt,author:selected,unattributed};
}

export function roamAuthorText(result:Awaited<ReturnType<typeof recallRoamAuthor>>){
  const zh=chineseUI();
  if(result.authors)return [
    zh?'发言人 ID · 消息数 · 会话数 · 无日期消息数 · 显示名':'Speaker ID · messages · sessions · undated · display name',
    ...result.authors.map(a=>[a.id,a.messages,a.sessions,a.undated,displayText(a.name??'—')].join(' · ')),
    zh?'无法归属的发言 '+result.unattributed+'，不完整的会话 '+result.partial+'，跳过 '+result.skipped+' 个来源或会话':
      'Unattributed inputs '+result.unattributed+' · partial sessions '+result.partial+' · skipped sources or sessions '+result.skipped,
    result.authors.length?'cap recall --local --harness pi-roam --author <id>':zh?'没有找到可筛选的发言人。':'No eligible speakers found.',
  ].join('\n');
  const client=result.sources[0].clients['pi-roam'];
  return [
    result.status==='failed'?(zh?'未读到匹配的发言，请重新运行 --list-authors。':'No matching messages read. Run --list-authors again.'):
      (zh?'Recap 历史目录  ':'Recap History directory  ')+displayText(result.directory),
    result.status+' · '+(client?.messages??0)+(zh?' 条消息 · ':' messages · ')+(client?.sessions??0)+(zh?' 个会话':' sessions'),
    ...(result.unattributed?[zh?'已排除无法归属的发言 '+result.unattributed+' 条':'Unattributed inputs excluded: '+result.unattributed]:[]),
    ...(result.warnings??[]),
  ].join('\n');
}
