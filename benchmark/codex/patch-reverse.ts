// Real Pi / DSH edit and write, followed by native Codex execution on an identical preimage.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createNativeRuntime} from '../native-coding/runtime.ts';
import {runCodexTurn} from '../probes/codex-host.ts';
import {rowsFromFile} from '../../src/session-io.ts';
import {save,load} from '../../src/image.ts';
import {Store} from '../../src/store.ts';
import {patchProvider} from './patch-provider.ts';
import {seed,seedWorkspace,workspaceBytes,hashes,type Call} from './patch-fixture.ts';

const [root,harness,runtime,binary]=process.argv.slice(2);
assert(harness==='pi'||harness==='dsh');
const dir=join(root,'reverse',harness),cwd=join(dir,'workspace'),receiver=join(dir,'codex');
mkdirSync(receiver,{recursive:true});seedWorkspace(cwd);
const pathArg=(path:string)=>harness==='pi'?{path}:{file_path:path};
const plan:Call[]=[{name:'read',args:pathArg('old.txt')},
  {name:'edit',args:{...pathArg('old.txt'),...(harness==='pi'?{edits:[{oldText:'first\nvalue',newText:'first\nleft'},{oldText:'second\nvalue',newText:'second\nright'}]}:{old_string:'value',new_string:'edited',replace_all:true})}},
  {name:'write',args:{...pathArg('notes.txt'),content:'new file\n'}}];
const provider=patchProvider(dir,harness,plan);
const source=await createNativeRuntime({runtime,harness,cwd,resources:join(dir,'resources'),stateRoot:join(dir,'sessions'),providerURL:provider.endpoint});
const store=new Store(join(root,'store'));
const session=source.sessionFile;
let sourceIds:string[]=[];
try{
  await source.prompt('Read, edit and write using this fixture.');
  const snap=await source.snapshot();
  assert.deepEqual(snap.calls.map((c:Call)=>c.name),plan.map(c=>c.name));
  sourceIds=snap.calls.map((c:any)=>c.id);
  assert.deepEqual(snap.results.map((r:any)=>r.isError),[false,false,false]);
  provider.finish();
}finally{await source.dispose();provider.close();}
const image=save(store,{harness,workspace:cwd,session,runtime,ref:'reverse-'+harness}).image;
const sourceFiles=workspaceBytes(cwd);
assert.deepEqual(sourceFiles,hashes({...seed,'old.txt':harness==='pi'?'first\nleft\nsecond\nright\nending\n':seed['old.txt'].replaceAll('value','edited'),'notes.txt':'new file\n'}));
const restored=load(store,image,join(dir,'restored'),'codex');
const native=[...rowsFromFile(restored.session)].filter(row=>row.type==='response_item').map(row=>row.payload);
const calls=native.filter(p=>p.type==='function_call');
const results=native.filter(p=>p.type==='function_call_output');
assert.deepEqual(calls.map(p=>p.name),['exec_command','exec_command','exec_command']);
assert.deepEqual(calls.map(p=>p.call_id),sourceIds);
assert.deepEqual(results.map(p=>p.call_id),sourceIds);
// Re-execute the exact restored argument strings. Reset only this named synthetic fixture.
assert.deepEqual(workspaceBytes(restored.workspace),sourceFiles);
assert(existsSync(join(restored.workspace,'notes.txt')));
rmSync(join(restored.workspace,'notes.txt'));
seedWorkspace(restored.workspace);
const target=patchProvider(receiver,'codex',calls.map(p=>({name:p.name,args:JSON.parse(p.arguments)})));
try{
  // Fresh official runtime keeps the incoming historical result IDs separate from this replay.
  const turn=await runCodexTurn({binary,home:join(receiver,'home'),cwd:restored.workspace,endpoint:target.endpoint,prompt:'Replay imported operations.'});
  const outputs=[...rowsFromFile(turn.session)].filter(row=>row.type==='response_item'&&row.payload.type==='function_call_output').map(row=>row.payload.output);
  assert.equal(outputs.length,3);for(const out of outputs)assert.match(typeof out==='string'?out:JSON.stringify(out),/Process exited with code 0/);
  assert.deepEqual(workspaceBytes(restored.workspace),sourceFiles);target.finish();
  writeFileSync(join(dir,'result.json'),JSON.stringify({harness,sourceTools:plan.map(c=>c.name),receiverTools:calls.map(p=>p.name),callIdsPreserved:true,files:sourceFiles,sourceReturned:provider.results(cwd),receiverReturned:target.results(restored.workspace),sourceRequestSha256:provider.requests,receiverRequestSha256:target.requests},null,2)+'\n');
}finally{target.close();}
