import {afterEach,expect,test} from 'bun:test';
import {mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {captureCodexSpool,codexId,codexRecord} from '../src/codex-rollout.ts';
import {rowsFromFile} from '../src/session-io.ts';
import type {Json} from '../src/types.ts';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});

function capture(tools:unknown[],extra:Record<string,unknown>={}){
  const root=mkdtempSync(join(tmpdir(),'codex-tools-'));roots.push(root);
  const session=join(root,'session.jsonl'),output=join(root,'spool');mkdirSync(output);
  const rows=[
    codexRecord('session_meta',{id:codexId('tool-declarations'),cwd:'/work',originator:'codex_exec',timestamp:'2000-01-01T00:00:00Z',cli_version:'0.175.0'}),
    codexRecord('response_item',{type:'additional_tools',role:'developer',tools:JSON.parse(JSON.stringify(tools)) as Json,...extra}),
    codexRecord('response_item',{type:'message',role:'user',content:[{type:'input_text',text:'Remember this test'}]}),
  ];
  const original=rows.map(row=>JSON.stringify(row)+'\n').join('');writeFileSync(session,original);
  return {spool:captureCodexSpool(session,output),original};
}

function retained(tools:unknown[],extra:Record<string,unknown>={}){
  const {spool,original}=capture(tools,extra);
  expect(readFileSync(spool.nativePath,'utf8')).toBe(original);
  expect([...rowsFromFile(spool.messagesPath)].map(row=>row.content[0].text)).toEqual(['Remember this test']);
}

const fn={type:'function',name:'wait',strict:true,parameters:{type:'object',properties:{cell_id:{type:'string'}}}};
const custom={type:'custom',name:'exec',description:'Run a script',format:{type:'grammar',syntax:'lark',definition:'start: /[\\s\\S]+/'}};

test('Codex custom tool formats retain declarations without adding prompt messages',()=>{
  for(const tool of [fn,custom,{...custom,format:{type:'text'}},
    {...custom,format:{type:'grammar',syntax:'regex',definition:'[a-z]+'}}])retained([tool]);
});

test('Codex custom tool formats reject malformed grammar and conversation payloads',()=>{
  for(const tool of [
    {...custom,format:{type:'grammar',syntax:'lark',definition:'start: "x"',content:'hidden'}},
    {...custom,format:{type:'grammar',syntax:'unknown',definition:'start: "x"'}},
    {...fn,format:{type:'text'}},
  ])expect(()=>capture([tool])).toThrow('CODEX_UNSUPPORTED_RESPONSE_ITEM');
});

test('Codex namespace declarations retain nested tools without adding prompt messages',()=>{
  retained([{type:'namespace',name:'functions',description:'Tools',tools:[fn,custom]}]);
  retained([{type:'namespace',name:'outer',tools:[{type:'namespace',name:'inner',tools:[fn]}]}]);
  retained(Array.from({length:40},(_,index)=>({...fn,name:'tool_'+index})));
});

test('Codex namespace declarations reject malformed children and hidden history operations',()=>{
  for(const tool of [
    {type:'namespace',name:'functions',tools:[{...fn,arguments:{cmd:'echo hidden'}}]},
    {type:'namespace',name:'functions',tools:[fn],replacement_history:[]},
    {type:'namespace',name:'functions',tools:{wait:fn}},
  ])expect(()=>capture([tool])).toThrow('CODEX_UNSUPPORTED_RESPONSE_ITEM');
});

test('Codex tool declaration nesting is bounded independently of array position',()=>{
  let nested:Json=fn;
  for(let depth=0;depth<32;depth++)nested={type:'namespace',name:'nested',tools:[nested]};
  retained([nested]);
  expect(()=>capture([{type:'namespace',name:'too_deep',tools:[nested]}])).toThrow('CODEX_UNSUPPORTED_RESPONSE_ITEM');
});

test('Codex 0.175 declaration record IDs preserve native records and the effective conversation',()=>{
  retained([fn],{id:'additional_tools_123'});
  retained([{type:'namespace',name:'functions',description:'Tools',tools:[custom,fn]}],{id:'additional_tools_123'});
});

test('Codex declaration record IDs reject malformed identifiers',()=>{
  for(const id of [{content:'hidden'},'', 'contains spaces'])
    expect(()=>capture([fn],{id})).toThrow('CODEX_UNSUPPORTED_RESPONSE_ITEM');
});
