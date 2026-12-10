import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {shellWord} from '../src/cli-paths.ts';
import {nativeSessionFiles} from '../src/session-discovery.ts';

const cli=resolve(import.meta.dir,'../lib/cli.js');
const probe=resolve(import.meta.dir,'cli-pty-probe.py');
const node=process.env.CAPSULE_NODE24??process.env.AGENT_GO_NODE24??Bun.which('node')??process.execPath;
const question='Which conversation would you like to continue?';
const destination='Where would you like to continue?';
const projectQuestion='Which project should receive this conversation?';
type Step={wait:string;keys:string;appendPath?:string};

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
  const run=(steps:Step[],args:string[]=[],httpArchive?:string)=>{
    const child=spawnSync('python3',[probe],{input:JSON.stringify({argv:[node,cli,...args],cwd:project,env,steps,httpArchive}),encoding:'utf8',timeout:20000});
    if(child.status!==0)throw new Error(child.stderr||child.stdout);
    return JSON.parse(child.stdout) as {code:number;transcript:string};
  };
  const unwritten=()=>{
    expect(existsSync(env.CAPSULE_HOME)).toBe(false);
    for(const name of ['.agentcapsule','.capsule','.agent-go'])expect(existsSync(join(home,name))).toBe(false);
    expect(existsSync(env.PI_CODING_AGENT_DIR)).toBe(false);
  };
  return {root,home,project,env,ids,run,unwritten,close:()=>rmSync(root,{recursive:true,force:true})};
}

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
    expect(result.transcript).toContain('cd '+shellWord(f.project)+' && pi --session '+shellWord(launch.args[1])+'\n');
    expect(launch.args[1]).toMatch(/\.jsonl$/);
    expect(result.transcript).not.toContain(projectQuestion);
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
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && pi --session '+shellWord(session));
  }finally{f.close();}
},25000);

test('saving from the menu confirms a suggested Desktop filename without typing a path',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\x1b[A\r'},
      {wait:'Save location',keys:'\r'},{wait:'Save a private backup including project files',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    const files=readdirSync(join(f.home,'Desktop'));
    expect(files).toHaveLength(1);expect(files[0]).toMatch(/\.capsule$/);
    expect(result.transcript).toContain('Private backup saved.');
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
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && pi --session '+shellWord(session));
  }finally{f.close();}
},25000);


test('a source changed after selection is refused before any store or destination is created',()=>{
  const f=fixture();
  try{
    const result=f.run([{wait:question,keys:'\r'},{wait:destination,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r',appendPath:join(f.env.CODEX_HOME,'sessions','2025','01','01','rollout-0.jsonl')}]);
    expect(result.code).toBe(1);expect(result.transcript).toContain('Session changed');f.unwritten();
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
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && pi --session '+shellWord(session));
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

test('ordinary title, client and project words select the correct sealed row among similar conversations',()=>{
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
    const result=f.run([{wait:question,keys:'Pi archive-project ALPHA'},
      {wait:'(1 match)',keys:'\r'},{wait:destination,keys:'\r'},
      {wait:projectQuestion,keys:'\r'},
      {wait:'Continue in this project with',keys:'\r'},{wait:'Next step',keys:'\r'}]);
    expect(result.code,result.transcript).toBe(0);
    expect(result.transcript).toContain('Type a title, project or client');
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
    const filtered=f.run([{wait:question,keys:'harness:codex project:reviewer beta'},
      {wait:'(1 match)',keys:'\x03'}]);
    expect(filtered.code,filtered.transcript).toBe(0);f.unwritten();
    const empty=f.run([{wait:question,keys:'missing-synthetic-conversation'},
      {wait:'No matches found',keys:'\x03'}]);
    expect(empty.code,empty.transcript).toBe(0);f.unwritten();
    const picker=f.run([{wait:question,keys:'harness:codex beta'},
      {wait:'(1 match)',keys:'\x03'}],['save','--pick']);
    expect(picker.code,picker.transcript).toBe(0);f.unwritten();
  }finally{f.close();}
},25000);

test('advanced client and project filters keep the selected original snapshot',()=>{
  const f=fixture();
  try{
    piSource(f,f.project,'synthetic-current-pi','Current Pi source.');
    const archiveProject=join(f.root,'archive-project');
    const original=piSource(f,archiveProject,'synthetic-archive-pi','Chosen foreign Pi source.');
    const result=f.run([{wait:question,keys:'harness:pi project:archive-project alpha'},
      {wait:'(1 match)',keys:'\r'},{wait:destination,keys:'\r'},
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
      const result=f.run([{wait:question,keys:'Pi archive-project alpha'},{wait:'(1 match)',keys:'\r'},
        {wait:destination,keys:'\r'},{wait:projectQuestion,keys:choice==='source'?'\x1b[B\r':'\x1b[B\x1b[B\r'},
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
      const result=f.run([{wait:question,keys:'Pi archive-project alpha'},{wait:'(1 match)',keys:'\r'},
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
    expect(readFileSync(f.env.CAPSULE_TEST_CLIPBOARD,'utf8')).toBe('cd '+shellWord(f.project)+' && pi --session '+shellWord(session));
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
