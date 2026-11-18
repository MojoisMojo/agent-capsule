// Trusted coordinator only. All harnesses, generated commands and migration run under srt.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {runSandboxed} from '../../src/sandbox.ts';
import {cases,digest} from './patch-fixture.ts';

const project=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const args=process.argv.slice(2).map(p=>resolve(p));
assert.equal(args.length,4,'usage: bun benchmark/codex/patch.ts OUTPUT PI-CHECKOUT DSH-CHECKOUT CODEX-BINARY');
const [output,pi,dsh,codex]=args;
assert(relative(project,output).startsWith('..'+sep),'Keep raw requests outside the product checkout');
mkdirSync(output,{recursive:true});
const root=mkdtempSync(join(output,'run-'));
const sources=readdirSync(join(project,'src')).filter(f=>f.endsWith('.ts')).map(f=>'src/'+f)
  .concat(['benchmark/probes/codex-host.ts','benchmark/native-coding/runtime.ts','benchmark/native-coding/schema.ts',
    ...['fixture','host','provider','reverse'].map(name=>'benchmark/codex/patch-'+name+'.ts'),'benchmark/codex/patch.ts']).sort();
function pin(checkout:string,expected:string){
  const git=(args:string[])=>execFileSync('git',['-C',checkout,...args],{encoding:'utf8'}).trim();
  const revision=git(['rev-parse','HEAD']);assert.equal(revision,expected);
  const changes=git(['diff','--name-only','HEAD']);
  if(changes)assert.deepEqual(changes.split('\n'),['package.json'],'Expected pinned runtime sources');
  return {revision,packageJsonSha256:digest(readFileSync(join(checkout,'package.json'))),changedTrackedFiles:changes?changes.split('\n'):[]};
}
const evidence={format:1,mode:'native-host deterministic replay',externalModelCalls:0,platform:process.platform,arch:process.arch,
  runtime:{pi:pin(pi,'90ed3e3b14b58c48193a467e4d5af035570ce56d'),dsh:pin(dsh,'39163dd30f703a79079e2d2446545cff3c453738'),codex:'0.135.0',codexBinarySha256:digest(readFileSync(codex))},
  sourceSha256:Object.fromEntries(sources.map(file=>[file,digest(readFileSync(join(project,file)))])),
  stages:[] as object[],scenarios:[] as object[],reverse:[] as object[]};
const persist=()=>writeFileSync(join(root,'report.json'),JSON.stringify(evidence,null,2)+'\n');
console.log('Raw captures:',root);
for(const [stage,harness,runtime] of [['patch-host','codex',codex],['patch-host','pi',pi],['patch-host','dsh',dsh],['patch-reverse','pi',pi],['patch-reverse','dsh',dsh]]){
  const worker=join(project,'benchmark/codex',stage+'.ts');
  const argv=[process.execPath,...(harness==='dsh'?['--tsconfig-override',join(dsh,'tsconfig.json')]:[]),worker,root,harness,runtime,codex];
  const result=await runSandboxed({argv,cwd:root,read:[root,project,pi,dsh,codex,'/etc'],write:[root],timeoutMs:120_000,localNetwork:true});
  writeFileSync(join(root,stage+'-'+harness+'.log'),result.stdout+result.stderr);
  evidence.stages.push({stage,harness,exitCode:result.exitCode,timeout:result.timedOut,sandbox:result.backend.name,sandboxVersion:result.backend.version,policySha256:result.backend.policySha256});persist();
  if(result.exitCode!==0){console.error(result.stderr.slice(-3500));process.exitCode=1;break;}
  if(stage==='patch-reverse')evidence.reverse.push(JSON.parse(readFileSync(join(root,'reverse',harness,'result.json'),'utf8')));
}
for(const name of Object.keys(cases)){
  const rows:Record<string,any>={};
  for(const harness of ['codex','pi','dsh']){
    const file=join(root,name,harness,'result.json');
    if(existsSync(file))rows[harness]=JSON.parse(readFileSync(file,'utf8'));
  }
  evidence.scenarios.push({name,hosts:rows});
}
persist();
