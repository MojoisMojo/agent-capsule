import {expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {canonical} from '../src/store.ts';
import {rewriteClaudeArchive} from '../src/claude-transcript.ts';
import type {Json,RecordValue} from '../src/types.ts';

const hash=(value:Json)=>createHash('sha256').update(canonical(value)).digest('hex');
function fixture(normalized=true){
  const summary='Synthetic compact summary: retain the source task and its completed checks.';
  const stored={role:'user',content:summary};
  const wire:RecordValue=normalized?{role:'user',content:[{type:'text',text:summary}]}:stored;
  const shape={system:[{type:'text',text:'Synthetic source instructions.'}],tools:[]};
  const params={model:'fixture-model',max_tokens:512};
  const control={type:'ephemeral'};
  const cacheControl=normalized?[{path:['messages',0,'content',0],value:control}]:[];
  const decorated=normalized?{role:'user',content:[{type:'text',text:summary,cache_control:control}]}:wire;
  const rows:RecordValue[]=[
    {type:'system',subtype:'compact_boundary',compactMetadata:{trigger:'manual',preTokens:100}},
    {type:'api-request-shape',shape,shapeHash:hash(shape)},
    {type:'api-request-blob',message:stored,hash:hash(wire)},
    {type:'api-request',id:'fixture-request',shapeHash:hash(shape),params,keep:0,tail:[hash(wire)],
      cacheControl,requestDigest:hash({...params,...shape,messages:[decorated]})},
  ];
  return {rows,stored,wire,shape,params,summary};
}

test('Claude user string blobs use their verified wire identity while retaining stored shorthand',()=>{
  const f=fixture();let projected:RecordValue[]=[];
  const rows=[...rewriteClaudeArchive(f.rows,row=>row,{requestId:'fixture-request',accept:(_shape,_params,messages)=>{projected=[...messages];}})];
  expect(rows[2].message).toEqual(f.stored);
  expect(rows[2].hash).toBe(hash(f.wire));
  expect(projected).toEqual([f.wire]);
  expect(rows[3].requestDigest).toBe(f.rows[3].requestDigest);
});

test('relocating a normalized string blob recomputes its hash and complete decorated request',()=>{
  const f=fixture();const target=f.summary.replace('source task','target task');
  const rows=[...rewriteClaudeArchive(f.rows,row=>{
    if(row.type==='api-request-blob')row.message={role:'user',content:target};
    return row;
  })];
  const wire={role:'user',content:[{type:'text',text:target}]};
  expect(rows[2].message).toEqual({role:'user',content:target});
  expect(rows[2].hash).toBe(hash(wire));
  expect(rows[3].tail).toEqual([hash(wire)]);
  expect(rows[3].requestDigest).toBe(hash({...f.params,...f.shape,messages:[
    {role:'user',content:[{type:'text',text:target,cache_control:{type:'ephemeral'}}]},
  ]}));
});

test('older raw-string wire hashes remain raw rather than being normalized unconditionally',()=>{
  const f=fixture(false);let projected:RecordValue[]=[];
  const rows=[...rewriteClaudeArchive(f.rows,row=>row,{requestId:'fixture-request',accept:(_shape,_params,messages)=>{projected=[...messages];}})];
  expect(rows[2].hash).toBe(hash(f.stored));
  expect(projected).toEqual([f.stored]);
});

test('shorthand compatibility still rejects changed content, wrong full digests and unobserved shapes',()=>{
  const changed=fixture();changed.rows[2].message={role:'user',content:'Different synthetic summary.'};
  expect(()=>[...rewriteClaudeArchive(changed.rows,row=>row)]).toThrow('content hash mismatch');
  const digest=fixture();digest.rows[3].requestDigest='0'.repeat(64);
  expect(()=>[...rewriteClaudeArchive(digest.rows,row=>row)]).toThrow('request digest mismatch');
  const unsupported:RecordValue[]=[{role:'assistant',content:'Synthetic text'},
    {role:'user',content:'Synthetic text',unobserved:true}];
  for(const message of unsupported){
    const f=fixture();f.rows[2].message=message;
    f.rows[2].hash=hash({...message,content:[{type:'text',text:message.content}]});
    expect(()=>[...rewriteClaudeArchive(f.rows,row=>row)]).toThrow('content hash mismatch');
  }
});

test('Claude checks grouped tool results, retried user text and shorthand system bodies across relocation',()=>{
  const f=fixture();
  const results=['a','b'].map(id=>({type:'tool_result',tool_use_id:id,content:'original '+id}));
  const note={role:'system',content:[{type:'text',text:'status'}]};
  const pair={role:'user',content:results};
  const retry={role:'user',content:[...results,{type:'text',text:'continue'}]};
  const request=(id:string,body:RecordValue)=>({type:'api-request',id,shapeHash:hash(f.shape),params:f.params,
    keep:0,tail:[hash(body),hash(note)],cacheControl:[],requestDigest:hash({...f.params,...f.shape,messages:[body,note]})});
  const rows:RecordValue[]=[f.rows[1],{type:'api-request-blob',message:{role:'system',content:'status'},hash:hash(note)},
    ...results.map(block=>({type:'user',message:{role:'user',content:[block]}})),
    request('first',pair),{type:'user',message:{role:'user',content:'continue'}},request('retry',retry)];
  let projected:RecordValue[]=[];
  const rewritten=[...rewriteClaudeArchive(rows,row=>JSON.parse(JSON.stringify(row).replaceAll('original','moved')),
    {requestId:'retry',accept:(_shape,_params,messages)=>{projected=[...messages];}})];
  expect(projected).toEqual([JSON.parse(JSON.stringify(retry).replaceAll('original','moved')),note]);
  expect([...rewriteClaudeArchive(rewritten,row=>row)]).toEqual(rewritten);
  const copied=[...rows.slice(0,4),{type:'assistant',message:{role:'assistant',content:[]}},rows[4]];
  expect([...rewriteClaudeArchive(copied,row=>row)]).toEqual(copied);
  [rows[2],rows[3]]=[rows[3],rows[2]];
  expect(()=>[...rewriteClaudeArchive(rows,row=>row)]).toThrow('missing message');
});
