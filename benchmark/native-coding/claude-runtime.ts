// The case worker runs inside srt. Only the official Claude executable performs
// tool actions. Its endpoint, home and temporary files belong to this trial.
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {claudeProjectDirectory} from '../../src/claude-transcript.ts';
import {rowsFromFile} from '../../src/session-io.ts';
import {corePath,helperPath,testSource,type CodingCase,type PlannedCall} from './cases.ts';

export const codingTools=['Read','Edit','Write','Bash'];

export function claudePlan(task:CodingCase,stage:'seed'|'continue',cwd:string):Array<PlannedCall|string> {
  const seed=stage==='seed', fn=seed?task.core:task.helper;
  const path=seed?corePath(task):helperPath(task), file_path=join(cwd,path);
  const bash=(command:string)=>({name:'Bash',args:{command,description:'Check the maintenance project'}});
  const steps:Array<PlannedCall|string>=[
    bash('git grep -n '+fn.name+' -- '+(seed?'src':'lib')),
    {name:'Read',args:{file_path}},
    {name:'Edit',args:{file_path,old_string:fn.broken,new_string:fn.repaired}},
  ];
  if(seed) steps.push(bash('git add '+path+' && git diff --cached --check && git diff --cached --stat'));
  else steps.push({name:'Write',args:{file_path:join(cwd,'tests/regression.test.mjs'),content:testSource(task,true)}},
    bash('bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat'));
  return [...steps,'Checkpoint operations completed.'];
}

export function createClaudeRuntime(job:any,cwd:string) {
  const home=job.recovery?.hostHome??join(job.directory,'home');
  const config=job.recovery?.claudeHome??join(home,'.claude');
  mkdirSync(config,{recursive:true});mkdirSync(home,{recursive:true});
  const id=job.recovery?.sessionId??randomUUID();
  const session=join(config,'projects',claudeProjectDirectory(cwd),id+'.jsonl');
  return {
    sessionFile:session,sessionId:id,claudeHome:config,hostHome:home,
    prompt(instruction:string){
      const list=codingTools.join(',');
      const result=spawnSync(job.runtime,['-p','--output-format','json','--model',job.anthropicModel??'claude-sonnet-4-6',
        '--tools',list,'--allowedTools',list,'--permission-mode','acceptEdits','--strict-mcp-config','--mcp-config','{"mcpServers":{}}',
        job.recovery?'--resume':'--session-id',id,instruction],{cwd,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,
        env:{PATH:process.env.PATH,HOME:home,TMPDIR:job.directory,CLAUDE_CODE_TMPDIR:job.directory,CLAUDE_CONFIG_DIR:config,
          ...(process.env.DEVELOPER_DIR?{DEVELOPER_DIR:process.env.DEVELOPER_DIR}:{}),
          ...(job.anthropicModel?{CLAUDE_CODE_MAX_OUTPUT_TOKENS:'4096',MAX_THINKING_TOKENS:'0'}:{}),
          ANTHROPIC_API_KEY:'loopback-test-only',ANTHROPIC_BASE_URL:job.providerURL.replace(/\/v1$/,''),
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1',TERM:'dumb'}});
      writeFileSync(join(job.directory,'claude-process.json'),JSON.stringify({code:result.status,stdout:result.stdout,stderr:result.stderr}));
      if(result.status!==0)throw new Error('Claude process failed: '+(result.error??result.stderr+' '+result.stdout).toString().slice(-1200));
    },
    snapshot(){
      const calls:any[]=[],results:any[]=[];
      if(existsSync(session))for(const row of rowsFromFile(session)){
        if(row.isSidechain || !Array.isArray(row.message?.content))continue;
        for(const block of row.message.content){
          if(row.type==='assistant' && block.type==='tool_use')calls.push({id:block.id,name:block.name,args:block.input});
          if(row.type==='user' && block.type==='tool_result')results.push({id:block.tool_use_id,isError:block.is_error===true,
            content:Array.isArray(block.content)?block.content:[{type:'text',text:String(block.content??'')}]});
        }
      }
      const file=join(job.directory,'http-requests.json');
      const request=existsSync(file)?JSON.parse(readFileSync(file,'utf8')).at(-1):undefined;
      return {calls,results,tools:(request?.tools??[]).map((t:any)=>({name:t.name,parameters:t.input_schema})),skills:[]};
    },dispose(){}
  };
}
