// Run from a benchmark worker inside the OS sandbox. The caller owns the loopback provider.
import {isolatedCodexDestination} from '../../src/codex-rollout.ts';
import {spawn} from 'node:child_process';
import {mkdirSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

export interface CodexTurn {
  binary:string; home:string; cwd:string; endpoint:string; prompt:string; resume?:string; model?:string;
}
export async function runCodexTurn(job:CodexTurn) {
  isolatedCodexDestination(job.home);
  mkdirSync(job.home,{recursive:true});
  if(!/^http:\/\/127\.0\.0\.1:\d+(?:\/[a-f0-9-]{36})?(?:\/v1)?$/.test(job.endpoint)) throw new Error('Benchmark requires a loopback provider');
  const config=[
    'model_provider = "fixture"', 'model = '+JSON.stringify(job.model??'gpt-5.4'),
    'approval_policy = "never"', 'sandbox_mode = "danger-full-access"',
    'check_for_update_on_startup = false','[features]','shell_snapshot = false',
    '[model_providers.fixture]','name = "Fixture"','base_url = '+JSON.stringify(job.endpoint),
    'wire_api = "responses"','requires_openai_auth = false','supports_websockets = false',
    'stream_max_retries = 0','request_max_retries = 0','[projects.'+JSON.stringify(job.cwd)+']','trust_level = "trusted"',
  ].join('\n');
  writeFileSync(join(job.home,'config.toml'),config+'\n',{mode:0o600});
  const temp=join(job.home,'tmp');mkdirSync(temp,{recursive:true});
  const args=['exec',...(job.resume?['resume']:[]),'--skip-git-repo-check','--json',...(job.resume?[job.resume]:[]),job.prompt];
  const child=spawn(job.binary,args,{cwd:job.cwd,env:{...process.env,CODEX_HOME:job.home,HOME:job.home,TMPDIR:temp,NO_PROXY:'localhost,127.0.0.1',no_proxy:'localhost,127.0.0.1'},stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',line='',id:string|undefined;
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',(data:string)=>{
    stdout=(stdout+data).slice(-64*1024);
    if(id)return;
    line+=data;
    let end:number;
    while((end=line.indexOf('\n'))>=0) {
      const item=line.slice(0,end);line=line.slice(end+1);
      try {const event=JSON.parse(item);if(event.type==='thread.started'){id=event.thread_id;line='';break;}} catch {}
    }
    if(line.length>65536)line='';
  });
  child.stderr.on('data',data=>stderr=(stderr+data).slice(-32*1024));
  const code=await new Promise<number|null>((done,reject)=>{child.on('error',reject);child.on('close',done);});
  if(code!==0)throw new Error('Codex exec failed: '+stderr+' '+stdout);
  if(!id)throw new Error('Codex did not report a thread ID');
  const logs=readdirSync(join(job.home,'sessions'),{recursive:true,encoding:'utf8'}).filter(name=>name.endsWith(id+'.jsonl'));
  if(logs.length!==1)throw new Error('Expected unique rollout for '+id);
  return {session:resolve(job.home,'sessions',logs[0]),id:id as string,events:stdout};
}

/** Encode exactly one native Responses API output_item (message, function_call, custom_tool_call). */
export function codexSse(item:Record<string,unknown>,sequence:number):Response {
  const response={id:'resp-'+sequence,object:'response',model:'gpt-5.4',output:[item],status:'completed',usage:{input_tokens:32,output_tokens:12,total_tokens:44}};
  const events=[{type:'response.created',response:{...response,status:'in_progress',output:[]}},
    {type:'response.output_item.added',output_index:0,item},{type:'response.output_item.done',output_index:0,item},
    {type:'response.completed',response}];
  return new Response(events.map(event=>'event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
}
