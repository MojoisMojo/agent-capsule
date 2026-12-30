import {spawnSync} from 'node:child_process';
import {expect,test} from 'bun:test';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {claudeFromView} from '../src/harnesses/claude/import.ts';
import {claudeThreadTitle,claudeVisibility,projectClaudeMessage} from '../src/claude-checkpoint.ts';
import {claudeProjectDirectory,rewriteClaudeArchive} from '../src/claude-transcript.ts';
import {Store,canonical} from '../src/store.ts';
import {load,save} from '../src/image.ts';
import {discoverSessions} from '../src/session-discovery.ts';
import {readHistory} from '../src/history/read.ts';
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
      (items:RecordValue[])=>{items.push({...items[1],parentUuid:randomUUID(),uuid:randomUUID()});},
      (items:RecordValue[])=>{items[4].requestDigest='0'.repeat(64);},
    ]) {
      const broken=structuredClone(rows);mutator(broken);put(broken);
      expect(()=>save(store,options)).toThrow();
      expect(store.resolve('work')).toBe(saved.image);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a mixed-version Claude transcript keeps peripheral ancestry and audits it on foreign restore',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-version-'));
  try{
    const workspace=join(root,'work'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
    mkdirSync(workspace);
    const rows=checkpoint(workspace),first=rows[1],last=rows.at(-1)!;
    first.version='2.0.9';
    const marker={type:'mcp-heartbeat',sessionId:uid,stats:{pending:2}};
    const node={type:'system',subtype:'status_bar_update',sessionId:uid,cwd:workspace,version:'2.1.331',
      timestamp:first.timestamp,parentUuid:first.uuid,uuid:randomUUID(),metadata:{connected:true}};
    last.parentUuid=node.uuid;
    rows.splice(2,0,marker,node);
    const put=()=>writeFileSync(session,rows.map(r=>JSON.stringify(r)+'\n').join(''));
    put();
    const options={workspace,session,harness:'claude' as const,ref:'current'};
    const saved=save(store,options),result=load(store,'current',join(root,'resume'),'codex');
    expect(result.compatibilityWarning).toMatchObject({tier:'compatible-structural',sourceVersion:last.version,
      structuralProducer:'2.0.9',features:['ignorable-event']});
    expect(result.notes.join(' ')).toContain('mcp-heartbeat, status_bar_update');
    expect([...rowsFromFile(join(result.directory,'source-native.jsonl'))]).toContainEqual(node);
    expect(readFileSync(result.session,'utf8')).not.toMatch(/mcp-heartbeat|status_bar_update/);
    for(const unsafe of [{nested:{role:'assistant'}},{nested:[{type:'compact_boundary'}]},{nested:{tool_use_id:'call'}}]){
      Object.assign(marker,{stats:unsafe});put();
      expect(()=>save(store,options)).toThrow('unrecognized history boundary');
      expect(store.readRef('current')).toBe(saved.image);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('closed transcript-only Claude sessions survive discovery, pack, foreign restore and failed archive validation',async()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-transcript-'));
  try{
    const workspace=join(root,'work'),home=join(root,'home'),store=new Store(join(root,'store'));
    const pool=join(home,'.claude','projects',claudeProjectDirectory(workspace)),session=join(pool,uid+'.jsonl');
    mkdirSync(workspace);mkdirSync(pool,{recursive:true});
    const logged=checkpoint(workspace),first:RecordValue={...logged[1],version:'2.0.9'};
    const assistant:RecordValue={...logged.at(-1)!,version:'2.0.9'};
    delete assistant.requestRef;delete assistant.apiBlockIndex;
    const tool={...assistant,parentUuid:first.uuid,uuid:randomUUID(),message:{role:'assistant',id:'tool-call',stop_reason:'tool_use',
      content:[{type:'tool_use',id:'tool-1',name:'Read',input:{file_path:join(workspace,'input.md')}}]}};
    const reply={...first,uuid:randomUUID(),parentUuid:tool.uuid,message:{role:'user',content:[{type:'tool_result',tool_use_id:'tool-1',content:'synthetic result'}]}};
    assistant.parentUuid=reply.uuid;
    const sibling={...first,uuid:randomUUID(),parentUuid:first.uuid,message:{role:'user',content:'unused branch'}};
    const rows:RecordValue[]=[first,sibling,tool,reply,assistant];
    const put=(entries:RecordValue[])=>writeFileSync(session,entries.map(r=>JSON.stringify(r)+'\n').join(''));
    put(rows);
    expect((await discoverSessions(workspace,{home,env:{},harness:'claude'})).map(s=>s.id)).toEqual([uid]);
    const opts={session,workspace,ref:'closed',harness:'claude' as const};
    const source=save(store,opts),restored=load(store,'closed',join(root,'receiver'),'codex');
    expect(restored.compatibilityWarning).toMatchObject({viewSource:'transcript-only',tier:'compatible-structural'});
    expect(restored.notes.join(' ')).toContain('HTTP request archive');
    const archive=[...rowsFromFile(join(restored.directory,'source-native.jsonl'))];
    expect(archive).toEqual(rows);
    const target=readFileSync(restored.session,'utf8');
    expect(target).toContain('Done.');expect(target).toContain('synthetic result');expect(target).not.toContain('unused branch');
    for(const corrupt of [
      [...rows,logged[2]], [...rows.slice(0,-1),{...assistant,requestRef:'missing'}],
      [...rows.slice(0,-1),{...assistant,parentUuid:tool.uuid}],
      [...rows.slice(0,-1),{...assistant,isApiErrorMessage:true}], rows.slice(0,-1),
    ]){
      put(corrupt);expect(()=>save(store,opts)).toThrow();
      expect(store.readRef('closed')).toBe(source.image);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('a freshly imported Claude transcript can hand back its conversation before its first provider request',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-relay-'));
  try{
    const workspace=join(root,'work'),session=join(root,'native.jsonl'),store=new Store(join(root,'store'));
    mkdirSync(workspace);
    const messages=[{role:'user',content:'Review the fixture'}, {role:'assistant',content:'One item remains'}];
    const generated=[...claudeFromView(messages,workspace,uid,[])];
    writeFileSync(session,generated.map(r=>JSON.stringify(r)+'\n').join(''));
    const packed=save(store,{harness:'claude',workspace,session});
    const restored=load(store,packed.image,join(root,'resumed'),'pi');
    expect(restored.compatibilityWarning).toMatchObject({tier:'compatible-structural',viewSource:'transcript-only'});
    const texts=JSON.parse(readFileSync(join(restored.directory,'view.json'),'utf8')).messages
      .map((row:RecordValue)=>(row.content as RecordValue[])[0].text);
    expect(texts).toEqual(messages.map(row=>row.content));
  }finally{rmSync(root,{recursive:true,force:true});}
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
      (rows:RecordValue[])=>{rows[0].isMeta=true;},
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
    const head=store.json<RecordValue>(store.image(saved.image).view.header);
    expect((head.agentGoClaude as RecordValue).summaryTextBlocks).toEqual([[0,0]]);
    for(const invalid of [
      [{...boundary,logicalParentUuid:randomUUID()},summary,nextRequest,end],
      [boundary,{...summary,isCompactSummary:false},nextRequest,end],
      [{...boundary,subtype:'unknown_barrier'},summary,nextRequest,end],
    ]){put(invalid);expect(()=>save(store,opts)).toThrow();expect(store.resolve('compact')).toBe(saved.image);}
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('a Claude teaching capsule drops provider context, signed reasoning and private siblings',async()=>{
  const {legacyTemplate}=await import('../scripts/legacy-template.ts');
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
    const template=legacyTemplate(store,source.image,{workspaceMode:'none',turns:'1'});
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

test('Claude isMeta user blocks flattened into a request stay in native history and out of foreign chat, including legacy images',()=>{
  const dir=mkdtempSync(join(tmpdir(),'capsule-claude-meta-'));
  try{
    const cwd=join(dir,'work'),session=join(dir,'source.jsonl'),store=new Store(join(dir,'store'));
    mkdirSync(cwd);
    const rows=checkpoint(cwd),human=rows[1],shape=rows[2].shape as RecordValue,request=rows[4];
    const hidden='Runtime inventory for the reopened host.',repeated='Identical source text.',summary='Imported workflow checkpoint.';
    const row=(text:string,parent:RecordValue,isMeta:boolean)=>({...human,parentUuid:parent.uuid,uuid:randomUUID(),isMeta,
      message:{role:'user',content:text}});
    const context=row(hidden,human,true),checkpointNote={...row(summary,context,true),capsuleCompactionContext:true};
    const duplicate=row(repeated,checkpointNote,true),spoken=row(repeated,duplicate,false);
    const merged={role:'user',content:[...((human.message as RecordValue).content as Json[]),
      ...[hidden,summary,repeated,repeated].map(text=>({type:'text',text}))]};
    const blob={...rows[3],hash:hash(merged),message:merged};
    const tail={...request,tail:[blob.hash],requestDigest:hash({...request.params as RecordValue,...shape,messages:[merged]})};
    const end={...rows[5],parentUuid:spoken.uuid};
    const data=[rows[0],human,context,checkpointNote,duplicate,spoken,rows[2],blob,tail,end];
    writeFileSync(session,data.map(r=>JSON.stringify(r)+'\n').join(''));
    const saved=save(store,{harness:'claude',session,workspace:cwd});
    const image=store.image(saved.image),head=store.json<RecordValue>(image.view.header),meta=head.agentGoClaude as RecordValue;
    expect(meta.hiddenTextBlocks).toEqual([[0,1,3]]);
    expect(meta.summaryTextBlocks).toEqual([[0,2]]);
    const native=load(store,saved.image,join(dir,'same'),'claude');
    expect([...rowsFromFile(native.session)].some(r=>r.isMeta && r.message.content===hidden)).toBe(true);
    const {hiddenTextBlocks,summaryTextBlocks,...legacyMeta}=meta;
    const legacy=store.putJson({...image,view:{...image.view,header:store.putJson({...head,agentGoClaude:legacyMeta})}});
    const wire=()=>image.view.messages.map(id=>store.json<RecordValue>(id));
    for(const header of [head,{...head,agentGoClaude:legacyMeta}]){
      const filter=claudeVisibility(()=>data,wire,header);
      const display=[...filter(wire())];
      expect(display.filter(r=>r.capsuleCompactionContext)).toHaveLength(1);
      expect(display[1]).toMatchObject({role:'user',capsuleCompactionContext:true,content:[{type:'text',text:summary}]});
      expect(display[2]).toMatchObject({role:'user',content:[{type:'text',text:repeated}]});
    }
    for(const id of [saved.image,legacy])for(const target of ['codex','pi','dsh'] as const){
      const restored=load(store,id,join(dir,id+'-'+target),target);
      const parsed=[...rowsFromFile(restored.session)];
      const messages=target==='codex' ? parsed.filter(r=>r.type==='response_item' && r.payload.role==='user').map(r=>r.payload):
        target==='pi' ? parsed.filter(r=>r.type==='message' && r.message.role==='user').map(r=>r.message):
        parsed.filter(r=>r.type==='user/message').map(r=>r.data);
      const text=JSON.stringify(messages);
      expect(text).not.toContain(hidden);
      expect(text.split(repeated)).toHaveLength(2);
      expect(text).toContain('input.md');
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
},30000); // Six native restores also run on fsync-backed Linux storage.

test('Claude routing labels remain peripheral across archive and transcript-only checkpoints',async()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-route-'));
  try{
    for(const archived of [true,false]){
      const directory=join(root,archived?'archived':'transcript-only'),workspace=join(directory,'work');
      const home=join(directory,'home'),pool=join(home,'.claude','projects',claudeProjectDirectory(workspace));
      mkdirSync(workspace,{recursive:true});mkdirSync(pool,{recursive:true});
      const session=join(pool,uid+'.jsonl'),store=new Store(join(directory,'store'));
      let baseline=checkpoint(workspace).map(row=>row.version?{...row,version:'2.1.352'}:row);
      if(!archived){
        baseline=baseline.filter(row=>!['api-request','api-request-shape','api-request-blob'].includes(String(row.type)));
        delete baseline.at(-1)!.requestRef;delete baseline.at(-1)!.apiBlockIndex;
        const first=baseline[1],last=baseline.at(-1)!;
        const call={...last,uuid:randomUUID(),parentUuid:first.uuid,message:{role:'assistant',id:'route-tool',stop_reason:'tool_use',
          content:[{type:'tool_use',id:'read-1',name:'Read',input:{file_path:join(workspace,'input.md')}}]}};
        const reply={...first,uuid:randomUUID(),parentUuid:call.uuid,message:{role:'user',
          content:[{type:'tool_result',tool_use_id:'read-1',content:'synthetic read result'}]}};
        last.parentUuid=reply.uuid;baseline.splice(-1,0,call,reply);
      }
      const put=(rows:RecordValue[])=>writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
      const options={workspace,session,harness:'claude' as const,ref:'current',statCache:false};
      put(baseline);const before=save(store,options);
      const routes:RecordValue[]=[
        {type:'api-request-route',provider:'unrecorded',credential:'unrecorded',sessionId:uid},
        {type:'api-request-route',provider:'customEndpoint',credential:'token',sessionId:uid},
        {type:'api-request-route',provider:'customEndpoint',credential:'key',sessionId:uid},
      ];
      const routed=archived ? [...baseline.slice(0,2),...routes,...baseline.slice(2)] :
        [baseline[0],baseline[1],baseline[2],routes[0],baseline[3],...routes.slice(1),baseline[4]];
      put(routed);const saved=save(store,options),image=store.image(saved.image);
      expect(image.view.messages).toEqual(store.image(before.image).view.messages);
      expect(image.nativeExtensions).toContain('ignorable-event');
      expect(saved.notes.join(' ')).toContain('api-request-route');
      expect((await discoverSessions(workspace,{home,env:{},harness:'claude'})).map(row=>row.id)).toEqual([uid]);
      const result=load(store,'current',join(directory,'receiver'),'pi');
      expect([...rowsFromFile(join(result.directory,'source-native.jsonl'))].filter(row=>row.type==='api-request-route')).toEqual(routes);
      expect(readFileSync(result.session,'utf8')).not.toContain('api-request-route');
      expect(readFileSync(result.session,'utf8')).toContain('Done.');
      if(!archived)expect(readFileSync(result.session,'utf8')).toContain('synthetic read result');
      for(const unsafe of [
        {...routes[1],message:{role:'assistant',content:'injected'}},
        {...routes[1],replacement_history:[]},
        {...routes[1],tools:[]},
        {...routes[1],uuid:randomUUID(),parentUuid:baseline[1].uuid,cwd:workspace,version:'2.1.341'},
        {...routes[1],provider:'history-reset'},
        {...routes[1],credential:'unknown'},
        {...routes[0],credential:'token'},
        {...routes[0],credential:'key'},
        {...routes[2],credential:'key-value'},
        {...routes[1],credential:undefined},
        {...routes[1],provider:{kind:'customEndpoint'}},
        {...routes[1],type:'api-request-history-route'},
      ]){
        put([...baseline.slice(0,2),unsafe,...baseline.slice(2)] as RecordValue[]);
        expect(()=>save(store,options)).toThrow('unrecognized history boundary');
        expect(store.readRef('current')).toBe(saved.image);
      }
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});


test('Claude request archives preserve text-only system wire context without admitting system tool operations',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-claude-system-wire-'));
  try{
    const workspace=join(root,'work'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
    mkdirSync(workspace);
    const rows=checkpoint(workspace),request=rows.find(row=>row.type==='api-request')!;
    const shape=rows.find(row=>row.type==='api-request-shape')!.shape as RecordValue;
    const user=rows.find(row=>row.type==='api-request-blob')!.message;
    const system={role:'system',content:[{type:'text',text:'Synthetic provider system context.'}]};
    const effort={role:'system',content:[],output_config:{effort:'medium'}};
    rows.splice(3,0,...[effort,system].map(message=>({type:'api-request-blob',sessionId:uid,message,hash:hash(message)})));
    request.tail=[hash(effort),hash(system),hash(user)];
    request.requestDigest=hash({...request.params as RecordValue,...shape,messages:[effort,system,user]});
    writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    const saved=save(store,{harness:'claude',workspace,session});
    const messages=store.image(saved.image).view.messages.map(id=>store.json<RecordValue>(id));
    expect(messages[0]).toMatchObject(system);
    expect(messages.filter(row=>row.role==='system')).toHaveLength(1);
    expect(messages.filter(row=>row.role==='user')).toHaveLength(1);
    const restored=load(store,saved.image,join(root,'receiver'),'pi');
    expect(readFileSync(restored.session,'utf8')).toContain('Synthetic provider system context.');
    const invalidMessages:RecordValue[]=[
      {role:'developer',content:'Unobserved role'},
      {...system,history:[]},
      {...system,output_config:effort.output_config},
      {...effort,history:[]},
      {...effort,output_config:{effort:'medium',history:[]}},
      {...effort,output_config:{effort:['medium']}},
      {...effort,output_config:{effort:'unknown'}},
      {...effort,content:[{type:'tool_use',id:'call',name:'Read',input:{}}]},
      {role:'system',content:[{type:'thinking',thinking:'hidden'}]},
      {role:'system',content:[{type:'tool_use',id:'call',name:'Read',input:{}}]},
      {role:'system',content:[{type:'tool_result',tool_use_id:'call',content:'result'}]},
      {role:'system',content:[{type:'text',text:'context',replacement_history:[]}]},
    ];
    for(const unsafe of invalidMessages){
      const output:RecordValue[]=[];
      expect(()=>projectClaudeMessage(unsafe,new Map(),row=>output.push(row))).toThrow();
      expect(output).toEqual([]);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('Claude follows verified continuation copies, preserves independent forks and reports broken links',async()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-continuation-'));
  try{
    const workspace=join(root,'work'),cfg=join(root,'cfg'),bucket=join(cfg,'projects',claudeProjectDirectory(workspace));
    mkdirSync(workspace);mkdirSync(bucket,{recursive:true});
    const next=randomUUID(),fork=randomUUID(),rows=checkpoint(workspace);
    const write=(id:string,items:RecordValue[])=>writeFileSync(join(bucket,id+'.jsonl'),
      items.map(row=>JSON.stringify({...row,sessionId:id})+'\n').join(''));
    const list=()=>discoverSessions(workspace,{harness:'claude',env:{CLAUDE_CONFIG_DIR:cfg},includeSkipped:true});
    const recall=()=>[...readHistory({HOME:root,CLAUDE_CONFIG_DIR:cfg},workspace)];
    const link=(id:string)=>({type:'continued-in',continuedInSessionId:id,timestamp:rows[1].timestamp});
    write(uid,[...rows,link(next)]);
    expect((await list())[0].skipped).toContain('missing Claude continuation');
    expect(recall()).toMatchObject([{gaps:['incomplete-log']}]);
    write(next,checkpoint(workspace));
    expect((await list()).find(s=>s.id===uid)?.skipped).toContain('different history');
    write(next,rows);write(fork,rows);
    expect((await list()).map(s=>s.id).sort()).toEqual([next,fork].sort());
    expect(recall()).toMatchObject([{gaps:[]},{gaps:[]}]);
    write(next,[...rows,link(uid)]);
    expect((await list()).filter(s=>s.skipped?.includes('cyclic')).length).toBe(2);
    write(uid,[...rows,link(next),rows[1]]);
    expect((await list()).find(s=>s.id===uid)?.skipped).toContain('history after continuation');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('Claude metadata, nested working directories and a completed local command preserve the last provider turn',async()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-local-command-'));
  try{
    const workspace=join(root,'project'),cfg=join(root,'cfg'),bucket=join(cfg,'projects',claudeProjectDirectory(workspace));
    mkdirSync(workspace);mkdirSync(bucket,{recursive:true});
    const session=join(bucket,uid+'.jsonl'),rows=checkpoint(workspace),last=rows.at(-1)!;
    const timestamp=last.timestamp,messageId=rows[1].uuid,promptId=randomUUID();
    rows[1].rowSource='local';
    last.cwd=join(workspace,'former-checkout');
    const meta:RecordValue[]=[
      {type:'file-history-snapshot',messageId,snapshot:{messageId,timestamp,trackedFileBackups:{}},isSnapshotUpdate:false},
      {type:'file-history-delta',messageId,snapshotMessageId:messageId,trackingPath:'note',backup:{backupFileName:null,version:1,backupTime:timestamp},timestamp},
      {type:'permission-mode',sessionId:uid,permissionMode:'default'},
      {type:'agent-setting',sessionId:uid,agentSetting:'helper'},
      {type:'agent-name',sessionId:uid,agentName:'example'},
      {type:'ai-title',sessionId:uid,aiTitle:'Checkpoint'},
    ];
    let parentUuid=last.uuid;
    function node(payload:RecordValue){
      const item={cwd:last.cwd,version:last.version,sessionId:uid,timestamp,parentUuid,uuid:randomUUID(),...payload};
      parentUuid=item.uuid;
      return item;
    }
    const local=(content:string,meta=false)=>node({type:'user',promptId,rowSource:meta?'harness':'local',isMeta:meta,message:{role:'user',content}});
    const tail=[
      node({type:'system',subtype:'turn_duration',durationMs:42}),
      node({type:'system',subtype:'away_summary',content:'Earlier summary'}),
      local('<local-command-caveat>Local only</local-command-caveat>',true),
      local('<command-name>/status</command-name><command-message>status</command-message><command-args></command-args>'),
      local('<local-command-stdout>Ready</local-command-stdout>'),
    ];
    const put=(items:RecordValue[])=>writeFileSync(session,items.map(r=>JSON.stringify(r)+'\n').join(''));
    const opts={harness:'claude' as const,workspace,session,ref:'work'};
    const list=()=>discoverSessions(workspace,{harness:'claude',env:{CLAUDE_CONFIG_DIR:cfg},includeSkipped:true});
    const store=new Store(join(root,'store'));
    const good=[...meta,...rows,...tail];
    put(good);
    const [found]=await list();
    expect(found).toMatchObject({id:uid,workspace,title:'Checkpoint'});
    expect(found.firstMessage).toStartWith('Read ');
    expect(found.lastMessage).toBe(found.firstMessage);
    expect(found.skipped).toBeUndefined();
    const saved=save(store,opts);
    const native=load(store,'work',join(root,'native'),'claude');
    expect([...rowsFromFile(native.session)].map(r=>r.type)).not.toContain('permission-mode');
    expect([...rowsFromFile(native.session)].map(r=>r.type)).not.toContain('file-history-snapshot');
    const target=load(store,'work',join(root,'foreign'),'codex');
    expect([...rowsFromFile(join(target.directory,'source-native.jsonl'))]).toEqual(good);
    expect(readFileSync(target.session,'utf8')).not.toContain('local-command-stdout');
    const marker=['-----BEGIN','PRIVATE KEY-----'].join(' ');
    put([...good,{type:'last-prompt',sessionId:uid,lastPrompt:marker}]);
    expect((await list())[0].skipped).toContain('Unterminated private key');
    expect(()=>save(store,opts)).toThrow('Unterminated private key');
    for(const bad of [good.slice(0,-1),[...good,{...local('unanswered'),rowSource:'human'}],
      [...good.slice(0,-1),{...tail.at(-1)!,promptId:randomUUID()}],
      [{...meta[2],message:{role:'user'}},...good],[{...meta[0],parentUuid:randomUUID()},...good],
      [...good,{...meta[3],sessionId:randomUUID()}],[...good,{...rows[1],uuid:randomUUID(),cwd:root}]]){
      put(bad);expect((await list())[0].skipped).toBeTruthy();
      expect(()=>save(store,opts)).toThrow();
      expect(store.readRef('work')).toBe(saved.image);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('Claude local controls stay archived, including legacy images with incomplete display coordinates',()=>{
  const caveat='<local-command-caveat>Local only</local-command-caveat>';
  const command='<command-name>/model</command-name>';
  const output='<local-command-stdout>chosen</local-command-stdout>';
  const terminal='<bash-stdout>\x1b[31mhello\x1b[0m</bash-stdout>';
  const texts=[caveat,command,output,terminal,command,'Actual question'];
  const archive=texts.map((text,i)=>({type:'user',uuid:String(i),parentUuid:i?String(i-1):null,
    isMeta:i===0,rowSource:i===0?'harness':i<4?'local':'human',message:{role:'user',content:text}}));
  const wire=()=>[{role:'user',content:texts.map(text=>({type:'text',text:text+'\n'}))}];
  const display=claudeVisibility(()=>archive,wire,{agentGoClaude:{hiddenTextBlocks:[],summaryTextBlocks:[]}});
  expect([...display(wire())]).toEqual([{role:'user',content:['<bash-stdout>hello</bash-stdout>',command,'Actual question']
    .map(text=>({type:'text',text:text+'\n'}))}]);
  expect(archive[3].message.content).toBe(terminal);
});

test('Claude manual names take priority over later AI titles and unrelated sessions',()=>{
  const rows:RecordValue[]=[{type:'custom-title',customTitle:'User title',sessionId:uid},
    {type:'ai-title',aiTitle:'Automatic',sessionId:uid},
    {type:'custom-title',customTitle:'Other',sessionId:randomUUID()}];
  expect(claudeThreadTitle(rows,uid)).toBe('User title');
});

test('Claude → Codex → Claude keeps the complete source archive outside the visible chat',()=>{
  const dir=mkdtempSync(join(tmpdir(),'capsule-roundtrip-'));
  try{
    const cwd=join(dir,'work'),session=join(dir,'source.jsonl'),store=new Store(join(dir,'store'));
    mkdirSync(cwd);
    const rows=checkpoint(cwd),human=rows[1],control='<command-name>/model</command-name>';
    const local={...human,rowSource:'local',uuid:randomUUID(),message:{role:'user',content:control}};
    human.parentUuid=local.uuid;
    const merged={role:'user',content:[{type:'text',text:control+'\n'},...((human.message as RecordValue).content as Json[])]};
    rows[3]={...rows[3],message:merged,hash:hash(merged)};
    rows[4]={...rows[4],tail:[hash(merged)],requestDigest:hash({...rows[4].params as RecordValue,...rows[2].shape as RecordValue,messages:[merged]})};
    rows.splice(1,0,local);
    writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    const first=save(store,{harness:'claude',session,workspace:cwd,workspaceMode:'none'});
    const codex=load(store,first.image,join(dir,'codex'),'codex');
    expect(readFileSync(codex.session,'utf8')).not.toContain(control);
    expect(readFileSync(codex.source!.archive,'utf8')).toContain(control);
    const second=save(store,{harness:'codex',session:codex.session,workspace:codex.workspace,workspaceMode:'none'});
    const back=load(store,second.image,join(dir,'back'),'claude');
    expect(readFileSync(join(back.artifacts!,'capsule-history',first.image,'native.jsonl'))).toEqual(readFileSync(session));
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test.skipIf(!process.env.CAPSULE_CODEX_BIN)('Codex lists the Claude name in a fresh process before the first turn',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-title-'));
  try{
    const cwd=join(root,'work'),session=join(root,'source.jsonl'),home=join(root,'home'),codex=join(home,'.codex');
    mkdirSync(cwd);mkdirSync(codex,{recursive:true});
    const env={...process.env,HOME:home,CODEX_HOME:codex,CAPSULE_HOME:join(home,'.capsule')};
    writeFileSync(join(codex,'config.toml'),'model_provider="fixture"\nmodel="fixture"\n[model_providers.fixture]\nname="Fixture"\nbase_url="http://127.0.0.1:1/v1"\nwire_api="responses"\nrequires_openai_auth=false\n');
    const name='合成测试 · Project notes';
    const rows=[{type:'ai-title',aiTitle:name,sessionId:uid},...checkpoint(cwd)];
    writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    const store=new Store(join(root,'store'));
    const saved=save(store,{harness:'claude',session,workspace:cwd,workspaceMode:'none'});
    // Give Node ordinary pipes even when Bun uses sockets for spawnSync.
    const launched=spawnSync('python3',['-c',
      'import subprocess,sys;p=subprocess.run(sys.argv[1:],capture_output=True);sys.stdout.buffer.write(p.stdout);sys.stderr.buffer.write(p.stderr);sys.exit(p.returncode)',
      'node',join(import.meta.dir,'../lib/cli.js'),'load',saved.image,'--store',store.root,
      '--attach',cwd,'--to','codex','--json'],{env,encoding:'utf8',timeout:30000});
    expect(launched.status,launched.stderr).toBe(0);
    const restored=JSON.parse(launched.stdout);
    expect(restored.codexIndex).toMatchObject({status:'indexed',titleApplied:true});
    const probe=spawnSync('python3',[join(import.meta.dir,'codex-index-probe.py'),process.env.CAPSULE_CODEX_BIN!,restored.sessionId,cwd,'name'],
      {env,encoding:'utf8',timeout:25000});
    expect(probe.status,probe.stderr).toBe(0);
    expect(JSON.parse(probe.stdout)).toEqual({indexed:true,name});
  }finally{rmSync(root,{recursive:true,force:true});}
},60000);

test('Claude saves a linked completed request before a queued, unanswered or streaming follow-up',async()=>{
  const root=mkdtempSync(join(tmpdir(),'claude-previous-'));
  try{
    const cwd=join(root,'work'),cfg=join(root,'config'),dir=join(cfg,'projects',claudeProjectDirectory(cwd));
    mkdirSync(cwd);mkdirSync(dir,{recursive:true});
    const session=join(dir,uid+'.jsonl'),store=new Store(join(root,'store')),rows=checkpoint(cwd);
    const pending={...rows[1],uuid:randomUUID(),parentUuid:rows.at(-1)!.uuid,message:{role:'user',content:'Next question'}};
    const partial={...rows.at(-1)!,uuid:randomUUID(),parentUuid:pending.uuid,
      message:{role:'assistant',id:'stream',content:[{type:'text',text:'Partial reply'}],stop_reason:null}};
    const options={workspace:cwd,harness:'claude' as const,session,workspaceMode:'none' as const};
    for(const tail of [[{type:'queue-operation',operation:'enqueue',sessionId:uid,content:'Next question'}],[pending],[pending,partial]]){
      writeFileSync(session,[...rows,...tail].map(r=>JSON.stringify(r)+'\n').join(''));
      const [found]=await discoverSessions(cwd,{harness:'claude',env:{CLAUDE_CONFIG_DIR:cfg}});
      expect(found).toMatchObject({previousTurn:true,completedAtMs:Date.parse(String(rows.at(-1)!.timestamp))});
      expect(found.lastMessage).toBe(found.firstMessage);
      const saved=save(store,options),restore=load(store,saved.image,join(root,randomUUID()),'codex');
      expect([...rowsFromFile(join(restore.directory,'source-native.jsonl'))]).toEqual(rows);
      expect(readFileSync(restore.session,'utf8')).not.toMatch(/Next question|Partial reply/);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('Claude saves submitted text before a first partial answer or an interrupted follow-up in a removed project',async()=>{
  const root=mkdtempSync(join(tmpdir(),'claude-interrupt-'));
  try{
    const workspace=join(root,'deleted'),cfg=join(root,'cfg'),dir=join(cfg,'projects',claudeProjectDirectory(workspace));
    mkdirSync(dir,{recursive:true});
    const session=join(dir,uid+'.jsonl'),store=new Store(join(root,'store')),rows=checkpoint(workspace);
    const submit='Retain this exact question.';
    for(const prior of [[],rows]){
      const pending={...rows[1],uuid:randomUUID(),parentUuid:prior.at(-1)?.uuid??null,
        message:{role:'user',content:[{type:'text',text:submit},{type:'text',text:'Second line.'}]}};
      const partial={...rows.at(-1)!,uuid:randomUUID(),parentUuid:pending.uuid,
        message:{role:'assistant',id:'stream',content:[{type:'text',text:'Discard partial'}],stop_reason:null}};
      const stop={...pending,uuid:randomUUID(),parentUuid:partial.uuid,
        message:{role:'user',content:[{type:'text',text:'[Request interrupted by user]'}]}};
      const input=[...prior,pending,partial,...(prior.length?[stop]:[])];
      writeFileSync(session,input.map(row=>JSON.stringify(row)+'\n').join(''));
      const [found]=await discoverSessions(workspace,{harness:'claude',env:{CLAUDE_CONFIG_DIR:cfg}});
      expect(found).toMatchObject({unanswered:true,workspaceMissing:true,lastMessage:submit+' Second line.'});
      const saved=save(store,{session,workspace,harness:'claude'});
      const restored=load(store,saved.image,join(root,randomUUID()),'codex');
      const archive=[...rowsFromFile(join(restored.directory,'source-native.jsonl'))];
      expect(archive.slice(0,-1)).toEqual(prior);
      expect(archive.at(-1)?.message.content).toBe(submit+'\nSecond line.');
      const view=store.image(saved.image).view.messages.map(id=>store.json<any>(id));
      expect(view.at(-1).role).toBe('user');
      expect(view.at(-1).content[0].text).toBe(submit+'\nSecond line.');
      expect(readFileSync(restored.session,'utf8')).not.toMatch(/Discard partial|Request interrupted/);
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});
