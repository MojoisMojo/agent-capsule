import {expect,test} from 'bun:test';
import {claudeFromView,unsignedHandoff} from '../src/harnesses/claude/import.ts';
import {translateBuiltinCall} from '../src/tool-dialects.ts';
import type {RecordValue} from '../src/types.ts';

test('native Claude call history relocates to each receiving dialect without retaining execution permissions',()=>{
  const input={file_path:'/project/file.ts',content:'ok'};
  for (const target of ['pi','dsh','codex'] as const) {
    const mapped=translateBuiltinCall('claude',target,'Write',input,{cwd:'/project'});
    expect(mapped.calls[0].name).toBe(target==='codex'?'exec_command':'write');
    expect(mapped.source).toBe('claude');
    expect(translateBuiltinCall('claude',target,'Bash',{command:'true',dangerouslyDisableSandbox:true}).category).toBe('unmappable');
  }
  expect(translateBuiltinCall('codex','claude','apply_patch',{input:'*** Begin Patch\n*** Add File: file.ts\n+ok\n*** End Patch'},{cwd:'/project'}).calls)
    .toEqual([{name:'Write',args:{file_path:'/project/file.ts',content:'ok\n'}}]);
  expect(translateBuiltinCall('pi','claude','edit',{path:'/project/a',edits:[{oldText:'old',newText:'new'}]}).calls[0].name).toBe('Bash');
  expect(translateBuiltinCall('dsh','claude','edit',{file_path:'/project/a',old_string:'old',new_string:'new'}).calls[0].name).toBe('Edit');
});

test('readable foreign reasoning is labeled in Claude history and tool results retain paired call IDs',()=>{
  const changes:string[]=[];
  const incoming:RecordValue[]=[
    {role:'assistant',content:[{type:'thinking',thinking:'fixture reasoning',thinkingSignature:'foreign-signature'},
      {type:'toolCall',id:'t1',name:'Read',arguments:{file_path:'/project/input'},thoughtSignature:'foreign-signature'}]},
    {role:'toolResult',toolName:'Read',toolCallId:'t1',content:[{type:'text',text:'one'}]},
    {role:'assistant',content:[{type:'text',text:'finished'}]},
  ];
  const run=(messages:RecordValue[])=>[...claudeFromView(unsignedHandoff(messages,changes),'/project','8b0207f7-2c97-4092-9a7f-b8b8f64b6c62',changes)];
  const rows=run(incoming);
  expect(rows[1].parentUuid).toBe(rows[0].uuid);
  expect((rows[0].message as RecordValue).content).toContainEqual({type:'text',text:'[Source reasoning]\nfixture reasoning'});
  expect(JSON.stringify(rows)).not.toContain('foreign-signature');
  expect(JSON.stringify(rows)).toContain('"type":"tool_result","tool_use_id":"t1"');
  expect(changes.some(line=>line.includes('reasoning as labeled text'))).toBe(true);
  expect(()=>run(incoming.slice(1))).toThrow('Unpaired');
  expect(()=>run([incoming[0]])).toThrow('unresolved');
});

test('reasoning-only source messages survive Claude conversion while opaque reasoning stays archived',async()=>{
  const {convertSessionRows}=await import('../src/migration/conversion/stream.ts');
  const changes:string[]=[];
  const incoming:RecordValue[]=[
    {role:'user',content:'Check the synthetic invariant.'},
    {role:'assistant',content:[{type:'thinking',thinking:'Reasoning-only fixture evidence.',thinkingSignature:'fixture-foreign-signature'}]},
    {role:'assistant',content:[{type:'thinking',thinking:'',redacted:true,thinkingSignature:'fixture-opaque-ciphertext'}]},
    {role:'assistant',content:[{type:'text',text:'The fixture invariant holds.',textSignature:'fixture-foreign-signature'}]},
  ];
  const rows=[...convertSessionRows({},incoming,{},'claude','/fixture','12345678-1234-4234-8234-123456789abc',changes,{sourceHarness:'pi'})];
  const history=rows.filter(row=>row.type==='user'||row.type==='assistant');
  expect(history).toHaveLength(3);
  expect(history[1]).toMatchObject({type:'assistant',message:{content:[{type:'text',text:'[Source reasoning]\nReasoning-only fixture evidence.'}]}});
  expect(JSON.stringify(rows)).not.toContain('fixture-foreign-signature');
  expect(JSON.stringify(rows)).not.toContain('fixture-opaque-ciphertext');
  expect(changes.some(line=>line.includes('Unreadable source reasoning'))).toBe(true);
  expect(incoming[1].content).toEqual([{type:'thinking',thinking:'Reasoning-only fixture evidence.',thinkingSignature:'fixture-foreign-signature'}]);
});

test('a Claude todo snapshot follows the successful call even when a later revision fails',async()=>{
  const {claudeTodoState}=await import('../src/migration-state.ts');
  const call=(id:string,content:string)=>({role:'assistant',content:[{type:'toolCall',id,name:'TodoWrite',arguments:{todos:[{content,status:'pending'}]}}]});
  const result=(id:string,isError:boolean)=>({role:'toolResult',toolCallId:id,isError});
  expect(claudeTodoState([call('a','first'),result('a',false),call('b','failed change'),result('b',true),call('c','unresolved')]).todos)
    .toEqual([{content:'first',status:'pending'}]);
});

test('the Messages replay endpoint contract rejects a foreign signature, duplicate result and missing tool result',async()=>{
  const {validateReplayHistory}=await import('../benchmark/native-coding/messages-provider.ts');
  const call={role:'assistant',content:[{type:'tool_use',id:'t',name:'Read'}]};
  const result={role:'user',content:[{type:'tool_result',tool_use_id:'t'}]};
  expect(()=>validateReplayHistory([call,result])).not.toThrow();
  expect(()=>validateReplayHistory([call])).toThrow('Unresolved');
  expect(()=>validateReplayHistory([call,result,result])).toThrow('Orphan');
  expect(()=>validateReplayHistory([{role:'assistant',content:[{type:'thinking',thinking:'text',signature:'foreign'}]}])).toThrow('signed thinking');
});

test('Claude numbered reads preserve embedded tabs and colons in a Pi read result',async()=>{
  const {translateBuiltinResult}=await import('../src/tool-dialects.ts');
  const mapping=translateBuiltinCall('claude','pi','Read',{file_path:'/project/a',offset:7});
  expect(translateBuiltinResult(mapping,[{type:'text',text:'7\ta:b\n8\t\tindented'}]).content)
    .toEqual([{type:'text',text:'a:b\n\tindented'}]);
  expect(translateBuiltinResult(mapping,[{type:'text',text:'unrecognized output'}]).audit.length).toBe(1);
});

test('legacy MultiEdit projects an ordered group with one result and leaves bytes intact after a missing match',async()=>{
  const {execFileSync}=await import('node:child_process');
  const {mkdtempSync,writeFileSync,readFileSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const dir=mkdtempSync(join(tmpdir(),'agent-go-multiedit-')),file=join(dir,'file.txt');
  try {
    const run=(last:string)=>{
      const mapping=translateBuiltinCall('claude','pi','MultiEdit',{file_path:file,edits:[
        {old_string:'red',new_string:'blue'},{old_string:last,new_string:'green'}]});
      expect(mapping.calls).toHaveLength(1);
      execFileSync('/bin/sh',['-c',String(mapping.calls[0].args.command)],{stdio:'pipe'});
    };
    writeFileSync(file,'red');expect(()=>run('absent')).toThrow();
    expect(readFileSync(file,'utf8')).toBe('red');
    run('blue');expect(readFileSync(file,'utf8')).toBe('green');
  }finally{rmSync(dir,{recursive:true,force:true});}
});
