import type {RecordValue} from '../src/types.ts';
import {expect,test} from 'bun:test';
import {activeTranscript,ancestry,historyPath} from '../src/harnesses/pi-roam/durable.ts';

const user=(content:string)=>({role:'user',content});
const prompt=(id:number,text:string)=>({id,kind:'pi.user',model:[user(text)]});
const answer=(id:number,text:string)=>({id,kind:'pi.assistant',model:[{role:'assistant',stopReason:'stop',content:[{type:'text',text}]}]});

test('Durable ancestry bounds each segment inclusively even when a fork points into a grandparent',()=>{
  const rows:RecordValue[]=[{id:1},{id:4,parent:{conversationId:1,at:3}},{id:7,parent:{conversationId:4,at:2}}];
  expect(ancestry(7,id=>rows.find(row=>row.id===id)!)).toEqual([
    {conversation:1,through:2},{conversation:4,through:2},{conversation:7,through:Number.MAX_SAFE_INTEGER},
  ]);
  expect(()=>ancestry(1,id=>({id,parent:{conversationId:id,at:1}}))).toThrow('cyclic');
});

test('Durable selects the newest marker first and honors edits of dropped markers within its range',()=>{
  const {messages}=activeTranscript([
    prompt(2,'obsolete'),answer(3,'obsolete'),
    {id:4,head:4,kind:'pi.reset'},
    prompt(5,'first'),answer(6,'wrong'),prompt(7,'remove'),
    {id:8,kind:'pi.compaction',head:5,model:[user('old summary')],
      edits:[{target:6,action:'replace',messages:answer(6,'correct').model}]},
    {id:9,kind:'pi.compaction',head:5,model:[user('summary')],edits:[{target:7,action:'omit'}]},
    {id:10,kind:'activity',data:{private:'omitted'}},prompt(11,'next'),answer(12,'final'),
  ]);
  expect(messages.map(m=>(m.content as {text:string}[])[0].text)).toEqual(['summary','first','correct','next','final']);
  expect(messages[0].capsuleCompactionContext).toBe(true);
  expect(()=>activeTranscript([{id:3,kind:'pi.reset',head:2}])).toThrow('reset');
  expect(()=>activeTranscript([{id:3,kind:'pi.compaction',head:2}])).toThrow('head');
  expect(()=>activeTranscript([prompt(2,'input'),{id:3,kind:'activity',edits:[{target:9,action:'omit'}]}])).toThrow('edit');
});

test('Roam History verifies image-only inputs without exporting media or relaxing native handoff',()=>{
  const image={id:2,kind:'pi.user',model:[{role:'user',content:[{type:'image',data:'private-media'}]}]};
  const rows=[image,answer(3,'image description'),prompt(4,'follow-up'),answer(5,'done')];
  const history=historyPath(rows,new Set());
  expect(history.partial).toBe(true);
  expect(history.lines.map(line=>line.content[0].text)).toEqual(['image description','follow-up','done']);
  expect(JSON.stringify(history)).not.toContain('private-media');
  expect(()=>activeTranscript(rows)).toThrow('input has no portable text');
  expect(()=>historyPath([image,{id:3,kind:'pi.assistant',model:[{role:'assistant',stopReason:'toolUse',
    content:[{type:'toolCall',id:'pending',name:'read',arguments:{}}]}]}],new Set())).toThrow('incomplete history');
  expect(()=>historyPath([prompt(2,'  '),answer(3,'done')],new Set())).toThrow('input has no portable text');
});

test('Roam exports only authored words and completed answers, with temporary workspace evidence',()=>{
  const sent={id:2,kind:'pi.harness.input',data:{author:{kind:'person'},chat:{messages:1},mentions:[{blocks:1}]},
    model:[{role:'user',content:['sender','digest','question','expansion'].map(text=>({type:'text',text}))}]};
  const call:RecordValue={id:3,kind:'pi.assistant',model:[{role:'assistant',stopReason:'toolUse',content:[
    {type:'thinking',thinking:'private'},{type:'toolCall',id:'a',name:'read',arguments:{path:'file.md',extra:'private'}},
    {type:'toolCall',id:'b',name:'other',arguments:{}},
  ]}]};
  const result=(id:number,toolCallId:string)=>({id,kind:'pi.tool-result',model:[{role:'toolResult',toolCallId,content:'private'}]});
  const rows=[sent,call,result(4,'b'),result(5,'a'),answer(6,'done')];
  expect(activeTranscript(rows)).toEqual({media:false,paths:[{turn:1,path:'file.md'}],messages:[
    {role:'user',content:[{type:'text',text:'question'}]},{role:'assistant',content:[{type:'text',text:'done'}]},
  ]});
  expect(()=>activeTranscript(rows.filter(e=>e.id!==4))).toThrow('tool round');
  expect(()=>activeTranscript(rows.slice(0,-1))).toThrow('incomplete');
  expect(()=>activeTranscript([{...sent,kind:'pi.things.request'},answer(3,'done')])).toThrow('unsupported');
  const edit={id:7,kind:'edit',edits:[{target:2,action:'replace',messages:sent.model}]};
  expect(activeTranscript([...rows,edit])).toEqual(activeTranscript(rows));
  const compacted=[...rows,prompt(8,'new prompt'),
    {id:9,kind:'pi.compaction',head:8,model:[user('model summary')]},answer(10,'new answer')];
  const history=historyPath(compacted,new Set());
  expect(history.lines.map(m=>m.content[0].text)).toEqual(['question','done','new prompt','new answer']);
  expect(JSON.stringify(history)).not.toMatch(/private|sender|digest|expansion|file\.md|toolCall|toolResult|model summary/);
  expect(activeTranscript(compacted).messages.map(m=>(m.content as {text:string}[])[0].text))
    .toEqual(['model summary','new prompt','new answer']);
  // A broken round outside the model range is still invalid for History.
  const broken=compacted.filter(e=>e.id!==4);
  expect(()=>historyPath(broken,new Set())).toThrow('tool round');
  expect(activeTranscript(broken)).toEqual(activeTranscript(compacted));
  expect(()=>historyPath([...compacted,{id:11,kind:'unknown',head:10}],new Set())).toThrow('unknown history boundary');
});
