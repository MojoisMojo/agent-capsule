import {expect,test} from 'bun:test';
import {getReceiver} from '../src/harnesses/registry.ts';
import type {RecordValue} from '../src/types.ts';

const imageId='a'.repeat(64);
function replay(host:'pi'|'dsh'|'claude'|'codex',rows:RecordValue[],leafId?:string){
  const receiver=getReceiver(host);
  if(!receiver.replay)throw new Error('Missing native replay for '+host);
  return [...receiver.replay({rows:()=>structuredClone(rows),header:rows[0],sourceId:'old',sessionId:'new',imageId,leafId})];
}

test('Pi selects a leaf by identity without discarding siblings or treating the header as an entry',()=>{
  const rows:RecordValue[]=[{type:'session',id:'old'},{id:'left'},{id:'right'}];
  const restored=replay('pi',rows,'left');
  expect(restored.slice(0,3)).toEqual([{type:'session',id:'new'},...rows.slice(1)]);
  expect(restored[3]).toMatchObject({customType:'agenti/selected-leaf',parentId:'left',data:{leafId:'left'}});
  expect(()=>replay('pi',rows,'old')).toThrow('Image leaf does not exist');
  expect(getReceiver('pi-roam').replay).toBeNull();
});

test('DSH rebinds local feedback only after the last inherited marker',()=>{
  const feedback=(seq:number)=>({type:'feedback/message-put',seq,data:{sessionId:'old'}});
  const marker=(seq:number)=>({type:'session/end-seed',seq,data:{inherited:true}});
  const header={id:'old',isSeeded:true};
  const rows:RecordValue[]=[header,marker(1),feedback(2),marker(3),feedback(4)];
  expect(replay('dsh',rows)).toEqual([{...header,id:'new'},...rows.slice(1,4),{...feedback(4),data:{sessionId:'new'}}]);
  expect(()=>replay('dsh',[header,feedback(1)])).toThrow('missing its inherited history marker');
});

test('Codex rebinds the rollout header without replacing unrelated IDs in later records',()=>{
  const event={type:'event_msg',payload:{id:'old'}};
  expect(replay('codex',[{type:'session_meta',payload:{id:'old',session_id:'old'}},event])).toEqual([
    {type:'session_meta',payload:{id:'new',session_id:'new',forked_from_id:'old'}},event,
  ]);
});

test('Claude excludes local permissions and undo history, preserving foreign references',()=>{
  const user={type:'user',session_id:'old'};
  const reply={type:'assistant',session_id:'other'};
  expect(replay('claude',[user,{type:'permission-mode'},{type:'file-history-snapshot'},{type:'file-history-delta'},reply]))
    .toEqual([{...user,session_id:'new',sessionId:'new'},{...reply,sessionId:'new'}]);
});
