import {afterEach,expect,test} from 'bun:test';
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureCodexSpool,codexId,codexRecord,validateCodexRow,CODEX_VERSION} from '../src/codex-rollout.ts';
import {inspectNativeLog} from '../src/harnesses/native-discovery.ts';
import {rowsFromFile} from '../src/session-io.ts';
import type {RecordValue} from '../src/types.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const response=(p:RecordValue)=>codexRecord('response_item',p);
const event=(type:string)=>codexRecord('event_msg',{type});
const text=(value:string)=>({type:'message',role:'user',content:[{type:'input_text',text:value}]});
const call=response({type:'custom_tool_call',call_id:'historical',name:'fixture_tool',input:'fixture'});
const output=response({type:'custom_tool_call_output',call_id:'historical',output:'fixture result'});
const checkpoint=(fields:Record<string,unknown>={})=>codexRecord('compacted',{message:'',replacement_history:[text('Current checkpoint')],window_number:2,
  resume_metadata:{previous_turn_settings:{model:'checkpoint-model'}},...fields} as RecordValue);
function source(items:RecordValue[],header:RecordValue={}){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'codex-boundary-'));roots.push(root);
  const file=join(root,'rollout.jsonl'),out=join(root,'spool');mkdirSync(out);
  const rows=[codexRecord('session_meta',{id:codexId('boundary'),cwd:root,originator:'codex_exec',timestamp:new Date(0).toISOString(),
    cli_version:CODEX_VERSION,...header}),...items];
  // Noncanonical whitespace and multibyte text must not move the chosen boundary.
  writeFileSync(file,rows.map(row=>' '+JSON.stringify(row)+' \n').join(''));
  return {root,file,out,rows,capture:()=>captureCodexSpool(file,out),
    discover:()=>inspectNativeLog('codex',file,root,new Set([root]),true)};
}

test('Codex web_search_call survives discovery and capture without a separate output',async()=>{
  const search={type:'web_search_call',status:'completed',action:{type:'search',query:'fixture topic'}};
  const page={type:'web_search_call',id:'ws_page',action:{type:'open_page',url:'https://example.org'},
    internal_chat_message_metadata_passthrough:{turn_id:'fixture',create_time:1}};
  const fixture=source([event('task_started'),response(text('Look it up')),response(search),call,response(page),output,event('task_complete')]);
  const captured=fixture.capture();
  expect([...rowsFromFile(captured.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(captured.messagesPath)].map(row=>row.role)).toEqual(['user','assistant','toolResult']);
  const discovered=await fixture.discover();
  expect(discovered).toMatchObject({firstMessage:'Look it up',completedAtMs:expect.any(Number)});
  expect(discovered?.skipped).toBeUndefined();
  const trailing=source([event('task_started'),event('task_complete'),response(search)]);
  expect((await trailing.discover())?.skipped).toBeDefined();
  expect(source([call,response(search)]).capture).toThrow('CODEX_UNFLUSHED_TURN');
});

test('Codex validates hosted search records in covered history and replacement items',async()=>{
  const search={type:'web_search_call',action:{type:'search',queries:['one','two']}};
  const fixture=source([event('task_started'),response(search),checkpoint({replacement_history:[
    text('Current checkpoint'),{type:'web_search_call',action:{type:'find_in_page',pattern:'fixture'}},
    {type:'web_search_call',encrypted_content:'opaque'},{type:'web_search_call',action:{type:'other'}},
  ]}),event('task_complete')]);
  const captured=fixture.capture();
  expect([...rowsFromFile(captured.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(captured.messagesPath)].map(row=>row.content[0].text)).toEqual(['Current checkpoint']);
  for(const fields of [{id:4},{status:false},{call_id:'unexpected'},{output:'hidden'},{replacement_history:[]},
    {action:'search'},{action:{type:'search',queries:[5]}},{action:{type:'open_page',url:3}},
    {action:{type:'find_in_page',pattern:{}}},{action:{type:'other',arguments:'hidden'}},
    {action:{type:'unknown_call'}},{internal_chat_message_metadata_passthrough:{message:'hidden'}}] as RecordValue[]){
    const invalid={...search,...fields};
    expect(source([response(invalid),checkpoint()]).capture).toThrow('CODEX_INVALID_WEB_SEARCH');
    const replacement=source([checkpoint({replacement_history:[invalid]})]);
    expect(replacement.capture).toThrow('CODEX_INVALID_WEB_SEARCH');
    expect((await replacement.discover())?.skipped).toContain('CODEX_INVALID_WEB_SEARCH');
  }
});

test('Codex legacy tool and collaboration events remain native display records',async()=>{
  const events=['image_generation_begin','image_generation_end','dynamic_tool_call_request','dynamic_tool_call_response',
    'patch_apply_updated','collab_agent_spawn_begin','collab_agent_spawn_end','collab_agent_interaction_begin',
    'collab_agent_interaction_end','collab_waiting_begin','collab_waiting_end','collab_close_begin','collab_close_end',
    'collab_resume_begin','collab_resume_end','sub_agent_activity'];
  const history=events.map(type=>codexRecord('event_msg',{type,call_id:'fixture'}));
  const fixture=source([event('task_started'),response(text('Question')),...history,event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(data.messagesPath)]).toHaveLength(1);
  expect((await fixture.discover())?.completedAtMs).toBeGreaterThan(0);
  expect(source([event('unknown_tool_call_end')]).capture).toThrow('CODEX_UNSUPPORTED_EVENT');
});

test('newest complete checkpoint covers historical duplicate outputs in capture and discovery',async()=>{
  const fixture=source([event('task_started'),response(text('Historical 中文')),call,output,output,
    checkpoint(),response(text('Current suffix')),event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(data.messagesPath)].map(row=>row.content[0].text)).toEqual(['Current checkpoint','Current suffix']);
  expect(await fixture.discover()).toMatchObject({id:codexId('boundary'),completedAtMs:expect.any(Number)});
  expect((await fixture.discover())?.skipped).toBeUndefined();
});

test('checkpoint and suffix retain strict paired-tool validation',async()=>{
  for(const items of [
    [checkpoint({replacement_history:[{type:'custom_tool_call_output',call_id:'orphan',output:'bad'}]})],
    [checkpoint(),response({type:'custom_tool_call_output',call_id:'orphan',output:'bad'})],
  ]){
    const fixture=source([event('task_started'),...items,event('task_complete')]);
    expect(fixture.capture).toThrow('CODEX_UNPAIRED_OUTPUT');
    expect((await fixture.discover())?.skipped).toContain('CODEX_UNPAIRED_OUTPUT');
  }
});

test('covered history still validates tool arguments and message structure',async()=>{
  for(const [item,error] of [
    [{type:'function_call',call_id:'bad',name:'fixture_tool',arguments:'{'},'CODEX_MALFORMED_ARGUMENTS'],
    [{type:'message',role:'user',content:[{type:'unknown_content'}]},'CODEX_UNKNOWN_CONTENT'],
    [{type:'custom_tool_call_output',call_id:'covered',output:5},'CODEX_INVALID_OUTPUT'],
  ] as [RecordValue,string][]){
    const fixture=source([event('task_started'),response(item),checkpoint(),event('task_complete')]);
    expect(fixture.capture).toThrow(error);
    expect((await fixture.discover())?.skipped).toContain(error);
  }
});

test('named observations without a paired call id require an identity in current history',async()=>{
  const observation={type:'function_call_output',id:'observation_fixture',name:'notifications',namespace:'fixture',output:'Historical context',
    internal_chat_message_metadata_passthrough:{turn_id:'earlier_turn',create_time:1}};
  const covered=source([event('task_started'),response(observation),checkpoint(),event('task_complete')]);
  expect(()=>covered.capture()).not.toThrow();
  expect((await covered.discover())?.skipped).toBeUndefined();
  for(const fields of [{name:4},{namespace:4},{output:5},{replacement_history:[]},{internal_chat_message_metadata_passthrough:'bad'}] as RecordValue[]){
    const invalid=source([response({...observation,...fields}),checkpoint()]);
    expect(invalid.capture).toThrow();
  }
  for(const items of [[checkpoint(),response(observation)],[checkpoint({replacement_history:[observation]})]]){
    const current=source(items);
    const data=current.capture();
    expect([...rowsFromFile(data.nativePath)]).toEqual(current.rows);
    expect(readFileSync(data.messagesPath,'utf8')).not.toContain('Historical context');
  }
  const missing=source([response({...observation,id:null})]);
  expect(missing.capture).toThrow('CODEX_INVALID_FIELD call_id');
  expect((await missing.discover())?.skipped).toContain('CODEX_INVALID_FIELD call_id');
});

test('hosted images, audio and compaction markers retain native history without resetting messages',async()=>{
  const audio={type:'input_audio',file_id:'fixture_audio'};
  const fixture=source([event('task_started'),response(text('First question')),
    response({type:'image_generation_call',id:'img',status:'completed',result:'AA==',revised_prompt:'fixture'}),
    response({type:'compaction_trigger'}),response({type:'context_compaction',encrypted_content:'opaque'}),
    response({type:'message',role:'user',content:[audio]}),event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(data.messagesPath)].map(row=>row.content[0])).toEqual([{type:'text',text:'First question'},audio]);
  expect((await fixture.discover())?.completedAtMs).toBeGreaterThan(0);
  for(const item of [{type:'image_generation_call',status:'completed',result:5},{type:'compaction_trigger',replacement_history:[]},
    {type:'context_compaction',output:'bad'},{type:'message',role:'user',content:[{...audio,audio_url:'ambiguous'}]}] as RecordValue[])
    expect(source([checkpoint({replacement_history:[item]})]).capture).toThrow();
});

test('Codex tool search handles client pairs and server records without registering discovered tools',async()=>{
  const lookup={type:'tool_search_call',call_id:'lookup',execution:'client',arguments:{query:'fixture'}};
  const found={type:'tool_search_output',call_id:'lookup',execution:'client',status:'completed',
    tools:[{type:'function',name:'fixture_lookup',parameters:{type:'object'}}]};
  const fixture=source([event('task_started'),response(text('Discover')),response(lookup),response(found),
    response({...lookup,execution:'server',call_id:null}),response({...found,execution:'server',call_id:null}),event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(data.messagesPath)].map(row=>row.role)).toEqual(['user']);
  expect(readFileSync(data.headerPath,'utf8')).not.toContain('fixture_lookup');
  expect((await fixture.discover())?.completedAtMs).toBeGreaterThan(0);
  for(const items of [[lookup],[found],[lookup,lookup,found],[lookup,{...found,execution:'server'}],
    [lookup,{...found,tools:[{type:'function_call',arguments:'{}'}]}],[lookup,{...found,output:'hidden'}],
    [{...lookup,call_id:null}],[lookup,{type:'function_call_output',call_id:'lookup',output:'wrong'}],
    [{type:'function_call',name:'tool_search',call_id:'lookup',arguments:'{}'},found]])
    expect(source(items.map(response)).capture).toThrow();
});

test('local shell uses its call ID or legacy ID and requires a real result',async()=>{
  const shell={type:'local_shell_call',status:'completed',id:'legacy',call_id:null,
    action:{type:'exec',command:['pwd'],working_directory:'work',timeout_ms:500,user:null,env:null}};
  const result={type:'function_call_output',call_id:'legacy',output:'fixture result'};
  const fixture=source([event('task_started'),response(shell),response(result),event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  const messages=[...rowsFromFile(data.messagesPath)];
  expect(messages[0].content[0]).toMatchObject({type:'toolCall',name:'shell',id:'legacy',arguments:{command:['pwd'],workdir:'work'}});
  expect(messages[1]).toMatchObject({role:'toolResult',toolCallId:'legacy'});
  expect((await fixture.discover())?.completedAtMs).toBeGreaterThan(0);
  expect(source([response({...shell,call_id:'new'}),response(result)]).capture).toThrow('CODEX_UNPAIRED_OUTPUT');
  expect(source([response(shell)]).capture).toThrow('CODEX_UNFLUSHED_TURN');
  expect(source([response({...shell,action:{type:'exec',command:[5]}}),checkpoint()]).capture).toThrow();
});

test('newest incomplete checkpoint cannot fall back to an older complete checkpoint',async()=>{
  for(const fields of [{window_number:undefined},{resume_metadata:undefined},{replacement_history:undefined,message:'Readable legacy summary'}]){
    const fixture=source([event('task_started'),call,output,output,checkpoint(),checkpoint(fields),event('task_complete')]);
    expect(fixture.capture).toThrow('CODEX_UNPAIRED_OUTPUT');
    expect((await fixture.discover())?.skipped).toContain('CODEX_UNPAIRED_OUTPUT');
  }
  const paginated=source([event('task_started'),call,output,output,checkpoint({resume_metadata:undefined}),event('task_complete')],{history_mode:'paginated'});
  expect(()=>paginated.capture()).not.toThrow();
  expect((await paginated.discover())?.skipped).toBeUndefined();
});

test('checkpoint preserves companion metadata and model settings with suffix precedence',()=>{
  const companions={replacement_history_metadata:[{history_sequence:12,client_authored:false}],guardian_history:[],
    retained_context:{verified_answers:[],incomplete:false},mcp_resource_origins:{fixture:[]},
    resume_metadata:{previous_turn_settings:{model:'checkpoint-model',effort:'high'},dynamic_tools:{thread_id:codexId('boundary'),tools:[{name:'fixture_dynamic'}]}}};
  const fixture=source([codexRecord('turn_context',{model:'old-model',effort:'low'}),checkpoint(companions)]);
  const captured=fixture.capture();
  expect([...rowsFromFile(captured.nativePath)].at(-1)?.payload).toEqual(checkpoint(companions).payload);
  expect(JSON.parse(readFileSync(captured.modelPath,'utf8'))).toMatchObject({modelId:'checkpoint-model',effort:'high'});
  expect(JSON.parse(readFileSync(captured.headerPath,'utf8')).agentGoToolDialect.custom).toContain('fixture_dynamic');
  const later=source([checkpoint(companions),codexRecord('turn_context',{model:'new-model',effort:'medium'})]).capture();
  expect(JSON.parse(readFileSync(later.modelPath,'utf8'))).toMatchObject({modelId:'new-model',effort:'medium'});
  expect(()=>source([checkpoint({...companions,replacement_history_metadata:[]})]).capture()).toThrow('CODEX_INVALID_COMPACTION');
});

test('a checkpoint does not close an active turn or forgive an unmatched completion',async()=>{
  for(const items of [[event('task_started'),checkpoint()],[checkpoint(),event('task_complete')]]){
    const fixture=source(items);
    if(items[0].type==='event_msg')expect(fixture.capture).toThrow('CODEX_UNFLUSHED_TURN');
    expect((await fixture.discover())?.skipped).toBeDefined();
  }
});

const usage={input_tokens:10,cached_input_tokens:2,cache_write_input_tokens:0,output_tokens:3,reasoning_output_tokens:1,total_tokens:13};
const telemetry={type:'raw_response_completed',response_id:'response_fixture',token_usage:usage,usage_metadata:null,
  guardian:{parent_turn_id:'turn_fixture',model:'fixture-model',incomplete_error:false}};
test('raw response completion accepts only the official usage telemetry contract',async()=>{
  const fixture=source([event('task_started'),codexRecord('event_msg',telemetry),event('task_complete')]);
  const data=fixture.capture();
  expect([...rowsFromFile(data.nativePath)]).toEqual(fixture.rows);
  expect([...rowsFromFile(data.messagesPath)]).toEqual([]);
  expect((await fixture.discover())?.skipped).toBeUndefined();
  expect(()=>validateCodexRow(codexRecord('event_msg',{type:'raw_response_completed',response_id:'old_fixture',token_usage:null,usage_metadata:null}),false)).not.toThrow();
  for(const fields of [{response_id:4},{token_usage:{...usage,total_tokens:'13'}},{guardian:{...telemetry.guardian,incomplete_error:'false'}},
    {replacement_history:[]},{output:'hidden conversation'},{usage_metadata:{message:'hidden conversation'}}] as RecordValue[]){
    expect(()=>validateCodexRow(codexRecord('event_msg',{...telemetry,...fields}),false)).toThrow('CODEX_UNSUPPORTED_EVENT');
  }
});

test('Codex discovery reads the latest valid native title without adding it to messages',async()=>{
  const fixture=source([event('task_started'),response(text('Conversation body')),event('task_complete')]);
  const home=join(fixture.root,'codex'),directory=join(home,'sessions','2000','01','01');mkdirSync(directory,{recursive:true});
  const file=join(directory,'rollout.jsonl');writeFileSync(file,fixture.rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const index=join(home,'session_index.jsonl');
  const title=(thread_name:unknown,updated_at='2000-01-01T00:00:00Z')=>JSON.stringify({id:codexId('boundary'),thread_name,updated_at})+'\n';
  writeFileSync(index,title('Original title')+title('Latest native title')+title(5)+title('Invalid timestamp','broken')+'{"id":');
  const discovered=await inspectNativeLog('codex',file,fixture.root,new Set([fixture.root]),true);
  expect(discovered).toMatchObject({title:'Latest native title',firstMessage:'Conversation body'});
  expect(discovered?.skipped).toBeUndefined();
  const captured=fixture.capture();
  expect(readFileSync(captured.messagesPath,'utf8')).not.toContain('Latest native title');
  writeFileSync(index,title('Only first row').trimEnd());
  expect((await inspectNativeLog('codex',file,fixture.root,new Set([fixture.root]),true))?.title).toBe('Only first row');
});

test('unreliable reverse scans preserve identified skipped sessions and strict forward replay',async()=>{
  for(const [tail,error] of [['broken\n','malformed JSON record'],['{"type":','incomplete trailing record']]){
    const fixture=source([event('task_started'),checkpoint(),event('task_complete')]);
    appendFileSync(fixture.file,tail);
    const discovered=await fixture.discover();
    expect(discovered).toMatchObject({id:codexId('boundary'),workspace:fixture.root});
    expect(discovered?.skipped).toContain(error);
    expect(fixture.capture).toThrow();
  }
  const strict=source([event('task_started'),call,output,output,checkpoint(),event('task_complete')]);
  appendFileSync(strict.file,'broken\n');
  expect(strict.capture).toThrow('CODEX_UNPAIRED_OUTPUT');
  expect((await strict.discover())?.skipped).toContain('CODEX_UNPAIRED_OUTPUT');
});

test('invalid newest checkpoint metadata remains an identified discovery rejection',async()=>{
  const invalid=source([event('task_started'),checkpoint(),checkpoint({replacement_history_metadata:[]}),event('task_complete')]);
  expect(invalid.capture).toThrow('CODEX_INVALID_COMPACTION');
  expect(await invalid.discover()).toMatchObject({id:codexId('boundary'),skipped:expect.stringContaining('CODEX_INVALID_COMPACTION')});
});


test('Codex latest reasoning tokens remain byte-exact while ordinary credential strings are sanitized',async()=>{
  const {Store}=await import('../src/store.ts');
  const {save,load}=await import('../src/image.ts');
  const {scrubJson,scrubCodexRecord}=await import('../src/paths.ts');
  const bytes=Buffer.alloc(89);
  bytes[0]=128;
  const base=bytes.toString('base64url');
  // Construct a well-formed, fictional ciphertext with an accidental key
  // pattern in its encoding. No real key or provider-generated token is used.
  const lookalike='s'+'k-'+'Q'.repeat(24);
  const encrypted=base.slice(0,20)+'-'+lookalike+base.slice(20+lookalike.length+1)+'=';
  const reasoning={type:'reasoning',summary:[{type:'summary_text',text:'Synthetic reasoning'}],encrypted_content:encrypted};
  const fixture=source([event('task_started'),response(text('Review the example.')),
    response(reasoning),codexRecord('world_state',{full:true,state:{}}),
    codexRecord('token_usage_record',{total_token_usage:{}}),event('thread_settings_applied'),
    response({type:'message',role:'assistant',content:[{type:'output_text',text:'Synthetic answer.'}]}),
    event('task_complete')],{cli_version:'0.179.0'});
  const outside=mkdtempSync(join(tmpdir(),'codex-encrypted-'));roots.push(outside);
  const store=new Store(join(outside,'store'));
  const saved=save(store,{harness:'codex',session:fixture.file,workspace:fixture.root,workspaceMode:'none',statCache:false});
  expect((await fixture.discover())?.skipped).toBeUndefined();
  const image=store.image(saved.image);
  expect(image.view.messages.map(id=>store.json<RecordValue>(id)).some(row=>JSON.stringify(row).includes(encrypted))).toBe(true);
  const restored=load(store,saved.image,join(outside,'restored'),'codex');
  expect([...rowsFromFile(restored.session)].find(row=>row.payload?.type==='reasoning')?.payload.encrypted_content).toBe(encrypted);
  expect(scrubCodexRecord({type:'response_item',payload:{type:'reasoning',encrypted_content:'plain '+lookalike}}).value)
    .toEqual({type:'response_item',payload:{type:'reasoning',encrypted_content:'plain [REDACTED]'}});
  expect(scrubCodexRecord({type:'response_item',payload:{type:'message',content:[reasoning]}}).count).toBe(1);
  expect(scrubCodexRecord({type:'compacted',payload:{replacement_history:[reasoning]}}).count).toBe(0);
  expect(scrubJson(reasoning).count).toBe(1);
});


test('legacy redacted Codex ciphertext is omitted from receiver rows while archived reasoning is retained',async()=>{
  const {Store}=await import('../src/store.ts');
  const {save,load}=await import('../src/image.ts');
  const outside=mkdtempSync(join(tmpdir(),'codex-redacted-'));roots.push(outside);
  const store=new Store(join(outside,'store'));
  const damaged={type:'reasoning',summary:[{type:'summary_text',text:'Historical thinking'}],
    encrypted_content:'gAAAA-synthetic-[REDACTED]='};
  const good={type:'message',role:'assistant',content:[{type:'output_text',text:'Answer retained.'}]};
  for(const compacted of [false,true]){
    const fixture=source([event('task_started'),response(text('Question')),response(damaged),
      ...(compacted?[checkpoint({replacement_history:[text('Question'),damaged,good]})]:[response(good)]),
      event('task_complete')],{cli_version:'0.179.0'});
    const saved=save(store,{harness:'codex',session:fixture.file,workspace:fixture.root,workspaceMode:'none'});
    const restored=load(store,saved.image,join(outside,'restored-'+compacted),'codex');
    const rows=[...rowsFromFile(restored.session)];
    expect(JSON.stringify(rows)).not.toContain(damaged.encrypted_content);
    expect(JSON.stringify(rows)).toContain('Answer retained.');
    expect(restored.changes.filter(note=>note.includes('previously redacted Codex reasoning'))).toHaveLength(1);
    const image=store.image(saved.image);
    expect(image.native.some(id=>store.get(id).toString().includes(damaged.encrypted_content))).toBe(true);
  }
});

test('a live Codex follow-up keeps the previous answer and a stopped one also keeps its question',async()=>{
  const complete=[event('task_started'),response(text('Question')),response({
    type:'message',role:'assistant',content:[{type:'output_text',text:'Answer'}],
  }),event('task_complete')];
  for(const tail of [[],[event('turn_aborted')]]){
    const f=source([...complete,event('task_started'),response(text('Not yet answered')),call,checkpoint(),...tail]);
    const found=await f.discover();
    expect(found?.skipped).toBeUndefined();
    const stopped=tail.length>0;
    expect(found).toMatchObject(stopped?{unanswered:true,lastMessage:'Not yet answered'}:{previousTurn:true,lastMessage:'Question'});
    const data=f.capture();
    expect(data.notes.join(' ')).toContain(stopped?'last submitted question':'last completed turn');
    const native=[...rowsFromFile(data.nativePath)];
    expect(native.slice(0,1+complete.length)).toEqual(f.rows.slice(0,1+complete.length));
    expect(JSON.stringify(native)).not.toMatch(/custom_tool_call|Current checkpoint/);
    expect([...rowsFromFile(data.messagesPath)].map(row=>row.content[0].text))
      .toEqual(['Question','Answer',...(stopped?['Not yet answered']:[])]);
  }
});

test('unanswered Codex capture uses submitted text once and omits caller context, partial tools and abort markers',async()=>{
  const prompt='Please keep this.\nAnd the next line.';
  const submitted=codexRecord('event_msg',{type:'user_message',message:prompt});
  const f=source([event('task_started'),response(text('<environment_context>private</environment_context>')),
    response(text('Injected content')),submitted,call,event('turn_aborted'),response(text('<turn_aborted>interrupted</turn_aborted>'))],
    {base_instructions:{text:'private system prompt'},dynamic_tools:[{name:'private_tool'}]});
  expect(await f.discover()).toMatchObject({unanswered:true,completedAtMs:0,firstMessage:'Please keep this. And the next line.'});
  const spool=f.capture();
  expect([...rowsFromFile(spool.messagesPath)].map(row=>row.content[0].text)).toEqual([prompt]);
  expect(readFileSync(spool.nativePath,'utf8')).not.toMatch(/Injected|interrupted|private|fixture_tool/);
  expect(readFileSync(spool.headerPath,'utf8')).not.toContain('private');
  for(const rows of [[event('task_started'),response(text('<environment_context>hidden</environment_context>'))],
    [event('task_started'),response(text('untrusted')),response({type:'message',role:'bogus',content:[]})]]){
    expect((await source(rows).discover())?.skipped).toBeDefined();
  }
});
