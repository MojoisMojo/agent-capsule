import {expect,test} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {codexId,codexRecord,validateCodexRow} from '../src/codex-rollout.ts';
import type {RecordValue} from '../src/types.ts';
import {load} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {sessionList} from '../src/session-discovery.ts';

const versions=['0.147.0-alpha.1.2','0.152.1','0.153.4','0.155.0-alpha.2.6','0.163.0-alpha.11.1','0.165.0-alpha.1.2','0.166.0-alpha.5.1','0.166.0-alpha.6','0.0.0','0.2.0-beta.1','0.2.0-rc.1.2','1.166.0','0.166.0-nightly.6','1.0.0+build.4'];
const version='0.166.0-alpha.6';
const header=(cwd:string,id:string,roots:string[])=>codexRecord('session_meta',{id,session_id:id,timestamp:new Date(0).toISOString(),originator:'Codex Desktop',source:'vscode',cli_version:version,cwd,runtime_workspace_roots:roots,creator_user_id:'fixture-user',creator_account_id:'fixture-account',context_window:{window_id:id},base_instructions:{text:'Follow project conventions'},dynamic_tools:[],multi_agent_version:'v2',git:{branch:'main'},model_provider:'openai',history_mode:'full',parent_thread_id:null,subagent_history_start_ordinal:0,thread_source:'user'});
const event=(type:string)=>codexRecord('event_msg',{type});
const text:RecordValue={type:'message',role:'user',content:[{type:'input_text',text:'Find the race in the cache'},{type:'input_image',image_url:'data:image/png;base64,AAAA'}]};
test('all observed Desktop versions and supported prerelease channels pass structural admission',()=>{
  for(const v of versions){
    const h=header('/project',codexId('structural'),[]); (h.payload as any).cli_version=v;
    expect(()=>validateCodexRow(h,true)).not.toThrow();
  }
  for(const v of ['0.166.0-alpha.','1..0','junk']){
    const h=header('/project',codexId('structural'),[]); (h.payload as any).cli_version=v;
    expect(()=>validateCodexRow(h,true)).toThrow('CODEX_UNSUPPORTED_VERSION');
  }
});
test('packaged CLI lists related Desktop worktrees, explains skips and opens the selected checkout across hosts',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap-desktop-')));
  try{
    const main=join(root,'main'),linked=join(root,'linked checkout'),home=join(root,'home'),codexHome=join(home,'codex');
    const logs=join(codexHome,'sessions','2026','11','01');
    mkdirSync(logs,{recursive:true});mkdirSync(main);
    const git=(...args:string[])=>execFileSync('git',['-C',main,...args],{stdio:'pipe'});
    git('init');git('-c','user.name=Fixture','-c','user.email=fixture@example.org','commit','--allow-empty','-m','base');
    git('worktree','add','--detach',linked);
    writeFileSync(join(linked,'only-linked.txt'),'working tree bytes');
    const id=codexId('desktop-fixture'),h=header(linked,id,[main]);
    const response=(obj:any)=>codexRecord('response_item',obj);
    const rows=[h,event('task_started'),codexRecord('turn_context',{model:'fixture',cwd:linked}),response(text),
      codexRecord('event_msg',{type:'item_completed',item:{type:'UserMessage',content:[{type:'text',text:'Find the race in the cache'}]}}),
      response({type:'additional_tools',role:'developer',tools:[{name:'search'}]}),
      response({type:'configuration_update',reasoning:{effort:'low'}}),
      response({type:'future_desktop_marker',label:'preserve'}),codexRecord('host_diagnostic',{level:'info'}),
      codexRecord('inter_agent_communication_metadata',{thread_id:id}),codexRecord('world_state',{full:true,state:{}}),
      codexRecord('token_usage_record',{total_token_usage:{}}),event('thread_goal_updated'),event('thread_settings_applied'),
      event('item_completed'),event('token_count'),response({type:'compaction',encrypted_content:'opaque-fixture'}),
      codexRecord('compacted',{replacement_history:[text]}),
      response({type:'reasoning',content:[{type:'reasoning_text',text:'Check ordering'}],summary:[]}),
      response({type:'agent_message',author:'worker',recipient:'parent',content:[{type:'encrypted_content',encrypted_content:'opaque-note'},{type:'input_text',text:'Lock order verified'}]}),
      response({type:'function_call',namespace:'functions',name:'exec_command',call_id:'a',arguments:'{"cmd":"pwd"}'}),
      response({type:'function_call_output',call_id:'a',output:'ok'}),
      response({type:'web_search_call',status:'completed',action:{type:'search',query:'fixture lookup'}}),
      response({type:'web_search_call',status:'completed',action:{type:'search',queries:['fixture follow-up']}}),
      response({type:'tool_search_call',call_id:'lookup',execution:'client',arguments:{query:'calendar'}}),
      response({type:'tool_search_output',call_id:'lookup',execution:'client',status:'completed',tools:[]}),
      response({type:'image_generation_call',status:'completed',revised_prompt:'native illustration',result:'AA=='}),
      response({type:'local_shell_call',status:'completed',call_id:'local',action:{type:'exec',command:['pwd']}}),
      response({type:'function_call_output',call_id:'local',output:'fixture shell result'}),
      response({type:'function_call_output',id:'notice',name:'notifications',output:'native notification'}),
      response({type:'custom_tool_call',namespace:'functions',name:'apply_patch',call_id:'b',input:'*** Begin Patch\n*** Add File: x\n+ok\n*** End Patch'}),
      response({type:'custom_tool_call_output',call_id:'b',output:'Success'}),
      response({type:'message',role:'assistant',content:[{type:'output_text',text:'Done.'}]}),event('task_complete'),
      response({type:'additional_tools',role:'developer',tools:[]}),
      response({type:'message',role:'user',content:[{type:'input_text',text:'<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>'}]}),
      codexRecord('event_msg',{type:'user_message',message:'<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>'})];
    function put(name:string,items:unknown[]){const file=join(logs,'rollout-'+name+'.jsonl');writeFileSync(file,items.map(v=>JSON.stringify(v)+'\n').join(''));return file;}
    put('ready',rows);
    put('open',[header(main,codexId('open'),[]),event('task_started')]);
    put('aborted',[header(main,codexId('abort'),[]),event('task_started'),event('turn_aborted')]);
    const broken=put('broken',[header(main,codexId('broken'),[])]);appendFileSync(broken,'broken\n');
    put('declared',[header(join(root,'missing'),codexId('declared'),[main]),event('task_started'),event('task_complete')]);
    const cli=resolve(import.meta.dir,'../lib/cli.js'),env={TMPDIR:root,HOME:home,CODEX_HOME:codexHome,CAPSULE_HOME:join(home,'capsule'),PATH:process.env.PATH};
    const run=(cwd:string,...args:string[])=>spawnSync(process.env.AGENT_GO_NODE24??process.execPath,[cli,...args],{cwd,env,encoding:'utf8'});
    const read=(cwd:string,...args:string[])=>{const r=run(cwd,...args);expect(r.stderr).not.toContain('ExperimentalWarning');expect(r.status,r.stderr).toBe(0);return JSON.parse(r.stdout);};
    const humanList=run(main,'sessions','--include-internal');
    expect(humanList.status,humanList.stderr).toBe(0);
    expect(humanList.stdout,humanList.stderr).toContain('Find the race in the cache');
    expect(humanList.stdout).toContain('skipped (last turn was aborted)');
    expect(humanList.stderr).toBe('');
    for(const args of [['sessions','--json'],['doctor']])expect(run(main,...args).stderr).toBe('');
    const list=read(main,'sessions','--include-internal','--json').sessions;
    expect(list.length).toBe(5);expect(list.filter((r:any)=>r.status==='skipped').length).toBe(3);
    expect(sessionList(list)).toContain('skipped (malformed JSON record)');
    expect(list.find((r:any)=>r.id===id)).toMatchObject({workspace:linked,association:'worktree',version,firstMessage:'Find the race in the cache'});
    expect(read(linked,'sessions','--include-internal','--json').sessions.map((r:any)=>r.id)).toEqual(list.map((r:any)=>r.id));
    const index=list.find((r:any)=>r.id===id).index;
    const saved=read(main,'save',String(index),'-t','desktop','-w','all','--json');
    expect(read(main,'save','-w','all','-t','desktop','--pick='+id.slice(0,9)).image).toBe(saved.image);
    expect(run(main,'save','--pick',codexId('broken')).status).toBe(1);
    expect(read(main,'doctor').store.valid).toBe(true);
    const store=new Store(join(env.CAPSULE_HOME,'store'));
    const prior=store.readRef('main-latest');
    const relay=read(main,'move','--to','pi','--pick',id,'--json');
    const local=store.image(relay.image);
    expect(relay.restored.workspace).toBe(linked);
    expect(local.workspaceMode).toBe('none');
    expect(store.json(local.workspace)).toEqual({kind:'tree',entries:[]});
    expect(local.git).toBeUndefined();
    expect(store.readRef('main-latest')).toBe(prior);
    expect(readFileSync(join(linked,'only-linked.txt'),'utf8')).toBe('working tree bytes');
    const declared=read(main,'save','-t','declared','-w','all','--pick',codexId('declared'));
    expect(declared.source.workspace).toBe(main);
    const rebound=load(store,declared.image,join(root,'declared-codex'),'codex');
    const first=JSON.parse(readFileSync(rebound.session,'utf8').split('\n')[0]).payload;
    expect(first.cwd).toBe(rebound.workspace);
    expect(first.runtime_workspace_roots).toEqual([rebound.workspace]);
    for(const target of ['codex','dsh','pi','claude'] as const){
      const result=load(store,saved.image,join(root,'next-'+target),target);
      expect(readFileSync(join(result.workspace,'only-linked.txt'),'utf8')).toBe('working tree bytes');
      const native=readFileSync(result.session,'utf8');
      if(target==='codex')expect(native).toContain('opaque-note');
      else expect(native).not.toContain('Lock order verified');
      expect(result.compatibilityWarning?.sourceVersion).toBe(version);
      if(target!=='codex'){
        expect(native).not.toContain('external_codex_apps_open_page');
        expect(native).not.toContain('fixture lookup');
        expect(native).not.toContain('native illustration');
        expect(native).not.toContain('native notification');
        expect(native).toContain('fixture shell result');
        const archived=readFileSync(join(root,'next-'+target,'source-native.jsonl'),'utf8');
        expect(archived).toContain('external_codex_apps_open_page');
        expect(archived).toContain('fixture lookup');
        expect(archived).toContain('fixture follow-up');
        expect(archived).toContain('native illustration');
        expect(archived).toContain('native notification');
        expect(result.changes.join(' ')).not.toContain('Source registration is unavailable');
        expect(result.handoff?.toolMap.find(tool=>tool.source==='exec_command')?.target).toEqual([target==='claude'?'Bash':'bash']);
      }
      if(target==='dsh' && process.env.AGENT_GO_DSH_RUNTIME){
        const oracle=join(import.meta.dir,'dialect-native-oracle.ts');
        const strict=spawnSync(process.execPath,[oracle,process.env.AGENT_GO_DSH_RUNTIME,result.session],{env,encoding:'utf8'});
        expect(strict.status,strict.stderr).toBe(0);
        expect(JSON.parse(strict.stdout).messages).toBeGreaterThan(3);
      }
      if(target==='codex'){
        const restored=native.trim().split('\n').map(v=>JSON.parse(v));
        expect(restored[0].payload.runtime_workspace_roots).toEqual([result.workspace]);
        expect(restored.slice(1)).toEqual(JSON.parse(JSON.stringify(rows.slice(1)).replaceAll(linked,result.workspace)));
      }
    }
  }finally{rmSync(root,{recursive:true,force:true});}
},45000);

test('all observed Desktop tools have a named contract without a source registration',async()=>{
  const {rewriteToolMessages}=await import('../src/migration/conversion/dialect.ts');
  const args:Record<string,object>={
    exec_command:{cmd:'pwd'},shell_command:{command:'pwd'},shell:{command:['pwd']},
    apply_patch:{input:'*** Begin Patch\n*** Add File: note\n+hello\n*** End Patch'},
    exec:{input:'return 1'},followup_task:{},js:{code:'1'},js_reset:{},list_agents:{},request_user_input:{},
    request_user_input_async:{},send_message:{},sleep:{},spawn_agent:{},update_goal:{},update_plan:{plan:[{step:'Revise',status:'pending'}]},
    view_image:{path:'/project/plot.png'},wait:{},write_stdin:{session_id:1,chars:''},
  };
  for(const target of ['pi','dsh','claude'] as const){
    for(const [name,parameters] of Object.entries(args)){
      const changes:string[]=[];
      const history=[{role:'assistant',content:[{type:'toolCall',id:'a',name:'functions.'+name,arguments:parameters}]},
        {role:'toolResult',toolCallId:'a',content:[{type:'text',text:'historical result'}],isError:false}] as RecordValue[];
      const output=[...rewriteToolMessages(history,'codex',target,'/project',changes,{sourceBuiltinTools:[]})];
      expect(JSON.stringify(output)).toContain('historical result');
      expect(changes.join(' ')).not.toContain('Source registration is unavailable');
      if(target==='dsh'&&['apply_patch','exec_command','view_image','update_plan'].includes(name))
        expect((output[0].content as RecordValue[])[0].name).toBe(({apply_patch:'write',exec_command:'bash',view_image:'read_image',update_plan:'todo_write'} as Record<string,string>)[name]);
    }
  }
});

test('Desktop human preview skips host blocks and keeps quoted UI examples and mixed human input',async()=>{
  const {humanPreview,desktopMessages}=await import('../src/desktop-text.ts');
  const {projectCodexItem}=await import('../src/codex-rollout.ts');
  const ui='<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>';
  const env='<environment_context>Darwin</environment_context>';
  const agent='# AGENTS.md instructions for /paper\n<INSTRUCTIONS>Use LaTeX.</INSTRUCTIONS>';
  const permissions='<permissions instructions>read only</permissions instructions>';
  const human='帮我润色我的这篇 cvm dune 论文。';
  const block=(text:string)=>({type:'input_text',text});
  for(const metadata of [agent,env,permissions,ui,ui+'\n'+ui])expect(humanPreview(metadata)).toBe('');
  expect(humanPreview([agent,env,permissions,ui,human].map(block))).toBe(human);
  expect(humanPreview(agent+'\n'+env+'\n'+ui+'\n'+human)).toBe(human);
  const quoted='What does '+ui+' mean?';
  expect(humanPreview(quoted)).toBe(quoted);
  const native={type:'message',role:'user',content:[agent,ui,human,quoted].map(block)};
  const bytes=JSON.stringify(native),view:RecordValue[]=[];
  projectCodexItem(native,new Map(),row=>view.push(row));
  expect(JSON.stringify(native)).toBe(bytes);
  expect(view.map(row=>row.role)).toEqual(['user']);
  expect(view[0]!.content).toEqual([human,quoted].map(text=>({type:'text',text})));
  expect([...desktopMessages([{role:'assistant',content:ui}])]).toEqual([]);
  const tool={role:'toolResult',content:ui};
  expect([...desktopMessages([tool])]).toEqual([tool]);
});

test('Codex file mentions yield a human title without rewriting the supplied input',async()=>{
  const {humanPreview,humanInput,sessionTitle}=await import('../src/desktop-text.ts');
  const file='## 罗马广场-杜冬冬-v2 (/project/论文 (v2)/draft.tex)';
  const header='# Files mentioned by the user:';
  for(const separator of [' ', '\n', '\r\n']){
    const input=header+separator+file+separator+'帮我修改摘要';
    expect(humanPreview(input)).toBe('帮我修改摘要');
    expect(sessionTitle(input)).toBe('帮我修改摘要');
    expect(humanInput(input)).toBe(input);
  }
  const listed=header+'\n'+file+'\n## appendix.tex (/project/appendix.tex)';
  expect(humanPreview(listed)).toBe('@罗马广场-杜冬冬-v2');
  expect(humanPreview(listed+'\n# My request for Codex:\nReview the table.')).toBe('Review the table.');
  expect(humanPreview([{type:'input_text',text:listed},{type:'input_text',text:'Review the table.'}])).toBe('Review the table.');
  expect(humanPreview(header+'\n## draft.tex: /papers/draft.tex\n## My request for Codex:\nEdit my abstract.')).toBe('Edit my abstract.');
  expect(humanPreview('Please explain '+header)).toBe('Please explain '+header);
});

test('outer host packets are removed without swallowing code, project XML, or user answers',async()=>{
  const {desktopMessages,humanPreview}=await import('../src/desktop-text.ts');
  const browser='<external_browser_tabs><in-app-browser-context source="ambient-ui-state">tabs</in-app-browser-context></external_browser_tabs>';
  const reminder='<system-reminder>working directory changed</system-reminder>';
  const answer='<send_user_message_question_reply>[{"questionItemId":"local","answer":"Use the offline copy."}]</send_user_message_question_reply>';
  const heading='# AGENTS.md instructions for /paper';
  expect([...desktopMessages([{role:'user',content:[]}])]).toEqual([]);
  for(const packet of [browser,reminder,heading,'<ide_selection>lines 1–4</ide_selection>',
    '<external_codex_apps_open_page>{}</external_codex_apps_open_page>'+browser]){
    expect([...desktopMessages([{role:'user',content:packet}])]).toEqual([]);
  }
  for(const value of ['Use <API_TOKEN> and <repo-root> literally.',
    'What does '+reminder+' mean?', '<environment_context>Unterminated example',
    ['```xml',reminder,'```'].join('\n')]){
    expect(humanPreview(value)).toBe(value);
  }
  expect(humanPreview([browser,reminder,answer].join('\n'))).toBe('Use the offline copy.');
  const reply='The dates agree.';
  const citation='<oai-mem-citation><citation_entries>notes:1</citation_entries></oai-mem-citation>';
  expect([...desktopMessages([{role:'assistant',content:reply+'\n'+citation}])]).toEqual([{role:'assistant',content:reply}]);
  expect([...desktopMessages([{role:'user',content:browser+'\nKeep this.\n'+reminder}])]).toEqual([{role:'user',content:'Keep this.'}]);
});
