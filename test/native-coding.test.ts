import {expect,test} from 'bun:test';
import {codingCases,functionSource,replayPlan} from '../benchmark/native-coding/cases.ts';
import {schemaErrors,validateCall} from '../benchmark/native-coding/schema.ts';

test('native maintenance workload contains ten distinct two-stage behavior defects',()=>{
  expect(codingCases).toHaveLength(10);
  expect(new Set(codingCases.map(item=>item.id)).size).toBe(10);
});

for(const task of codingCases)test(`${task.id} hidden behavior checks reject original defects and accept both repairs`,()=>{
  for(const fn of [task.core,task.helper]){
    const compile=(fixed:boolean)=>new Function(functionSource(fn,fixed).replace('export ','')+`return ${fn.name};`)();
    const repaired=compile(true),broken=compile(false);
    for(const check of fn.checks)expect(repaired(...check.args)).toEqual(check.expected);
    expect(fn.checks.some(check=>{
      try{return JSON.stringify(broken(...check.args))!==JSON.stringify(check.expected);}catch{return true;}
    })).toBe(true);
  }
  for(const harness of ['pi','dsh'] as const){
    const calls=replayPlan(task,harness,'continue').filter(item=>typeof item!=='string');
    expect(calls.map(call=>call.name)).toEqual(['grep','read','edit','write','bash']);
    expect(calls.some(call=>call.name==='project_io')).toBe(false);
  }
});

test('provider audit rejects wrong dialect fields, malformed JSON and unknown tools',()=>{
  const body={tools:[{type:'function',function:{name:'read',parameters:{type:'object',properties:{file_path:{type:'string'}},required:['file_path'],additionalProperties:false}}}]};
  expect(validateCall(body,{id:'c1',function:{name:'read',arguments:'{"file_path":"src/main.ts"}'}}).schemaValid).toBe(true);
  expect(validateCall(body,{id:'c2',function:{name:'read',arguments:'{"path":"src/main.ts"}'}}).schemaValid).toBe(false);
  expect(validateCall(body,{id:'c3',function:{name:'read',arguments:'{broken'}}).errors).toContain('Arguments are malformed JSON');
  expect(validateCall(body,{id:'c4',function:{name:'project_io',arguments:'{}'}}).errors).toContain('Unknown target tool project_io');
  const editsSchema={type:'object',properties:{edits:{type:'array',items:{type:'object',properties:{oldText:{type:'string'},newText:{type:'string'}},required:['oldText','newText']}}}};
  expect(schemaErrors({edits:[{oldText:'x',newText:3}]},editsSchema)).toHaveLength(1);
});
