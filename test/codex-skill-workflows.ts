import {currentCaller,js} from './regression-corpus/RC-006-active-caller-multi-step-probe-and-retry/fixture.ts';
// Called from the desktop-pool gate with a running, isolated DSH plugin.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {codexRecord} from '../src/codex-rollout.ts';
import {shellWord} from '../src/cli-paths.ts';
import {Store,canonical} from '../src/store.ts';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import type {Json,RecordValue} from '../src/types.ts';

export async function verifyCodexSkillWorkflows(home:string,project:string,
  registeredHistory:(id:string)=>Promise<string>){
  const run=async(cmd:string,cwd=project,claudeId?:string)=>{
    const start=performance.now();
    const env={...process.env,CODEX_THREAD_ID:claudeId?undefined:id,
      CLAUDE_CODE_SESSION_ID:claudeId,CLAUDE_SESSION_ID:undefined};
    const child=spawn('/bin/sh',['-c',cmd],{env,cwd,stdio:['ignore','pipe','pipe']});
    const stdout=new Response(child.stdout as any).text(),stderr=new Response(child.stderr as any).text();
    const status=await new Promise((done,reject)=>{child.on('error',reject);child.on('close',done);});
    return {status,stdout:await stdout,stderr:await stderr,ms:performance.now()-start};
  };
  const shell=async(cmd:string,cwd=project)=>{
    const result=await run(cmd,cwd);
    assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
  };
  const skill=(alias:string)=>readFileSync(join(home,'.codex/skills',alias,'SKILL.md'),'utf8').split('\n');
  const recipe=(alias:string,command:string)=>{
    const line=skill(alias).find(line=>line.includes('/bin/cap') && line.includes(' '+command+' ') && line.endsWith(' --json'));
    assert(line,'Missing installed '+command+' template');return line;
  };
  const id=randomUUID(),now=new Date().toISOString();
  const path=join(home,'.codex/sessions/2026/11/26','rollout-skill-'+id+'.jsonl');
  const input='Recheck the estimate before submitting.';
  mkdirSync(project,{recursive:true});mkdirSync(join(home,'Desktop'),{recursive:true});
  writeFileSync(join(project,'package.json'),'{}');
  writeFileSync(join(project,'review.md'),'Keep the error bars.\n');
  const message=(role:string,text:string)=>codexRecord('response_item',{type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]});
  const response=(payload:RecordValue)=>codexRecord('response_item',payload);
  const shellCall=(key:string,cmd:string)=>response({type:'function_call',name:'exec_command',call_id:key,arguments:JSON.stringify({cmd})});
  function openCaller(text:string,tools:RecordValue[],chip?:string){
    const records=[
      codexRecord('session_meta',{id,timestamp:now,cwd:project,cli_version:'0.166.0-alpha.6',history_mode:'paginated',source:'vscode',originator:'Codex Desktop'}),
      codexRecord('event_msg',{type:'task_started'}),message('user',input),
      codexRecord('event_msg',{type:'user_message',message:input,local_images:[]}),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'UserMessage',id:'u',content:[{type:'text',text:input,text_elements:[]}]}}),
      message('assistant','Checked against the spreadsheet.'),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'AgentMessage',id:'a',content:[{type:'Text',text:'Checked against the spreadsheet.'}]}}),
      codexRecord('event_msg',{type:'agent_message',message:'Checked against the spreadsheet.'}),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'AgentMessage',id:'unreadable',content:[{type:'EncryptedContent',data:'opaque'}]}}),
      codexRecord('event_msg',{type:'task_complete'}),codexRecord('turn_context',{cwd:project,model:'gpt-6.2'}),
      codexRecord('event_msg',{type:'task_started'}),message('user',text),
      ...(chip?[codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'UserMessage',id:'chip-input',
        content:[{type:'text',text,text_elements:[]},{type:'skill',name:'cap',path:chip}]}}),
        message('user','<skill><name>cap</name><path>'+chip+'</path>\n'+readFileSync(chip,'utf8')+'\n</skill>')]:[]),...tools,
    ];
    writeFileSync(path,records.map(r=>JSON.stringify(r)+'\n').join(''));
  }
  writeFileSync(join(home,'.codex/config.toml'),'profile="work"\nmodel_provider="openai"\n[profiles.work]\nmodel_provider="team"\n');
  const outgoing=recipe('cap','move --harness codex');
  const chip=join(home,'.codex/skills/cap/SKILL.md');
  const prompt='[$cap]('+chip+') 把当前对话和工作区转去 DeepSeek Harness';
  const read='cat '+shellWord(chip);
  const probe=recipe('capsule','sessions').replace('--harness dsh','--harness codex');
  const bad=outgoing+' --fixture-typo';
  const cmd=currentCaller(project,outgoing);
  const toolResult=(key:string,result:Awaited<ReturnType<typeof run>>)=>response({type:'function_call_output',call_id:key,
    output:JSON.stringify({exit_code:result.status,output:result.stdout+result.stderr})});
  const log=(...events:RecordValue[])=>appendFileSync(path,events.map(r=>JSON.stringify(r)+'\n').join(''));
  openCaller(prompt,[shellCall('read-bound-skill',read)],chip);
  const readResult=await run(read);assert.equal(readResult.status,0);assert(readResult.stdout.includes(outgoing));
  log(toolResult('read-bound-skill',readResult),js('list-project-sessions',probe));
  const probeResult=await run(probe);assert.equal(probeResult.status,0,probeResult.stderr);
  assert(JSON.parse(probeResult.stdout).sessions.some((session:{id:string})=>session.id===id));
  log(toolResult('list-project-sessions',probeResult),js('incorrect-caller-option',bad));
  const failed=await run(bad);assert.notEqual(failed.status,0);assert((failed.stdout+failed.stderr).includes('--fixture-typo'));
  log(toolResult('incorrect-caller-option',failed),js('corrected-caller',cmd));
  const store=new Store(join(home,'.capsule/store'));
  async function checkReceipt(result:typeof failed,excluded:string[]){
    assert.equal(result.status,0,result.stderr+' '+result.stdout);
    const saved=JSON.parse(result.stdout);
    assert.equal(saved.restored.registration.status,'registered');
    const sidebarHistory=await registeredHistory(saved.restored.sessionId);
    const native=store.image(saved.image).native.map(part=>store.get(part).toString()).join('');
    for(const history of [native,sidebarHistory]){
      assert(history.includes(input));assert(history.includes('Checked against the spreadsheet.'));
      for(const marker of excluded)assert(!history.includes(marker),'Caller tail leaked '+marker);
    }
    return saved;
  }
  const codexRun=await run(cmd);
  const intoDsh=await checkReceipt(codexRun,[prompt,'read-bound-skill','list-project-sessions','incorrect-caller-option',
    'corrected-caller','--fixture-typo','--allow-active-caller-turn','<skill>']);
  const list=await shell(recipe('capsule','sessions'));
  const source=list.sessions.find((s:any)=>s.id===intoDsh.restored.sessionId && s.status==='ready');
  assert(source);assert.equal(source.harness,'dsh');
  const incoming=recipe('capsule','move SESSION_ID').replace('"PROJECT"',shellWord(source.workspace)).replace('SESSION_ID',shellWord(source.id));
  const intoCodex=await shell(incoming);
  assert.equal(intoCodex.restored.workspace,project);
  assert.notEqual(intoCodex.restored.sessionId,id);
  const imported=readFileSync(intoCodex.restored.session,'utf8');
  const header=JSON.parse(imported.split('\n',1)[0]).payload;
  assert.equal(header.model_provider,'team');assert.equal(header.source,'cli');
  assert(imported.includes(input));assert(!imported.includes('$cap 把当前'));
  const save=recipe('cap','save -t my-work --harness codex --allow-active-caller-turn -o').replace(' --json',' -w full --json');
  openCaller('请用 Capsule 把本次对话保存到桌面',[shellCall('from-skill',save)]);
  const {archive}=await shell(save);
  assert.equal(archive,join(home,'Desktop/my-work.capsule'));assert(existsSync(archive));
  const recipient=join(project,'student');mkdirSync(recipient);
  writeFileSync(join(recipient,'existing.md'),'My own notes.');
  const attach=recipe('capsule','load').replace('team-agent.capsule','my-work.capsule');
  const result=await shell(attach,recipient);
  assert.equal(result.restored.workspace,recipient);
  assert.equal(readFileSync(join(recipient,'existing.md'),'utf8'),'My own notes.');
  assert.equal(readFileSync(join(recipient,'review.md'),'utf8'),'Keep the error bars.\n');
  const history=readFileSync(result.restored.session,'utf8');
  const rows=history.trimEnd().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows[0].payload.model_provider,'team');
  assert.equal(rows[0].payload.history_mode,'legacy');
  assert.deepEqual(rows.filter(r=>r.payload.type==='user_message').map(r=>r.payload.message),[input]);
  assert.deepEqual(rows.filter(r=>r.payload.type==='agent_message').map(r=>r.payload.message),['Checked against the spreadsheet.']);
  assert(rows.every(r=>r.payload.thread_id===undefined || r.payload.thread_id===result.restored.sessionId));
  assert(history.includes(input));assert(!history.includes('保存到桌面'));
  // A receiver can pack the resulting file-backed thread and attach it again.
  const secondWorkspace=join(project,'second recipient');mkdirSync(secondWorkspace);
  const recapture=save.replace('--allow-active-caller-turn','--pick '+result.restored.sessionId)
    .replace('my-work.capsule','second.capsule');
  await shell(recapture,recipient);
  const second=await shell(attach.replace('my-work.capsule','second.capsule'),secondWorkspace);
  const twice=readFileSync(second.restored.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line).payload);
  assert.deepEqual(twice.filter(p=>p.type==='user_message').map(p=>p.message),[input]);
  assert.deepEqual(twice.filter(p=>p.type==='agent_message').map(p=>p.message),['Checked against the spreadsheet.']);
  assert(twice.every(p=>p.thread_id===undefined || p.thread_id===second.restored.sessionId));

  // Seed the closed turn with the request archive Claude records on an actual
  // API completion. An imported Claude file alone has no native requestRef.
  const claudeId=randomUUID(),userId=randomUUID(),assistantId=randomUUID(),requestId=randomUUID();
  const claudePool=join(home,'.claude/projects',claudeProjectDirectory(project));mkdirSync(claudePool,{recursive:true});
  const claudeFile=join(claudePool,claudeId+'.jsonl');
  const head={version:'2.1.332',cwd:project,isSidechain:false,sessionId:claudeId,timestamp:now};
  const user={role:'user',content:[{type:'text',text:input}]},shape={system:[],tools:[]},params={model:'fixture',max_tokens:100};
  const digest=(v:Json)=>createHash('sha256').update(canonical(v)).digest('hex');
  const closed=[
    {...head,type:'user',uuid:userId,parentUuid:null,message:user},
    {sessionId:claudeId,type:'api-request-shape',shape,shapeHash:digest(shape)},
    {sessionId:claudeId,type:'api-request-blob',message:user,hash:digest(user)},
    {sessionId:claudeId,type:'api-request',id:requestId,shapeHash:digest(shape),params,keep:0,tail:[digest(user)],cacheControl:[],
      requestDigest:digest({...shape,...params,messages:[user]})},
    {...head,type:'assistant',uuid:assistantId,parentUuid:userId,requestRef:requestId,apiBlockIndex:0,
      message:{id:'fixture-review',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'Checked against the spreadsheet.'}]}}
  ];
  writeFileSync(claudeFile,closed.map(row=>JSON.stringify(row)+'\n').join(''));
  let parent=assistantId;
  function append(role:'user'|'assistant',content:unknown){
    const uuid=randomUUID();
    const row={...head,type:role,uuid,parentUuid:parent,
      timestamp:new Date().toISOString(),message:{role,content,...(role==='assistant'?{stop_reason:'tool_use'}:{})}};
    appendFileSync(claudeFile,JSON.stringify(row)+'\n');parent=uuid;
  }
  const claudeSkill=join(home,'.claude/skills/capsule/SKILL.md'),docs=readFileSync(claudeSkill,'utf8');
  const callerDocs=docs.split('\n').find(line=>line.includes('/bin/cap') && line.includes(' save -t my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o ') && line.endsWith(' --json'));
  assert(callerDocs,'The installed Claude Skill needs a bound self-capture recipe');
  const flags=callerDocs.slice(callerDocs.indexOf('--harness'),callerDocs.indexOf(' -o '));
  const claudeCommand=outgoing.replace('--harness codex --allow-active-caller-turn',flags)+' 2>&1';
  const claudePrompt='用 Capsule 把本次审核交给 DeepSeek Harness';
  append('user',claudePrompt);
  append('assistant',[{type:'tool_use',name:'Read',id:'claude-read-skill',input:{file_path:claudeSkill}}]);
  append('user',[{type:'tool_result',tool_use_id:'claude-read-skill',content:docs}]);
  append('assistant',[{type:'tool_use',name:'Bash',id:'claude-eject',input:{command:claudeCommand}}]);
  const claudeRun=await run(claudeCommand,project,claudeId);
  await checkReceipt(claudeRun,[claudePrompt,'claude-read-skill','claude-eject','--allow-active-caller-turn']);
  return {codexToolMs:Math.round(codexRun.ms),claudeToolMs:Math.round(claudeRun.ms)};
}
