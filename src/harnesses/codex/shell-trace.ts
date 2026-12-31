// Codex code-mode logs embed JavaScript programs. Only closed literal calls
// with observable output order can be projected as shell history.
import {parse,type Expression,type Statement,type CallExpression} from 'acorn';
import type {Json,RecordValue} from '../../types.ts';

function member(node:Expression,owner:string,name:string):boolean {
  return node.type==='MemberExpression' && !node.computed && !node.optional &&
    node.object.type==='Identifier' && node.object.name===owner &&
    node.property.type==='Identifier' && node.property.name===name;
}

// Only the caller verifier opts into bindings. Keep the normal shell
// projector's stricter requirements for matching printed transport frames.
class StaticCalls {
  readonly values=new Map<string,Json>();
  readonly wrappers=new Set<string>();
  private budget=256*1024;

  literal(node:Expression):Json|undefined {
    if(node.type==='Literal' && !('regex' in node) && typeof node.value!=='bigint')
      return node.value as Json;
    if(node.type==='Identifier')return this.values.get(node.name);
    if(node.type==='TemplateLiteral'){
      let value='';
      for(const [i,part] of node.quasis.entries()){
        if(part.value.cooked==null)return;
        value+=part.value.cooked;
        if(i<node.expressions.length){
          const item=this.literal(node.expressions[i]);
          if(typeof item!=='string'&&typeof item!=='number'&&typeof item!=='boolean')return;
          value+=String(item);
        }
        if(value.length>this.budget)return;
      }
      this.budget-=value.length;
      return value;
    }
    if(node.type==='BinaryExpression'&&node.operator==='+'&&node.left.type!=='PrivateIdentifier'){
      const a=this.literal(node.left),b=this.literal(node.right);
      if(typeof a==='string'&&typeof b==='string'&&(this.budget-=a.length+b.length)>=0)return a+b;
    }
    if(node.type==='ConditionalExpression'){
      const test=this.literal(node.test);
      if(typeof test==='boolean')return this.literal(test?node.consequent:node.alternate);
    }
    if(node.type==='ArrayExpression' && node.elements.every(v=>v?.type==='Literal' && typeof v.value==='string'))
      return node.elements.map(v=>(v as {value:string}).value);
    if(node.type==='ObjectExpression'){
      const args:RecordValue=Object.create(null);
      for(const prop of node.properties){
        if(prop.type!=='Property'||prop.computed||prop.method||prop.kind!=='init')return;
        const key=prop.key.type==='Identifier'?prop.key.name:prop.key.type==='Literal'?prop.key.value:null;
        if(typeof key!=='string'||['__proto__','constructor','prototype'].includes(key)||Object.hasOwn(args,key))return;
        const value=this.literal(prop.value as Expression);
        if(value===undefined||value!==null&&typeof value==='object'&&!Array.isArray(value))return;
        args[key]=value;
      }
      return args;
    }
  }

  bind(name:string,init:Expression):boolean {
    // A one-argument forwarder may only pass its argument unchanged as cmd.
    if(init.type==='ArrowFunctionExpression'&&init.params.length===1&&init.params[0].type==='Identifier'){
      const param=init.params[0].name;
      const body=init.body.type==='AwaitExpression'?init.body.argument:init.body;
      if(param==='tools'||body.type!=='CallExpression'||!member(body.callee as Expression,'tools','exec_command'))return false;
      const obj=body.arguments[0];
      if(obj?.type!=='ObjectExpression'||obj.properties.length!==1)return false;
      const prop=obj.properties[0];
      if(prop.type!=='Property'||prop.computed||prop.kind!=='init'||prop.key.type!=='Identifier'||prop.key.name!=='cmd'||
        prop.value.type!=='Identifier'||prop.value.name!==param||body.optional||body.arguments.length!==1)return false;
      this.wrappers.add(name);
      return true;
    }
    const value=this.literal(init);
    if(value===undefined)return false;
    this.values.set(name,value);
    return true;
  }

  shellArgs(call:CallExpression):RecordValue|undefined {
    const [input]=call.arguments;
    if(call.optional||call.arguments.length!==1||input.type==='SpreadElement')return;
    const wrapper=call.callee.type==='Identifier'&&this.wrappers.has(call.callee.name);
    if(!wrapper&&!member(call.callee as Expression,'tools','exec_command'))return;
    const value=this.literal(input);
    if(wrapper)return typeof value==='string'&&value.trim()?{cmd:value}:undefined;
    const args=value;
    if(!args||typeof args!=='object'||Array.isArray(args)||typeof args.cmd!=='string'||!args.cmd.trim())return;
    if(args.shell!==undefined&&!['/bin/sh','/bin/bash','/bin/zsh'].includes(String(args.shell)))return;
    if(args.workdir!==undefined&&typeof args.workdir!=='string')return;
    return args;
  }
}

function awaited(node:Expression,env:StaticCalls):RecordValue[]|undefined {
  if(node.type==='MemberExpression' && !node.computed && !node.optional && node.property.type==='Identifier' &&
    node.property.name==='output' && node.object.type==='AwaitExpression'){
    const calls=awaited(node.object,env);
    return calls?.length===1?calls:undefined;
  }
  if(node.type!=='AwaitExpression'||node.argument.type!=='CallExpression')return;
  const call=node.argument, single=env.shellArgs(call);
  if(single)return [single];
  const [array]=call.arguments;
  if(!member(call.callee as Expression,'Promise','all')||call.optional||call.arguments.length!==1||array.type!=='ArrayExpression')return;
  const calls:RecordValue[]=[];
  for(const elem of array.elements){
    const args=elem?.type==='CallExpression' && env.shellArgs(elem);
    if(!args || calls.length===64)return;
    calls.push(args);
  }
  return calls.length?calls:undefined;
}

export function codexShellScript(input:unknown, includeUnprinted=false):RecordValue[]|undefined {
  return codexShellTrace(input,includeUnprinted)?.calls;
}

export function codexShellTrace(input:unknown, includeUnprinted=false) {
  if(typeof input!=='string'||input.length>128*1024)return;
  try {
    const program=parse(input,{ecmaVersion:2022,sourceType:'module'});
    let binding:{name:string;calls:RecordValue[]}|undefined;
    let stdoutOnly=false;
    const calls:RecordValue[]=[];
    const env=new StaticCalls();
    const reserved=new Set(['tools','Promise','console','nodeRepl','text','JSON']);
    const statements:Statement[]=[...program.body as Statement[]].reverse();
    while(statements.length){
      const stmt=statements.pop()!;
      if(includeUnprinted&&stmt.type==='IfStatement'){
        const test=env.literal(stmt.test);
        if(typeof test!=='boolean')return;
        const branch=test?stmt.consequent:stmt.alternate;
        if(branch){
          const body=branch.type==='BlockStatement'?branch.body:[branch];
          // Do not leak block bindings into the enclosing scope.
          if(body.some(item=>item.type!=='ExpressionStatement'))return;
          statements.push(...[...body].reverse());
        }
        continue;
      }
      if(stmt.type==='EmptyStatement')continue;
      if(stmt.type==='VariableDeclaration'&&stmt.kind==='const'&&stmt.declarations.length===1&&!binding){
        const {id,init}=stmt.declarations[0];
        if(id.type!=='Identifier'||reserved.has(id.name)||!init)return;
        if(includeUnprinted&&env.bind(id.name,init))continue;
        const found=awaited(init,env);
        if(!found)return;
        if(init.type==='MemberExpression')stdoutOnly=true;
        binding={name:id.name,calls:found};continue;
      }
      // The caller check needs the effect even if JS did not print the result.
      if(includeUnprinted && stmt.type==='ExpressionStatement' && stmt.expression.type==='AwaitExpression'){
        const found=awaited(stmt.expression,env);
        if(!found || binding)return;
        calls.push(...found);
        if(calls.length>64)return;
        continue;
      }
      if(stmt.type!=='ExpressionStatement'||stmt.expression.type!=='CallExpression')return;
      const call=stmt.expression, out=call.callee as Expression;
      if(call.optional||call.arguments.length!==1||!(out.type==='Identifier'&&out.name==='text' ||
        member(out,'nodeRepl','write') || member(out,'console','log')))return;
      let arg=call.arguments[0];if(arg.type==='SpreadElement')return;
      if(includeUnprinted&&arg.type==='CallExpression'&&!arg.optional&&member(arg.callee as Expression,'JSON','stringify')){
        if(arg.arguments.length!==1||arg.arguments[0].type==='SpreadElement')return;
        arg=arg.arguments[0];
      }
      // Reading .output drops the transport frame. Even well-formed JSON
      // printed by this script can be ordinary process output.
      if(arg.type==='MemberExpression')stdoutOnly=true;
      if(binding){
        if(!(arg.type==='Identifier'&&arg.name===binding.name || member(arg,binding.name,'output')&&binding.calls.length===1))return;
        calls.push(...binding.calls);binding=undefined;
      }else{
        const found=awaited(arg,env);if(!found)return;
        calls.push(...found);
      }
      if(calls.length>64)return;
    }
    if(includeUnprinted && binding)calls.push(...binding.calls);
    else if(binding)return;
    return calls.length && calls.length<=64?{calls,stdoutOnly}:undefined;
  }catch{return;}
}

interface Frame {output:string;exit_code?:number|null}
function frame(obj:unknown):obj is Frame{
  if(!obj||typeof obj!=='object'||Array.isArray(obj))return false;
  const f=obj as RecordValue;
  return typeof f.output==='string' && typeof f.chunk_id==='string' &&
    (f.exit_code==null||Number.isSafeInteger(f.exit_code));
}

function parseFrames(raw:string):Frame[]|undefined {
  const frames:Frame[]=[];
  for(const line of raw.split(/\r?\n/)){
    if(!line.trim())continue;
    try{
      const value:unknown=JSON.parse(line);
      const group:unknown[]=Array.isArray(value)?value:[value];
      if(!group.length||!group.every(frame))return;
      for(const part of group)frames.push(part);
    }catch{return;}
  }
  return frames.length?frames:undefined;
}

// Strip only the code-mode transport envelope. Text inside a decoded output
// field belongs to the child process, even when it resembles another frame.
export function codexShellResults(content:RecordValue[],count:number,failed:boolean,stdoutOnly=false){
  const chunks=content.map(block=>typeof block.text==='string'?block.text:'');
  const envelope=/^Script completed\s+(?:Wall time:?\s+[\d.]+\s+seconds?\s+)?Output:[ \t]*(?:\r?\n)?/i;
  const raw=chunks.map(chunk=>chunk.replace(envelope,'')).join('\n');
  // Blocks may contain independent frames or split a single JSON line.
  const frames=stdoutOnly?undefined:parseFrames(raw)??(chunks.length>1?parseFrames(chunks.join('').replace(envelope,'')):undefined);
  const results=Array.from({length:count},(_,i)=>{
    // Multiple calls share one outer result. Attribute output only when the
    // emitted order and the number of frames establish an unambiguous pairing.
    if(frames && (count===1 || frames.length===count)){
      const assigned=count===1?frames:[frames[i]];
      // Output-only chunks may surround the exit evidence. Conflicting
      // codes cannot establish a single process outcome.
      const code=assigned.find(f=>f.exit_code!=null)?.exit_code;
      const status:RecordValue=typeof code==='number' && assigned.every(f=>f.exit_code==null || f.exit_code===code)
        ? {state:'exited',source:'codex-desktop',exitCode:code}
        : {state:'unknown',source:'codex-desktop'};
      return {text:assigned.map(f=>f.output).join(''),error:failed || assigned.some(f=>typeof f.exit_code==='number'&&f.exit_code!==0),
        details:{processStatus:status}};
    }
    const text=count===1 && (stdoutOnly||!/"chunk_id"\s*:/.test(raw))?raw:'Output retained in the source archive.';
    return {text,error:failed,details:{processStatus:{state:'unknown',source:'codex-desktop'}}};
  });
  return results;
}
