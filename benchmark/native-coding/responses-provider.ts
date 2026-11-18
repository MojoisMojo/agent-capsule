// The benchmark provider translates transport envelopes. Tool implementations always belong to Codex.
import {schemaErrors} from './schema.ts';
import type {PlannedCall} from './cases.ts';

export function codexItems(calls:Array<PlannedCall|string>,seq:number,trialId:string) {
  return calls.map((call,i)=>{
    const id='case_'+trialId.slice(0,8)+'_'+seq+'_'+i;
    if(typeof call==='string')return {type:'message',id:'msg_'+id,role:'assistant',content:[{type:'output_text',text:call}]};
    if(call.name==='apply_patch')return {type:'custom_tool_call',id:'custom_'+id,call_id:id,name:call.name,input:call.args.input};
    return {type:'function_call',id:'func_'+id,call_id:id,name:call.name,arguments:JSON.stringify(call.args)};
  });
}

export function responsesEvents(items:any[],n:number,usage:any) {
  const response={id:'resp-'+n,object:'response',status:'completed',model:'gpt-5.4',output:items,usage};
  const events:any[]=[{type:'response.created',response:{...response,status:'in_progress',output:[]}}];
  for(const [index,item] of items.entries())for(const type of ['response.output_item.added','response.output_item.done'])events.push({type,output_index:index,item});
  events.push({type:'response.completed',response});
  return events.map(e=>'event: '+e.type+'\ndata: '+JSON.stringify(e)+'\n\n').join('');
}

export function checkResponsesCall(body:any,item:any) {
  const name=item.name,id=item.call_id,definition=body.tools.find((tool:any)=>tool.name===name);
  const args=item.type==='custom_tool_call'?{input:item.input}:JSON.parse(item.arguments);
  const errors=definition?(item.type==='custom_tool_call'?
    (definition.type==='custom'&&typeof item.input==='string'&&item.input.startsWith('*** Begin Patch\n')&&item.input.trimEnd().endsWith('*** End Patch')?[]:['Invalid native custom tool payload']):
    schemaErrors(args,definition.parameters??{})):['Unknown target tool '+name];
  return {id,name,args,schemaValid:!errors.length,errors};
}

export function chatRequest(body:any,model:string) {
  const messages:any[]=[{role:'system',content:body.instructions??''}];
  for(const item of body.input) {
    if(item.type==='message'||item.role) {
      const content=typeof item.content==='string'?item.content:item.content.map((part:any)=>{
        if(!['output_text','input_text','text'].includes(part.type))throw new Error('Unsupported benchmark content '+part.type);
        return part.text;
      }).join('\n');
      messages.push({role:item.role==='developer'?'system':item.role,content});
    }else if(item.type==='function_call'||item.type==='custom_tool_call'){
      const fn={name:item.name,arguments:item.type==='function_call'?item.arguments:JSON.stringify({input:item.input})};
      const last=messages.at(-1);
      if(last?.role==='assistant'&&last.tool_calls)last.tool_calls.push({id:item.call_id,type:'function',function:fn});
      else messages.push({role:'assistant',content:null,tool_calls:[{id:item.call_id,type:'function',function:fn}]});
    }else if(item.type==='function_call_output'||item.type==='custom_tool_call_output'){
      messages.push({role:'tool',tool_call_id:item.call_id,content:typeof item.output==='string'?item.output:JSON.stringify(item.output)});
    }else if(item.type!=='reasoning')throw new Error('Unexpected benchmark input '+item.type);
  }
  const tools=body.tools.filter((t:any)=>t.type==='function'||t.type==='custom').map((t:any)=>({type:'function',function:{
    name:t.name,description:t.description,parameters:t.type==='custom'?{type:'object',properties:{input:{type:'string',description:'The complete native tool input, following its protocol. For apply_patch include *** Begin Patch, file operations, and *** End Patch.'}},required:['input']}:t.parameters}}));
  return {model,messages,tools,stream:false,max_tokens:4096,temperature:0,thinking:{type:'disabled'}};
}
