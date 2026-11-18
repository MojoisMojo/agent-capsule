// Called only by the trusted srt coordinator. Each target uses a fresh workspace.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {runCodexTurn} from '../probes/codex-host.ts';
import {createNativeRuntime} from '../native-coding/runtime.ts';
import {patchProvider} from './patch-provider.ts';
import {rowsFromFile} from '../../src/session-io.ts';
import {save,load} from '../../src/image.ts';
import {Store} from '../../src/store.ts';
import {cases,digest,expected,hashes,seedWorkspace,workspaceBytes,type Call,type Fixture,type Native} from './patch-fixture.ts';

const [root,harnessArg,runtime]=process.argv.slice(2),harness=harnessArg as Native;
assert(['pi','dsh','codex'].includes(harness));
const store=new Store(join(root,'store'));
for(const [name,patch] of Object.entries(cases)){
  const scene=name as Fixture,dir=join(root,scene,harness),cwd=join(dir,'workspace');
  mkdirSync(dir,{recursive:true});seedWorkspace(cwd);
  let planned:Call={name:'apply_patch',args:{input:patch}};
  let history:any;
  if(harness!=='codex'){
    const source=JSON.parse(readFileSync(join(root,scene,'codex','result.json'),'utf8'));
    const restore=load(store,source.image,join(dir,'recovered'),harness);
    const records=[...rowsFromFile(restore.session)];
    const invocations=harness==='pi'?records.flatMap(row=>row.type==='message'&&row.message.role==='assistant'?row.message.content.filter((b:any)=>b.type==='toolCall').map((b:any)=>({id:b.id,name:b.name,args:b.arguments})):[]):
      records.filter(row=>row.type==='tool/call').map(row=>({id:row.data.callId,name:row.data.name,args:JSON.parse(row.data.arguments)}));
    const outputs=harness==='pi'?records.flatMap(row=>row.type==='message'&&row.message.role==='toolResult'?[row.message]:[]):
      records.filter(row=>row.type==='tool/result').map(row=>row.data.message);
    assert.equal(invocations.length,1);assert.equal(outputs.length,1);
    assert.equal(invocations[0].id,source.id);assert.equal(outputs[0].toolCallId,source.id);
    assert.equal(digest(JSON.stringify(outputs[0].content).replaceAll(restore.workspace,'<WORKSPACE>')),source.normalizedOutputSha256);
    assert.equal(outputs[0].isError,source.failed);
    if(source.failed)assert(restore.changes.some(note=>note.includes('individual files')));
    planned={name:invocations[0].name,args:invocations[0].args};
    history={calls:1,results:1,idMatched:true,originalOutputSha256:source.outputSha256,originalError:source.failed,changeLogSha256:digest(JSON.stringify(restore.changes))};
  }
  const provider=patchProvider(dir,harness,[planned]),endpoint=provider.endpoint;
  let proof:any;
  try{
    if(harness==='codex'){
      const turn=await runCodexTurn({binary:runtime,home:join(dir,'home'),cwd,endpoint,prompt:'Apply the fixture patch.'});
      const native=[...rowsFromFile(turn.session)];
      const output=native.find(row=>row.type==='response_item'&&row.payload.type==='custom_tool_call_output').payload;
      const image=save(store,{harness,workspace:cwd,session:turn.session,runtime:'',ref:scene}).image;
      const failed=scene!=='composite';
      if(failed)assert(!/Exit code: 0\b/.test(output.output));
      else assert(/Success\. Updated the following files:/.test(output.output));
      proof={id:output.call_id,image,outputSha256:digest(JSON.stringify([{type:'text',text:output.output}])),normalizedOutputSha256:digest(JSON.stringify([{type:'text',text:output.output}]).replaceAll(cwd,'<WORKSPACE>')),failed};
    } else {
      const rt=await createNativeRuntime({runtime,harness,cwd,resources:join(dir,'resources'),stateRoot:join(dir,'sessions'),providerURL:endpoint});
      try{
        await rt.prompt('Execute the imported patch operation.');
        const snapshot=await rt.snapshot();
        assert.equal(snapshot.calls.length,1);assert.equal(snapshot.results.length,1);
        assert.equal(snapshot.calls[0].name,planned.name);
        const result=snapshot.results[0],text=JSON.stringify(result.content);
        const failed=!!result.isError||/\[exit code: (?!0\])\d+\]/.test(text);
        assert.equal(failed,scene!=='composite','Target native exit differed: '+text.slice(-320));
        proof={tool:planned.name,failed,history};
      }finally{await rt.dispose();}
    }
    provider.finish();
    const files=workspaceBytes(cwd);
    writeFileSync(join(dir,'observed.json'),JSON.stringify(files,null,2));
    assert.deepEqual(files,hashes(expected(scene)));
    writeFileSync(join(dir,'result.json'),JSON.stringify({...proof,harness,scenario:scene,files,returned:provider.results(cwd),requestSha256:provider.requests},null,2)+'\n');
  }finally{provider.close();}
}
