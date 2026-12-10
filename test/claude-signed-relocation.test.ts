import {expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {load,save} from '../src/image.ts';
import {rewriteClaudeArchive} from '../src/claude-transcript.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {canonical,Store} from '../src/store.ts';
import type {Json,RecordValue} from '../src/types.ts';

const hash=(value:Json)=>createHash('sha256').update(canonical(value)).digest('hex');
const sessionId='886ff384-61f3-48bc-968b-185e636d17a5';
const node=(n:number)=>`886ff384-61f3-48bc-968b-${String(n).padStart(12,'0')}`;

function fixture(cwd:string):RecordValue[]{
  const header={cwd,sessionId,version:'2.1.341',isSidechain:false,timestamp:'2026-01-01T00:00:00.000Z'};
  const user={role:'user',content:[{type:'text',text:'Read '+cwd+'/input.md'}]};
  const assistant:RecordValue={role:'assistant',content:[
    {type:'thinking',thinking:'Inspect '+cwd+'/input.md before answering.',signature:'opaque-fixture-signature',extension:{path:cwd}},
    {type:'redacted_thinking',data:'opaque-fixture-payload:'+cwd},
    {type:'tool_use',id:'read-one',name:'Read',input:{file_path:cwd+'/input.md'}},
  ]};
  const result={role:'user',content:[{type:'tool_result',tool_use_id:'read-one',content:'Synthetic input.'}]};
  const shape={system:[{type:'text',text:'Current working directory '+cwd}],tools:[
    {name:'Read',description:'Read a file.',input_schema:{type:'object',properties:{file_path:{type:'string'}}}},
  ]};
  const params={model:'fixture-model',max_tokens:512};
  return [
    {...header,type:'user',uuid:node(1),parentUuid:null,message:user},
    {type:'api-request-shape',sessionId,shape,shapeHash:hash(shape)},
    {type:'api-request-blob',sessionId,message:user,hash:hash(user)},
    {type:'api-request',sessionId,id:'request-one',shapeHash:hash(shape),params,keep:0,tail:[hash(user)],cacheControl:[],
      requestDigest:hash({...params,...shape,messages:[user]})},
    {...header,type:'assistant',uuid:node(2),parentUuid:node(1),apiBlockIndex:0,requestRef:'request-one',
      message:{...assistant,id:'response-one',stop_reason:'tool_use'}},
    {...header,type:'user',uuid:node(3),parentUuid:node(2),message:result},
    {type:'api-request',sessionId,id:'request-two',shapeHash:hash(shape),params,base:'request-one',keep:1,
      tail:[hash(assistant),hash(result)],cacheControl:[],requestDigest:hash({...params,...shape,messages:[user,assistant,result]})},
    {...header,type:'assistant',uuid:node(4),parentUuid:node(3),apiBlockIndex:0,requestRef:'request-two',
      message:{id:'response-two',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'Read complete.'}]}},
  ];
}

for(const target of ['claude','pi'] as const)test('Claude signed reasoning containing paths restores and resaves to '+target,()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-signed-'));
  try{
    const cwd=join(root,'source'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
    mkdirSync(cwd);writeFileSync(join(cwd,'input.md'),'Synthetic input.');
    const original=fixture(cwd);
    writeFileSync(session,original.map(row=>JSON.stringify(row)+'\n').join(''));
    const sourceHash=hash(original);
    const saved=save(store,{harness:'claude',session,workspace:cwd,statCache:false});
    const restored=load(store,saved.image,join(root,'restore'),target);
    const captured=save(store,{harness:target,session:restored.session,workspace:restored.workspace,statCache:false});
    expect(captured.image).toMatch(/^[a-f0-9]{64}$/);
    expect(hash([...rowsFromFile(session)])).toBe(sourceHash);
    if(target==='claude'){
      const native=[...rewriteClaudeArchive(rowsFromFile(restored.session),row=>row)];
      const before=(original[4].message as RecordValue).content as Json[];
      const after=(native[4].message as RecordValue).content as Json[];
      expect(after.slice(0,2)).toEqual(before.slice(0,2));
      expect((after[2] as RecordValue).input).toEqual({file_path:restored.workspace+'/input.md'});
      expect(native[6].requestDigest).not.toBe(original[6].requestDigest);
      expect(native[0].cwd).toBe(restored.workspace);
    }else{
      const text=readFileSync(restored.session,'utf8');
      expect(text).not.toContain('opaque-fixture-signature');
      expect(text).not.toContain('opaque-fixture-payload');
      expect(text).toContain('Inspect '+restored.workspace+'/input.md before answering.');
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('arbitrary transformations still reject changed signed and redacted thinking',()=>{
  for(const index of [0,1])expect(()=>[...rewriteClaudeArchive(fixture('/fixture-project'),row=>{
    if(row.type==='assistant'&&row.uuid===node(2)){
      const content=(row.message as RecordValue).content as RecordValue[];
      content[index]={...content[index],extension:'changed'};
    }
    return row;
  })]).toThrow('signed thinking changed');
});
