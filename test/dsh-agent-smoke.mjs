// After bun run build, run with Node and an isolated npm install of @deepseek-ai/dsh:
// node test/dsh-agent-smoke.mjs <install-directory>/node_modules
import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

if (process.argv[2] !== '--child') {
  assert(process.argv[2], 'Expected DSH node_modules directory');
  const root=mkdtempSync(join(tmpdir(),'capsule-agent-'));
  try {
    const modules=join(root,'node_modules');
    mkdirSync(modules);
    symlinkSync(resolve(process.argv[2],'@deepseek-ai'),join(modules,'@deepseek-ai'),'junction');
    const repo=resolve(import.meta.dirname,'..');
    for(const name of Object.keys(JSON.parse(readFileSync(join(repo,'package.json'),'utf8')).dependencies)){
      const target=join(modules,name);
      mkdirSync(dirname(target),{recursive:true});
      symlinkSync(join(repo,'node_modules',name),target,'junction');
    }
    cpSync(join(repo,'lib'),join(root,'lib'),{recursive:true});
    cpSync(import.meta.filename,join(root,'run.mjs'));
    writeFileSync(join(root,'package.json'),'{"type":"module"}');
    const child=spawnSync(process.execPath,['run.mjs','--child'],{
      cwd:root,stdio:'inherit',timeout:30000,
      env:{...process.env,HOME:root,DSH_HOME:join(root,'dsh'),CAPSULE_HOME:join(root,'capsule')},
    });
    if(child.error)throw child.error;
    assert.equal(child.status,0);
  } finally {rmSync(root,{recursive:true,force:true});}
} else {
  await run();
}

async function run(){
  const {Context}=await import('@deepseek-ai/cordis');
  const llm=await import('@deepseek-ai/dsh-llm');
  const plugin=await import('./lib/dsh.js');
  const ctx=new Context();
  const modern=existsSync('node_modules/@deepseek-ai/dsh-session-store');
  const services=['llm',modern?'session-store':'session','session-projection','system-prompt','tools',
    ...(modern?['tool-registry-native','session-data-persisted']:['tool-executor-native']),
    'agent','session-persistence-jsonl','agent-loop','commands'];
  for(const name of services){
    const service=await import('@deepseek-ai/dsh-'+name);
    const options=name==='session-persistence-jsonl'?{root:join(process.env.DSH_HOME,'sessions'),compression:'none'}:
      name==='agent-loop'?{agents:[]}:undefined;
    await ctx.plugin(service.default??service,options);
  }
  await ctx.plugin(plugin);
  await ctx.start?.();
  let requests=0;
  class Adapter extends llm.LlmAdapter {
    async resolveModel(provider,model){return {provider,id:model,name:model};}
    async *stream(){
      requests++;
      yield {type:'block-start',index:0,blockType:'text'};
      yield {type:'text-delta',index:0,text:'Ready'};
      yield {type:'block-end',index:0,block:{type:'text',text:'Ready'}};
      yield {type:'usage',usage:{inputTokens:10,outputTokens:5}};
      yield {type:'finish',reason:{kind:'stop'}};
    }
  }
  ctx.llm.registerAdapter(['mock'],new Adapter());
  const cwd=resolve('source');
  mkdirSync(cwd);
  const {agent}=await ctx.agents.create({sessionId:'agent-source',meta:{cwd},agentOptions:{provider:'mock',model:'fixture'}});
  async function prompt(target,text){
    target.followup(llm.createUserMessage({content:[{type:'text',text}],source:{kind:'user'}}));
    await target.whenIdle();
    const end=target.session.snapshotEvents().at(-1);
    assert.equal(end.type,'turn/end');
    assert.equal(end.data.reason.kind,'completed');
  }
  async function command(line){
    const {result}=await ctx.commands.execute(agent,line,[],new AbortController().signal);
    assert.equal(result.kind,'success',result.text);
    assert.equal(requests,1,'slash command called the model');
    return result.text;
  }
  await prompt(agent,'Prepare.');
  assert.match(await command('/cap save -t agent-source'),/Saved image agent-source/);
  await command('/cap load agent-source restored');
  const {sessionId}=JSON.parse(readFileSync(join(cwd,'restored/agent-go-session.json'),'utf8'));
  assert.notEqual(sessionId,agent.id);
  await prompt(ctx.agents.get(sessionId),'Continue.');
  assert.equal(requests,2);
  await ctx.fiber.dispose();
  function cli(...args){
    const result=spawnSync(process.execPath,['lib/cli.js',...args,'--json'],{cwd:process.cwd(),encoding:'utf8',timeout:15000});
    assert.equal(result.status,0,result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  }
  const listed=cli('sessions','--harness','dsh','--workspace',cwd);
  const source=listed.sessions.find(row=>row.id==='agent-source');
  assert.equal(source?.status,'ready',JSON.stringify(listed.sessions));
  const saved=cli('save','--harness','dsh','--workspace',cwd,'agent-source','-w','none','-t','offline-source');
  assert.equal(saved.result?.image?.length??saved.image?.length,64);
  console.log('DSH agent save, load, continuation and offline discovery/save passed');
}
