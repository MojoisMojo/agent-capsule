import {execFileSync} from 'node:child_process';
import {afterEach,expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store,save,saveFromImage,saveCaptureRecords,load,createBundle,unbundle,type RecordValue} from '../src/index.ts';
import {codexId,codexRecord,CODEX_VERSION} from '../src/codex-rollout.ts';
import {treePaths} from '../src/inspect.ts';
import {chatModes,fileModes,pathModes,saveSettings,skillModes} from '../src/save-options.ts';

const clean:(()=>void)[]=[];
afterEach(()=>{for(const release of clean.splice(0))release();});
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'content-')));
  const home=join(root,'home'),workspace=join(home,'project'),old=process.env.HOME;
  process.env.HOME=home;
  clean.push(()=>{
    if(old===undefined)delete process.env.HOME;else process.env.HOME=old;
    rmSync(root,{recursive:true,force:true});
  });
  const put=(name:string,body=name)=>{
    mkdirSync(dirname(name),{recursive:true});
    writeFileSync(name,body);
  };
  const store=new Store(join(root,'store'));
  for(const path of ['AGENTS.md','CLAUDE.md','GEMINI.md','skills/one/SKILL.md','.agents/skills/two/SKILL.md','src/used','src/extra','other'])
    put(join(workspace,path),path+' '+workspace);
  const global=(name:string)=>join(home,'.codex','skills',name,'SKILL.md');
  for(const name of ['seen','failed','unused'])put(global(name));
  put(join(dirname(global('seen')),'demo'),'helper');
  symlinkSync(dirname(global('unused')),dirname(global('link')));
  const calls=['src/used',global('seen'),global('failed'),global('link')].map((path,i)=>
    ({type:'toolCall',name:'read',id:'call'+i,arguments:{path}}));
  const messages:RecordValue[]=[
    {role:'user',content:'First '+workspace+' '+global('unused')},
    {role:'assistant',content:[{type:'thinking',thinking:'HIDDEN-THOUGHT'},...calls]},
    ...calls.map(({name,id})=>({role:'toolResult',toolCallId:id,toolName:name,isError:id==='call2',
      details:{private:'RAW-TRACE'},content:[{type:'text',text:'RAW-OUTPUT'}]})),
    {role:'assistant',content:[{type:'text',text:'First answer'}]},
    {role:'user',content:'Second question'},
    {role:'assistant',content:[{type:'text',text:'Second answer'}]},
  ];
  const native:RecordValue[]=[{type:'session',version:3,id:'source',cwd:workspace,timestamp:'2025-01-01T00:00:00Z'},
    ...messages.map((message,i)=>({type:'message',id:String(i+1),parentId:i?String(i):null,message}))];
  const capture={harness:'pi' as const,harnessVersion:'1.5.2',header:{systemPrompt:'PRIVATE-PROMPT'},model:{},native,messages,notes:[]};
  const save=(flags:Parameters<typeof saveSettings>[0],include?:string[],exclude?:string[])=>{
    const saved=saveCaptureRecords(store,capture,{workspace,session:'fixture',...saveSettings(flags),include,exclude});
    return store.image(saved.image);
  };
  const paths=(id?:string)=>id?[...treePaths(store,id)].map(e=>e.path):[];
  return {save,store,paths,workspace,root,home,capture,put};
}

test('workspace baselines, includes and exclusions are independent of local rules and successful global reads',()=>{
  const {save,paths}=fixture();
  expect(save({}).workspaceMode).toBe('used');
  expect(paths(save({workspace:'all',skills:'none'}).workspace)).toEqual(['other','src/extra','src/used']);
  expect(paths(save({workspace:'used'}).workspace)).toEqual(['src/used']);
  const local=save({workspace:'none'},['src'],['src/used']);
  expect(paths(local.workspace)).toEqual(['src/extra']);
  expect(paths(local.resources)).toEqual(['AGENTS.md','CLAUDE.md','GEMINI.md','skills/one/SKILL.md','skills/two/SKILL.md']);
  expect(save({workspace:'all',skills:'none'}).resources).toBeUndefined();
  const auto=save({workspace:'none',skills:'auto'});
  expect(auto.globalSkills).toEqual(['seen']);
  expect(paths(auto.resources)).toContain('skills/seen/demo');
  expect(paths(auto.workspace)).toEqual([]);
});

test('text and calls physically remove hidden data from both planes, with paired native calls on resume',()=>{
  const {save,store,root,workspace}=fixture();
  const snapshot=(chat:string)=>{
    const image=save({chat,skills:'none',workspace:'none'});
    const id=store.putJson(image);
    const text=[...store.reachable(id)].map(key=>store.get(key).toString()).join('\n');
    return {text,image,id};
  };
  const full=snapshot('full');
  expect(full.text).toContain('RAW-OUTPUT');
  expect(full.text).toContain('HIDDEN-THOUGHT');
  const text=snapshot('text');
  const calls=snapshot('calls');
  for(const result of [text,calls]){
    for(const term of ['RAW-TRACE','RAW-OUTPUT','HIDDEN-THOUGHT','PRIVATE-PROMPT'])expect(result.text).not.toContain(term);
    expect(result.text).toContain(workspace);
    expect(result.text).toContain('First answer');
  }
  expect(text.text).not.toContain('toolCall');
  expect(text.text).not.toContain('toolResult');
  for(const target of ['codex','claude','dsh'] as const){
    const session=load(store,calls.id,join(root,target),target,{rewriteBuiltins:false}).session;
    const data=readFileSync(session,'utf8');
    expect(data).not.toContain('RAW-OUTPUT');
    expect(data).toContain('[omitted]');
    for(let i=0;i<4;i++)expect(data.split('call'+i).length).toBeGreaterThanOrEqual(3);
  }
  const restored=load(store,calls.id,join(root,'restored'));
  const native=readFileSync(restored.session,'utf8').trim().split('\n').map(line=>JSON.parse(line).message).filter(Boolean);
  for(const rows of [native,calls.image.view.messages.map(id=>store.json<any>(id))]){
    const pending=new Set<string>();
    for(const row of rows){
      if(row.role==='assistant')for(const block of row.content)if(block.type==='toolCall')pending.add(block.id);
      if(row.role==='toolResult'){
        expect(pending.delete(row.toolCallId)).toBe(true);
        expect(row.content).toEqual([{type:'text',text:'[omitted]'}]);
        expect(row.details).toBeUndefined();
      }
    }
    expect(rows.filter(row=>row.role==='toolResult')).toHaveLength(4);
    expect(pending.size).toBe(0);
  }
});

test('share defaults, path modes, turn windows and offline derivation keep the original graph detached',()=>{
  const {store,save,workspace,home,capture,put,paths}=fixture();
  const unknown=join(String.fromCharCode(47),'Users','fixture','personal');
  put(join(workspace,'src/extra'),workspace+' '+home+' '+unknown);
  const custom=join(String.fromCharCode(47),'volume','fixture','private');
  const url='https://example.invalid/path/to/docs';
  capture.messages[0].content+=' '+unknown+' '+custom+' '+url;
  const original=save({workspace:'all',skills:'auto'});
  const source=store.putJson(original);
  store.publish('source',source,null);
  rmSync(home,{recursive:true});
  const derive=(overrides:Parameters<typeof saveSettings>[0])=>{
    const result=saveFromImage(store,'source',{...saveSettings({share:true,...overrides}),include:['src/extra']});
    const image=store.image(result.image),graph=store.reachable(result.image);
    expect(graph.has(source)).toBe(false);
    expect(store.resolve('source')).toBe(source);
    expect(paths(image.workspace)).toEqual(['src/extra']);
    return {image,text:[...graph].map(id=>store.get(id).toString()).join('\n')};
  };
  const shared=derive({});
  expect(shared.image.content).toMatchObject({chat:'text',paths:'remap',skills:'auto'});
  expect(shared.image.workspaceMode).toBe('none');
  expect(shared.text).not.toContain(home);
  // The included code file stays byte-faithful. Only the default shared chat
  // masks personal paths. The final audit still needs to review the file.
  expect(shared.text).toContain(unknown);
  const message=(result:typeof shared)=>store.get(result.image.view.messages[0]).toString();
  expect(message(shared)).not.toContain(unknown);
  expect(message(derive({paths:'remap'}))).toContain(unknown);
  expect(shared.text).toContain(custom);
  expect(shared.text).not.toContain('RAW-OUTPUT');
  expect(paths(shared.image.resources)).toContain('skills/seen/demo');
  const masked=derive({paths:'mask',chat:'full',skills:'local'});
  expect(masked.text).not.toContain(unknown);
  expect(masked.text).not.toContain(custom);
  expect(masked.text).toContain(url);
  expect(masked.text).not.toContain(home);
  expect(masked.text).toContain('RAW-OUTPUT');
  expect(paths(masked.image.resources)).not.toContain('skills/seen/demo');
  const subset=derive({paths:'keep',chat:'calls',skills:'none',turns:'2'});
  expect(subset.text).toContain(workspace);
  expect(subset.text).not.toContain('First answer');
  expect(subset.text).toContain('Second answer');
  expect(subset.image.resources).toBeUndefined();
});

test('selected turns bound automatic file and skill discovery before text projection, including offline saves',()=>{
  const {store,save,paths,home,workspace,put}=fixture();
  put(join(workspace,'skills','reference.md'),'local rule');
  const original=save({workspace:'all',skills:'auto'});
  const source=store.putJson(original);
  const settings={share:true,workspace:'used'};
  const verify=(image:typeof original,first:boolean)=>{
    expect(paths(image.workspace)).toEqual(first?['src/used']:[]);
    expect(paths(image.resources)).toContain('skills/reference.md');
    expect(paths(image.resources).includes('skills/seen/demo')).toBe(first);
    expect(image.globalSkills??[]).toEqual(first?['seen']:[]);
  };
  for(const turns of ['1','2'])verify(save({...settings,turns}),turns==='1');
  rmSync(home,{recursive:true});
  for(const turns of ['1','2']){
    const result=saveFromImage(store,source,saveSettings({...settings,turns}));
    verify(store.image(result.image),turns==='1');
  }
});

test('auto accepts successful Claude and Codex Skill reads and scrubs obvious credentials at capture',()=>{
  const {save,capture,put,home,store,workspace}=fixture();
  const claude=join(home,'.claude','skills','alpha','SKILL.md');
  put(claude);
  const blocks=capture.messages[1].content as RecordValue[];
  Object.assign(blocks[1],{name:'Read',arguments:{file_path:claude}});
  Object.assign(blocks[2],{name:'exec_command',arguments:JSON.stringify({cmd:'cat "$HOME/.codex/skills/seen/SKILL.md"'})});
  const sample=['sk','x'.repeat(25)].join('-');
  const marker=(verb:string)=>['-'.repeat(5),verb,' PRIVATE KEY','-'.repeat(5)].join('');
  const body=[sample,marker('BEGIN'),'SYNTHETIC-PEM-BODY',marker('END')].join('\n');
  capture.messages[0].content=body;
  put(join(workspace,'other'),body);
  const image=save({workspace:'all',skills:'auto'});
  expect(image.globalSkills).toEqual(['alpha','seen']);
  const graph=[...store.reachable(store.putJson(image))].map(id=>store.get(id).toString()).join('\n');
  expect(graph).not.toContain(sample);
  expect(graph).not.toContain('SYNTHETIC-PEM-BODY');
  expect(image.redactions.count).toBeGreaterThanOrEqual(4);
});

test('Git defaults keep the local delta, and exclusions cover both staged and working changes on derivation',()=>{
  const {store,workspace,put,save,paths,home}=fixture();
  const git=(...args:string[])=>execFileSync('git',args,{cwd:workspace,env:{HOME:home,PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1'}});
  git('init','-q','-b','fixture');
  const commit=()=>git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','-qm','sample');
  const privateFile='src/私有 file';
  put(join(workspace,privateFile),'initial\n');
  git('add','.');
  commit();
  git('update-ref','refs/remotes/origin/fixture','HEAD');
  put(join(workspace,'other'),'local change\n');
  git('add','other');
  commit();
  for(const file of [privateFile,'AGENTS.md','src/used']){
    const text=file==='src/used'?'visible change':'excluded change';
    put(join(workspace,file),text+' staged\n');
    git('add',file);
    put(join(workspace,file),text+' working\n');
  }
  const image=save({});
  expect(image.workspaceMode).toBe('git');
  expect(paths(image.git)).toContain('local.bundle');
  const source=store.putJson(image);
  const live=save({skills:'none'},[],[privateFile]);
  rmSync(home,{recursive:true});
  const derived=store.image(saveFromImage(store,source,{...saveSettings({skills:'none'}),exclude:[privateFile]}).image);
  for(const selected of [live,derived]){
    expect(selected.gitState?.base).toBe(image.gitState?.head);
    expect(paths(selected.git)).toEqual(['staged.patch','unstaged.patch']);
    const data=[...store.reachable(store.putJson(selected))].map(id=>store.get(id).toString()).join('\n');
    expect(data).toContain('visible change staged');
    expect(data).toContain('visible change working');
    expect(data).not.toContain('excluded change');
  }
});

test('a second derivation can remap known home paths after a keep projection',()=>{
  const {store,save,home}=fixture();
  for(const chat of ['text','calls']){
    const source=store.putJson(save({chat,workspace:'none',skills:'none',paths:'keep'}));
    const derived=saveFromImage(store,source,saveSettings({share:true,chat}));
    const data=[...store.reachable(derived.image)].map(id=>store.get(id).toString()).join('\n');
    expect(data.includes(home)).toBe(false);
    expect(data).toContain('First answer');
  }
});

test('all 108 share overrides select the four dimensions independently on an offline Git image',()=>{
  const {store,save,paths,workspace,home,capture,put}=fixture();
  put(join(workspace,'unreferenced'),'unreferenced');
  execFileSync('git',['init','-q'],{cwd:workspace,env:{PATH:process.env.PATH,HOME:home,GIT_CONFIG_NOSYSTEM:'1'}});
  const unknown=join(String.fromCharCode(47),'volume','mock','private');
  capture.messages[0].content+=' '+unknown;
  const source=store.putJson(save({workspace:'git',skills:'auto'}));
  rmSync(home,{recursive:true});
  for(const chat of chatModes)for(const mode of fileModes)for(const skills of skillModes)for(const path of pathModes){
    const settings=saveSettings({share:true,chat,workspace:mode,skills,paths:path});
    const saved=saveFromImage(store,source,{...settings,include:['src/extra'],exclude:['other']});
    const image=store.image(saved.image),graph=store.reachable(saved.image);
    const data=[...graph].map(id=>store.get(id).toString()).join('\n');
    expect(graph.has(source)).toBe(false);
    expect(paths(image.resources).includes('AGENTS.md')).toBe(skills!=='none');
    expect(paths(image.resources).includes('skills/seen/demo')).toBe(skills==='auto');
    expect(data.includes('HIDDEN-THOUGHT')).toBe(chat==='full');
    expect(data.includes('RAW-OUTPUT')).toBe(chat==='full');
    expect(data.includes('[omitted]')).toBe(chat==='calls');
    expect(data.includes('toolCall')).toBe(chat!=='text');
    expect(data.includes(unknown)).toBe(path!=='mask');
    expect(data.includes(home)).toBe(path==='keep');
    expect(!!image.git).toBe(mode==='git');
    const expected=['src/extra'];
    if(mode!=='none')expected.push('src/used');
    if(mode==='git'||mode==='all')expected.push('unreferenced');
    expect(paths(image.workspace)).toEqual(expected);
  }
},30000);

test('automatic text keeps follow-ups with their reply and excludes unanswered text and its file evidence',()=>{
  const {save,capture,store,paths}=fixture();
  const rows=capture.messages;
  rows.splice(-3,1);
  rows.splice(-1,0,{role:'user',content:'One more detail'});
  rows.push({role:'user',content:'Still waiting'});
  capture.native.splice(1,Infinity,...rows.map((message,i)=>({type:'message',id:String(i+1),parentId:i?String(i):null,message})));
  const source=store.putJson(save({workspace:'all',skills:'auto'}));
  const flags={share:true,workspace:'used'};
  for(const image of [save(flags),store.image(saveFromImage(store,source,saveSettings(flags)).image)]){
    expect(image.workflow).toMatchObject({sourceTurns:4,selectedTurns:[2,3]});
    expect(paths(image.workspace)).toEqual([]);
    expect(image.globalSkills??[]).toEqual([]);
    const text=[...store.reachable(store.putJson(image))].map(key=>store.get(key).toString()).join(' ');
    for(const kept of ['Second question','One more detail','Second answer'])expect(text).toContain(kept);
    for(const dropped of ['First ','Still waiting','RAW-OUTPUT'])expect(text).not.toContain(dropped);
  }
  expect(()=>save({...flags,turns:'1'})).toThrow('closed');
  expect(()=>save({...flags,chat:'calls'})).toThrow('closed');
  capture.native.splice(-4);
  expect(()=>save(flags)).toThrow('No answered text to share');
});

test('Codex saves keep interrupted history between answers without sharing it as an answered exchange',async()=>{
  const {store,root,workspace,put}=fixture(),session=join(root,'rollout.jsonl');
  const event=(type:string)=>codexRecord('event_msg',{type});
  const response=(item:RecordValue)=>codexRecord('response_item',item);
  const ask=(text:string)=>[event('task_started'),
    response({type:'message',role:'user',content:[{type:'input_text',text}]}),
    codexRecord('event_msg',{type:'user_message',message:text,local_images:[]})];
  const reply=(text:string)=>response({type:'message',role:'assistant',content:[{type:'output_text',text}]});
  const call=response({type:'function_call',name:'exec_command',call_id:'check',arguments:'{"cmd":"cat src/used"}'});
  const result=response({type:'function_call_output',call_id:'check',output:'Raw data'});
  const rows=[codexRecord('session_meta',{id:codexId('interrupted'),cwd:workspace,originator:'codex_exec',
    timestamp:new Date(0).toISOString(),cli_version:CODEX_VERSION}),
    ...ask('First'),reply('First answer'),event('task_complete'),
    ...ask('Canceled early'),event('turn_aborted'),
    ...ask('Canceled after tool'),call,result,event('turn_aborted'),
    ...ask('Canceled after text'),reply('Draft reply'),
    codexRecord('event_msg',{type:'user_message',message:'One more request'}),event('turn_aborted'),
    ...ask('Last'),reply('Last answer'),event('task_complete')];
  const write=(input:RecordValue[])=>put(session,input.map(row=>JSON.stringify(row)+'\n').join(''));
  write(rows);
  const source={harness:'codex' as const,workspace,session};
  const settings={workspace:'none',skills:'none',paths:'remap'};
  const capture=(chat:string,turns?:string)=>save(store,{...source,...saveSettings({...settings,chat,turns})}).image;
  const view=(id:string)=>store.image(id).view.messages.map(key=>store.json<any>(key));
  const text=(id:string)=>view(id).flatMap(row=>row.content[0].text??[]);
  const completed=['First','First answer','Last','Last answer'];
  const history=['First','First answer','Canceled early','Canceled after tool','Canceled after text','Draft reply','One more request','Last','Last answer'];
  const calls=capture('calls');
  expect(store.image(calls).workflow).toMatchObject({sourceTurns:6,selectedTurns:[1,2,3,4,5,6]});
  expect(view(calls).slice(4,6)).toMatchObject([
    {role:'assistant',content:[{type:'toolCall',id:'check',arguments:{cmd:'cat src/used'}}]},
    {role:'toolResult',toolCallId:'check',content:[{text:'[omitted]'}]},
  ]);
  expect(text(calls).filter(value=>value!=='[omitted]')).toEqual(history);
  const archive=join(root,'saved.capsule'),receiver=new Store(join(root,'receiver'));
  await createBundle(store,calls,archive);
  expect((await unbundle(receiver,archive)).image).toBe(calls);
  const loaded=load(receiver,calls,join(root,'restored'),'codex');
  const native=readFileSync(loaded.session,'utf8');
  expect(native.match(/turn_aborted/g)).toHaveLength(3);
  expect(native).not.toMatch(/abortedCodexTurn|teachingSteer|Raw data/);
  expect(native).toContain('Last answer');
  const again=save(receiver,{harness:'codex',workspace:loaded.workspace,session:loaded.session,...saveSettings({...settings,chat:'calls'})});
  expect(receiver.image(again.image).view.messages).toEqual(store.image(calls).view.messages);
  expect(text(capture('text'))).toEqual(history);
  expect(text(capture('full'))).toContain('Raw data');
  expect(text(capture('calls','1,6'))).toEqual(completed);
  expect(()=>capture('calls','3')).toThrow('Codex turn 3');
  expect(()=>capture('calls','4')).toThrow('closed');
  const share=saveSettings({...settings,share:true});
  for(const {image} of [save(store,{...source,...share}),saveFromImage(store,calls,share)]){
    expect(store.image(image).workflow).toMatchObject({sourceTurns:6,selectedTurns:[1,6]});
    expect(text(image)).toEqual(completed);
  }
  write([...rows,...ask('Pending'),reply('Discarded tail'),event('turn_aborted')]);
  expect(text(capture('text'))).toEqual([...history,'Pending']);
  write(rows.filter(row=>row!==result));
  expect(()=>capture('calls')).toThrow('CODEX_UNFLUSHED_TURN');
});

test('Codex steering after a paired tool result belongs to the same task',()=>{
  const {store,root,workspace,put}=fixture(),session=join(root,'rollout.jsonl');
  const event=(type:string)=>codexRecord('event_msg',{type});
  const prompt=(text:string)=>codexRecord('event_msg',{type:'item_completed',item:{type:'UserMessage',content:[{type:'text',text}]}});
  const reply=(text:string)=>codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text}]});
  const rows=[codexRecord('session_meta',{id:codexId('steered'),cwd:workspace,originator:'codex_exec',
    timestamp:new Date(0).toISOString(),cli_version:CODEX_VERSION}),
    event('task_started'),prompt('Read the file'),
    codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'check',arguments:'{"cmd":"cat src/used"}'}),
    codexRecord('response_item',{type:'function_call_output',call_id:'check',output:'Raw data'}),
    prompt('Summarize it'),reply('Summary'),event('task_complete')];
  const write=()=>put(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  write();
  const capture=()=>save(store,{harness:'codex',workspace,session,...saveSettings({chat:'calls',workspace:'none',skills:'none',paths:'remap'})});
  const saved=capture();
  const view=(id:string)=>store.image(id).view.messages.map(key=>store.json<any>(key));
  expect(view(saved.image).map(row=>row.role)).toEqual(['user','assistant','toolResult','user','assistant']);
  const share=saveFromImage(store,saved.image,saveSettings({share:true,skills:'none'}));
  expect(view(share.image).map(row=>row.content[0].text)).toEqual(['Read the file','Summarize it','Summary']);
  rows.splice(5,0,event('task_complete'),event('task_started'));
  write();
  expect(capture).toThrow('closed');
});
