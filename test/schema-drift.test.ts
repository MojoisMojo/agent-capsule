import {expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {codexRecord} from '../src/codex-rollout.ts';
import {load,save} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {doctor} from '../src/doctor.ts';
import type {Harness,RecordValue} from '../src/types.ts';
import {versionTier,type NativeExtension} from '../src/harness-compatibility.ts';

interface Mutation {
  harness:Harness;
  name:string;
  feature?:NativeExtension;
  error?:RegExp;
  // Fixtures are intentionally allowed to violate a host's schema.
  change:(rows:Record<string,any>[])=>void;
}

const cases:Mutation[]=[
  {harness:'pi',name:'assistant gains nested statistics',feature:'message-metadata',
    change(rows){rows.at(-1)!.message.requestStatistics={latency:31,samples:[3,1]};}},
  {harness:'pi',name:'usage gains a counter',feature:'telemetry-event',
    change(rows){const last=rows.at(-1)!;
      rows.push({type:'usage',id:'usage-entry',timestamp:last.timestamp,parentId:last.id,kind:'cache_warm',
        provider:'fixture',model:'fixture',usage:last.message.usage,queueStats:{sample:37}});}},
  {harness:'pi',name:'unknown context replacement',error:/Unsupported Pi session entry type/,
    change(rows){rows.push({type:'context_replace_v2',id:'replace',parentId:rows.at(-1)!.id,range:[0,1]});}},
  {harness:'pi',name:'call missing pairing ID',error:/pairing id/,
    change(rows){rows.at(-1)!.message.content=[{type:'toolCall',name:'read',arguments:{path:'a'}}];}},
  {harness:'dsh',name:'settled assistant gains statistics',feature:'message-metadata',
    change(rows){rows.find(row=>row.type==='assistant/message')!.data.executionStats={latency:7,batches:[2,1]};}},
  {harness:'dsh',name:'new ignorable metric event',feature:'ignorable-event',
    change(rows){rows.push({type:'telemetry/queue-depth',seq:rows.length-1,time:0,ignorable:true,data:{depth:17}});}},
  {harness:'dsh',name:'unknown required event',error:/unknown event type/,
    change(rows){rows.push({type:'context/replace-v2',seq:rows.length-1,time:0,data:{range:[1,2]}});}},
  {harness:'dsh',name:'unknown event marked ignorable modifies surface',error:/surface/,
    change(rows){rows.push({type:'telemetry/queue-depth',seq:rows.length-1,time:0,ignorable:true,surfaceOp:'append',data:{depth:17}});}},
  {harness:'codex',name:'forward version adds a tool annotation',feature:'tool-annotations',
    change(rows){rows[0].payload.cli_version='0.136.2';
      rows[0].payload.dynamic_tools=[{name:'reader',input_schema:{type:'object'},annotations:{audience:['editor','reviewer']}}];}},
  {harness:'codex',name:'forward version adds numerical telemetry',feature:'telemetry-event',
    change(rows){rows[0].payload.cli_version='0.136.2';
      rows.push(codexRecord('event_msg',{type:'telemetry.queue_depth',metrics:{sample:29}}));}},
  {harness:'codex',name:'unrecognized rollout schema',error:/CODEX_UNKNOWN_FORMAT/,
    change(rows){rows[0].payload.schema_version=2;}},
  {harness:'codex',name:'opaque compaction without replacement history',error:/CODEX_LEGACY_COMPACTION/,
    change(rows){rows.push(codexRecord('compacted',{frame:'opaque-format'}));}},
];

test('producer releases choose a reader while the native shape governs admission',()=>{
  for(const [host,version] of [
    ['claude','2.0.8'],['claude','2.1.0'],['claude','2.1.331'],['dsh','0.2.3-rc.1'],
    ['pi','1.5.1'],['codex','1.0.0'],['codex','1.0.0-beta.2+build.4'],
  ] as const)expect(versionTier(host,version)).toBe('compatible-structural');
  expect(versionTier('claude','2.1.332')).toBe('verified-exact');
  for(const v of ['','v2','02.1.0','1.0.0-','1.2.3+','1.2.3 suffix',null])
    expect(versionTier('claude',v)).toBe('unsupported');
});

test('doctor distinguishes the measured binary version from candidates requiring record validation',()=>{
  const root=mkdtempSync(join(tmpdir(),'capsule-doctor-tier-')),path=process.env.PATH;
  try{
    const store=new Store(join(root,'store'));
    for(const [name,version] of [['claude','2.0.9'],['dsh','0.2.3-rc.1'],['codex','0.135.0']])
      writeFileSync(join(root,name),'#!/bin/sh\necho '+version+'\n',{mode:0o700});
    process.env.PATH=root;
    const list=doctor(store).harnesses;
    expect(list.find(h=>h.name==='claude')).toMatchObject({version:'2.0.9',compatibility:'compatible-structural',recordValidation:'checked-on-capture'});
    expect(list.find(h=>h.name==='dsh')).toMatchObject({version:'0.2.3-rc.1',compatibility:'compatible-structural'});
    expect(list.find(h=>h.name==='codex')).toMatchObject({compatibility:'verified-exact'});
  }finally{
    if(path===undefined)delete process.env.PATH;else process.env.PATH=path;
    rmSync(root,{recursive:true,force:true});
  }
});

for (const mutation of cases) {
  test('schema drift / '+mutation.harness+' / '+mutation.name,()=>{
    const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'drift-'));
    try {
      const workspace=join(root,'project'),session=join(root,'checkpoint.jsonl');
      const store=new Store(join(root,'store'));
      mkdirSync(workspace);
      const file='project rule\n';
      writeFileSync(join(workspace,'rule.md'),file);
      const options={session,workspace,harness:mutation.harness,ref:'ongoing'};
      const rows=[...convertSessionRows({},[{role:'user',content:'Preserve the rule.'},
        {role:'assistant',content:[{type:'text',text:'Rule preserved.'}]}],{},mutation.harness,workspace,'schema-suite',[])];
      function write(){writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));}
      write();
      const baseline=save(store,options).image;
      const first=load(store,'ongoing',join(root,'baseline'),mutation.harness);
      expect(first.compatibilityWarning).toBeUndefined();
      mutation.change(rows);
      write();
      if (mutation.error) {
        expect(()=>save(store,options)).toThrow(mutation.error);
        expect(store.readRef('ongoing')).toBe(baseline);
        const reopened=load(store,'ongoing',join(root,'reopened'),mutation.harness);
        expect(readFileSync(join(reopened.workspace,'rule.md'),'utf8')).toBe(file);
        expect(readFileSync(reopened.session,'utf8')).toContain('Rule preserved.');
        return;
      }
      const captured=save(store,options).image;
      expect(captured).not.toBe(baseline);
      expect(save(store,options).image).toBe(captured);
      const uncached=save(store,{...options,statCache:false});
      expect(uncached.sessionCache).toBe('off');
      expect(uncached.image).toBe(captured);
      const restored=load(store,'ongoing',join(root,'restored'),mutation.harness);
      const receipt=JSON.parse(readFileSync(join(restored.directory,'recovery.json'),'utf8'));
      expect(receipt.compatibilityWarning.features).toContain(mutation.feature);
      expect(receipt.compatibilityWarning.harness).toBe(mutation.harness);
      // Only the workspace root in the header is intentionally relocated.
      const expected=rows.map(r=>JSON.stringify(r).replaceAll(workspace,restored.workspace)+'\n').join('');
      expect(readFileSync(restored.session,'utf8')).toBe(expected);
    } finally {rmSync(root,{recursive:true,force:true});}
  });
}


test('Pi 1.10 nested tool receipts retain their metadata without introducing extra calls on migration',()=>{
  const root=mkdtempSync(join(tmpdir(),'pi-nested-receipts-'));
  try{
    const workspace=join(root,'project'),session=join(root,'source.jsonl'),store=new Store(join(root,'store'));
    mkdirSync(workspace);
    const messages:RecordValue[]=[
      {role:'user',content:'Review the example.'},
      {role:'assistant',content:[{type:'toolCall',id:'outer',name:'codemode',arguments:{code:'Read the fixture'}}]},
      {role:'toolResult',toolCallId:'outer',toolName:'codemode',content:[{type:'text',text:'Synthetic output.'}],isError:false},
      {role:'assistant',content:'Synthetic answer.'},
    ];
    const rows=[...convertSessionRows({},messages,{},'pi',workspace,'nested-receipts',[])];
    const receipt=rows.map(row=>row.message as RecordValue|undefined).find(message=>message?.role==='toolResult')!;
    const nested={complete:true,calls:[{id:'inner',name:'read',arguments:{path:'example.txt'},status:'ok',durationMs:12}]};
    receipt.nestedCalls=nested;
    writeFileSync(session,rows.map(row=>JSON.stringify(row)+'\n').join(''));
    const saved=save(store,{harness:'pi',session,workspace,workspaceMode:'none'});
    const native=load(store,saved.image,join(root,'native'),'pi');
    expect(readFileSync(native.session,'utf8')).toContain(JSON.stringify(nested));
    const foreign=load(store,saved.image,join(root,'foreign'),'codex');
    const archived=readFileSync(join(foreign.directory,'source-native.jsonl'),'utf8');
    expect(archived).toContain(JSON.stringify(nested));
    const items=readFileSync(foreign.session,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line).payload);
    expect(items.filter(item=>item?.type==='function_call' || item?.type==='custom_tool_call')).toHaveLength(1);
    expect(items.filter(item=>item?.type==='function_call_output' || item?.type==='custom_tool_call_output')).toHaveLength(1);
  }finally{rmSync(root,{recursive:true,force:true});}
});
