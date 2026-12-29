import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ChatSelections,grab} from '../src/chat-pull.ts';
import {createBundle} from '../src/bundle.ts';
import {save} from '../src/image.ts';
import {chatCommand} from '../integrations/chat-command.ts';
import {retainHostIO} from '../integrations/host-io.ts';
import {discoverSessions} from '../src/session-discovery.ts';
import {Store} from '../src/store.ts';

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-destination-')));
  const home=join(root,'home'),source=join(root,'source'),target=join(root,'target');
  const env={HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi','agent'),
    DSH_HOME:join(home,'.dsh'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.capsule')};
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

for(const harness of ['pi','dsh'] as const)test(harness+' chat opens picked archives as files, including quoted and relative mentions',async()=>{
  const f=fixture(),release=retainHostIO();
  try{
    const run=(text:string)=>chatCommand(text+' --store ../store',{
      harness,id:'test',cwd:f.target,session:'',selections:new ChatSelections(),help:'help',activeTools:async()=>[],
      capture:async()=>{throw new Error('Unexpected current chat capture');},
      activate:async recovery=>({accepted:true,text:recovery.image}),
    });
    const {image}=save(f.store,{workspace:f.source,session:f.session,harness:'codex',workspaceMode:'none',
      content:{chat:'full',skills:'none',paths:'keep'}});
    const downloads=join(f.home,'Downloads');
    mkdirSync(downloads);
    await createBundle(f.store,image,join(downloads,'team @ draft.capsule'));
    await createBundle(f.store,image,join(f.target,'draft.capsule'));
    expect(await run('load @"~/Downloads/team @ draft.capsule" --attach .')).toBe(image);
    const picked=join(downloads,"reviewer's.capsule");
    await createBundle(f.store,image,picked);
    expect(await run("load @~/Downloads/reviewer's.capsule --attach .")).toBe(image);
    expect(JSON.parse(await run('inspect @draft.capsule')).id).toBe(image);
    expect(await run('import -i @draft.capsule --ref draft-copy')).toContain('Ref draft-copy');
    const other=save(f.store,{ref:'draft.capsule',workspace:f.source,session:f.session,harness:'codex',workspaceMode:'all',
      content:{chat:'full',skills:'none',paths:'keep'}});
    expect(other.image).not.toBe(image);
    expect(await run('load @draft.capsule --attach .')).toBe(image);
    expect(await run('load draft.capsule --attach . --on-conflict skip-workspace')).toBe(other.image);
  }finally{release();f.close();}
});

test('chat can retry an export from the published image after a save conflict',async()=>{
  const f=fixture(),release=retainHostIO();
  try{
    const run=(text:string)=>chatCommand(text+' --store ../store',{
      harness:'pi',id:'test',cwd:f.target,session:'',selections:new ChatSelections(),help:'help',activeTools:async()=>[],
      capture:async()=>{throw new Error('Unexpected current chat capture');},
      activate:async()=>{throw new Error('Unexpected restore');},
    });
    save(f.store,{ref:'draft',workspace:f.source,session:f.session,harness:'codex',workspaceMode:'none'});
    const taken=join(f.target,'taken.capsule');
    writeFileSync(taken,'original');
    const failure=await run('save --from draft -t copy -o taken.capsule').catch(error=>error.message);
    const image=f.store.resolve('copy');
    expect(failure).toContain('Saved copy ('+image+'), but export failed.');
    expect(readFileSync(taken,'utf8')).toBe('original');
    expect(await run('export '+image+' -o retry.capsule')).toContain(image);
  }finally{release();f.close();}
});

for(const harness of ['pi','dsh'] as const)test(harness+' chat separates attachment conflicts from history import conflicts',async()=>{
  const f=fixture(),release=retainHostIO();
  try{
    const run=(text:string)=>chatCommand(text,{
      harness,id:'test',cwd:f.target,session:'',selections:new ChatSelections(),help:'help',activeTools:async()=>[],
      capture:async()=>{throw new Error('Unexpected current chat capture');},
      activate:async recovery=>({accepted:true,text:recovery.attachReceipt!.policy}),
    });
    save(f.store,{ref:'draft',workspace:f.source,session:f.session,harness:'codex',workspaceMode:'all',
      content:{chat:'full',skills:'none',paths:'keep'}});
    const load='load draft --store ../store --attach . --on-conflict ';
    const file=join(f.target,'business.txt'),original=readFileSync(file,'utf8');
    await expect(run('load draft --on-conflict fail')).rejects.toThrow('requires --attach');
    await expect(run(load+'keep-both')).rejects.toThrow('Invalid --on-conflict');
    await expect(run(load+'fail --into ../failed')).rejects.toThrow('Attach conflict');
    expect(readFileSync(file,'utf8')).toBe(original);
    expect(await run(load+'skip-workspace --into ../skipped')).toBe('skip-workspace');
    expect(readFileSync(file,'utf8')).toBe(original);
    expect(await run(load+'backup --into ../saved')).toBe('backup');
    expect(readFileSync(file,'utf8')).toBe(readFileSync(join(f.source,'business.txt'),'utf8'));
    expect(readFileSync(join(f.target,'../saved/backups/business.txt'),'utf8')).toBe(original);

    await run('recall export -o before.hcapsule');
    expect(await run('recall import @before.hcapsule')).toContain('Imported 1 sessions');
    writeFileSync(f.session,readFileSync(f.session,'utf8').replaceAll('Synthetic review complete','Revised review'));
    await run('recall export -o after.hcapsule');
    for(const flag of ['fail','backup','skip-workspace'])
      await expect(run('recall import after.hcapsule --on-conflict '+flag)).rejects.toThrow('Usage');
    expect(await run('recall import after.hcapsule --on-conflict keep-both')).toContain('1 kept both');
  }finally{release();f.close();}
},15000);

test('chat accepts the Doubao selector for history only',async()=>{
  const f=fixture(),release=retainHostIO();
  try{
    const run=(text:string)=>chatCommand(text,{
      harness:'pi',id:'test',cwd:f.target,session:'',selections:new ChatSelections(),help:'help',activeTools:async()=>[],
      capture:async()=>{throw new Error('Unexpected current chat capture');},
      activate:async()=>{throw new Error('Unexpected restore');},
    });
    writeFileSync(join(f.target,'pairs.json'),JSON.stringify([{query:'隔离查询',response:'测试回答'}]));
    expect(await run('recall import @pairs.json --harness doubao')).toContain('Imported 1 sessions');
    expect(await run('history --harness doubao --role user')).toContain('隔离查询');
    expect(await run('recall export --harness doubao -o office.hcapsule')).toContain('1 indexed office');
    await expect(run('save --harness doubao')).rejects.toThrow('Unknown source harness');
    writeFileSync(join(f.target,'web.capchat'),JSON.stringify({format:'capsule.browser.v1',client:'doubao-web',
      conversation:'b'.repeat(64),messages:[{role:'user',text:'合成网页提问',postedAt:'2026-03-04T05:06:07.000Z'}]}));
    expect(await run('recall import @web.capchat --harness doubao-web')).toContain('Imported 1 sessions');
    expect(await run('recall export --recap --harness doubao-web')).toContain('Timestamped prompts · 1');
    await expect(run('recall export --recap --harness doubao')).rejects.toThrow('one web client');
    await expect(run('recall --recap --harness doubao-web')).rejects.toThrow('recall export');
  }finally{release();f.close();}
});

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
