// Called from the desktop-pool gate with a running, isolated DSH plugin.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {codexRecord} from '../src/codex-rollout.ts';
import {shellWord} from '../src/cli-paths.ts';

export async function verifyCodexSkillWorkflows(home:string,project:string,
  registered:(id:string)=>Promise<boolean>){
  const shell=async(cmd:string,cwd=project)=>{
    const child=spawn('/bin/sh',['-c',cmd],{env:{...process.env,CODEX_THREAD_ID:id},cwd,stdio:['ignore','pipe','pipe']});
    const stdout=new Response(child.stdout as any).text(),stderr=new Response(child.stderr as any).text();
    const status=await new Promise((done,reject)=>{child.on('error',reject);child.on('close',done);});
    assert.equal(status,0,await stderr);return JSON.parse(await stdout);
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
  writeFileSync(join(project,'review.md'),'Keep the error bars.\n');
  const message=(role:string,text:string)=>codexRecord('response_item',{type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]});
  function openCaller(text:string,cmd:string){
    const records=[
      codexRecord('session_meta',{id,timestamp:now,cwd:project,cli_version:'0.166.0-alpha.6',history_mode:'paginated',source:'vscode',originator:'Codex Desktop'}),
      codexRecord('event_msg',{type:'task_started'}),message('user',input),
      codexRecord('event_msg',{type:'user_message',message:input,local_images:[]}),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'UserMessage',id:'u',content:[{type:'text',text:input,text_elements:[]}]}}),
      message('assistant','Checked against the spreadsheet.'),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'AgentMessage',id:'a',content:[{type:'Text',text:'Checked against the spreadsheet.'}]}}),
      codexRecord('event_msg',{type:'agent_message',message:'Checked against the spreadsheet.'}),
      codexRecord('event_msg',{type:'item_completed',thread_id:id,item:{type:'AgentMessage',id:'unreadable',content:[{type:'EncryptedContent',data:'opaque'}]}}),
      codexRecord('event_msg',{type:'task_complete'}),codexRecord('event_msg',{type:'task_started'}),message('user',text),
      codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'from-skill',arguments:JSON.stringify({cmd})}),
    ];
    writeFileSync(path,records.map(r=>JSON.stringify(r)+'\n').join(''));
  }
  writeFileSync(join(home,'.codex/config.toml'),'profile="work"\nmodel_provider="openai"\n[profiles.work]\nmodel_provider="team"\n');
  const outgoing=recipe('cap','eject');
  openCaller('$cap 把当前对话和工作区转去 DeepSeek Harness',outgoing);
  const intoDsh=await shell(outgoing);
  assert.equal(intoDsh.restored.registration.status,'registered');
  assert(await registered(intoDsh.restored.sessionId));
  const list=await shell(recipe('capsule','sessions'));
  const source=list.sessions.find((s:any)=>s.id===intoDsh.restored.sessionId && s.status==='ready');
  assert(source);assert.equal(source.harness,'dsh');
  const incoming=recipe('capsule','grab').replace('"/path/to/project"',shellWord(source.workspace)).replace('SESSION_ID',shellWord(source.id));
  const intoCodex=await shell(incoming);
  assert.equal(intoCodex.restored.workspace,project);
  assert.notEqual(intoCodex.restored.sessionId,id);
  const imported=readFileSync(intoCodex.restored.session,'utf8');
  const header=JSON.parse(imported.split('\n',1)[0]).payload;
  assert.equal(header.model_provider,'team');assert.equal(header.source,'cli');
  assert(imported.includes(input));assert(!imported.includes('$cap 把当前'));
  const save=recipe('cap','pack');
  openCaller('请用 Capsule 把本次对话保存到桌面',save);
  const {archive}=await shell(save);
  assert.equal(archive,join(home,'Desktop/my-work.capsule'));assert(existsSync(archive));
  const recipient=join(project,'student');mkdirSync(recipient);
  writeFileSync(join(recipient,'existing.md'),'My own notes.');
  const attach=recipe('capsule','open').replace('team-agent.capsule','my-work.capsule');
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
}
