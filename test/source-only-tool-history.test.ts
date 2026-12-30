import {expect,test} from 'bun:test';
import {rewriteToolMessages,type ToolHandoff} from '../src/migration/conversion/dialect.ts';
import {defaultBuiltinTools} from '../src/tool-dialects.ts';
import type {RecordValue} from '../src/types.ts';

test('source-only Codex thread reads retain full arguments and returned context in the native tool lane',()=>{
  const args={input:'const result = await tools.read_thread({threadId:"synthetic-thread",includeTurns:true}); text(result);'};
  const body=JSON.stringify({thread:{id:'synthetic-thread',messages:[
    {role:'user',content:'Investigate the fixture state transition.'},
    {role:'assistant',content:'Observed fixture invariant: stable handles retain their identity.\n'.repeat(700)},
  ]}});
  for(const target of ['pi','dsh','claude'] as const){
    const handoff:ToolHandoff={version:1,sourceHarness:'codex',targetHarness:target,workspace:'/fixture',
      rewriteBuiltins:true,availableTargetTools:[...defaultBuiltinTools(target)],toolMap:[]};
    const source:RecordValue[]=[
      {role:'system',content:'Source runtime.',toolsAdded:[{name:'exec',parameters:{type:'object'}}]},
      {role:'assistant',content:[{type:'toolCall',id:'thread-read',name:'exec',arguments:args}],stopReason:'toolUse'},
      {role:'toolResult',toolCallId:'thread-read',toolName:'exec',content:[{type:'text',text:body}],
        isError:false,details:{sourceReceipt:'fixture-receipt'},timestamp:1},
      {role:'assistant',content:[{type:'text',text:'Continue from the returned evidence.'}],stopReason:'stop'},
    ];
    const restored=[...rewriteToolMessages(source,'codex',target,'/fixture',[],{handoff})];
    const invocation=(restored[1].content as RecordValue[])[0];
    expect(invocation).toMatchObject({type:'toolCall',id:'thread-read',name:'exec',arguments:args});
    expect(restored[2]).toEqual(source[2]);
    expect(restored[2].role).toBe('toolResult');
    expect(restored[0].toolsAdded).toBeUndefined();
    expect(handoff.availableTargetTools).not.toContain('exec');
    expect(handoff.toolMap).toEqual([{source:'exec',target:[],category:'unmappable'}]);
    expect(restored[3]).toEqual(source[3]);
  }
});

test('unavailable source results preserve multiline Unicode, punctuation and recorded errors without inventing status',()=>{
  const text='Fixture error: unresolved dependency {"name":"fixture"}.\n请继续检查现有证据。';
  const source:RecordValue[]=[
    {role:'assistant',content:[{type:'toolCall',id:'failed-read',name:'mcp__fixture__read_thread',arguments:{threadId:'fixture'}}]},
    {role:'toolResult',toolCallId:'failed-read',toolName:'mcp__fixture__read_thread',content:[{type:'text',text}],isError:true},
  ];
  const restored=[...rewriteToolMessages(source,'codex','pi','/fixture',[],{})];
  expect((restored[0].content as RecordValue[])[0].arguments).toEqual({threadId:'fixture'});
  expect(restored[1]).toEqual(source[1]);
});
