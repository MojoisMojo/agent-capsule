// Run in a disposable profile with the pinned DSH runtime and mock provider.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
const root=process.env.HOME!,runtime=resolve(process.argv[2]);
const source=(path:string)=>import(pathToFileURL(join(runtime,path)).href);
const {Context}=await source('vendor/cordis/src/index.ts');
const {MockAdapter,textResponse}=await source('packages/core/agent-loop/tests/mock-adapter.ts');
const llm=await source('packages/llm/llm/src/index.ts');
const ctx=new Context();
try{
  await ctx.plugin(llm.default);
  for(const name of ['core/session','session/session-projection','core/system-prompt','core/tools','core/tool-executor-native','core/agent','session/session-persistence-jsonl','core/agent-loop','interaction/commands']){
    const plugin=await source('packages/'+name+'/src/index.ts');
    await ctx.plugin(name==='core/tool-executor-native'?plugin:plugin.default??plugin,
      name==='session/session-persistence-jsonl'?{root:join(root,'.dsh','sessions'),compression:'none'}:name==='core/agent-loop'?{agents:[]}:undefined);
  }
  const adapter=new MockAdapter([textResponse('yes'),textResponse('also')]);
  ctx.llm.registerAdapter(['mock'],adapter);
  const extension=await import(pathToFileURL(resolve(import.meta.dir,'../lib/dsh.js')).href);
  await ctx.plugin(extension);
  const project=join(root,'project');mkdirSync(project,{recursive:true});
  const logs=join(root,'.pi','agent','sessions','--demo--');
  mkdirSync(logs,{recursive:true});
  writeFileSync(join(logs,'p.jsonl'),'{"type":"session","version":3,"id":"test"}\n{"type":"message","id":"1","message":{"role":"user","content":"HIDDEN_DETAIL"}}\n');
  const create=async (id:string)=>(await ctx.agents.create({sessionId:id,meta:{cwd:project},agentOptions:{provider:'mock',model:'fixture-model'}})).agent;
  const agent=await create('history-first');
  const command=await ctx.commands.execute(agent,'/cap recall --local',[],new AbortController().signal);
  const reply=command.result.text;
  assert.equal(command.result.kind,'success');
  assert.equal(adapter.requests.length,0);
  const dir=join(root,'.capsule','history');
  assert(reply.includes(dir));
  async function prompt(testAgent:any){
    testAgent.followup(llm.createUserMessage({content:[{type:'text',text:'Next'}],source:{kind:'user'}}));
    await testAgent.whenIdle();
    return JSON.stringify(adapter.requests.at(-1));
  }
  const a=await prompt(agent);
  assert.equal(adapter.requests.length,1);
  const other=await create('history-second');
  const b=await prompt(other);
  assert.equal(adapter.requests.length,2);
  assert(!b.includes(dir));
  assert(a.includes(dir));assert(!a.includes('HIDDEN_DETAIL'));
  assert(a.includes('lookup'));
  const lookup=await ctx.commands.execute(agent,'/cap history "HIDDEN_DETAIL" --role user',[],new AbortController().signal);
  assert(lookup.result.text.includes('HIDDEN_DETAIL'));
  for(const args of ['export -o local.hcapsule','import local.hcapsule']){
    const result=await ctx.commands.execute(agent,'/cap recall '+args,[],new AbortController().signal);
    assert.equal(result.result.kind,'success',result.result.text);
    assert(!result.result.text.includes('HIDDEN_DETAIL'));
  }
  assert.equal(adapter.requests.length,2);
}finally{await ctx.fiber.dispose();}
