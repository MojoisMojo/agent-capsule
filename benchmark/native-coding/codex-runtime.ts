// This adapter drives the official executable inside the case's srt process. All tools run in Codex.
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {rowsFromFile} from '../../src/session-io.ts';
import {runCodexTurn} from '../probes/codex-host.ts';
import type {CodingCase,PlannedCall} from './cases.ts';
import {corePath,helperPath,testSource} from './cases.ts';

export function codexPlan(task:CodingCase,stage:'seed'|'continue'):Array<PlannedCall|string> {
  const seed=stage==='seed',path=seed?corePath(task):helperPath(task),fn=seed?task.core:task.helper;
  const shell=(cmd:string)=>({name:'exec_command',args:{cmd}});
  const patch=(input:string)=>({name:'apply_patch',args:{input}});
  const result:Array<PlannedCall|string>=[shell('git grep -n '+fn.name+' -- '+(seed?'src':'lib')),shell('cat '+path),
    patch(['*** Begin Patch','*** Update File: '+path,'@@','-  '+fn.broken,'+  '+fn.repaired,'*** End Patch'].join('\n'))];
  if(seed)result.push(shell('git add '+path+' && git diff --cached --check && git diff --cached --stat'));
  else result.push(patch(['*** Begin Patch','*** Add File: tests/regression.test.mjs',...testSource(task,true).trimEnd().split('\n').map(line=>'+'+line),'*** End Patch'].join('\n')),
    shell('bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat'));
  return [...result,'Checkpoint operations completed.'];
}

export function createCodexRuntime(job:any,cwd:string) {
  const home=job.recovery?.codexHome??join(job.directory,'codex-home');
  let session:string|undefined=job.recovery?.session,sessionId:string|undefined=job.recovery?.sessionId;
  return {
    get sessionFile(){return session;},get sessionId(){return sessionId;},codexHome:home,
    async prompt(instruction:string){
      const r=await runCodexTurn({binary:job.runtime,home,cwd,endpoint:job.providerURL,prompt:instruction,resume:sessionId,model:'gpt-5.4'});
      session=r.session;sessionId=r.id;
    },
    snapshot(){
      const calls:any[]=[],results:any[]=[], names=new Map<string,string>();
      if(session)for(const row of rowsFromFile(session)){
        if(row.type!=='response_item')continue;
        const item=row.payload;
        if(item.type==='function_call'||item.type==='custom_tool_call'){
          names.set(item.call_id,item.name);
          calls.push({id:item.call_id,name:item.name,args:item.type==='function_call'?JSON.parse(item.arguments):{input:item.input}});
        }else if(item.type==='function_call_output'||item.type==='custom_tool_call_output'){
          const text=typeof item.output==='string'?item.output:JSON.stringify(item.output);
          results.push({id:item.call_id,name:names.get(item.call_id),isError:/Process exited with code (?!0\b)\d+|apply_patch verification failed|Failed to (?:find|read)/i.test(text),content:[{type:'text',text}]});
        }
      }
      const path=join(job.directory,'http-requests.json');
      const request=existsSync(path)?JSON.parse(readFileSync(path,'utf8')).at(-1):undefined;
      return {calls,results,tools:(request?.tools??[]).map((t:any)=>({name:t.name,parameters:t.parameters})),skills:[]};
    },dispose(){}
  };
}
