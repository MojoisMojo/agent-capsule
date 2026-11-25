import {expect,test} from 'bun:test';
import {claudeFromView,unsignedHandoff} from '../src/claude-import.ts';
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

test('foreign thinking stays readable without a signature and Claude native tool results require paired call IDs',()=>{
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
  expect(JSON.stringify(rows)).toContain('fixture reasoning');
  expect(JSON.stringify(rows)).not.toContain('foreign-signature');
  expect(JSON.stringify(rows)).toContain('"type":"tool_result","tool_use_id":"t1"');
  expect(changes.some(line=>line.includes('provider-bound'))).toBe(true);
  expect(()=>run(incoming.slice(1))).toThrow('Unpaired');
  expect(()=>run([incoming[0]])).toThrow('unresolved');
});
