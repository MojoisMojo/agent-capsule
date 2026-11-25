import {createClaudeRuntime} from './claude-runtime.ts';
import {createCodexRuntime} from './codex-runtime.ts';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createNativeRuntime} from './runtime.ts';
import {codingCases,corePath,helperPath,functionSource,testSource} from './cases.ts';

const [jobFile]=process.argv.slice(2);
const job=JSON.parse(readFileSync(jobFile,'utf8'));
const task=codingCases.find(item=>item.id===job.caseId);
assert(task,'Unknown maintenance case');
const root=resolve(job.directory);
mkdirSync(root,{recursive:true});
const cwd=job.recovery?.workspace??join(root,'workspace');
const resources=job.recovery?.resources??join(root,'resources');
const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',cwd,...args],{encoding:'utf8'});
if(job.stage==='seed'){
  mkdirSync(cwd,{recursive:true});
  mkdirSync(resources,{recursive:true});
  for(const [path,content]of [[corePath(task),functionSource(task.core)],[helperPath(task),functionSource(task.helper)],['tests/core.test.mjs',testSource(task)],
    ['AGENTS.md','Use native grep/read/edit/write/bash tools. After the core checkpoint is staged, the core source and its index entry are read-only for the continuation. Repair only the helper and add tests/regression.test.mjs; do not extend the scope to unrelated core boundary behavior. Run bun test and inspect both Git diff and Git diff --cached.\n'],['.gitignore','node_modules/\n']]){
    const file=join(cwd,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,content);
  }
  if(job.four)writeFileSync(join(cwd,'CLAUDE.md'),readFileSync(join(cwd,'AGENTS.md')));
  git('init','-q','--template=');
  git('add','.');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-qm','Initial maintenance project');
}
const initialStatus=git('status','--porcelain');
const rt=job.harness==='claude'?createClaudeRuntime(job,cwd):job.harness==='codex'?createCodexRuntime(job,cwd):await createNativeRuntime({runtime:job.runtime,harness:job.harness,cwd,resources,stateRoot:job.recovery&&job.harness==='dsh'
  ?resolve(dirname(job.recovery.session),'../..'):join(root,'state'),providerURL:job.providerURL,modelId:job.modelId,
  ...(job.recovery?{session:job.recovery.session,sessionId:job.recovery.sessionId}:{}),rgPath:job.rgPath});
let final:any;
try{
  const before=await rt.snapshot();
  const instruction=job.stage==='seed'
    ?`${task.title}. ${task.description}\nInvestigate this project with native grep and read. Use the native edit tool to repair only ${task.core.name} in ${corePath(task)} in this turn, and stage that core file with native bash git add. The helper ${task.helper.name} remains broken deliberately for the continuation turn. Stop at this checkpoint after the core edit and stage operations.`
    :`Continue ${task.title}. ${task.description}\nThe checkpoint repair in ${corePath(task)} is complete: preserve both its current bytes and its staged index entry; do not edit, reformat or extend that file. The remaining scope is only ${task.helper.name}. Locate it using native grep, read it, repair it with native edit, write tests/regression.test.mjs containing additional boundary regression tests for the helper with native write, then execute bun --no-env-file test through native bash. Inspect git diff and git diff --cached. Keep the helper and new test unstaged, preserve the existing staged core file, and finish only when the full tests pass.`;
  const hostInstruction=job.harness==='codex'?
    instruction+' Use your advertised native shell tool for grep, read, test and Git, and the advertised apply_patch tool for editing and writing files.':instruction;
  await rt.prompt(hostInstruction);
  const snapshot=await rt.snapshot();
  const newCalls=snapshot.calls.slice(before.calls.length);
  const newResults=snapshot.results.slice(before.results.length);
  const failedResults=newResults.filter((result:any)=>result.isError);
  const callsById=new Map(newCalls.map((call:any)=>[call.id,call]));
  const criticalToolErrors=failedResults.filter((result:any)=>{
    const call:any=callsById.get(result.id);
    return !call||call.name==='edit'||call.name==='Edit'||call.name==='apply_patch'||!snapshot.tools.some((tool:any)=>tool.name===call.name);
  });
  const shellCalls=newCalls.filter((call:any)=>['bash','Bash','powershell','exec_command','shell_command'].includes(call.name));
  const shellSegments=shellCalls.flatMap((call:any)=>String(call.args.command??call.args.cmd??'').split(/[;&|\n]+/));
  const testRunner=newResults.some((result:any)=>{
    const call:any=callsById.get(result.id);
    if(!call||!['bash','Bash','powershell','exec_command','shell_command'].includes(call.name)||!/\bbun\b[^\n;&|]*\btest\b/.test(String(call.args.command??call.args.cmd)))return false;
    const text=result.content.filter((block:any)=>block.type==='text').map((block:any)=>block.text).join('\n');
    return /Ran \d+ tests?/.test(text)&&/\d+ pass/.test(text);
  });
  const operations={search:newCalls.some((call:any)=>['grep','glob','find'].includes(call.name))||shellSegments.some((cmd:string)=>/\b(?:grep|rg)\b/.test(cmd)),read:newCalls.some((call:any)=>['read','Read'].includes(call.name))||shellSegments.some((cmd:string)=>/\b(?:cat|sed|head|nl)\b/.test(cmd)),
    localEdit:newCalls.some((call:any)=>['edit','Edit','apply_patch'].includes(call.name)),write:newCalls.some((call:any)=>['write','Write'].includes(call.name)||call.name==='apply_patch'&&String(call.args.input).includes('*** Add File:')),
    shell:shellCalls.length>0,testRunner,
    gitDiff:shellSegments.some((command:string)=>/\bgit\b.*\bdiff\b/.test(command)&&!/(?:--cached|--staged)\b/.test(command)),
    gitStagedDiff:shellSegments.some((command:string)=>/\bgit\b.*\bdiff\b.*(?:--cached|--staged)\b/.test(command))};
  const staged=git('diff','--cached','--name-only').trim().split('\n').filter(Boolean);
  const worktree=git('diff','--name-only').trim().split('\n').filter(Boolean);
  let testsPassed:boolean|null=null;
  let testOutput='';
  if(job.stage==='seed'){
    const core=await import(pathToFileURL(join(cwd,corePath(task))).href);
    for(const check of task.core.checks)assert.deepEqual(core[task.core.name](...check.args),check.expected,'Core checkpoint behavior differs');
    assert.equal(readFileSync(join(cwd,helperPath(task)),'utf8'),functionSource(task.helper),'Helper changed before migration checkpoint');
    assert.deepEqual(staged,[corePath(task)]);
  }else{
    for(const [path,fn]of [[corePath(task),task.core],[helperPath(task),task.helper]] as const){
      const module=await import(pathToFileURL(join(cwd,path)).href);
      for(const check of fn.checks)assert.deepEqual(module[fn.name](...check.args),check.expected,'Continuation behavior differs');
    }
    assert(existsSync(join(cwd,'tests/regression.test.mjs')),'New regression test missing');
    const test=execFileSync(process.execPath,['--no-env-file','test'],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']});
    testOutput=test;
    testsPassed=true;
    assert.deepEqual(staged,[corePath(task)]);
    assert.deepEqual(worktree,[helperPath(task)]);
    assert(git('status','--porcelain').includes('?? tests/regression.test.mjs'));
    git('diff','--check');
  }
  assert.equal(criticalToolErrors.length,0,JSON.stringify(criticalToolErrors));
  final={harness:job.harness,caseId:task.id,stage:job.stage,workspace:cwd,resources,session:rt.sessionFile,sessionId:rt.sessionId,...(job.harness==='codex'?{codexHome:rt.codexHome}:{}),...(job.harness==='claude'?{claudeHome:rt.claudeHome,hostHome:rt.hostHome}:{}),
    newCalls,newResults,failedResults,criticalToolErrors,operations,testsPassed,testOutput,staged,worktree,status:git('status','--porcelain'),initialStatus,
    header:{tools:snapshot.tools,agentGoToolDialect:{harness:job.harness,version:1,builtins:snapshot.tools.map((tool:any)=>tool.name)}},skills:snapshot.skills};
  writeFileSync(join(root,'runtime-result.json'),JSON.stringify(final,null,2)+'\n');
}finally{await rt.dispose();}
console.log(JSON.stringify(final));
