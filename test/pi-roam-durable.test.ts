import type {RecordValue} from '../src/types.ts';
import {expect,test} from 'bun:test';
import {activeTranscript,ancestry} from '../src/harnesses/pi-roam/durable.ts';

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
});
