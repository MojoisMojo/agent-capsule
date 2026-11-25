import {expect,test} from 'bun:test';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {claudeProjectDirectory,rewriteClaudeArchive} from '../src/claude-transcript.ts';
import {Store,canonical} from '../src/store.ts';
import {load,save} from '../src/image.ts';
import {rowsFromFile} from '../src/session-io.ts';
import type {Json,RecordValue} from '../src/types.ts';

const hash=(v:Json)=>createHash('sha256').update(canonical(v)).digest('hex');
const uid='8b0207f7-2c97-4092-9a7f-b8b8f64b6c62';

function checkpoint(cwd:string):RecordValue[] {
  const first=randomUUID(),last=randomUUID();
  const header={cwd,sessionId:uid,version:'2.1.332',isSidechain:false,timestamp:'2026-01-01T00:00:00.000Z'};
  const message={role:'user',content:[{type:'text',text:'Read '+cwd+'/input.md'}]};
  const shape={system:[{type:'text',text:'Current working directory '+cwd}],tools:[]};
  const params={model:'fixture-model',max_tokens:400};
  const id=randomUUID();
  return [
    {type:'queue-operation',operation:'dequeue',sessionId:uid},
    {...header,type:'user',message,uuid:first,parentUuid:null},
    {type:'api-request-shape',sessionId:uid,shape,shapeHash:hash(shape)},
    {type:'api-request-blob',sessionId:uid,message,hash:hash(message)},
    {type:'api-request',sessionId:uid,id,shapeHash:hash(shape),params,keep:0,tail:[hash(message)],cacheControl:[],
      requestDigest:hash({...params,...shape,messages:[message]})},
    {...header,type:'assistant',parentUuid:first,uuid:last,apiBlockIndex:0,requestRef:id,
      message:{id:'msg-one',role:'assistant',stop_reason:'end_turn',content:[{type:'thinking',thinking:'fixture',signature:'opaque-test-only'},{type:'text',text:'Done.'}]}},
  ];
}

test('Claude request archives reject a stale digest, a changed signed block, an unresolved body and an invalid cache path',()=>{
  const identity=(row:RecordValue)=>row;
  for(const corrupt of [
    (r:RecordValue[])=>{r[2].shapeHash='0'.repeat(64);},
    (r:RecordValue[])=>{r[4].requestDigest='0'.repeat(64);},
    (r:RecordValue[])=>{r[4].tail=['0'.repeat(64)];},
    (r:RecordValue[])=>{r[4].cacheControl=[{path:['messages',0,'__proto__',0],value:{type:'ephemeral'}}];},
  ]) {
    const rows=checkpoint('/project');
    corrupt(rows);
    expect(()=>[...rewriteClaudeArchive(rows,identity)]).toThrow();
  }
  expect(()=>[...rewriteClaudeArchive(checkpoint('/project'),r=>{
    if(r.type==='assistant') ((r.message as RecordValue).content as RecordValue[])[0].thinking='rewritten';
    return r;
  })]).toThrow('signed thinking');
});

test('Claude checkpoint restores its rewritten archive, refuses broken history, and preserves a prior ref',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ag-claude-test-'));
  try {
    const cwd=join(dir,'project'),cfg=join(dir,'source-config'),sessionDir=join(cfg,'projects',claudeProjectDirectory(cwd));
    mkdirSync(cwd);mkdirSync(sessionDir,{recursive:true});
    writeFileSync(join(cwd,'input.md'),'revision 1');
    const session=join(sessionDir,uid+'.jsonl'), rows=checkpoint(cwd);
    const put=(items:RecordValue[])=>writeFileSync(session,items.map(r=>JSON.stringify(r)+'\n').join(''));
    const store=new Store(join(dir,'store'));
    const options={harness:'claude' as const,session,workspace:cwd,ref:'work',statCache:false};
    put(rows);
    const saved=save(store,options);
    const dest=join(dir,'next'),restored=load(store,'work',dest,'claude');
    expect(restored.session).toBe(join(dest,'state','claude','projects',claudeProjectDirectory(restored.workspace),uid+'.jsonl'));
    expect(existsSync(restored.session)).toBe(true);
    expect(readFileSync(join(restored.workspace,'input.md'),'utf8')).toBe('revision 1');
    const verified=[...rewriteClaudeArchive(rowsFromFile(restored.session),r=>r)];
    expect(JSON.stringify(verified)).not.toContain(cwd);
    expect(JSON.stringify(verified)).toContain('opaque-test-only');
    for(const mutator of [
      (items:RecordValue[])=>{items.at(-1)!.parentUuid=randomUUID();},
      (items:RecordValue[])=>{items.push({...items[1],parentUuid:items.at(-1)!.uuid,uuid:randomUUID()});},
      (items:RecordValue[])=>{items[4].requestDigest='0'.repeat(64);},
    ]) {
      const broken=structuredClone(rows);mutator(broken);put(broken);
      expect(()=>save(store,options)).toThrow();
      expect(store.resolve('work')).toBe(saved.image);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
