// Codex code-mode logs embed JavaScript programs. Only closed literal calls
// with observable output order can be projected as shell history.
import {parse,type Expression,type CallExpression} from 'acorn';
import type {Json,RecordValue} from './types.ts';

function member(node:Expression,owner:string,name:string):boolean {
  return node.type==='MemberExpression' && !node.computed && !node.optional &&
    node.object.type==='Identifier' && node.object.name===owner &&
    node.property.type==='Identifier' && node.property.name===name;
}

function literal(node:Expression):Json|undefined {
  if(node.type==='Literal' && !('regex' in node) && typeof node.value!=='bigint')
    return node.value as Json;
  if(node.type==='TemplateLiteral' && !node.expressions.length)return node.quasis[0].value.cooked??undefined;
  if(node.type==='ArrayExpression' && node.elements.every(v=>v?.type==='Literal' && typeof v.value==='string'))
    return node.elements.map(v=>(v as {value:string}).value);
}

function shellArgs(call:CallExpression):RecordValue|undefined {
  const [input]=call.arguments;
  if(!member(call.callee as Expression,'tools','exec_command')||call.optional||call.arguments.length!==1||input.type!=='ObjectExpression')return;
  const args:RecordValue=Object.create(null);
  for(const prop of input.properties){
    if(prop.type!=='Property'||prop.computed||prop.method||prop.shorthand||prop.kind!=='init')return;
    const key=prop.key.type==='Identifier'?prop.key.name:prop.key.type==='Literal'?prop.key.value:null;
    if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key)||Object.hasOwn(args,key))return;
    const value=literal(prop.value as Expression);
    if(value===undefined)return;
    args[key]=value;
  }
  return typeof args.cmd==='string' && args.cmd.trim()?args:undefined;
}

function awaited(node:Expression):RecordValue[]|undefined {
  if(node.type==='MemberExpression' && !node.computed && !node.optional && node.property.type==='Identifier' &&
    node.property.name==='output' && node.object.type==='AwaitExpression'){
    const calls=awaited(node.object);
    return calls?.length===1?calls:undefined;
  }
  if(node.type!=='AwaitExpression'||node.argument.type!=='CallExpression')return;
  const call=node.argument, single=shellArgs(call);
  if(single)return [single];
  const [array]=call.arguments;
  if(!member(call.callee as Expression,'Promise','all')||call.optional||call.arguments.length!==1||array.type!=='ArrayExpression')return;
  const calls:RecordValue[]=[];
  for(const elem of array.elements){
    const args=elem?.type==='CallExpression' && shellArgs(elem);
    if(!args || calls.length===64)return;
    calls.push(args);
  }
  return calls.length?calls:undefined;
}

export function codexShellScript(input:unknown, includeUnprinted=false):RecordValue[]|undefined {
  if(typeof input!=='string'||input.length>128*1024)return;
  try {
    const program=parse(input,{ecmaVersion:2022,sourceType:'module'});
    let binding:{name:string;calls:RecordValue[]}|undefined;
    const calls:RecordValue[]=[];
    for(const stmt of program.body){
      if(stmt.type==='EmptyStatement')continue;
      if(stmt.type==='VariableDeclaration'&&stmt.kind==='const'&&stmt.declarations.length===1&&!binding){
        const {id,init}=stmt.declarations[0];
        const found=init && awaited(init);
        if(id.type!=='Identifier'||['tools','Promise','console','nodeRepl','text'].includes(id.name)||!found)return;
        binding={name:id.name,calls:found};continue;
      }
      // The caller check needs the effect even if JS did not print the result.
      if(includeUnprinted && stmt.type==='ExpressionStatement' && stmt.expression.type==='AwaitExpression'){
        const found=awaited(stmt.expression);
        if(!found || binding)return;
        calls.push(...found);
        if(calls.length>64)return;
        continue;
      }
      if(stmt.type!=='ExpressionStatement'||stmt.expression.type!=='CallExpression')return;
      const call=stmt.expression, out=call.callee as Expression;
      if(call.optional||call.arguments.length!==1||!(out.type==='Identifier'&&out.name==='text' ||
        member(out,'nodeRepl','write') || member(out,'console','log')))return;
      const arg=call.arguments[0];if(arg.type==='SpreadElement')return;
      if(binding){
        if(!(arg.type==='Identifier'&&arg.name===binding.name || member(arg,binding.name,'output')&&binding.calls.length===1))return;
        calls.push(...binding.calls);binding=undefined;
      }else{
        const found=awaited(arg);if(!found)return;
        calls.push(...found);
      }
      if(calls.length>64)return;
    }
    if(includeUnprinted && binding)calls.push(...binding.calls);
    else if(binding)return;
    return calls.length && calls.length<=64?calls:undefined;
  }catch{return;}
}

interface Frame {output:string;exit_code?:number|null}
function frame(obj:unknown):obj is Frame{
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return false;
  const f=obj as RecordValue;
  return typeof f.output==='string' && typeof f.chunk_id==='string' &&
    (f.exit_code==null||Number.isSafeInteger(f.exit_code));
}

// Strip only the code-mode transport envelope. Text inside a decoded output
// field belongs to the child process, even when it resembles another frame.
export function codexShellResults(content:RecordValue[],count:number,failed:boolean){
  const frames:Frame[]=[];
  const chunks=content.map(block=>typeof block.text==='string'?block.text:'');
  const envelope=/^Script completed\s+(?:Wall time:?\s+[\d.]+\s+seconds?\s+)?Output:[ \t]*(?:\r?\n)?/i;
  const raw=chunks.map(chunk=>chunk.replace(envelope,'')).join('\n');
  let parsed=true;
  for(const line of raw.split(/\r?\n/)){
    if(!line.trim())continue;
    try{
      const value:unknown=JSON.parse(line);
      const group:unknown[]=Array.isArray(value)?value:[value];
      if(!group.length||!group.every(frame)){parsed=false;break;}
      for(const part of group)frames.push(part);
    }catch{parsed=false;break;}
  }
  const results=Array.from({length:count},(_,i)=>{
    // Multiple calls share one outer result. Attribute output only when the
    // emitted order and the number of frames establish an unambiguous pairing.
    if(parsed && frames.length && (count===1 || frames.length===count)){
      const assigned=count===1?frames:[frames[i]];
      return {text:assigned.map(f=>f.output).join(''),error:failed || assigned.some(f=>typeof f.exit_code==='number'&&f.exit_code!==0)};
    }
    if(count===1 && !/"chunk_id"\s*:/.test(raw))return {text:raw,error:failed};
    return {text:'Output retained in the source archive.',error:failed};
  });
  return results;
}
