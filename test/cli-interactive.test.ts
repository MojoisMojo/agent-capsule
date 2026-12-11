import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {shellWord} from '../src/cli-paths.ts';
import {selectSession} from '../src/cli-interactive.ts';
import {nativeSessionFiles,type DiscoveredSession} from '../src/session-discovery.ts';

const cli=resolve(import.meta.dir,'../lib/cli.js');
const probe=resolve(import.meta.dir,'cli-pty-probe.py');
const node=process.env.CAPSULE_NODE24??process.env.AGENT_GO_NODE24??Bun.which('node')??process.execPath;
const question='Which conversation would you like to continue?';
const destination='Where would you like to continue?';
const projectQuestion='Which project should receive this conversation?';
const sshNext='Next step on the receiving machine';
type Step={wait:string;keys:string;appendPath?:string;assertEmptyDirectories?:string[];copyFile?:{from:string;to:string};replaceDirectory?:{path:string;moveTo:string;target?:string}};
const control=(up:number)=>'\x1b[A'.repeat(up)+'\r';
function sourceFilters(client:string,project:string,title='alpha'):Step[]{
  return [{wait:question,keys:control(4)},{wait:'Filter by client',keys:client+'\r'},
    {wait:question,keys:control(3)},{wait:'Filter by project',keys:project+'\r'},
    {wait:question,keys:title},{wait:'1 conversation',keys:'\r'}];
}

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-terminal-')));
  const home=join(root,'home'),project=join(root,"reviewer's project"),bin=join(root,'bin'),state=join(home,'.codex','sessions','2025','01','01');
  for(const directory of [home,project,bin,state])mkdirSync(directory,{recursive:true});
  const env={HOME:home,TMPDIR:root,PATH:bin+':'+process.env.PATH,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',TERM:'xterm-256color',
    CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi','agent'),DSH_HOME:join(home,'.dsh'),
    CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini','antigravity'),CAPSULE_HOME:join(root,'capsule-home'),
    CAPSULE_TEST_LAUNCH:join(root,'launched.json'),CAPSULE_TEST_CLIPBOARD:join(root,'clipboard.txt'),GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
  const git=spawnSync('git',['init','-q',project],{env,encoding:'utf8'});
  if(git.status!==0)throw new Error(git.stderr);
  writeFileSync(join(project,'AGENTS.md'),'Use only this synthetic project.\n');
  const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  for(let index=0;index<2;index++){
    const timestamp='2025-01-0'+(2-index)+'T00:00:00.000Z',text='Review synthetic '+(index?'Beta':'Alpha')+' evidence.';
    const rows=[
      {type:'session_meta',payload:{id:ids[index],timestamp,cwd:project,originator:'codex_exec',cli_version:'0.135.0',source:'exec'}},
      {type:'event_msg',payload:{type:'task_started'}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}},
      {type:'event_msg',payload:{type:'user_message',message:text,local_images:[]}},
      {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Synthetic evidence checked.'}]}},
      {type:'event_msg',payload:{type:'task_complete',last_agent_message:'Synthetic evidence checked.'}},
    ];
    writeFileSync(join(state,'rollout-'+index+'.jsonl'),rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n');
  }
  writeFileSync(join(bin,'pi'),'#!/usr/bin/env python3\nimport json, os, sys\nwith open(os.environ["CAPSULE_TEST_LAUNCH"], "w") as f: json.dump({"args": sys.argv[1:], "cwd": os.getcwd()}, f)\n',{mode:0o755});
  const clipboard='#!/usr/bin/env python3\nimport os, sys\nwith open(os.environ["CAPSULE_TEST_CLIPBOARD"], "w") as f: f.write(sys.stdin.read())\n';
  for(const name of ['pbcopy','wl-copy','xclip'])writeFileSync(join(bin,name),clipboard,{mode:0o755});
  const run=(steps:Step[],args:string[]=[],httpArchive?:string,cwd=project)=>{
    const child=spawnSync('python3',[probe],{input:JSON.stringify({argv:[node,cli,...args],cwd,env,steps,httpArchive}),encoding:'utf8',timeout:20000});
    if(child.status!==0)throw new Error(child.stderr||child.stdout);
    return JSON.parse(child.stdout) as {code:number;transcript:string;httpRequests:number};
  };
  const unwritten=()=>{
    expect(existsSync(env.CAPSULE_HOME)).toBe(false);
    for(const name of ['.agentcapsule','.capsule','.agent-go'])expect(existsSync(join(home,name))).toBe(false);
    expect(existsSync(env.PI_CODING_AGENT_DIR)).toBe(false);
  };
  return {root,home,project,env,ids,run,unwritten,close:()=>rmSync(root,{recursive:true,force:true})};
}

const importConflict='Project files conflict. How would you like to continue?';
function conflictingCapsule(f:ReturnType<typeof fixture>){
  const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
  const shared=join(f.project,'.agents','skills','shared-review','SKILL.md'),missing=join(f.project,'.agents','skills','source-only','SKILL.md');
  for(const path of [shared,missing]){mkdirSync(resolve(path,'..'),{recursive:true});writeFileSync(path,'# Source skill\n');}
  writeFileSync(join(f.project,'business.txt'),'Source business files.\n');
  const archive=join(f.root,'full-backup.capsule');
  const saved=spawnSync(node,[cli,'save','--harness','codex','--session',source,'--workspace',f.project,'--workspace-mode','full','--no-stat-cache','-o',archive,'--json'],{cwd:f.project,env:f.env,encoding:'utf8'});
  if(saved.status!==0)throw new Error(saved.stderr);
  const sentinels=new Map([[join(f.project,'AGENTS.md'),'Keep receiver instructions.\n'],[join(f.project,'business.txt'),'Keep receiver business files.\n'],[shared,'# Keep receiver skill\n']]);
  for(const [path,text]of sentinels)writeFileSync(path,text);
  rmSync(resolve(missing,'..'),{recursive:true});
  mkdirSync(f.env.PI_CODING_AGENT_DIR,{recursive:true});
  const settings=join(f.env.PI_CODING_AGENT_DIR,'settings.json');writeFileSync(settings,'{"owner":"receiver"}\n');sentinels.set(settings,'{"owner":"receiver"}\n');
  const unchanged=()=>{expect(readFileSync(source)).toEqual(before);for(const [path,text]of sentinels)expect(readFileSync(path,'utf8')).toBe(text);};
  return {archive,image:JSON.parse(saved.stdout).image as string,missing,unchanged,sessions:join(f.env.PI_CODING_AGENT_DIR,'sessions')};
}

test('a full capsule conflict can retry history and missing skills after publishing no native session',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f);
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\r',assertEmptyDirectories:[backup.sessions]},{wait:'Next step',keys:'\x03'}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(0);expect(result.transcript).toContain('History and missing skills only');
    expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(1);backup.unchanged();
    expect(readFileSync(backup.missing,'utf8')).toBe('# Source skill\n');
    expect(result.transcript).toContain('Your imported conversation is saved.');
  }finally{f.close();}
},25000);

test('cancelling after a full capsule conflict keeps receiving files and publishes no native session',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f);
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\x03',assertEmptyDirectories:[backup.sessions]}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(0);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
    backup.unchanged();expect(existsSync(backup.missing)).toBe(false);
  }finally{f.close();}
},25000);

test('changing projects after a capsule conflict requires another confirmation before publication',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),receiver=join(f.root,'another-receiver');mkdirSync(receiver);
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
    writeFileSync(join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-receiver.jsonl'),readFileSync(source,'utf8').replaceAll(f.project,receiver).replaceAll(f.ids[0],'33333333-3333-4333-8333-333333333333'));
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\x1b[B\r',assertEmptyDirectories:[backup.sessions]},
      {wait:projectQuestion,keys:'\x1b[B\r'},{wait:'Import into this project: '+receiver,keys:'\x03',assertEmptyDirectories:[backup.sessions]}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(0);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
    expect(readdirSync(receiver)).toHaveLength(0);backup.unchanged();
  }finally{f.close();}
},25000);

test('a capsule conflict can restore all files into another confirmed receiving project',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),receiver=join(f.root,'another-receiver');mkdirSync(receiver);
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
    writeFileSync(join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-receiver.jsonl'),readFileSync(source,'utf8').replaceAll(f.project,receiver).replaceAll(f.ids[0],'33333333-3333-4333-8333-333333333333'));
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\x1b[B\r',assertEmptyDirectories:[backup.sessions]},
      {wait:projectQuestion,keys:'\x1b[B\r'},{wait:'Import into this project: '+receiver,keys:'\r',assertEmptyDirectories:[backup.sessions]},
      {wait:'Next step',keys:'\x03'}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(0);
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
    expect(JSON.parse(readFileSync(sessions[0],'utf8').split('\n')[0]).cwd).toBe(receiver);
    expect(readFileSync(join(receiver,'business.txt'),'utf8')).toBe('Source business files.\n');
    expect(readFileSync(join(receiver,'.agents','skills','source-only','SKILL.md'),'utf8')).toBe('# Source skill\n');
    backup.unchanged();expect(existsSync(backup.missing)).toBe(false);
  }finally{f.close();}
},25000);

test('a malformed capsule fails without offering workspace conflict recovery',()=>{
  const f=fixture();
  try{
    const archive=join(f.root,'file-exists.capsule');writeFileSync(archive,'Independent malformed archive.\n');
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'}],['load',archive]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).not.toContain(importConflict);
    expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
  }finally{f.close();}
},25000);

function alternateCapsule(f:ReturnType<typeof fixture>){
  const archive=join(f.root,'alternate.capsule');
  const saved=spawnSync(node,[cli,'save','--harness','codex','--session',join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-1.jsonl'),
    '--workspace',f.project,'--workspace-mode','none','-o',archive,'--json'],{cwd:f.project,env:f.env,encoding:'utf8'});
  if(saved.status!==0)throw new Error(saved.stderr);return archive;
}

test('file conflict retries keep the originally imported capsule when its path is replaced',()=>{
  for(const mode of ['history','project','shadow']){
    const f=fixture();
    try{
      const backup=conflictingCapsule(f),alternate=alternateCapsule(f),receiver=join(f.root,'another-receiver');
      const steps:Step[]=[{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
        {wait:importConflict,keys:mode==='project'?'\x1b[B\r':'\r',assertEmptyDirectories:[backup.sessions],
          copyFile:{from:alternate,to:mode==='shadow'?join(f.project,backup.image):backup.archive}}];
      if(mode==='project'){
        mkdirSync(receiver);
        const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
        writeFileSync(join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-receiver.jsonl'),readFileSync(source,'utf8').replaceAll(f.project,receiver).replaceAll(f.ids[0],'33333333-3333-4333-8333-333333333333'));
        steps.push({wait:projectQuestion,keys:'\x1b[B\r'},{wait:'Import into this project: '+receiver,keys:'\r',assertEmptyDirectories:[backup.sessions]});
      }
      steps.push({wait:'Next step',keys:'\x03'});
      const result=f.run(steps,['load',backup.archive]);expect(result.code,result.transcript).toBe(0);
      const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
      const restored=readFileSync(sessions[0],'utf8');expect(restored).toContain('Review synthetic Alpha evidence.');expect(restored).not.toContain('Review synthetic Beta evidence.');
      backup.unchanged();
    }finally{f.close();}
  }
},25000);

test('URL conflict retries fetch once and retain the original capsule when URL content changes',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),alternate=alternateCapsule(f);
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\r',assertEmptyDirectories:[backup.sessions],copyFile:{from:alternate,to:backup.archive}},
      {wait:'Next step',keys:'\x03'}],['load','{{capsule-url}}'],backup.archive);
    expect(result.code,result.transcript).toBe(0);expect(result.httpRequests).toBe(1);
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
    const restored=readFileSync(sessions[0],'utf8');expect(restored).toContain('Review synthetic Alpha evidence.');expect(restored).not.toContain('Review synthetic Beta evidence.');
    backup.unchanged();
  }finally{f.close();}
},25000);

test('capsule retries reject a receiving project rebound while waiting at the conflict prompt',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),other=join(f.root,'unselected-project'),moved=join(f.root,'original-project');mkdirSync(other);
    writeFileSync(join(other,'AGENTS.md'),'Keep the unselected project.\n');
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\r',assertEmptyDirectories:[backup.sessions],replaceDirectory:{path:f.project,moveTo:moved,target:other}}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Receiving project changed');
    expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
    expect(readFileSync(join(other,'AGENTS.md'),'utf8')).toBe('Keep the unselected project.\n');
    expect(existsSync(join(other,'.agents'))).toBe(false);expect(readFileSync(join(moved,'AGENTS.md'),'utf8')).toBe('Keep receiver instructions.\n');
  }finally{f.close();}
},25000);

test('a capsule receiving project is bound before confirmation and importing its source',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),other=join(f.root,'unselected-project'),moved=join(f.root,'original-project');mkdirSync(other);
    writeFileSync(join(other,'AGENTS.md'),'Keep the unselected project.\n');rmSync(f.env.CAPSULE_HOME,{recursive:true});
    const result=f.run([{wait:destination,keys:'\r'},
      {wait:'Import into this project:',keys:'\r',replaceDirectory:{path:f.project,moveTo:moved,target:other}}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Receiving project changed');
    expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
    expect(readFileSync(join(other,'AGENTS.md'),'utf8')).toBe('Keep the unselected project.\n');
    expect(readFileSync(join(moved,'AGENTS.md'),'utf8')).toBe('Keep receiver instructions.\n');
  }finally{f.close();}
},25000);

test('a newly chosen capsule receiving project is bound before its final confirmation',()=>{
  const f=fixture();
  try{
    const backup=conflictingCapsule(f),receiver=join(f.root,'another-receiver'),moved=join(f.root,'original-receiver');mkdirSync(receiver);
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
    writeFileSync(join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-receiver.jsonl'),readFileSync(source,'utf8').replaceAll(f.project,receiver).replaceAll(f.ids[0],'33333333-3333-4333-8333-333333333333'));
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:importConflict,keys:'\x1b[B\r',assertEmptyDirectories:[backup.sessions]},{wait:projectQuestion,keys:'\x1b[B\r'},
      {wait:'Import into this project: '+receiver,keys:'\r',assertEmptyDirectories:[backup.sessions],replaceDirectory:{path:receiver,moveTo:moved}}],['load',backup.archive]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Receiving project changed');
    expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);expect(readdirSync(receiver)).toHaveLength(0);backup.unchanged();
  }finally{f.close();}
},25000);

function previewSource(f:ReturnType<typeof fixture>){
  const file=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
  const header=JSON.parse(readFileSync(file,'utf8').split('\n')[0]),timestamp=header.timestamp;
  const never=join(f.project,'preview-must-not-run.txt');
  const rows=[header,{type:'event_msg',payload:{type:'task_started'}},
    {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Review synthetic Alpha evidence.'},{type:'input_image',image_url:'data:image/png;base64,AAAA'}]}},
    {type:'event_msg',payload:{type:'user_message',message:'Review synthetic Alpha evidence.',local_images:[]}},
    {type:'response_item',payload:{type:'reasoning',summary:[{type:'summary_text',text:'DUMMY_PRIVATE_REASONING_BODY'}],encrypted_content:'DUMMY_OPAQUE_REASONING'}},
    {type:'response_item',payload:{type:'reasoning',summary:[],content:[],encrypted_content:'DUMMY_OPAQUE_REASONING'}},
    {type:'response_item',payload:{type:'function_call',call_id:'preview-call',name:'exec_command',arguments:JSON.stringify({cmd:'printf never > '+shellWord(never)})}},
    {type:'response_item',payload:{type:'function_call_output',call_id:'preview-call',output:[{type:'input_text',text:'DUMMY_PRIVATE_TOOL_RESULT'},{type:'input_image',image_url:'data:image/png;base64,BBBB'}]}},
    {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Synthetic evidence checked.'}]}},
    {type:'event_msg',payload:{type:'task_complete'}},
  ];
  writeFileSync(file,rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n');
  return {file,never};
}

function sshPeer(f:ReturnType<typeof fixture>){
  const home=join(f.root,'peer-home'),project=join(f.root,"peer's existing project"),bin=join(f.root,'peer-bin');
  for(const path of [home,project,bin])mkdirSync(path);
  const env={HOME:home,TMPDIR:f.root,PATH:bin+':/usr/bin:/bin',LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',
    CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'receiver-pi'),DSH_HOME:join(home,'.dsh'),
    CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.agentcapsule'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini/antigravity'),
    GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
  mkdirSync(env.PI_CODING_AGENT_DIR);writeFileSync(join(env.PI_CODING_AGENT_DIR,'settings.json'),'{"owner":"receiver"}\n');
  writeFileSync(join(bin,'pi'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  writeFileSync(join(project,'AGENTS.md'),'Keep receiving instructions.\n');writeFileSync(join(project,'business.txt'),'Keep receiving business files.\n');
  writeFileSync(join(f.project,'business.txt'),'Source business file.\n');
  const skill=join(f.project,'.agents/skills/ssh-review');mkdirSync(skill,{recursive:true});writeFileSync(join(skill,'SKILL.md'),'# Synthetic SSH skill\n');
  const peerEnv=join(f.root,'peer-env.json'),calls=join(f.root,'ssh-calls.jsonl'),remote=join(f.root,"remote capsule's");
  writeFileSync(peerEnv,JSON.stringify(env));
  writeFileSync(remote,'#!/usr/bin/env python3\nimport json,os,sys\nprofile=json.load(open(os.environ["CAPSULE_TEST_PEER_ENV"]))\nos.execve('+JSON.stringify(node)+', ['+JSON.stringify(node)+', '+JSON.stringify(cli)+']+sys.argv[1:], profile)\n',{mode:0o755});
  const opened=join(f.root,'opened-ssh.json');
  writeFileSync(join(f.root,'bin','ssh'),'#!/usr/bin/env python3\nimport json,os,sys\nassert sys.argv[1] in ["-T","-t"] and sys.argv[2:4]==["--","peer"] and len(sys.argv)==5\nwith open(os.environ["CAPSULE_TEST_SSH_CALLS"],"a") as log: log.write(json.dumps(sys.argv[1:])+"\\n")\nif sys.argv[1]=="-t":\n with open(os.environ["CAPSULE_TEST_SSH_OPEN"],"w") as log: json.dump(sys.argv[1:],log)\n sys.exit(int(os.environ.get("CAPSULE_TEST_SSH_OPEN_EXIT","0")))\nos.execve("/bin/sh",["/bin/sh","-c",sys.argv[4]],os.environ)\n',{mode:0o755});
  Object.assign(f.env,{CAPSULE_SSH_REMOTE_BIN:remote,CAPSULE_TEST_PEER_ENV:peerEnv,CAPSULE_TEST_SSH_CALLS:calls,CAPSULE_TEST_SSH_OPEN:opened});
  const endpoint='ssh://peer'+encodeURI(join(home,'capsule-store'));
  const prefix:Step[]=[{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[A\r'},
    {wait:'SSH endpoint',keys:endpoint+'\r'},{wait:'Absolute receiving project path',keys:project+'\r'},
    {wait:'Which client should receive the conversation on that machine?',keys:'\x1b[A\x1b[A\r'}];
  return {home,project,env,calls,endpoint,prefix,remote,opened,
    native:()=>[...nativeSessionFiles('pi',env,home)],
    untouched:()=>{
      expect(existsSync(calls)).toBe(false);expect(existsSync(join(home,'capsule-store'))).toBe(false);
      expect(existsSync(env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',env,home)]).toHaveLength(0);
      expect(readFileSync(join(env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).toBe('{"owner":"receiver"}\n');
    }};
}

test('SSH wizard cancellation at every prompt and after preview leaves both machines and recent defaults untouched',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f),source=previewSource(f),before=readFileSync(source.file),scope:Step={wait:'Files to restore if the receiving project is new',keys:'\r'};
    const stages=[
      [{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[A\r'},{wait:'SSH endpoint',keys:'\x03'}],
      [...peer.prefix.slice(0,3),{wait:'Absolute receiving project path',keys:'\x03'}],
      [...peer.prefix.slice(0,4),{wait:'Which client should receive the conversation on that machine?',keys:'\x03'}],
      [...peer.prefix,{wait:scope.wait,keys:'\x03'}],
      [...peer.prefix,scope,{wait:'Migrate this conversation over SSH',keys:'n\r'}],
    ];
    for(const steps of stages){
      const result=f.run(steps);expect(result.code,result.transcript).toBe(0);f.unwritten();peer.untouched();
      expect(existsSync(join(f.env.CAPSULE_HOME,'interactive-ssh.json'))).toBe(false);
      expect(readFileSync(source.file)).toEqual(before);expect(existsSync(source.never)).toBe(false);
    }
  }finally{f.close();}
},25000);

test('SSH wizard previews the source, attaches to the receiver own profile, and remembers defaults only after publication',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f),source=previewSource(f),before=readFileSync(source.file);
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\x1b[B\x1b[B\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);expect(result.transcript).toContain('Current source messages: 6');
    expect(result.transcript).toContain('Unreadable reasoning is retained only in the source native archive');
    expect(result.transcript.indexOf('Current source messages:')).toBeLessThan(result.transcript.indexOf('Migrate this conversation over SSH'));
    expect(result.transcript).toContain('The receiver uses its own profile');expect(result.transcript).toContain('Native status: ready');
    expect(result.transcript).toContain('Applied file scope: history and missing skills only');expect(result.transcript).toContain('ssh -t -- peer ');
    expect(result.transcript.slice(result.transcript.indexOf('Which client should receive'))).not.toContain('Antigravity');
    expect(peer.native()).toHaveLength(1);expect(peer.native()[0].startsWith(peer.env.PI_CODING_AGENT_DIR+'/')).toBe(true);
    expect(readFileSync(peer.native()[0],'utf8')).toContain('Synthetic evidence checked.');
    expect(readFileSync(join(peer.project,'AGENTS.md'),'utf8')).toBe('Keep receiving instructions.\n');
    expect(readFileSync(join(peer.project,'business.txt'),'utf8')).toBe('Keep receiving business files.\n');
    expect(readFileSync(join(peer.project,'.agents/skills/ssh-review/SKILL.md'),'utf8')).toContain('Synthetic SSH skill');
    expect(readFileSync(join(peer.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).toBe('{"owner":"receiver"}\n');
    expect(readFileSync(source.file)).toEqual(before);expect(existsSync(source.never)).toBe(false);
    const config=join(f.env.CAPSULE_HOME,'interactive-ssh.json'),defaults=readFileSync(config);
    expect(JSON.parse(defaults.toString())).toEqual({endpoint:peer.endpoint,project:peer.project,target:'pi',mode:'full'});
    const calls=readFileSync(peer.calls),native=readFileSync(peer.native()[0]);
    const cancelled=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[A\r'},
      {wait:'SSH endpoint',keys:'\r'},{wait:'Absolute receiving project path',keys:'\r'},
      {wait:'Which client should receive the conversation on that machine?',keys:'\r'},
      {wait:'Files to restore if the receiving project is new',keys:'\r'},{wait:'Migrate this conversation over SSH',keys:'\x03'}]);
    expect(cancelled.code,cancelled.transcript).toBe(0);expect(readFileSync(config)).toEqual(defaults);
    expect(readFileSync(peer.calls)).toEqual(calls);expect(peer.native()).toHaveLength(1);expect(readFileSync(peer.native()[0])).toEqual(native);
  }finally{f.close();}
},25000);

test('SSH wizard new project file scope restores only the explicitly selected scope',()=>{
  for(const mode of ['none','skeleton','full'] as const){
    const f=fixture();
    try{
      const peer=sshPeer(f),project=join(f.root,'new-receiving-project'),steps=[...peer.prefix];
      steps[3]={wait:'Absolute receiving project path',keys:project+'\r'};
      const result=f.run([...steps,{wait:'Files to restore if the receiving project is new',keys:'\x1b[B'.repeat(['none','skeleton','full'].indexOf(mode))+'\r'},
        {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:'\r'}]);
      expect(result.code,result.transcript).toBe(0);expect(peer.native()).toHaveLength(1);
      expect(existsSync(join(project,'business.txt'))).toBe(mode==='full');
      expect(existsSync(join(project,'AGENTS.md'))).toBe(mode!=='none');
      expect(existsSync(join(project,'.agents/skills/ssh-review/SKILL.md'))).toBe(true);
      expect(readFileSync(join(peer.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).toBe('{"owner":"receiver"}\n');
    }finally{f.close();}
  }
},25000);

test('SSH wizard rechecks the selected source after confirmation and never contacts the receiver when stale',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f),source=previewSource(f);
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r',appendPath:source.file}]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Session changed');f.unwritten();peer.untouched();
  }finally{f.close();}
},25000);

test('SSH wizard transport failure leaves recent destination unset and does not claim native publication',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f);writeFileSync(join(f.root,'bin','ssh'),'#!/bin/sh\nexit 97\n',{mode:0o755});
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('SSH migration did not complete');
    expect(result.transcript).not.toContain('Receiving result');expect(existsSync(join(f.env.CAPSULE_HOME,'interactive-ssh.json'))).toBe(false);peer.untouched();
  }finally{f.close();}
},25000);

test('SSH completion opens the exact remote command without shell splitting or a second migration',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f),source=previewSource(f),before=readFileSync(source.file);
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:control(2)}]);
    expect(result.code,result.transcript).toBe(0);expect(result.transcript).toContain('Open over SSH');
    expect(peer.native()).toHaveLength(1);
    const receiverNode=peer.env.PATH.split(':').map(directory=>join(directory,'node')).find(path=>existsSync(path))??(node===process.execPath&&process.versions.bun?undefined:node);
    expect(JSON.parse(readFileSync(peer.opened,'utf8'))).toEqual(['-t','--','peer','cd '+shellWord(peer.project)+' && PI_CODING_AGENT_DIR='+shellWord(peer.env.PI_CODING_AGENT_DIR)+' '+
      (receiverNode?'PATH='+shellWord(resolve(receiverNode,'..'))+':"$PATH" ':'')+shellWord(join(f.root,'peer-bin','pi'))+' --session '+shellWord(peer.native()[0])]);
    expect(readFileSync(peer.calls,'utf8').trim().split('\n')).toHaveLength(2);
    expect(readFileSync(source.file)).toEqual(before);expect(existsSync(source.never)).toBe(false);
  }finally{f.close();}
},25000);

test('SSH completion copies the printed continuation command with the full remote session identity',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f);
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:control(1)}]);
    expect(result.code,result.transcript).toBe(0);
    const copied=readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8');
    expect(copied).toBe(result.transcript.split('\n').find(line=>line.startsWith('ssh -t '))!);
    expect(existsSync(peer.opened)).toBe(false);expect(readFileSync(peer.calls,'utf8').trim().split('\n')).toHaveLength(1);
    const opened=spawnSync('/bin/sh',['-c',copied],{env:f.env,encoding:'utf8'});
    expect(opened.status,opened.stderr).toBe(0);
    const receiverNode=peer.env.PATH.split(':').map(directory=>join(directory,'node')).find(path=>existsSync(path))??(node===process.execPath&&process.versions.bun?undefined:node);
    expect(JSON.parse(readFileSync(peer.opened,'utf8'))[3]).toBe('cd '+shellWord(peer.project)+' && PI_CODING_AGENT_DIR='+shellWord(peer.env.PI_CODING_AGENT_DIR)+' '+
      (receiverNode?'PATH='+shellWord(resolve(receiverNode,'..'))+':"$PATH" ':'')+shellWord(join(f.root,'peer-bin','pi'))+' --session '+shellWord(peer.native()[0]));
  }finally{f.close();}
},25000);

test('leaving SSH completion by Escape or Ctrl-C keeps the published migration and says it is saved',()=>{
  for(const keys of ['\x1b','\x03']){
    const f=fixture();
    try{
      const peer=sshPeer(f);
      const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
        {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys}]);
      expect(result.code,result.transcript).toBe(0);expect(peer.native()).toHaveLength(1);
      expect(result.transcript).toContain('The migrated conversation is saved on the receiving machine.');
      expect(result.transcript).not.toContain('Cancelled.');expect(result.transcript).not.toContain('SSH migration did not complete');
      expect(existsSync(join(f.env.CAPSULE_HOME,'interactive-ssh.json'))).toBe(true);
    }finally{f.close();}
  }
},25000);

test('an SSH opening failure reports the action failure while keeping native migration success',()=>{
  const f=fixture();
  try{
    const peer=sshPeer(f);Object.assign(f.env,{CAPSULE_TEST_SSH_OPEN_EXIT:'7'});
    const result=f.run([...peer.prefix,{wait:'Files to restore if the receiving project is new',keys:'\r'},
      {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:control(2)}]);
    expect(result.code,result.transcript).toBe(0);expect(peer.native()).toHaveLength(1);
    expect(result.transcript).toContain('Could not open the receiving client over SSH.');
    expect(result.transcript).toContain('The migrated conversation is saved on the receiving machine.');
    expect(result.transcript).not.toContain('SSH migration did not complete');
  }finally{f.close();}
},25000);

test('SSH completion keeps queued and pending registration distinct from native readiness',()=>{
  for(const target of ['dsh','codex'] as const){
    const f=fixture();
    try{
      const peer=sshPeer(f),steps=[...peer.prefix];
      steps[4]={wait:'Which client should receive the conversation on that machine?',keys:target==='dsh'?'\x1b[A\r':'\r'};
      const result=f.run([...steps,{wait:'Files to restore if the receiving project is new',keys:'\r'},
        {wait:'Migrate this conversation over SSH',keys:'\r'},{wait:sshNext,keys:'\r'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript).toContain('Native status: '+(target==='dsh'?'queued':'pending'));
      expect(result.transcript).not.toContain('Native status: ready');expect(existsSync(peer.opened)).toBe(false);
      const actions=result.transcript.slice(result.transcript.indexOf(sshNext));
      expect(actions).not.toContain('Open over SSH');
      if(target==='dsh'){expect(actions).not.toContain('Copy command');expect(result.transcript).toContain('Queued.');}
      else expect(actions).toContain('Copy command');
    }finally{f.close();}
  }
},25000);

test('migration preview displays actual counts and differences before confirmation and cancellation writes no state',()=>{
  for(const targetKeys of ['\r','\x1b[B\x1b[B\x1b[B\r']){
    const f=fixture();
    try{
      const source=previewSource(f),before=readFileSync(source.file);
      const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:targetKeys},{wait:'Continue in this project with',keys:'\x03'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript).toContain('Current source messages: 6 (host context: 0)');
      expect(result.transcript).toContain('Historical tool calls / results: 1 / 1');
      expect(result.transcript).toContain('Reasoning blocks: 1 readable / 1 opaque');
      expect(result.transcript).toContain('Unsupported media / non-text blocks: 2');
      expect(result.transcript).toContain('Selected native archive records: 10');
      expect(result.transcript).toContain('Unreadable reasoning is retained only in the source native archive');
      expect(result.transcript).toContain('Unsupported media or non-text blocks become placeholders');
      if(targetKeys!=='\r')expect(result.transcript).toContain('Readable reasoning is kept as labeled text');
      expect(result.transcript.indexOf('Current source messages:')).toBeLessThan(result.transcript.indexOf('Continue in this project with'));
      expect(result.transcript).not.toContain('DUMMY_PRIVATE_REASONING_BODY');
      expect(result.transcript).not.toContain('DUMMY_PRIVATE_TOOL_RESULT');
      expect(readFileSync(source.file)).toEqual(before);expect(existsSync(source.never)).toBe(false);
      expect(existsSync(f.env.CLAUDE_CONFIG_DIR)).toBe(false);f.unwritten();
    }finally{f.close();}
  }
},25000);

test('migration preview keeps same-client counts without claiming media or reasoning loss',()=>{
  const f=fixture();
  try{
    const source=previewSource(f);
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[B\x1b[B\r'},
      {wait:'Continue in this project with',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Current source messages: 6');
    expect(result.transcript).toContain('Unsupported media / non-text blocks: 0');
    expect(result.transcript).not.toContain('become placeholders');expect(result.transcript).not.toContain('does not decrypt');
    expect(existsSync(source.never)).toBe(false);f.unwritten();
  }finally{f.close();}
},25000);

test('migration preview failure stops before confirmation and creates no store or receiver state',()=>{
  const f=fixture();
  try{
    const source=previewSource(f),rows=readFileSync(source.file,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
    rows.find(row=>row.payload.type==='function_call').payload.arguments='{}';
    writeFileSync(source.file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'}]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Migration preview could not determine a safe conversion');
    expect(result.transcript).not.toContain('Continue in this project with');f.unwritten();
  }finally{f.close();}
},25000);

test('migration preview is skipped for Antigravity project attachment',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[B\x1b[B\x1b[B\x1b[B\r'},
      {wait:'Continue in this project with',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);expect(result.transcript).not.toContain('Current source messages:');
    expect(existsSync(f.env.CAPSULE_ANTIGRAVITY_HOME)).toBe(false);f.unwritten();
  }finally{f.close();}
},25000);

test('a bare terminal starts with conversations and cancellation never creates a store',()=>{
  const f=fixture();
  try{
    const source=f.run([{wait:question,keys:'\x03'}]);
    expect(source.code).toBe(0);
    expect(source.transcript).toContain('Review synthetic Alpha evidence.');
    expect(source.transcript).not.toContain('Choose a source');
    for(const id of f.ids)expect(source.transcript).not.toContain(id);
    f.unwritten();
    const target=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x03'}]);
    expect(target.code).toBe(0);f.unwritten();
    const declined=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},{wait:'Continue in this project with',keys:'n\r'}]);
    expect(declined.code).toBe(0);f.unwritten();
    const picker=f.run([{wait:question,keys:'\x03'}],['save','--pick']);
    expect(picker.code).toBe(0);f.unwritten();
    const json=f.run([],['--json']);
    expect(json.code).toBe(0);expect(JSON.parse(json.transcript)).toHaveProperty('clients');f.unwritten();
  }finally{f.close();}
},30000);

test('arrow keys preserve the chosen snapshot and directly launch Pi with its complete session path',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\x1b[B\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const launch=JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8'));
    expect(launch.cwd).toBe(f.project);expect(launch.args[0]).toBe('--session');
    const transcript=readFileSync(launch.args[1],'utf8');
    expect(transcript).toContain('Review synthetic Beta evidence.');
    expect(transcript).not.toContain('Review synthetic Alpha evidence.');
    expect(result.transcript).toContain('cd '+shellWord(f.project)+' && PI_CODING_AGENT_DIR='+shellWord(f.env.PI_CODING_AGENT_DIR)+' pi --session '+shellWord(launch.args[1])+'\n');
    expect(launch.args[1]).toMatch(/\.jsonl$/);
    expect(result.transcript).not.toContain(projectQuestion);
  }finally{f.close();}
},25000);

test('the batch menu moves a recent range without typing session IDs and can finish without launching a client',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\x1b[B\x1b[B\r'},
      {wait:'How many matching conversations',keys:'\r'},
      {wait:'Where should these conversations continue?',keys:'\r'},
      {wait:'Migrate 2 ready conversations to Pi?',keys:'\r'},
      {wait:'Open one of the migrated conversations?',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('2 imported');
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(2);
    const history=sessions.map(path=>readFileSync(path,'utf8')).join('\n');
    expect(history).toContain('Review synthetic Alpha evidence.');expect(history).toContain('Review synthetic Beta evidence.');
    expect(existsSync(f.env.CAPSULE_TEST_LAUNCH)).toBe(false);
  }finally{f.close();}
},25000);

test('batch conversation checkboxes select one exact source without requiring an ID',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\x1b[B\x1b[B\r'},
      {wait:'How many matching conversations',keys:'\x1b[A\r'},
      {wait:'Choose conversations; use Space to select',keys:' \r'},
      {wait:'Where should these conversations continue?',keys:'\r'},
      {wait:'Migrate 1 ready conversation to Pi?',keys:'\r'},
      {wait:'Open one of the migrated conversations?',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
    expect(readFileSync(sessions[0],'utf8')).toContain('Review synthetic Alpha evidence.');
    expect(readFileSync(sessions[0],'utf8')).not.toContain('Review synthetic Beta evidence.');
    expect(result.transcript).not.toContain('No conversations were imported.');
  }finally{f.close();}
},25000);

test('batch scope and confirmation cancellation create neither a store nor native sessions',()=>{
  const f=fixture();
  try{
    for(const suffix of [
      [{wait:'How many matching conversations',keys:'\x03'}],
      [{wait:'How many matching conversations',keys:'\r'},
        {wait:'Where should these conversations continue?',keys:'\r'},
        {wait:'Migrate 2 ready conversations to Pi?',keys:'n\r'}],
    ]){
      const result=f.run([{wait:question,keys:'\x1b[B\x1b[B\r'},...suffix]);
      expect(result.code,result.transcript).toBe(0);f.unwritten();
    }
  }finally{f.close();}
},25000);

test('the clipboard receives a shell-quoted command with the full destination session path',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\x1b[B\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const [session]=[...nativeSessionFiles('pi',f.env,f.home)];
    expect(session).toBeDefined();
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && PI_CODING_AGENT_DIR='+shellWord(f.env.PI_CODING_AGENT_DIR)+' pi --session '+shellWord(session));
  }finally{f.close();}
},25000);

test('leaving local completion by Escape or Ctrl-C keeps the imported conversation and says it is saved',()=>{
  for(const keys of ['\x1b','\x03']){
    const f=fixture();
    try{
      const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
      const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
        {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys}]);
      expect(result.code,result.transcript).toBe(0);
      const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
      expect(readFileSync(sessions[0],'utf8')).toContain('Review synthetic Alpha evidence.');
      expect(readFileSync(source)).toEqual(before);expect(result.transcript).toContain('Your imported conversation is saved.');
      expect(result.transcript).not.toContain('Cancelled.');expect(result.transcript).not.toContain('Operation did not complete.');
      expect(result.transcript).toContain('pi --session '+shellWord(sessions[0]));
    }finally{f.close();}
  }
},25000);

test('local clipboard failure preserves the imported conversation and its printed continuation command',()=>{
  const f=fixture();
  try{
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
    for(const name of ['pbcopy','wl-copy','xclip'])writeFileSync(join(f.root,'bin',name),'#!/bin/sh\nexit 9\n',{mode:0o755});
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\x1b[B\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
    expect(readFileSync(source)).toEqual(before);expect(result.transcript).toContain('Could not access the clipboard.');
    expect(result.transcript).toContain('Your imported conversation is saved.');
    expect(result.transcript).toContain('pi --session '+shellWord(sessions[0]));
    expect(result.transcript).not.toContain('Operation did not complete.');expect(result.transcript).not.toContain('Cancelled.');
  }finally{f.close();}
},25000);

test('local client opening failure preserves the imported conversation and its printed continuation command',()=>{
  const f=fixture();
  try{
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
    writeFileSync(join(f.root,'bin','pi'),'#!/bin/sh\nexit 7\n',{mode:0o755});
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(1);
    expect(readFileSync(source)).toEqual(before);expect(result.transcript).toContain('Could not open the destination client.');
    expect(result.transcript).toContain('Your imported conversation is saved.');
    expect(result.transcript).toContain('pi --session '+shellWord(sessions[0]));
    expect(result.transcript).not.toContain('Operation did not complete.');expect(result.transcript).not.toContain('Cancelled.');
  }finally{f.close();}
},25000);

test('saving from the menu confirms a suggested Desktop filename without typing a path',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[A\x1b[A\r'},
      {wait:'Save location',keys:'\r'},{wait:'Save a private backup including project files',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const files=readdirSync(join(f.home,'Desktop'));
    expect(files).toHaveLength(1);expect(files[0]).toMatch(/\.capsule$/);
    expect(result.transcript).toContain('Private backup saved.');
    expect(result.transcript).not.toContain('Current source messages:');
  }finally{f.close();}
},25000);

test('opening a discovered capsule reaches the same copy and launch completion page',()=>{
  const f=fixture();
  try{
    const archive=join(f.project,'synthetic.capsule');
    const saved=spawnSync(node,[cli,'save','--session',join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),
      '--harness','codex','--workspace',f.project,'--workspace-mode','none','-o',archive,'--json'],{cwd:f.project,env:f.env,encoding:'utf8'});
    expect(saved.status,saved.stderr).toBe(0);
    const result=f.run([{wait:'Choose a capsule',keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Import into this project:',keys:'\r'},{wait:'Next step',keys:'\x1b[B\r'}],['open']);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Try the paper reviewer workflow');
    const [session]=[...nativeSessionFiles('pi',f.env,f.home)];
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && PI_CODING_AGENT_DIR='+shellWord(f.env.PI_CODING_AGENT_DIR)+' pi --session '+shellWord(session));
  }finally{f.close();}
},25000);


test('a source changed after selection is refused before any store or destination is created',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r',appendPath:join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl')}]);
    expect(result.code).toBe(1);expect(result.transcript).toContain('Session changed');
    expect(result.transcript.indexOf('Current source messages:')).toBeGreaterThan(-1);
    expect(result.transcript.indexOf('Current source messages:')).toBeLessThan(result.transcript.indexOf('Continue in this project with'));f.unwritten();
  }finally{f.close();}
},25000);

test('a queued DSH import continues by title and never offers to copy prose as a command',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[B\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Queued. The DSH Capsule plugin');
    expect(result.transcript).toContain('Review synthetic Alpha evidence.');
    expect(result.transcript).toContain('Continue from the conversation list');
    expect(result.transcript).not.toContain('Copy the continuation command');
    expect(result.transcript).not.toContain('Copy this command');
    expect(existsSync(f.env.CAPSULE_TEST_CLIPBOARD)).toBe(false);
  }finally{f.close();}
},25000);

test('a pasted public URL uses the existing import branch and yields a complete continuation command',()=>{
  const f=fixture();
  try{
    const archive=join(f.root,'synthetic.capsule');
    const saved=spawnSync(node,[cli,'save','--session',join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),
      '--harness','codex','--workspace',f.project,'--workspace-mode','none','-o',archive,'--json'],{cwd:f.project,env:f.env,encoding:'utf8'});
    expect(saved.status,saved.stderr).toBe(0);
    const result=f.run([{wait:'Choose a capsule',keys:'\x1b[B\r'},
      {wait:'File path or HTTP(S) URL',keys:'{{capsule-url}}\r'},{wait:destination,keys:'\r'},
      {wait:'Import into this project:',keys:'\r'},{wait:'Next step',keys:'\x1b[B\r'}],['open'],archive);
    expect(result.code,result.transcript).toBe(0);
    const [session]=[...nativeSessionFiles('pi',f.env,f.home)];
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && PI_CODING_AGENT_DIR='+shellWord(f.env.PI_CODING_AGENT_DIR)+' pi --session '+shellWord(session));
  }finally{f.close();}
},25000);


function piSource(f:ReturnType<typeof fixture>,workspace:string,id:string,reply:string){
  mkdirSync(workspace,{recursive:true});
  writeFileSync(join(workspace,'AGENTS.md'),'Use only this synthetic project.\n');
  const timestamp='2025-01-03T00:00:00.000Z',ms=Date.parse(timestamp);
  const bucket='--'+workspace.replace(/^[/\\]/,'').replace(/[/\\:]/g,'-')+'--';
  const directory=join(f.env.PI_CODING_AGENT_DIR,'sessions',bucket);mkdirSync(directory,{recursive:true});
  const file=join(directory,id+'.jsonl');
  const rows=[
    {type:'session',version:3,id,cwd:workspace,timestamp},
    {type:'message',id:'user',parentId:null,timestamp,message:{role:'user',content:[{type:'text',text:'Review synthetic Alpha evidence.'}],timestamp:ms}},
    {type:'message',id:'answer',parentId:'user',timestamp,message:{role:'assistant',content:[{type:'text',text:reply}],timestamp:ms,
      stopReason:'stop',api:'openai-completions',provider:'import',model:'import',
      usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}},
  ];
  writeFileSync(file,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');return file;
}

test('returning from targets preserves Client Project and Title filters and cancellation writes nothing',()=>{
  const f=fixture();
  try{
    piSource(f,f.project,'synthetic-current-pi','Current Pi source.');
    const source=piSource(f,join(f.root,'archive-project'),'synthetic-archive-pi','Chosen foreign Pi source.');
    const original=readFileSync(source),inventory=readdirSync(f.root,{recursive:true}).sort();
    const result=f.run([...sourceFilters('Pi','archive-project','ALPHA'),
      {wait:'Back to conversations',keys:'\x1b[B'.repeat(5)+'\r'},{wait:question,keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    const returned=result.transcript.slice(result.transcript.lastIndexOf(question));
    expect(returned).toContain('Client: Pi · Project: archive-project');
    expect(returned).toContain('Title: ALPHA · 1 conversation');
    expect(result.transcript).toContain('Back to conversations');
    expect(result.transcript).not.toContain('Current source messages:');
    expect(readFileSync(source)).toEqual(original);expect(readdirSync(f.root,{recursive:true}).sort()).toEqual(inventory);
    expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);
  }finally{f.close();}
},25000);

test('returning from targets can select a different source without restarting the wizard',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'synthetic'},{wait:'2 conversations',keys:'\r'},
      {wait:destination,keys:'\x1b[B'.repeat(5)+'\r'},{wait:question,keys:'\x1b[B\r'},
      {wait:destination,keys:'\r'},{wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const [session]=[...nativeSessionFiles('pi',f.env,f.home)];
    expect(readFileSync(session,'utf8')).toContain('Review synthetic Beta evidence.');
    expect(readFileSync(session,'utf8')).not.toContain('Review synthetic Alpha evidence.');
    expect(result.transcript.match(/Agent Capsule · Pick a conversation/g)).toHaveLength(1);
  }finally{f.close();}
},25000);

test('returning from targets retains the original source proof for the final confirmation race',()=>{
  const f=fixture();
  try{
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[B'.repeat(5)+'\r'},
      {wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r',appendPath:source}]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Session changed');f.unwritten();
  }finally{f.close();}
},25000);

test('a conversation in the current project can choose another discovered receiving project without typing paths',()=>{
  const f=fixture();
  try{
    const receiver=join(f.root,'chosen-receiver');piSource(f,receiver,'synthetic-receiver-pi','Keep receiving history.');
    writeFileSync(join(receiver,'business.txt'),'Keep receiving files.\n');
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'p'},{wait:projectQuestion,keys:'\x1b[B\r'},
      {wait:'Continue in this project with Pi · '+receiver,keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const launched=JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8'));expect(launched.cwd).toBe(receiver);
    expect(readFileSync(launched.args[1],'utf8')).toContain('Review synthetic Alpha evidence.');
    expect(readFileSync(join(receiver,'business.txt'),'utf8')).toBe('Keep receiving files.\n');
    expect(readFileSync(source)).toEqual(before);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(2);
  }finally{f.close();}
},25000);

test('cancelling a receiving-project change from the current project writes no migration state',()=>{
  const f=fixture();
  try{
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),before=readFileSync(source);
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'p'},{wait:projectQuestion,keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);expect(readFileSync(source)).toEqual(before);f.unwritten();
  }finally{f.close();}
},25000);

test('changing the receiving project keeps the selected source proof through final confirmation',()=>{
  const f=fixture();
  try{
    const receiver=join(f.root,'chosen-receiver');piSource(f,receiver,'synthetic-receiver-pi','Keep receiving history.');
    const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'p'},{wait:projectQuestion,keys:'\x1b[B\r'},
      {wait:'Continue in this project with Pi · '+receiver,keys:'\r',appendPath:source}]);
    expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Session changed');
    expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(1);
  }finally{f.close();}
},25000);

test('a receiving project replaced after selection is rejected before creating migration state',()=>{
  for(const kind of ['other','profile','replacement']){
    const f=fixture();
    try{
      const receiver=join(f.root,'chosen-receiver'),moved=join(f.root,'original-receiver');piSource(f,receiver,'synthetic-receiver-pi','Keep receiving history.');
      const target=kind==='profile'?f.env.DSH_HOME:join(f.root,'unselected-project');mkdirSync(target,{recursive:true});
      writeFileSync(join(target,'sentinel.txt'),'Keep this directory.\n');
      const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
        {wait:'Continue in this project with',keys:'p'},{wait:projectQuestion,keys:'\x1b[B\r'},
        {wait:'Continue in this project with Pi · '+receiver,keys:'\r',replaceDirectory:{path:receiver,moveTo:moved,...(kind==='replacement'?{}:{target})}}]);
      expect(result.code,result.transcript).toBe(1);expect(result.transcript).toContain('Receiving project changed');
      expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(1);
      expect(readFileSync(join(target,'sentinel.txt'),'utf8')).toBe('Keep this directory.\n');
      expect(existsSync(join(target,'.agents'))).toBe(false);
    }finally{f.close();}
  }
},25000);

test('ordinary receiving-project file additions do not invalidate the chosen directory',()=>{
  const f=fixture();
  try{
    const receiver=join(f.root,'chosen-receiver');piSource(f,receiver,'synthetic-receiver-pi','Keep receiving history.');
    const edit=join(f.root,'business-edit.txt');writeFileSync(edit,'Keep the new receiving file.\n');
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'p'},{wait:projectQuestion,keys:'\x1b[B\r'},
      {wait:'Continue in this project with Pi · '+receiver,keys:'\r',copyFile:{from:edit,to:join(receiver,'new-file.txt')}},
      {wait:'Next step',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(2);
    expect(readFileSync(join(receiver,'new-file.txt'),'utf8')).toBe('Keep the new receiving file.\n');
  }finally{f.close();}
},25000);

test('independent client, project and title filters select the correct sealed row among similar conversations',()=>{
  const f=fixture();
  try{
    piSource(f,f.project,'synthetic-current-pi','Current Pi source.');
    const archiveProject=join(f.root,'archive-project');
    const source=piSource(f,archiveProject,'synthetic-archive-pi','Chosen foreign Pi source.');
    const original=readFileSync(source);
    writeFileSync(join(archiveProject,'source-only.txt'),'Source business files stay here.');
    writeFileSync(join(f.project,'destination-only.txt'),'Keep the destination project.');
    const skill=join(archiveProject,'.agents','skills','review-source');mkdirSync(skill,{recursive:true});
    writeFileSync(join(skill,'SKILL.md'),'# Review source\nUse '+join(archiveProject,'source-only.txt')+'\n');
    const result=f.run([...sourceFilters('Pi','archive-project','ALPHA'),{wait:destination,keys:'\r'},
      {wait:projectQuestion,keys:'\x1b[A\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Client: Pi · Project: archive-project');
    expect(result.transcript).toContain('Title: ALPHA · 1 conversation');
    const launch=JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8'));
    expect(launch.cwd).toBe(f.project);
    const restored=readFileSync(launch.args[1],'utf8');
    expect(restored).toContain('Chosen foreign Pi source.');
    expect(restored).not.toContain('Current Pi source.');
    expect(result.transcript).toContain('Source project files will stay in place.');
    expect(existsSync(join(f.project,'source-only.txt'))).toBe(false);
    expect(readFileSync(join(f.project,'destination-only.txt'),'utf8')).toBe('Keep the destination project.');
    expect(readFileSync(join(f.project,'.agents','skills','review-source','SKILL.md'),'utf8')).toContain(join(f.project,'source-only.txt'));
    expect(readFileSync(source)).toEqual(original);
  }finally{f.close();}
},25000);

test('filtered and empty search results can be cancelled without writing any state',()=>{
  const f=fixture();
  try{
    const filtered=f.run([{wait:question,keys:'beta'},
      {wait:'1 conversation',keys:'\x03'}]);
    expect(filtered.code,filtered.transcript).toBe(0);f.unwritten();
    const empty=f.run([{wait:question,keys:'missing-synthetic-conversation'},
      {wait:'0 conversations',keys:'\x03'}]);
    expect(empty.code,empty.transcript).toBe(0);f.unwritten();
    const picker=f.run([{wait:question,keys:'beta'},
      {wait:'1 conversation',keys:'\x03'}],['save','--pick']);
    expect(picker.code,picker.transcript).toBe(0);f.unwritten();
  }finally{f.close();}
},25000);

test('client and project filters keep the selected original snapshot for the race check',()=>{
  const f=fixture();
  try{
    piSource(f,f.project,'synthetic-current-pi','Current Pi source.');
    const archiveProject=join(f.root,'archive-project');
    const original=piSource(f,archiveProject,'synthetic-archive-pi','Chosen foreign Pi source.');
    const result=f.run([...sourceFilters('Pi','archive-project'),{wait:destination,keys:'\r'},
      {wait:projectQuestion,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r',appendPath:original}]);
    expect(result.code,result.transcript).toBe(1);
    expect(result.transcript).toContain('Session changed');
    expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);
    expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(2);
  }finally{f.close();}
},25000);

test('the project picker can receive a conversation in the source or another discovered project',()=>{
  for(const choice of ['source','discovered']){
    const f=fixture();
    try{
      const source=join(f.root,'archive-project'),other=join(f.root,'another-project');
      const native=piSource(f,source,'synthetic-archive-pi','Chosen source conversation.');
      piSource(f,other,'synthetic-other-pi','Another project conversation.');
      const original=readFileSync(native);
      const result=f.run([...sourceFilters('Pi','archive-project'),
        {wait:destination,keys:'\r'},{wait:projectQuestion,keys:choice==='source'?'\r':'\x1b[B\r'},
        {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
      expect(result.code,result.transcript).toBe(0);
      const launch=JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8'));
      expect(launch.cwd).toBe(choice==='source'?source:other);
      expect(readFileSync(launch.args[1],'utf8')).toContain('Chosen source conversation.');
      expect(readFileSync(native)).toEqual(original);
    }finally{f.close();}
  }
},25000);

test('cancelling the destination project or its confirmation leaves the selected source and target untouched',()=>{
  const f=fixture();
  try{
    const source=piSource(f,join(f.root,'archive-project'),'synthetic-archive-pi','Chosen source conversation.');
    const original=readFileSync(source),target=readFileSync(join(f.project,'AGENTS.md'));
    for(const confirm of [false,true]){
      const result=f.run([...sourceFilters('Pi','archive-project'),
        {wait:destination,keys:'\r'},{wait:projectQuestion,keys:confirm?'\r':'\x03'},
        ...(confirm?[{wait:'Continue in this project with',keys:'\x03'}]:[])]);
      expect(result.code,result.transcript).toBe(0);
      expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);
      expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(1);
      expect(readFileSync(source)).toEqual(original);
      expect(readFileSync(join(f.project,'AGENTS.md'))).toEqual(target);
      expect(existsSync(join(f.project,'.agents'))).toBe(false);
    }
  }finally{f.close();}
},25000);

test('starting from HOME excludes state directories and defaults to the original project before confirmation',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:projectQuestion,keys:'\r'},{wait:'Continue in this project with',keys:'\x03'}],[],undefined,f.home);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Continue in this project with Pi · '+f.project);
    expect(result.transcript).toContain('Current directory contains or is inside session or capsule state');
    expect(result.transcript).not.toContain('Current project · home');
    f.unwritten();
    const prepared=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:projectQuestion,keys:'\r'},{wait:'Continue in this project with',keys:'\r'},
      {wait:'Next step',keys:'\r'}],[],undefined,f.home);
    expect(prepared.code,prepared.transcript).toBe(0);
    expect(prepared.transcript).not.toContain('Choose a project separate from the session home and capsule store');
    expect(JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8')).cwd).toBe(f.project);
  }finally{f.close();}
},25000);

test('a source in HOME is validated before the same-project shortcut and offers a valid discovered project',()=>{
  const f=fixture();
  try{
    const state=join(f.env.CODEX_HOME,'sessions','2025','01','01');
    for(const name of readdirSync(state)){
      const file=join(state,name);
      writeFileSync(file,readFileSync(file,'utf8').replaceAll(f.project,f.home));
    }
    const native=piSource(f,f.project,'synthetic-safe-project','Safe discovered project.');
    const original=readFileSync(native),inventory=readdirSync(f.root,{recursive:true}).sort();
    const result=f.run([...sourceFilters('Codex',f.home),
      {wait:destination,keys:'\r'},{wait:projectQuestion,keys:'\r'},
      {wait:'Continue in this project with',keys:'\x03'}],[],undefined,f.home);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Continue in this project with Pi · '+f.project);
    expect(result.transcript).not.toContain('Current project · home');
    expect(readFileSync(native)).toEqual(original);
    expect(readdirSync(f.root,{recursive:true}).sort()).toEqual(inventory);
  }finally{f.close();}
},25000);

test('state aliases with missing leaf directories are rejected before confirmation and cancelling writes nothing',()=>{
  for(const kind of ['harness','store']){
    const f=fixture();
    try{
      const state=join(f.project,'state');mkdirSync(state);
      if(kind==='harness')symlinkSync(state,join(f.home,'.pi'),'dir');
      else{
        f.env.CAPSULE_HOME=join(f.home,'capsule-alias');
        symlinkSync(state,f.env.CAPSULE_HOME,'dir');
      }
      const inventory=readdirSync(f.root,{recursive:true}).sort();
      const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),original=readFileSync(source);
      const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
        {wait:'Choose an existing project directory',keys:'\x03'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript).toContain('Current directory contains or is inside session or capsule state');
      expect(result.transcript).not.toContain('Continue in this project with');
      expect(readFileSync(source)).toEqual(original);
      expect(readdirSync(f.root,{recursive:true}).sort()).toEqual(inventory);
    }finally{f.close();}
  }
},25000);

test('Client, Project and Title support Back, clearing and Reset without writing state',()=>{
  const f=fixture();
  try{
    const source=piSource(f,join(f.root,'archive-project'),'synthetic-archive-pi','Chosen source conversation.');
    const original=readFileSync(source),inventory=readdirSync(f.root,{recursive:true}).sort();
    for(const [up,page] of [[4,'Filter by client'],[3,'Filter by project'],[2,'Filter by title or first message']] as const){
      const cancelled=f.run([{wait:question,keys:control(up)},{wait:page,keys:'\x03'}]);
      expect(cancelled.code,cancelled.transcript).toBe(0);
    }
    const result=f.run([{wait:question,keys:control(4)},{wait:'Filter by client',keys:'Pi\r'},
      {wait:question,keys:control(3)},{wait:'Filter by project',keys:'archive-project\r'},
      {wait:question,keys:control(2)},{wait:'Filter by title or first message',keys:'ALPHA\r'},
      {wait:'Title: ALPHA · 1 conversation',keys:control(2)},
      {wait:'Filter by title or first message',keys:'\x1b[B\r'},
      {wait:'Title: All titles · 1 conversation',keys:control(3)},
      {wait:'Filter by project',keys:'\x1b[A\r'},
      {wait:'Client: Pi · Project: archive-project',keys:control(1)},
      {wait:'Title: All titles · 3 conversations',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Client: All clients · Project: All projects');
    expect(result.transcript).toContain('Back to conversations');
    expect(result.transcript).toContain('Reset all filters');
    expect(readFileSync(source)).toEqual(original);
    expect(readdirSync(f.root,{recursive:true}).sort()).toEqual(inventory);
  }finally{f.close();}
},25000);

const noFacetMatches='No matches. Edit the search, or use arrow keys to choose All or Back.';
const facetCases=[{up:4,page:'Filter by client',query:'Codex',selected:'Client: Codex',all:'Client: All clients'},
  {up:3,page:'Filter by project',query:'reviewer',selected:"Project: reviewer's project",all:'Project: All projects'}];

test('an unmatched client or project query stays open and Back preserves the existing filter',()=>{
  for(const facet of facetCases){
    const f=fixture();
    try{
      const result=f.run([{wait:question,keys:control(facet.up)},{wait:facet.page,keys:facet.query+'\r'},
        {wait:question,keys:control(facet.up)},{wait:facet.page,keys:'nonexistent-filter\r'},
        {wait:noFacetMatches,keys:'\x1b[B\r'},{wait:question,keys:'\x03'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript.slice(result.transcript.lastIndexOf(question))).toContain(facet.selected);f.unwritten();
    }finally{f.close();}
  }
},25000);

test('an unmatched client or project query can be edited into a valid filter',()=>{
  for(const facet of facetCases){
    const f=fixture();
    try{
      const query='nonexistent-filter';
      const result=f.run([{wait:question,keys:control(facet.up)},{wait:facet.page,keys:query+'\r'},
        {wait:noFacetMatches,keys:'\x7f'.repeat(query.length)+facet.query+'\r'},{wait:question,keys:'\x03'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript.slice(result.transcript.lastIndexOf(question))).toContain(facet.selected);f.unwritten();
    }finally{f.close();}
  }
},25000);

test('arrow-key navigation can explicitly choose All despite an unmatched facet query',()=>{
  for(const facet of facetCases){
    const f=fixture();
    try{
      const result=f.run([{wait:question,keys:control(facet.up)},{wait:facet.page,keys:facet.query+'\r'},
        {wait:question,keys:control(facet.up)},{wait:facet.page,keys:'nonexistent-filter\r'},
        {wait:noFacetMatches,keys:'\x1b[B\x1b[A\r'},{wait:question,keys:'\x03'}]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript.slice(result.transcript.lastIndexOf(question))).toContain(facet.all);f.unwritten();
    }finally{f.close();}
  }
},25000);

test('unmatched title filters still apply their query and show zero conversations',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:control(2)},{wait:'Filter by title or first message',keys:'nonexistent-title\r'},
      {wait:'Title: nonexistent-title · 0 conversations',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);expect(result.transcript).not.toContain(noFacetMatches);f.unwritten();
  }finally{f.close();}
},25000);

test('the client facet accepts the DSH short name as well as display names',()=>{
  const f=fixture();
  try{
    const bucket='--'+f.project.replace(/^[/\\]/,'').replace(/[/\\:]/g,'-')+'--';
    const directory=join(f.env.DSH_HOME,'sessions',bucket,'synthetic-dsh');mkdirSync(directory,{recursive:true});
    const source=join(directory,'session.v4.jsonl'),rows=[
      {type:'session',version:4,id:'synthetic-dsh',cwd:f.project,createdAt:1,isSeeded:false,delegationDepth:0},
      {type:'turn/start',seq:0,time:1,data:{turn:1}},
      {type:'turn/end',seq:1,time:100,data:{turn:1,reason:{kind:'completed'}}},
    ];
    writeFileSync(source,rows.map(row=>JSON.stringify(row)).join('\n')+'\n');const before=readFileSync(source);
    const result=f.run([{wait:question,keys:control(4)},{wait:'Filter by client',keys:'dsh\r'},{wait:question,keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript.slice(result.transcript.lastIndexOf(question))).toContain('Client: DeepSeek Harness');
    expect(readFileSync(source)).toEqual(before);f.unwritten();
  }finally{f.close();}
},25000);

test('a completed conversation older than the recent fifty remains searchable in the discovery snapshot',()=>{
  const f=fixture();
  try{
    const sourceProject=join(f.root,'older-project');mkdirSync(sourceProject);
    const directory=join(f.env.CODEX_HOME,'sessions','2025','01','01');
    const template=readFileSync(join(directory,'rollout-0.jsonl'),'utf8');
    for(let index=0;index<61;index++){
      const id='00000000-0000-4000-8000-'+String(index).padStart(12,'0');
      const text=index===0?'Find the older-window target.':'Synthetic recent distractor '+index+'.';
      const file=join(directory,'rollout-window-'+index+'.jsonl');
      writeFileSync(file,template.replaceAll(f.ids[0],id).replaceAll(f.project,sourceProject).replaceAll('Review synthetic Alpha evidence.',text));
      const time=index===0?1:Date.now()/1000+index;utimesSync(file,time,time);
    }
    expect([...nativeSessionFiles('codex',f.env,f.home)]).toHaveLength(63);
    const result=f.run([{wait:question,keys:'older-window target'},{wait:'1 conversation',keys:'\r'},
      {wait:destination,keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Codex · older-project · Find the older-window target.');
    f.unwritten();
  }finally{f.close();}
},25000);

test('unavailable conversations show their reason and cannot advance to a destination',()=>{
  for(const args of [[],['save','--pick']]){
    const f=fixture();
    try{
      const source=join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl');
      appendFileSync(source,JSON.stringify({timestamp:'2025-01-03T00:00:00.000Z',type:'event_msg',payload:{type:'task_started'}})+'\n');
      const original=readFileSync(source);
      const result=f.run([{wait:question,keys:'Alpha'},{wait:'1 conversation (1 unavailable)',keys:'\r'},
        {wait:'This conversation cannot be imported',keys:'\r'},{wait:question,keys:'\x03'}],args);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript).toContain('Unavailable · Codex');
      expect(result.transcript).toContain('Conversation unavailable');
      expect(result.transcript).toContain('open turn or outstanding tool call');
      expect(result.transcript).not.toContain(destination);
      expect(readFileSync(source)).toEqual(original);f.unwritten();
    }finally{f.close();}
  }
},25000);

test('GUI titles are searchable while project names distinguish equal titles before moving the cursor',()=>{
  const f=fixture();
  try{
    const directory=join(f.env.CODEX_HOME,'sessions','2025','01','01'),other=join(f.root,'other-project');mkdirSync(other);
    const id='33333333-3333-4333-8333-333333333333',title='Shared GUI creation title';
    writeFileSync(join(directory,'rollout-other.jsonl'),readFileSync(join(directory,'rollout-0.jsonl'),'utf8').replaceAll(f.ids[0],id).replaceAll(f.project,other));
    expect([...nativeSessionFiles('codex',f.env,f.home)]).toHaveLength(3);
    writeFileSync(join(f.env.CODEX_HOME,'session_index.jsonl'),[f.ids[0],id].map(id=>JSON.stringify({id,thread_name:title})).join('\n')+'\n');
    const result=f.run([{wait:question,keys:title},{wait:'2 conversations',keys:'\x03'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain("Codex · reviewer's project · "+title);
    expect(result.transcript).toContain('Codex · other-project · '+title);
    const firstMessage=f.run([{wait:question,keys:'Beta evidence'},{wait:'1 conversation',keys:'\x03'}]);
    expect(firstMessage.code,firstMessage.transcript).toBe(0);f.unwritten();
  }finally{f.close();}
},25000);

test('the reusable title chooser returns the original sealed row and matches both GUI title and first message',async()=>{
  type Options=import('@clack/prompts').AutocompleteOptions<string>;
  type Context=ThisParameterType<Exclude<Options['options'],unknown[]>>;
  const workspace=join(tmpdir(),'synthetic-ui-project');
  const row:DiscoveredSession=Object.freeze({harness:'codex',session:join(workspace,'source.jsonl'),workspace,nativeCwd:workspace,
    completedAtMs:1,id:'synthetic-source',title:'GUI creation title',firstMessage:'Different first-message preview'});
  const ui={autocomplete:async(options:Options)=>{
    const getter=options.options;
    if(typeof getter!=='function')throw new Error('Expected in-memory search options');
    for(const query of ['GUI creation','first-message preview']){
      const found=getter.call({userInput:query,focusedValue:options.initialValue} as Context).filter(item=>item.value.startsWith('session:'));
      expect(found).toHaveLength(1);expect(found[0].label).toContain('GUI creation title');
    }
    return 'session:0';
  }} as unknown as typeof import('@clack/prompts');
  expect(await selectSession([row],ui)).toBe(row);
});


function fixtureCapsule(f:ReturnType<typeof fixture>,archive=join(f.project,'synthetic.capsule')){
  const saved=spawnSync(node,[cli,'save','--session',join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl'),
    '--harness','codex','--workspace',f.project,'--workspace-mode','none','-o',archive,'--json'],{cwd:f.project,env:f.env,encoding:'utf8'});
  expect(saved.status,saved.stderr).toBe(0);return archive;
}

test('plain load and open file commands skip path entry and launch the chosen destination',()=>{
  for(const [command,name] of [['load','synthetic.capsule'],['open','synthetic.capsule'],['load','-synthetic.capsule']]){
    const f=fixture();
    try{
      fixtureCapsule(f,join(f.project,name));
      const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
        {wait:'Next step',keys:'\r'}],name.startsWith('-')?[command,'--',name]:[command,name]);
      expect(result.code,result.transcript).toBe(0);
      expect(result.transcript).not.toContain('Choose a capsule');
      expect(result.transcript).not.toContain('File path or HTTP(S) URL');
      const launch=JSON.parse(readFileSync(f.env.CAPSULE_TEST_LAUNCH,'utf8'));
      expect(launch.cwd).toBe(f.project);
      expect(launch.args[0]).toBe('--session');
      expect(readFileSync(launch.args[1],'utf8')).toContain('Review synthetic Alpha evidence.');
    }finally{f.close();}
  }
},25000);

test('one short load URL command imports through HTTP and copies the full continuation command',()=>{
  const f=fixture();
  try{
    const archive=fixtureCapsule(f,join(f.root,'synthetic.capsule'));
    const result=f.run([{wait:destination,keys:'\r'},{wait:'Import into this project:',keys:'\r'},
      {wait:'Next step',keys:'\x1b[B\r'}],['load','{{capsule-url}}'],archive);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).not.toContain('Choose a capsule');
    expect(result.transcript).not.toContain('File path or HTTP(S) URL');
    const [session]=[...nativeSessionFiles('pi',f.env,f.home)];
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && PI_CODING_AGENT_DIR='+shellWord(f.env.PI_CODING_AGENT_DIR)+' pi --session '+shellWord(session));
  }finally{f.close();}
},25000);

test('a short import can be cancelled before writing while explicit options keep the existing CLI path',()=>{
  const f=fixture();
  try{
    const archive=join(f.project,'pending.capsule');writeFileSync(archive,'Synthetic content is not read before confirmation.');
    const cancelled=f.run([{wait:destination,keys:'\x03'}],['load',archive]);
    expect(cancelled.code,cancelled.transcript).toBe(0);f.unwritten();
    for(const flags of [
      ['--json'],['--to','pi'],['--target','pi'],['--attach',f.project],['--into',join(f.root,'destination')],
      ['--isolated-state'],['--here'],['--workspace',f.project],['--store',join(f.root,'explicit-store')],['--no-tool-rewrite'],
    ]){
      const result=f.run([],['open',archive,...flags]);
      expect(result.code,result.transcript).toBe(1);
      expect(result.transcript).not.toContain(destination);
      expect(result.transcript).not.toContain('Choose a capsule');
    }
    const script=spawnSync(node,[cli,'load',archive],{cwd:f.project,env:f.env,encoding:'utf8'});
    expect(script.status).toBe(1);
    expect(script.stderr).not.toContain(destination);
  }finally{f.close();}
},25000);
