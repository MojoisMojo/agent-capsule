import {afterEach,beforeEach,expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {codexRecord} from '../src/codex-rollout.ts';
import {discoverSessions} from '../src/session-discovery.ts';
import {stamp} from '../src/session-io.ts';
import {inspectSessionMigration,summarizeMigrationRows} from '../src/migration-preview.ts';
import type {RecordValue} from '../src/types.ts';

const roots:string[]=[];
const keys=['HOME','TMPDIR','CAPSULE_HOME','CODEX_HOME','PI_CODING_AGENT_DIR','DSH_HOME','CLAUDE_CONFIG_DIR'];
let previous:Record<string,string|undefined>={};
beforeEach(()=>{
  previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'migration-preview-'));roots.push(root);
  const temporary=join(root,'capture-tmp');mkdirSync(temporary);
  for(const [key,value]of Object.entries({HOME:join(root,'home'),TMPDIR:temporary,CAPSULE_HOME:join(root,'capsule-home'),CODEX_HOME:join(root,'home','.codex'),
    PI_CODING_AGENT_DIR:join(root,'home','.pi/agent'),DSH_HOME:join(root,'home','.dsh'),CLAUDE_CONFIG_DIR:join(root,'home','.claude')}))process.env[key]=value;
});
afterEach(()=>{
  for(const key of keys)if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];
  for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});
});
const sentinel='DUMMY_PRIVATE_PREVIEW_BODY';
function richRows(command:string):RecordValue[]{return [
  {role:'user',content:[{type:'text',text:sentinel},{type:'image',data:sentinel,mimeType:'image/png'}]},
  {role:'assistant',content:[{type:'thinking',thinking:sentinel,thinkingSignature:sentinel},{type:'thinking',thinking:'',redacted:true,thinkingSignature:sentinel},
    {type:'toolCall',id:sentinel,name:'bash',arguments:{command}}]},
  {role:'toolResult',toolName:'bash',toolCallId:sentinel,content:[{type:'text',text:sentinel},{type:'image',data:sentinel}],isError:false},
  {role:'assistant',content:[{type:'text',text:sentinel}]},
];}

test('preview counts effective messages and converter placeholders without returning private bodies or running tools',()=>{
  const path=join(roots[0],'must-not-exist'),rows=richRows('printf private > '+path),original=JSON.stringify(rows);
  const result=summarizeMigrationRows(rows,'pi','claude',{rawArchiveRows:40});
  expect(result.counts).toMatchObject({messages:4,toolCalls:1,toolResults:1,readableReasoning:1,opaqueReasoning:1,unsupportedMedia:2,rawArchiveRows:40});
  expect(result.differences).toEqual(expect.arrayContaining([
    expect.objectContaining({code:'reasoning-as-text',count:1}),expect.objectContaining({code:'opaque-reasoning-archive',count:1}),
    expect.objectContaining({code:'media-placeholder',count:2}),
  ]));
  expect(result.differences.find(item=>item.code==='reasoning-as-text')?.text).toContain('labeled text');
  expect(JSON.stringify(result)).not.toContain(sentinel);expect(JSON.stringify(result)).not.toContain(path);
  expect(JSON.stringify(rows)).toBe(original);expect(existsSync(path)).toBe(false);
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
});
test('same-harness preview does not invent media or reasoning loss',()=>{
  for(const harness of ['pi','dsh','codex','claude'] as const){
    const result=summarizeMigrationRows(richRows('pwd'),harness,harness);
    expect(result.differences).toEqual([]);expect(result.counts.unsupportedMedia).toBe(0);
    expect(result.counts).toMatchObject({messages:4,readableReasoning:1,opaqueReasoning:1});
  }
});
test('Claude readable reasoning stays readable and opaque blocks remain separate',()=>{
  const rows:RecordValue[]=[{role:'assistant',content:[{type:'thinking',thinking:sentinel,thinkingSignature:sentinel},
    {type:'thinking',thinking:'',redacted:true,thinkingSignature:sentinel}]}];
  const result=summarizeMigrationRows(rows,'claude','pi');
  expect(result.counts).toMatchObject({readableReasoning:1,opaqueReasoning:1,unsupportedMedia:0});
  expect(result.differences).toContainEqual(expect.objectContaining({code:'reasoning-without-signatures',count:1}));
  expect(JSON.stringify(result)).not.toContain(sentinel);
});
test('tool availability uses conversion provenance but never returns dynamic names or arguments',()=>{
  const tool='DUMMY_PRIVATE_DYNAMIC_TOOL',id='private-call-id';
  const rows:RecordValue[]=[{role:'assistant',content:[{type:'toolCall',id,name:tool,arguments:{thread:sentinel}}]},
    {role:'toolResult',toolCallId:id,toolName:tool,content:[{type:'text',text:sentinel}],isError:false}];
  const result=summarizeMigrationRows(rows,'codex','pi',{header:{agentGoToolDialect:{version:1,harness:'codex',provenance:'pinned-rollout',builtins:[],custom:[tool]}}});
  expect(result.differences).toContainEqual(expect.objectContaining({code:'tools-history-only',count:1}));
  expect(JSON.stringify(result)).not.toContain(tool);expect(JSON.stringify(result)).not.toContain(id);expect(JSON.stringify(result)).not.toContain(sentinel);
});
test('conversion failures are fixed diagnostics rather than partial counts or private parser details',()=>{
  const rows:RecordValue[]=[{role:'assistant',content:[{type:'toolCall',id:sentinel,name:'bash',arguments:{private:sentinel}}]},
    {role:'toolResult',toolCallId:sentinel,content:[{type:'text',text:sentinel}],isError:false}];
  let message='';try{summarizeMigrationRows(rows,'pi','claude');}catch(error){message=(error as Error).message;}
  expect(message).toContain('Migration preview could not determine');expect(message).not.toContain(sentinel);
});

async function source(invalidTool=false){
  const root=roots[0],project=join(root,'project'),directory=join(process.env.CODEX_HOME!,'sessions','2000','01','01');mkdirSync(project);mkdirSync(directory,{recursive:true});
  const id=randomUUID(),text=(role:string,value:string)=>({type:'message',role,content:[{type:role==='assistant'?'output_text':'input_text',text:value}]});
  const rows=[codexRecord('session_meta',{id,cwd:project,originator:'codex_exec',timestamp:new Date(0).toISOString(),cli_version:'0.175.0'}),
    codexRecord('event_msg',{type:'task_started'}),codexRecord('response_item',text('user',sentinel+' historical')),
    codexRecord('response_item',text('assistant','Earlier answer')),codexRecord('compacted',{message:'',replacement_history:[text('user','Current summary'),text('assistant','Summary answer')]}),
    codexRecord('response_item',text('user','Current question')),codexRecord('response_item',text('assistant','Current answer')),codexRecord('event_msg',{type:'task_complete'})];
  if(invalidTool)rows.splice(6,0,codexRecord('response_item',{type:'function_call',call_id:sentinel,name:'exec_command',arguments:'{}'}),
    codexRecord('response_item',{type:'function_call_output',call_id:sentinel,output:sentinel}));
  const file=join(directory,'rollout-2000-01-01T00-00-00-'+id+'.jsonl');writeFileSync(file,rows.map(row=>JSON.stringify(row)+'\n').join(''));
  const selected=(await discoverSessions(project,{harness:'codex'})).find(row=>row.id===id)!;expect(selected).toBeDefined();
  return {file,selected,root};
}
test('read-only inspection distinguishes compacted context from native archive and removes every temporary capture',async()=>{
  const f=await source(),before=stamp(f.file),body=readFileSync(f.file);
  const result=inspectSessionMigration(f.selected,'pi');
  expect(result.counts).toMatchObject({messages:4,rawArchiveRows:8,toolCalls:0,toolResults:0});
  expect(JSON.stringify(result)).not.toContain(sentinel);expect(JSON.stringify(result)).not.toContain(f.root);
  expect(stamp(f.file)).toEqual(before);expect(readFileSync(f.file)).toEqual(body);
  expect(readdirSync(process.env.TMPDIR!)).toEqual([]);expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
  expect(existsSync(join(f.root,'store'))).toBe(false);expect(existsSync(join(f.root,'target'))).toBe(false);
});
test('inspection refuses stale discovery proofs with fixed text and leaves no captures behind',async()=>{
  const f=await source();appendFileSync(f.file,JSON.stringify(codexRecord('event_msg',{type:'token_count'}))+'\n');
  expect(()=>inspectSessionMigration(f.selected,'pi')).toThrow('Migration preview could not determine');
  expect(readdirSync(process.env.TMPDIR!)).toEqual([]);expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
});
test('inspection cleans an already captured spool when target conversion cannot proceed',async()=>{
  const f=await source(true),before=stamp(f.file);
  expect(()=>inspectSessionMigration(f.selected,'claude')).toThrow('Migration preview could not determine');
  expect(stamp(f.file)).toEqual(before);expect(readdirSync(process.env.TMPDIR!)).toEqual([]);
  expect(existsSync(process.env.CAPSULE_HOME!)).toBe(false);
});
