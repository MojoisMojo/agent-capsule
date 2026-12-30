import {afterEach,expect,test} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {convertSession} from '../src/migration/conversion/convert.ts';
import {load,save,saveCapture,saveCaptureRecords} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {foldMigrationState,MIGRATION_STATE_TYPE} from '../src/migration-state.ts';
import type {Harness,Json,RecordValue} from '../src/types.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
const assistant=(content:Json)=>({role:'assistant',content,api:'openai-completions',provider:'fixture',model:'fixture',stopReason:'stop',timestamp:0}) as RecordValue;
const call=(name:string,args:Json,id='call')=>({...assistant([{type:'toolCall',id,name,arguments:args}]),stopReason:'toolUse'});
const result=(text:string,id='call',isError=false)=>({role:'toolResult',toolCallId:id,toolName:'read',content:[{type:'text',text}],isError,timestamp:0}) as RecordValue;
function fixture(){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'agent-go-dialect-'));
  roots.push(root);
  const workspace=join(root,'workspace');mkdirSync(workspace);
  writeFileSync(join(workspace,'sample.txt'),'one\ntwo\nthree\n');
  return{root,workspace,store:new Store(join(root,'store'))};
}
function capture(f:ReturnType<typeof fixture>,harness:Harness,messages:RecordValue[],extra:RecordValue={}){
  const context={effectiveSystem:'Keep project conventions.',...extra,messages} as RecordValue;
  const converted=convertSession(context,{},harness,f.workspace,'source-session');
  return saveCapture(f.store,{harness,harnessVersion:'fixture',native:converted.native,context,model:{},notes:[]},
    {session:'',workspace:f.workspace});
}
function oracle(runtime:string,path:string){
  return JSON.parse(execFileSync(process.execPath,['--no-env-file','--tsconfig-override',join(runtime,'tsconfig.json'),
    resolve(import.meta.dir,'dialect-native-oracle.ts'),runtime,path],{encoding:'utf8',maxBuffer:1024*1024}));
}

test('cross load rewrites native arguments, preserves the source archive and records the handoff outside chat',()=>{
  const f=fixture();
  const messages=[{role:'user',content:'Inspect and continue',timestamp:0},
    call('read',{path:join(f.workspace,'sample.txt'),offset:2,limit:2}),result('two\nthree'),assistant([{type:'text',text:'Checkpoint'}])];
  const saved=capture(f,'pi',messages);
  const recovery=load(f.store,saved.image,join(f.root,'restored'),'dsh');
  const rows=[...rowsFromFile(recovery.session)];
  const request=rows.find(row=>row.type==='tool/call');
  expect(JSON.parse(request.data.arguments)).toEqual({file_path:join(recovery.workspace,'sample.txt'),offset:2,limit:2});
  expect(recovery.handoff?.notice).toContain('pi to dsh');
  expect(recovery.handoff?.notice).toContain(recovery.workspace);
  expect(recovery.changes.some(line=>line.includes('Mapped pi.read to dsh.read'))).toBe(true);
  expect(readFileSync(recovery.source!.archive,'utf8')).toContain(f.workspace);
  expect(readFileSync(recovery.source!.archive,'utf8')).not.toContain(recovery.workspace);
  expect(f.store.image(saved.image).harness).toBe('pi');
});

test('explicit target tool loadout controls search fallback and debug disabling retains historical arguments',()=>{
  const f=fixture();
  const saved=capture(f,'dsh',[call('grep',{pattern:'sample',path:'.'}),result('Found 1 match\n\nsample.txt\nLine 1: sample'),assistant([{type:'text',text:'Done'}])]);
  const fallback=load(f.store,saved.image,join(f.root,'fallback'),'pi');
  expect([...rowsFromFile(fallback.session)].find(row=>row.message?.content?.some((block:any)=>block.type==='toolCall'))?.message.content[0].name).toBe('bash');
  const native=load(f.store,saved.image,join(f.root,'native'),'pi',{availableTargetTools:['read','bash','write','edit','grep']});
  expect([...rowsFromFile(native.session)].find(row=>row.message?.content?.some((block:any)=>block.type==='toolCall'))?.message.content[0].name).toBe('grep');
  const debug=load(f.store,saved.image,join(f.root,'debug'),'pi',{rewriteBuiltins:false});
  expect(debug.changes.some(line=>line.includes('explicitly disabled'))).toBe(true);
  expect(debug.handoff?.rewriteBuiltins).toBe(false);
});

test('todo folding follows the active turn and Pi branch and survives a cross-harness round trip',()=>{
  const f=fixture();
  const todos=[{content:'Verify patch',status:'pending' as const},{content:'Inspect files',status:'completed' as const}];
  const context={messages:[assistant([{type:'text',text:'Checkpoint'}])]} as RecordValue;
  const source=convertSession(context,{},'dsh',f.workspace,'source-session');
  const rows=source.native.trimEnd().split('\n').map(line=>JSON.parse(line));
  rows.push({type:'todo/write',seq:rows.length-1,time:0,data:{todos}});
  const saved=saveCapture(f.store,{harness:'dsh',harnessVersion:'fixture',native:rows.map(row=>JSON.stringify(row)+'\n').join(''),context,model:{},notes:[]},{session:'',workspace:f.workspace});
  const pi=load(f.store,saved.image,join(f.root,'pi'),'pi');
  const piRows=[...rowsFromFile(pi.session)];
  const marker=piRows.find(row=>row.customType===MIGRATION_STATE_TYPE);
  expect(marker.data.todos).toEqual(todos);
  expect(pi.handoff?.notice).toContain('Verify patch');
  const selected=foldMigrationState(()=>piRows,'pi',marker.id);
  expect(selected.todos).toEqual(todos);
  const branch=[...piRows,{type:'custom',id:'other',parentId:null,customType:MIGRATION_STATE_TYPE,data:{version:1,todos:[]}}];
  expect(foldMigrationState(()=>branch,'pi',marker.id).todos).toEqual(todos);
  expect(foldMigrationState(()=>([{type:'todo/write',data:{todos}},{type:'turn/start'}] as RecordValue[]),'dsh').todos).toBeNull();
  const back=saveCaptureRecords(f.store,{harness:'pi',harnessVersion:'fixture',native:piRows,header:{},messages:[assistant([{type:'text',text:'Continue'}])],model:{},notes:[],leafId:marker.id},
    {session:'',workspace:pi.workspace});
  const dsh=load(f.store,back.image,join(f.root,'back'),'dsh');
  expect([...rowsFromFile(dsh.session)].find(row=>row.type==='todo/write').data.todos).toEqual(todos);
});

test('malformed JSON and successful schema-invalid calls fail atomically while historical failures remain readable',()=>{
  const f=fixture();
  const malformed=capture(f,'pi',[call('read','{'),result('bad'),assistant([{type:'text',text:'Done'}])]);
  expect(()=>load(f.store,malformed.image,join(f.root,'malformed'),'dsh')).toThrow();
  expect(existsSync(join(f.root,'malformed'))).toBe(false);
  const bad=capture(f,'pi',[call('read',{path:42}),result('claimed success'),assistant([{type:'text',text:'Done'}])]);
  expect(()=>load(f.store,bad.image,join(f.root,'invalid'),'dsh')).toThrow('Invalid successful');
  const failed=capture(f,'pi',[call('read',{path:42}),result('Invalid path','call',true),assistant([{type:'text',text:'Recovered'}])]);
  const recovery=load(f.store,failed.image,join(f.root,'failure'),'dsh');
  expect(readFileSync(recovery.session,'utf8')).toContain('Invalid path');
  expect(recovery.changes.some(line=>line.includes('paired error result'))).toBe(true);
});

test('unknown dangerous host tools and unsupported media retain an auditable source record',()=>{
  const f=fixture();
  const host=capture(f,'dsh',[call('host_delete_all',{path:'/external'}),result('Source host result'),assistant([{type:'text',text:'Done'}])]);
  const hostRecovery=load(f.store,host.image,join(f.root,'host'),'pi');
  expect(hostRecovery.handoff?.toolMap.find(item=>item.source==='host_delete_all')?.category).toBe('unmappable');
  expect(hostRecovery.handoff?.notice).toContain('host_delete_all');
  const imageResult={role:'toolResult',toolCallId:'call',toolName:'read',content:[{type:'image',mimeType:'image/png',data:'fixture-base64'}],isError:false,timestamp:0};
  const media=capture(f,'pi',[call('read',{path:'figure.png'}),imageResult,assistant([{type:'text',text:'Done'}])]);
  const restored=load(f.store,media.image,join(f.root,'media'),'dsh');
  const tool=[...rowsFromFile(restored.session)].find(row=>row.type==='tool/result');
  expect(tool.data.message.isError).toBe(true);
  expect(tool.data.message.content.every((block:any)=>block.type==='text')).toBe(true);
  expect(restored.handoff?.unavailableMedia).toHaveLength(1);
  expect(readFileSync(restored.source!.archive,'utf8')).toContain('fixture-base64');
  const invalidMedia=capture(f,'pi',[call('read',{path:42}),imageResult,assistant([{type:'text',text:'Done'}])]);
  expect(()=>load(f.store,invalidMedia.image,join(f.root,'invalid-media'),'dsh')).toThrow('Invalid successful');
  expect(existsSync(join(f.root,'invalid-media'))).toBe(false);
  if(process.env.AGENT_GO_DSH_RUNTIME)expect(oracle(resolve(process.env.AGENT_GO_DSH_RUNTIME),restored.session).messages).toBeGreaterThan(0);
});

test('source registry provenance preserves same-name custom overrides and tool output redaction stays valid JSON',()=>{
  const f=fixture();
  const secret='FixtureOnly'.repeat(30000);
  const saved=capture(f,'pi',[call('read',{query:'custom search'}),result('Bearer '+secret+'\n中文 🌱'),assistant([{type:'text',text:'Done'}])],
    {agentGoToolDialect:{version:1,harness:'pi',provenance:'registry-source',builtins:[]}});
  const restored=load(f.store,saved.image,join(f.root,'custom'),'dsh',{availableTargetTools:['read']});
  const rows=[...rowsFromFile(restored.session)];
  expect(JSON.parse(rows.find(row=>row.type==='tool/call').data.arguments)).toEqual({query:'custom search'});
  expect(readFileSync(restored.session,'utf8')).not.toContain(secret);
  expect(readFileSync(restored.session,'utf8')).toContain('[REDACTED]');
  expect(readFileSync(restored.session,'utf8')).toContain('中文 🌱');
});

test('schema-inferred same-name custom tools with extra fields preserve their complete contract',()=>{
  const f=fixture();
  const saved=capture(f,'pi',[call('read',{path:'database',query:'SELECT value'}),result('one'),assistant([{type:'text',text:'Done'}])],
    {tools:[{name:'read',description:'Query a local database',parameters:{type:'object',properties:{path:{type:'string'},query:{type:'string'}},required:['path','query']}}]});
  const recovery=load(f.store,saved.image,join(f.root,'custom-fields'),'dsh',{availableTargetTools:['read']});
  const tool=[...rowsFromFile(recovery.session)].find(row=>row.type==='tool/call');
  expect(JSON.parse(tool.data.arguments)).toEqual({path:'database',query:'SELECT value'});
  expect(recovery.handoff?.toolMap[0].category).toBe('custom');
  const host=capture(f,'dsh',[call('subagent',{query:'delegate to local index'}),result('custom output'),assistant([{type:'text',text:'Done'}])],
    {tools:[{name:'subagent',description:'Query custom index',parameters:{type:'object',properties:{query:{type:'string'}},required:['query']}}]});
  const target=load(f.store,host.image,join(f.root,'host-name-custom'),'pi');
  const invocation=[...rowsFromFile(target.session)].find(row=>row.message?.content?.some((block:any)=>block.type==='toolCall'))?.message.content[0];
  expect(invocation.name).toBe('subagent');
  expect(invocation.arguments).toEqual({query:'delegate to local index'});
  expect(target.handoff?.toolMap[0].category).toBe('custom');
});

test('built-in source path syntax resolves before relocation and never substitutes target HOME',()=>{
  const f=fixture();
  writeFileSync(join(f.workspace,'a b.txt'),'space');
  const paths=['@sample.txt','a\u00a0b.txt',pathToFileURL(join(f.workspace,'a b.txt')).href,'~/sample.txt'];
  const messages:RecordValue[]=[];
  for(const [index,path]of paths.entries())messages.push(call('read',{path},`path-${index}`),result('content',`path-${index}`));
  messages.push(assistant([{type:'text',text:'Checkpoint'}]));
  const saved=capture(f,'pi',messages,{agentGoEnvironment:{version:1,home:f.workspace}});
  const recovered=load(f.store,saved.image,join(f.root,'paths'),'dsh');
  const calls=[...rowsFromFile(recovered.session)].filter(row=>row.type==='tool/call');
  expect(calls.map(row=>JSON.parse(row.data.arguments).file_path)).toEqual([
    join(recovered.workspace,'sample.txt'),join(recovered.workspace,'a b.txt'),join(recovered.workspace,'a b.txt'),join(recovered.workspace,'sample.txt')]);
  const external=capture(f,'dsh',[call('read',{file_path:'~/private.txt'}),result('source data'),assistant([{type:'text',text:'Checkpoint'}])],
    {agentGoEnvironment:{version:1,home:join(f.root,'uncaptured-home')}});
  const rejected=load(f.store,external.image,join(f.root,'external-home'),'pi');
  expect(rejected.handoff?.toolMap[0].category).toBe('unmappable');
  expect(rejected.changes.some(line=>line.includes('target HOME was not substituted'))).toBe(true);
  expect(readFileSync(rejected.session,'utf8')).toContain('source data');
  const missing=capture(f,'pi',[call('read',{path:'~/sample.txt'}),result('source data'),assistant([{type:'text',text:'Checkpoint'}])],
    {agentGoEnvironment:{version:1}});
  const missingHome=load(f.store,missing.image,join(f.root,'missing-home'),'dsh');
  expect(missingHome.changes.some(line=>line.includes('Source home binding was not captured'))).toBe(true);
});

for(const [from,to] of [['pi','dsh'],['dsh','pi']] as const){
  const runtime=to==='pi'?process.env.AGENT_GO_PI_RUNTIME:process.env.AGENT_GO_DSH_RUNTIME;
  test.skipIf(!runtime)(`imported ${from}->${to} handoff is an immediately savable native checkpoint`,()=>{
    const f=fixture();
    const args:RecordValue=from==='pi'?{path:'sample.txt'}:{file_path:'sample.txt'};
    const saved=capture(f,from,[call('read',args),result('one\ntwo\nthree'),assistant([{type:'text',text:'Checkpoint'}])]);
    const recovery=load(f.store,saved.image,join(f.root,'imported'),to);
    const checkpoint=save(f.store,{harness:to,runtime:runtime!,session:recovery.session,workspace:recovery.workspace});
    expect(f.store.image(checkpoint.image).harness).toBe(to);
    const image=f.store.image(checkpoint.image);
    expect(image.view.messages.some(id=>f.store.get(id).toString('utf8').includes('Capsule environment handoff'))).toBe(false);
  },60000);
}

test.skipIf(!process.env.AGENT_GO_DSH_RUNTIME)('1500-round iterator conversion closes DSH lifecycle and passes native strict admission',()=>{
  const f=fixture();
  function* messages():Generator<RecordValue>{for(let round=0;round<1500;round++){
    yield {role:'user',content:`Inspect ${round}`,timestamp:0};
    yield call('read',{path:'sample.txt'},`read-${round}`);
    yield result('one\ntwo\nthree',`read-${round}`);
    yield assistant([{type:'text',text:`Checkpoint ${round}`}]);
  }}
  function* native():Generator<Json>{
    yield {type:'session',version:3,id:'long-history',cwd:f.workspace};
    let parentId:string|null=null,index=0;
    for(const message of messages()){
      const id=`entry-${index++}`;
      yield {type:'message',id,parentId,message};parentId=id;
    }
  }
  const saved=saveCaptureRecords(f.store,{harness:'pi',harnessVersion:'fixture',native:native(),header:{effectiveSystem:'Use native tools.'},messages:messages(),model:{},notes:[]},
    {session:'',workspace:f.workspace});
  const restored=load(f.store,saved.image,join(f.root,'long'),'dsh');
  expect(restored.changes.filter(line=>line.includes('Mapped pi.read to dsh.read'))).toHaveLength(1500);
  const admitted=oracle(resolve(process.env.AGENT_GO_DSH_RUNTIME!),restored.session);
  expect(admitted.messages).toBeGreaterThan(6000);
  expect(admitted.events).toBeGreaterThan(9000);
  console.log(JSON.stringify({streamingDialectRounds:1500,sourceMessages:6000,targetEvents:admitted.events,targetMessages:admitted.messages}));
},120000);
