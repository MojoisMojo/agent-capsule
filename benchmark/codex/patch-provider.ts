// One deterministic turn, driven exclusively by runtime-advertised native tools.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {codexSse} from '../probes/codex-host.ts';
import {validateCall} from '../native-coding/schema.ts';
import {digest,type Call,type Native} from './patch-fixture.ts';

export function patchProvider(dir:string,harness:Native,calls:Call[]){
  const requests:string[]=[],errors:string[]=[],outputs:Array<{id:string;body:string;sha256:string}>=[];
  const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
    try{
      const body=await req.json();
      const wire=JSON.stringify(body),n=requests.push(digest(wire));
      writeFileSync(join(dir,'http-'+n+'.json'),wire);
      assert(n<=calls.length+1,'Receiver attempted an unexpected retry');
      if(n>1){
        const expected='patch-'+(n-1);
        const previous=(body.input??body.messages).findLast((m:any)=>m.call_id===expected&&['function_call_output','custom_tool_call_output'].includes(m.type)||m.role==='tool'&&m.tool_call_id===expected);
        assert(previous,'Missing actual tool result on the next native request');
        const raw=previous.output??previous.content,bodyText=typeof raw==='string'?raw:JSON.stringify(raw);
        outputs.push({id:expected,body:bodyText,sha256:digest(bodyText)});
      }
      const next=calls[n-1],id='patch-'+n;
      const tool=next?{id,type:'function',function:{name:next.name,arguments:JSON.stringify(next.args)}}:undefined;
      if(harness==='codex'){
        if(next?.name==='apply_patch'){
          assert(body.tools.some((t:any)=>t.type==='custom'&&t.name==='apply_patch'));
          return codexSse({type:'custom_tool_call',id:'ctc-'+n,call_id:id,name:'apply_patch',input:next.args.input},n);
        }
        if(tool){
          const validation=validateCall(body,tool);assert(validation.schemaValid,JSON.stringify(validation.errors));
          return codexSse({type:'function_call',id:'fc-'+n,call_id:id,name:tool.function.name,arguments:tool.function.arguments},n);
        }
        return codexSse({type:'message',role:'assistant',id:'msg-final',content:[{type:'output_text',text:'Completed fixture.'}]},n);
      }
      if(tool){const validation=validateCall(body,tool);assert(validation.schemaValid,JSON.stringify(validation.errors));}
      const delta=tool?{role:'assistant',tool_calls:[{index:0,...tool}]}:{role:'assistant',content:'Completed fixture.'};
      const base={id:'resp-'+n,object:'chat.completion.chunk',created:1,model:'native-coding-fixture'};
      const chunks=[{...base,choices:[{index:0,delta,finish_reason:null}]},{...base,choices:[{index:0,delta:{},finish_reason:tool?'tool_calls':'stop'}]}];
      return new Response(chunks.map(event=>'data: '+JSON.stringify(event)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
    }catch(error){errors.push(String(error));return new Response('Invalid fixture protocol',{status:500});}
  }});
  return {endpoint:'http://127.0.0.1:'+server.port+'/v1',requests,results(workspace:string){
    return outputs.map(o=>({...o,body:o.body.replaceAll(workspace,'<WORKSPACE>')}));
  },finish(){assert.deepEqual(errors,[]);assert.equal(requests.length,calls.length+1);},close(){server.stop(true);}};
}
