import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {grab} from '../src/chat-pull.ts';
import {discoverSessions} from '../src/session-discovery.ts';
import {Store} from '../src/store.ts';

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-destination-')));
  const home=join(root,'home'),source=join(root,'source'),target=join(root,'target');
  const env={HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi','agent'),
    DSH_HOME:join(home,'.dsh'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.agentcapsule')};
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  for(const directory of [source,target])mkdirSync(directory,{recursive:true});
  writeFileSync(join(source,'AGENTS.md'),'Source project rules.\n');
  writeFileSync(join(target,'AGENTS.md'),'Keep destination rules.\n');
  writeFileSync(join(source,'business.txt'),'Source draft stays in the source project.\n');
  writeFileSync(join(target,'business.txt'),'Destination draft must stay byte-exact.\n');
  const skill=join(source,'.agents','skills','review');mkdirSync(skill,{recursive:true});
  writeFileSync(join(skill,'SKILL.md'),'# Review\nRead '+join(source,'business.txt')+'\n');
  const state=join(env.CODEX_HOME,'sessions','2025','01','01');mkdirSync(state,{recursive:true});
  const session=join(state,'rollout-synthetic.jsonl'),timestamp='2025-01-01T00:00:00.000Z';
  const text='Read '+join(source,'business.txt');
  const rows=[
    {type:'session_meta',payload:{id:'11111111-1111-4111-8111-111111111111',timestamp,cwd:source,originator:'codex_exec',cli_version:'0.135.0',source:'exec'}},
    {type:'event_msg',payload:{type:'task_started'}},
    {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text}]}},
    {type:'event_msg',payload:{type:'user_message',message:text,local_images:[]}},
    {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Synthetic review complete.'}]}},
    {type:'event_msg',payload:{type:'task_complete',last_agent_message:'Synthetic review complete.'}},
  ];
  writeFileSync(session,rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n');
  return {source,target,session,env,home,store:new Store(join(root,'store')),close:()=>{
    for(const key of Object.keys(env))if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];
    rmSync(root,{recursive:true,force:true});
  }};
}

test('an explicit UI destination rebinds history and installs skills without replacing business files or project policy',async()=>{
  const f=fixture();
  try{
    const [selected]=await discoverSessions(f.source,{env:f.env,home:f.home});
    const original=readFileSync(f.session),sourceDraft=readFileSync(join(f.source,'business.txt'));
    const result=await grab(f.store,f.source,'pi',f.target,{selected,destinationWorkspace:f.target});
    expect(result.restored.workspace).toBe(f.target);
    const native=readFileSync(result.restored.session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
    expect(native[0].cwd).toBe(f.target);
    expect(JSON.stringify(native.filter(row=>row.type==='message'&&row.message.role==='user'))).toContain(join(f.target,'business.txt'));
    expect(readFileSync(join(f.target,'business.txt'),'utf8')).toBe('Destination draft must stay byte-exact.\n');
    expect(readFileSync(join(f.target,'AGENTS.md'),'utf8')).toBe('Keep destination rules.\n');
    expect(readFileSync(join(f.target,'.agents','skills','review','SKILL.md'),'utf8')).toContain(join(f.target,'business.txt'));
    expect(result.restored.activatedResources).toContain('.agents/skills/review');
    expect(readFileSync(f.session)).toEqual(original);
    expect(readFileSync(join(f.source,'business.txt'))).toEqual(sourceDraft);
    const image=f.store.image(result.image);
    expect(image.workspaceMode).toBe('none');
    expect(f.store.json<{entries:unknown[]}>(image.workspace).entries).toHaveLength(0);
  }finally{f.close();}
});

test('chat grab keeps its source-project contract when no UI destination was supplied',async()=>{
  const f=fixture();
  try{
    const [selected]=await discoverSessions(f.source,{env:f.env,home:f.home});
    const original=readFileSync(f.session);
    const result=await grab(f.store,f.source,'pi',f.target,{selected});
    expect(result.restored.workspace).toBe(f.source);
    expect(readFileSync(join(f.target,'business.txt'),'utf8')).toBe('Destination draft must stay byte-exact.\n');
    expect(existsSync(join(f.target,'.agents'))).toBe(false);
    expect(readFileSync(f.session)).toEqual(original);
  }finally{f.close();}
});

test('the UI destination respects Git-ignored skills when moving to another project',async()=>{
  const f=fixture();
  try{
    const git=spawnSync('git',['init','-q',f.source],{encoding:'utf8'});expect(git.status,git.stderr).toBe(0);
    const ignored=join(f.source,'.agents/skills/private-review');mkdirSync(ignored,{recursive:true});
    writeFileSync(join(ignored,'SKILL.md'),'# Synthetic ignored local notes\n');
    writeFileSync(join(f.source,'.gitignore'),'.agents/skills/private-review/\n');
    const [selected]=await discoverSessions(f.source,{env:f.env,home:f.home});
    const result=await grab(f.store,f.source,'pi',f.target,{selected,destinationWorkspace:f.target});
    expect(result.restored.workspace).toBe(f.target);
    expect(existsSync(join(f.target,'.agents/skills/review/SKILL.md'))).toBe(true);
    expect(existsSync(join(f.target,'.agents/skills/private-review'))).toBe(false);
  }finally{f.close();}
});
