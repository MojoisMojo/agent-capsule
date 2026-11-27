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

test('only the verified first unanswered request after a native 429 is portable',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ag-claude-quota-'));
  try{
    const cwd=join(dir,'work'),session=join(dir,'log.jsonl');
    mkdirSync(cwd);
    const base=checkpoint(cwd),old=base.at(-1)!,request=randomUUID(),user=randomUUID(),text='Finish the remaining work.';
    const message={role:'user',content:[{type:'text',text}]}, shape=base[2].shape as RecordValue,params=base[4].params as RecordValue;
    const prior={role:'assistant',content:(old.message as RecordValue).content};
    const followup:RecordValue[]=[
      {...base[1],uuid:user,parentUuid:old.uuid,message:{role:'user',content:text}},
      {type:'api-request-blob',sessionId:uid,message,hash:hash(message)},
      {...base[4],id:request,thread:{type:'none'},tail:[hash(prior),hash(message)],requestDigest:hash({...params,...shape,messages:[prior,message]})},
      {...old,uuid:randomUUID(),parentUuid:user,requestRef:undefined as any,isApiErrorMessage:true,apiErrorStatus:429,error:'rate_limit',
        apiErrorType:'rate_limit_error',failedResponseHadNoToolCall:true,message:{role:'assistant',content:[{type:'text',text:'Rate limited'}],stop_reason:'stop_sequence'}},
    ];
    const store=new Store(join(dir,'store'));
    const put=(tail:RecordValue[])=>writeFileSync(session,[...base,...tail].map(row=>JSON.stringify(row)+'\n').join(''));
    const opts={workspace:cwd,session,harness:'claude' as const,ref:'work',statCache:false};
    put(followup);const saved=save(store,opts);
    expect(saved.notes.join(' ')).toContain('429');
    for(const change of [
      (rows:RecordValue[])=>{rows[3].failedResponseHadNoToolCall=false;},
      (rows:RecordValue[])=>{rows[3].apiErrorStatus=500;},
      (rows:RecordValue[])=>{rows[0].message={role:'user',content:'different question'};},
      (rows:RecordValue[])=>{rows[3].parentUuid=base[1].uuid;},
      (rows:RecordValue[])=>{rows.splice(2,1);},
    ]){
      const tail=structuredClone(followup);change(tail);put(tail);
      expect(()=>save(store,opts)).toThrow();
      expect(store.resolve('work')).toBe(saved.image);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a manual compact boundary must link to both the old history and the new summary',()=>{
  const dir=mkdtempSync(join(tmpdir(),'agent-go-compact-'));
  try{
    const cwd=join(dir,'project');mkdirSync(cwd);
    const rows=checkpoint(cwd),original=rows.at(-1)!;
    const boundary={...rows[1],type:'system',subtype:'compact_boundary',uuid:randomUUID(),parentUuid:null,
      logicalParentUuid:original.uuid,compactMetadata:{trigger:'manual'}};
    const summary={...rows[1],uuid:randomUUID(),parentUuid:boundary.uuid,isCompactSummary:true};
    const nextRequest={...rows[4],id:randomUUID()};
    const end={...original,uuid:randomUUID(),parentUuid:summary.uuid,requestRef:nextRequest.id,message:{...(original.message as RecordValue),id:'compacted-response'}};
    const store=new Store(join(dir,'store')),session=join(dir,'log.jsonl');
    const put=(tail:RecordValue[])=>writeFileSync(session,[...rows,...tail].map(x=>JSON.stringify(x)+'\n').join(''));
    const opts={session,workspace:cwd,harness:'claude' as const,statCache:false,ref:'compact'};
    put([boundary,summary,nextRequest,end]);const saved=save(store,opts);
    for(const invalid of [
      [{...boundary,logicalParentUuid:randomUUID()},summary,nextRequest,end],
      [boundary,{...summary,isCompactSummary:false},nextRequest,end],
      [{...boundary,subtype:'unknown_barrier'},summary,nextRequest,end],
    ]){put(invalid);expect(()=>save(store,opts)).toThrow();expect(store.resolve('compact')).toBe(saved.image);}
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a Claude teaching capsule drops provider context, signed reasoning and private siblings',async()=>{
  const {distill}=await import('../src/distill.ts');
  const {auditShare}=await import('../src/share-audit.ts');
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'claude-share-'));
  try{
    const cwd=join(dir,'project'),pool=join(dir,'cfg','projects',claudeProjectDirectory(cwd));
    mkdirSync(cwd);mkdirSync(pool,{recursive:true});
    const rows=checkpoint(cwd),session=join(pool,uid+'.jsonl');
    const sibling={...rows[1],uuid:randomUUID(),message:{role:'user',content:'Private discarded branch'}};
    rows.splice(2,0,sibling);
    writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    const store=new Store(join(dir,'store'));
    const source=save(store,{workspace:cwd,session,harness:'claude'});
    const template=distill(store,source.image,{workspaceMode:'none',turns:'1'});
    expect(template.selectedTurns).toEqual([1]);
    const restored=load(store,template.image,join(dir,'target'),'claude');
    const text=readFileSync(restored.session,'utf8');
    const assistant=text.trim().split('\n').map(line=>JSON.parse(line)).find(row=>row.type==='assistant');
    expect(assistant.message.id).toBe(assistant.uuid);
    expect(text).toContain('Done.');expect(text).not.toContain('opaque-test-only');
    expect(text).not.toContain('api-request');expect(text).not.toContain('Private discarded branch');
    expect(auditShare(store,template.image,{denyTerms:['Private discarded branch']}).findings).toEqual([]);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
