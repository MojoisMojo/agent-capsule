import spawn from 'cross-spawn';
import {hostCommand} from '../../platform/command.ts';
import {createInterface} from 'node:readline';
import {executable} from '../../host-locations.ts';

export interface CodexIndexReceipt {
  status:'indexed'|'unavailable'|'pending';
  method:'app-server';
  message?:string;
  titleApplied?:boolean;
}

/** Repair the receiver's native index through its API, without resuming or
 * sending a turn. Current CLI pickers initially read SQLite, not loose files. */
export async function indexCodexSession(home:string,sessionId:string,cwd:string,title?:string):Promise<CodexIndexReceipt>{
  const binary=process.env.CAPSULE_CODEX_BIN || executable('codex');
  if(!binary)return {status:'unavailable',method:'app-server',message:'Codex CLI was not found. Install it or add it to PATH before using the resume command.'};
  const env:NodeJS.ProcessEnv={...process.env,CODEX_HOME:home};delete env.CODEX_THREAD_ID;
  // Listing history does not need connectors or model access. Do not trigger
  // codex_apps authentication while registering a locally restored session.
  const {command,cwd:directory}=hostCommand(binary);
  const child=spawn.spawn(command,['app-server','--listen','stdio://','--disable','apps'],{env,cwd:directory,stdio:['pipe','pipe','ignore']});
  let sequence=0,bytes=0,stopped:Error|undefined,stage='startup';
  const pending=new Map<number,{resolve:(value:unknown)=>void;reject:(error:Error)=>void}>();
  const fail=(error:Error)=>{stopped=error;for(const request of pending.values())request.reject(error);pending.clear();};
  const closed=new Promise<void>(resolve=>child.once('close',()=>{fail(new Error('Codex history reader stopped'));resolve();}));
  child.on('error',()=>fail(new Error('Could not start Codex history reader')));
  child.stdin.on('error',()=>fail(new Error('Codex history reader closed its input')));
  const lines=createInterface({input:child.stdout});
  child.stdout.on('data',(chunk:Buffer)=>{if((bytes+=chunk.length)>8*1024*1024){fail(new Error('Codex history response exceeded its limit'));child.kill();}});
  lines.on('line',line=>{
    let response;
    try{response=JSON.parse(line);}catch{fail(new Error('Invalid Codex history response'));return;}
    const request=pending.get(response.id);if(!request)return;
    pending.delete(response.id);
    // Never echo arbitrary native errors: they can include private config.
    if(response.error)request.reject(new Error('Codex rejected the history query ('+String(response.error.code)+')'));
    else request.resolve(response.result);
  });
  const deadline=setTimeout(()=>{fail(new Error('Codex history indexing timed out'));child.kill();},15000);
  function rpc<T>(method:string,params:unknown):Promise<T>{
    if(stopped)return Promise.reject(stopped);
    const id=++sequence;
    return new Promise<T>((resolve,reject)=>{
      pending.set(id,{resolve:value=>resolve(value as T),reject});
      child.stdin.write(JSON.stringify({id,method,params})+'\n');
    });
  }
  type Page={data:{id:string}[];nextCursor?:string|null};
  const indexed=async()=>{
    const page=await rpc<Page>('thread/list',{cwd,currentAccountOnly:true,includedThreadIds:[sessionId],useStateDbOnly:true});
    return page.data.some(thread=>thread.id===sessionId);
  };
  try{
    stage='initialize';
    await rpc('initialize',{clientInfo:{name:'capsule_history_index',version:'1'},capabilities:{experimentalApi:true}});
    child.stdin.write(JSON.stringify({method:'initialized'})+'\n');
    stage='thread/read';
    await rpc('thread/read',{threadId:sessionId,includeTurns:false});
    stage='thread/list';
    if(!await indexed()){
      let cursor:string|null|undefined;
      for(let page=0;page<64;page++){
        const listed=await rpc<Page>('thread/list',{cwd,limit:100,modelProviders:[],currentAccountOnly:false,useStateDbOnly:false,...(cursor?{cursor}:{})});
        if(listed.data.some(thread=>thread.id===sessionId))break;
        cursor=listed.nextCursor;if(!cursor)break;
      }
    }
    if(!await indexed())throw new Error('Codex has not indexed the imported interactive session');
    if(title){
      stage='thread/name/set';
      await rpc(stage,{threadId:sessionId,name:title});
      stage='thread/read';
      const result=await rpc<{thread:{name?:string}}>(stage,{threadId:sessionId,includeTurns:false});
      if(result.thread.name!==title)throw new Error('Codex did not confirm the imported title');
      return {status:'indexed',method:'app-server',titleApplied:true};
    }
    return {status:'indexed',method:'app-server'};
  }catch(error){
    const reason=error instanceof Error?error.message:'query failed';
    return {status:'pending',method:'app-server',message:'Codex history indexing is pending ('+stage+': '+reason+'). Open the imported session by its resume command.'};
  }finally{
    clearTimeout(deadline);lines.close();child.stdin.end();
    const stop=setTimeout(()=>child.kill(),1000);
    await closed;clearTimeout(stop);
  }
}
