import {harnessHome} from '../harnesses/catalog.ts';
import {listMain,locator,readRoamHistory} from '../harnesses/pi-roam/source.ts';
import type {HistoryPath} from '../harnesses/pi-roam/durable.ts';
import {roamTarget} from '../harnesses/pi-roam/target.ts';
import {SessionChangedError} from '../session-io.ts';
import {collectHistory,type Source} from './collect.ts';
import type {collectionSelection} from './harness-scope.ts';
import type {SourceResult} from './read.ts';
import {digest,projectLabel,Transcript} from './messages.ts';

// Explicit profile scans never participate in default collection or SSH.
export function collectLocalRoam(selection:ReturnType<typeof collectionSelection>,workspace=process.cwd()){
  if(!selection.roam)throw new Error('Select Pi Roam explicitly for a local scan.');
  return collectHistory([],undefined,roamHistorySource(),workspace,selection.native,undefined,selection.office);
}

export function roamHistorySource(env=process.env):Source{
  const harness='pi-roam';
  const {instance}=roamTarget(harnessHome(harness,env),env);
  const profile=digest(harness,instance);
  return {name:'local',profiles:new Map([[harness,profile]]),*read():Generator<SourceResult>{
    let mains;
    try{mains=listMain(instance,true);}
    catch{yield {harness,reason:'unreadable-source'};return;}
    for(const main of mains){
      // A worker owns one History family even when setMain changes the
      // conversation. Still pin the exact selection while reading below.
      const id=digest(profile,locator(main.session).sessionId);
      try{
        const result=readRoamHistory(main.session);
        if(main.id!==result.id)throw new SessionChangedError();
        const project=projectLabel(result.workspace);
        function visible(path:HistoryPath,side=false){
          const out=new Transcript();
          for(const {entry,index,role,content,time} of path.lines)out.add(entry+':'+index,role,content,time,side);
          if(path.partial)out.gaps.add('visible-only');
          if(!side && result.partial)out.gaps.add('unsupported');
          return {messages:[...out.messages.values()],gaps:[...out.gaps]};
        }
        const current={harness,id,profile,...visible(result.current),...(project?{project}:{})} as const;
        let published=current.messages.length>0;
        if(published)yield current;
        for(const {key,path} of result.branches){
          const side=visible(path,true);
          if(!side.messages.length)continue;
          // Keep a zero-message parent only while a searchable fork needs
          // its stable ID. Never borrow an inherited prompt from the fork.
          if(!published){yield current;published=true;}
          yield {harness,id:digest('roam-branch',id,String(key)),profile,linkedParent:id,...side};
        }
      }catch(error){
        yield {harness,id,reason:error instanceof SessionChangedError?'changed':'unreadable-session'};
      }
    }
  }};
}
