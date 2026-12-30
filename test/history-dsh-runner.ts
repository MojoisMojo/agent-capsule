// Run in a disposable profile with the pinned DSH runtime and mock provider.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
const root=process.env.HOME!,runtime=resolve(process.argv[2]);
const source=(path:string)=>import(pathToFileURL(join(runtime,path)).href);
const {Context}=await source('vendor/cordis/src/index.ts');
const {MockAdapter,textResponse,toolCallResponse}=await source('packages/core/agent-loop/tests/mock-adapter.ts');
const llm=await source('packages/llm/llm/src/index.ts');
const ctx=new Context();
try{
  await ctx.plugin(llm.default);
  for(const name of ['core/session','session/session-projection','core/system-prompt','core/tools','core/tool-executor-native','core/agent','session/session-persistence-jsonl','core/agent-loop','interaction/commands']){
    const plugin=await source('packages/'+name+'/src/index.ts');
    await ctx.plugin(name==='core/tool-executor-native'?plugin:plugin.default??plugin,
      name==='session/session-persistence-jsonl'?{root:join(root,'.dsh','sessions'),compression:'none'}:name==='core/agent-loop'?{agents:[]}:undefined);
  }
  const adapter=new MockAdapter([
    textResponse('yes'),textResponse('also'),textResponse('waiting'),
    toolCallResponse('load-capsule','skill',{name:'capsule'}),textResponse('ready'),
  ]);
  ctx.llm.registerAdapter(['mock'],adapter);
  const extension=await import(pathToFileURL(resolve(import.meta.dir,'../lib/dsh.js')).href);
  const plugin=await ctx.plugin(extension);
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
  async function prompt(testAgent:any,text='Next'){
    testAgent.followup(llm.createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}));
    await testAgent.whenIdle();
    return JSON.stringify(adapter.requests.at(-1));
  }
  const a=await prompt(agent);
  assert.equal(adapter.requests.length,1);
  const other=await create('history-second');
  const b=await prompt(other);
  assert.equal(adapter.requests.length,2);
  const guide='skills/agent-capsule/recall/README.md';
  assert(b.includes('lib/cli.js') && b.includes(guide));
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

  // The optional registry may be mounted after Capsule. Check the actual
  // catalog in a fresh model request as well as what the skill loader reads.
  const {provideWorkingDirectoryFixture}=await source('packages/test-support/agent-loop-testkit/src/working-directory-fixture.ts');
  provideWorkingDirectoryFixture(ctx,project);
  await ctx.plugin((await source('packages/skill/skill/src/index.ts')).default);
  const waiting=await prompt(await create('registry-only'));
  assert(waiting.includes(guide) && !waiting.includes('available_skills'));
  await ctx.plugin(await source('packages/skill/tool-skill/src/index.ts'));
  assert.deepEqual((await ctx.skills.list()).map((item:{name:string})=>item.name),['capsule']);
  const skill=await ctx.skills.get('capsule');
  assert.equal(skill?.invocation.modelInvocable,true);
  assert.equal(skill.invocation.userInvocable,false);
  assert(skill.content.includes('lib/cli.js'));
  assert(skill.content.includes('recall --list-hosts --json'));
  assert(!skill.content.includes('~/.capsule/bin/cap'));
  const loaded=await prompt(await create('fresh-skill'),'用 cap 帮我汇总所有机器上的聊天记录，如果机器太多让我选择并确认。');
  const first=JSON.stringify(adapter.requests.at(-2));
  assert(first.includes('available_skills') && first.includes(skill.description));
  assert(!first.includes('recall/README.md') && !first.includes('HIDDEN_DETAIL'));
  assert(!first.includes('recall --list-hosts --json'));
  assert(loaded.includes('skill_content') && loaded.includes('recall --list-hosts --json'));
  // The model must get the same one-shot approval rule with either loader.
  for(const instructions of [b,waiting,loaded]){
    assert(instructions.includes('ask_user_question') && instructions.includes('multi_select: true'));
    assert(instructions.includes('sandbox_permissions') && instructions.includes('justification'));
    assert(instructions.includes('ENOENT on mkdir'));
    assert(instructions.includes('exact same command') && instructions.includes('--list-id'));
    assert(instructions.includes('unavailable, declined or cancelled, explain and stop'));
    assert(!instructions.includes('/cap recall --local'));
  }
  await plugin.dispose();
  assert.equal(await ctx.skills.get('capsule'),undefined);
}finally{await ctx.fiber.dispose();}
