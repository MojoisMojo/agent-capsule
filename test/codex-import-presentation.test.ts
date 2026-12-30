import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {codexFromView,codexId,codexRecord} from '../src/codex-rollout.ts';
import {codexReceiverRows} from '../src/harnesses/codex/receiver.ts';
import {save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import type {RecordValue} from '../src/types.ts';

test('paginated Codex imports show each completed WebSearch once and keep native history',()=>{
  const event=(payload:RecordValue)=>codexRecord('event_msg',payload);
  const action={type:'search',query:'example topic'};
  const results=[{type:'url',url:'https://example.org'}];
  const item=(id:string)=>event({type:'item_completed',item:{type:'WebSearch',id,query:action.query,action,results}});
  const end=(call_id:string)=>event({type:'web_search_end',call_id,query:action.query,action,results});
  const history=[event({type:'task_started'}),codexRecord('response_item',{type:'web_search_call',status:'completed',action}),
    item('one'),end('two'),item('two'),item('three'),end('three'),
    event({type:'item_completed',item:{type:'WebSearch',id:'bad',query:'bad',action:{type:'unknown'}}}),
    event({type:'task_complete'})];
  const restore=(history_mode:string)=>{
    const header=codexRecord('session_meta',{history_mode});
    return [...codexReceiverRows([header,...history],join(import.meta.dir,'fixture-home'),[])].slice(1);
  };
  const restored=restore('paginated');
  const isEnd=(row:RecordValue)=>(row.payload as RecordValue).type==='web_search_end';
  expect(restored.filter(isEnd)).toEqual([end('one'),end('two'),end('three')]);
  expect(restored.filter(row=>!isEnd(row))).toEqual(history.filter(row=>!isEnd(row)));
  expect(restore('legacy')).toEqual(history);
});

test('paginated Codex imports restore completed tool displays without extra model calls',()=>{
  const event=(payload:RecordValue)=>codexRecord('event_msg',payload);
  const item=(value:RecordValue)=>event({type:'item_completed',turn_id:'turn',item:value});
  const changes={'draft.txt':{type:'add',content:'fixture'}};
  const duration={secs:0,nanos:5000};
  const result={content:[{type:'text',text:'fixture result'}],isError:false};
  const mcp={type:'McpToolCall',tool:'read',server:'fixture',arguments:{},duration};
  const source=[codexRecord('session_meta',{history_mode:'paginated'}),event({type:'task_started',turn_id:'turn'}),
    item({type:'CommandExecution',id:'command',command:['pwd'],status:'completed',exit_code:0,duration}),
    item({type:'DynamicToolCall',id:'dynamic',tool:'fixture',arguments:{},status:'completed',success:true,duration}),
    item({type:'FileChange',id:'patch',changes,status:'failed',stdout:'',stderr:'declined'}),
    item({...mcp,id:'lookup',status:'completed',result}),item({...mcp,id:'error',status:'failed',error:{message:'unavailable'}}),
    item({type:'ImageGeneration',id:'image',status:'completed',result:'AA=='}),
    item({type:'ImageView',id:'view',path:'fixture.png'}),
    item({type:'FileChange',id:'unfinished',changes}),item({...mcp,id:'pending',status:'inProgress'}),
    item({type:'FileChange',id:'unknown',changes:{file:{type:'other'}},status:'completed'}),
    item({...mcp,id:'missing',status:'completed',result:{}}),
    event({type:'task_complete',turn_id:'turn'})];
  const restored=[...codexReceiverRows(source,join(import.meta.dir,'fixture-home'),[])].slice(1);
  const extra=restored.filter(r=>!source.includes(r));
  expect(extra).toEqual([
    event({type:'patch_apply_end',call_id:'patch',turn_id:'turn',changes,status:'failed',stdout:'',stderr:'declined',success:false}),
    event({type:'mcp_tool_call_end',call_id:'lookup',turn_id:'turn',invocation:{server:'fixture',tool:'read',arguments:{}},duration,result:{Ok:result}}),
    event({type:'mcp_tool_call_end',call_id:'error',turn_id:'turn',invocation:{server:'fixture',tool:'read',arguments:{}},duration,result:{Err:'unavailable'}}),
    event({type:'image_generation_end',call_id:'image',status:'completed',result:'AA=='}),
    event({type:'view_image_tool_call',call_id:'view',path:'fixture.png'}),
  ]);
  expect(restored.filter(row=>source.includes(row))).toEqual(source.slice(1));
  const lookup=event({...extra[1].payload as RecordValue,invocation:{tool:'read',server:'fixture',arguments:{}}});
  const mixed=[...source.slice(0,-1),extra[0],lookup,...extra.slice(2),source.at(-1)!];
  expect([...codexReceiverRows(mixed,join(import.meta.dir,'fixture-home'),[])].slice(1)).toEqual(restored);
});

test('Codex imports keep provider reasoning while publishing readable thinking to native history',()=>{
  const opaque={type:'reasoning',id:'rs_fixture',summary:[],encrypted_content:'opaque-fixture'};
  const rows=[...codexFromView([
    {role:'user',content:[{type:'text',text:'Remember the test'}]},
    {role:'assistant',content:[{type:'thinking',thinking:'',codexReasoning:opaque},{type:'text',text:'Remembered'}]},
    {role:'user',content:[{type:'text',text:'Count the requests'}]},
    {role:'assistant',content:[{type:'thinking',thinking:'Two requests are present'},{type:'text',text:'2'}]},
  ],'/project',codexId('presentation'),[],'2026-12-10T00:00:00Z')];
  expect(rows.filter(row=>row.type==='response_item'&&(row.payload as RecordValue).type==='reasoning')
    .map(row=>row.payload)).toEqual([opaque,{type:'reasoning',summary:[{type:'summary_text',text:'Two requests are present'}]}]);
  expect(rows.filter(row=>row.type==='event_msg'&&(row.payload as RecordValue).type==='agent_reasoning')
    .map(row=>(row.payload as RecordValue).text)).toEqual(['Two requests are present']);
});

test.skipIf(!process.env.CAPSULE_CODEX_BIN)('a published Codex import is visible to the first native index-only listing',async()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-codex-index-'));
  const keys=['HOME','CODEX_HOME','CAPSULE_HOME'] as const;
  const original=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  try{
    const home=join(root,'home'),codex=join(home,'.codex'),project=join(root,'project');
    mkdirSync(codex,{recursive:true});mkdirSync(project);
    Object.assign(process.env,{HOME:home,CODEX_HOME:codex,CAPSULE_HOME:join(home,'.capsule')});
    writeFileSync(join(codex,'config.toml'),'model_provider="fixture"\nmodel="fixture"\n[model_providers.fixture]\nname="Fixture"\nbase_url="http://127.0.0.1:1/v1"\nwire_api="responses"\nrequires_openai_auth=false\n');
    const rows=[
      codexRecord('session_meta',{id:codexId('index-source'),cwd:project,timestamp:'2026-12-10T00:00:00Z',originator:'codex_exec',source:'exec',cli_version:'0.175.0',model_provider:'fixture'}),
      codexRecord('event_msg',{type:'task_started'}),
      codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Native index marker'}]}),
      codexRecord('event_msg',{type:'user_message',message:'Native index marker',images:[],local_images:[],text_elements:[]}),
      codexRecord('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Ready'}]}),
      codexRecord('event_msg',{type:'agent_message',message:'Ready'}),
      codexRecord('event_msg',{type:'task_complete'}),
    ];
    const session=join(root,'source.jsonl');writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    // An empty Codex home backfills all rollouts on first use. Seed an existing
    // index first, matching the user's populated installation and CLI picker.
    const seedId=codexId('index-seed'),logs=join(codex,'sessions','2026','12','10');mkdirSync(logs,{recursive:true});
    const seed=[codexRecord('session_meta',{...(rows[0].payload as RecordValue),id:seedId,source:'cli'}),...rows.slice(1)];
    writeFileSync(join(logs,'rollout-2026-12-10T00-00-00-'+seedId+'.jsonl'),seed.map(row=>JSON.stringify(row)+'\n').join(''));
    const helper=join(import.meta.dir,'codex-index-probe.py');
    const warm=spawnSync('python3',[helper,process.env.CAPSULE_CODEX_BIN!,seedId,project,'warm'],{env:process.env,encoding:'utf8',timeout:25000});
    expect(warm.status,warm.stderr).toBe(0);expect(JSON.parse(warm.stdout)).toEqual({indexed:true});
    const store=new Store(join(root,'store'));
    const captured=save(store,{harness:'codex',session,workspace:project,workspaceMode:'none',statCache:false});
    // Exercise the shipped Node entry, as the installed launcher does. Native
    // stdio handling differs from Bun's child_process implementation.
    const node=process.env.CAPSULE_NODE24??Bun.which('node');
    if(!node)throw new Error('This installed-entry gate requires Node >=22');
    const launched=spawnSync('python3',['-c',
      'import json,subprocess,sys; p=subprocess.run(sys.argv[1:],capture_output=True,text=True,timeout=25); print(json.dumps(dict(code=p.returncode,stdout=p.stdout,stderr=p.stderr)))',
      node,join(import.meta.dir,'../lib/cli.js'),'load',captured.image,
      '--store',store.root,'--attach',project,'--to','codex','--json'],{env:process.env,encoding:'utf8',timeout:30000});
    expect(launched.status,launched.stderr).toBe(0);
    const opened=JSON.parse(launched.stdout);
    expect(opened.code,opened.stderr).toBe(0);
    const restored=JSON.parse(opened.stdout);
    expect(restored.codexIndex).toMatchObject({status:'indexed'});
    const probe=spawnSync('python3',[helper,process.env.CAPSULE_CODEX_BIN!,restored.sessionId,project],{env:process.env,encoding:'utf8',timeout:25000});
    expect(probe.status,probe.stderr).toBe(0);
    expect(JSON.parse(probe.stdout)).toEqual({indexed:true});
  }finally{
    for(const key of keys){const value=original[key];if(value===undefined)delete process.env[key];else process.env[key]=value;}
    rmSync(root,{recursive:true,force:true});
  }
},45000);
