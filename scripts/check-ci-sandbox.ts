// Fail before the test suite when the runner cannot start the actual sandbox.
import {accessSync,constants,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {SandboxManager} from '@anthropic-ai/sandbox-runtime';
import {runSandboxed,sandboxToolPath} from '../src/sandbox.ts';

export const requiredTools=['bash','git','node','python3','ps','which','tar','rg',
  ...(process.platform==='linux'?['bwrap','socat']:process.platform==='darwin'?['sandbox-exec']:[])];
export function checkPrerequisites(){
  const report=SandboxManager.checkDependencies();
  const errors=new Set(report.errors);
  for(const tool of requiredTools)if(!Bun.which(tool,{PATH:process.env.PATH}))
    errors.add(tool==='rg'?'ripgrep (rg) not found':'Required CI command not found: '+tool);
  if(process.platform==='linux'){
    const runtime=dirname(fileURLToPath(import.meta.resolve('@anthropic-ai/sandbox-runtime')));
    try{accessSync(resolve(runtime,'../vendor/seccomp',process.arch,'apply-seccomp'),constants.X_OK);}
    catch{errors.add('Bundled SRT seccomp executable unavailable for linux-'+process.arch);}
  }
  if(!['linux','darwin'].includes(process.platform))errors.add('Unsupported CI sandbox platform');
  return {platform:process.platform,arch:process.arch,tools:requiredTools,errors:[...errors],warnings:report.warnings};
}
if(import.meta.main){
  const node=Bun.which('node');
  process.env.PATH=sandboxToolPath(node?[dirname(node)]:[]);
  const report=checkPrerequisites();
  console.log(JSON.stringify(report,null,2));
  if(report.errors.length)process.exit(1);
  const temporary=mkdtempSync(join(tmpdir(),'capsule-ci-preflight-'));
  try{
    const result=await runSandboxed({argv:[process.execPath,'--no-env-file','-e','console.log("capsule-sandbox-ready")'],
      cwd:temporary,read:[temporary],write:[temporary],env:{PATH:process.env.PATH},timeoutMs:15000});
    if(result.exitCode!==0||result.stdout.trim()!=='capsule-sandbox-ready')
      throw new Error('CI sandbox launch preflight failed: '+result.stderr);
    console.log('Actual SRT sandbox launch passed.');
  }finally{rmSync(temporary,{recursive:true,force:true});}
}
