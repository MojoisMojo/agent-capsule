// Trusted coordinator. Every native host and every CLI runs in srt; the loopback
// provider counts requests between the two saved checkpoints.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {provider,type Trial} from '../../benchmark/relay/provider.ts';
import {codingCases,nativeCall,replayPlan} from '../../benchmark/native-coding/cases.ts';
import {codexPlan} from '../../benchmark/native-coding/codex-runtime.ts';
import {runSandboxed} from '../../src/sandbox.ts';
import {put,json,sha} from './record.ts';
const [root,pi,dsh,codex]=process.argv.slice(2).map(s=>resolve(s));
const project=resolve(import.meta.dir,'../..'),task=codingCases.find(c=>c.id==='slug')!;
const routes={codex,pi,dsh};const backend=provider('replay','scripted-native-provider');mkdirSync(root,{recursive:true});
const rg=(await import(pathToFileURL(join(dsh,'packages/fs/tool-fs-search/node_modules/@vscode/ripgrep/lib/index.js')).href)).rgPath;
const policies:any[]=[];
async function run(label:string,args:string[],net=false,env:Record<string,string>={}){
  const r=await runSandboxed({cwd:root,argv:[process.execPath,...args],read:[root,project,pi,dsh,codex,...(process.platform==='darwin'?['/etc']:[])],
    write:[root],localNetwork:net,env:{PATH:[dirname(rg),dirname(process.execPath),'/usr/local/bin','/usr/bin','/bin','/usr/sbin','/sbin'].join(':'),...env},timeoutMs:180000});
  put(join(root,label+'.srt.json'),r);assert.equal(r.exitCode,0,r.stderr);policies.push({stage:label,backend:r.backend.name,policySha256:r.backend.policySha256});return r.stdout;
}
const cli=async(label:string,cmd:string,env:Record<string,string>={})=>JSON.parse(await run(label,[join(import.meta.dir,'invoke.ts'),root,join(project,'src/cli.ts'),label,cmd],false,env));
const legs:any[]=[],hops:any[]=[];let rec,previousGit;
try{
  for(const [i,h] of (['codex','pi','dsh'] as const).entries()){
    const leg=join(root,h);mkdirSync(leg);
    const stage=i===0?'seed':'continue';
    const verify='bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat';
    const plan=i===2?[nativeCall(h as 'dsh','bash',{command:verify}),'Tests and Git status verified.']:h==='codex'?codexPlan(task,stage):replayPlan(task,h,stage);
    const trial:Trial={directory:leg,plan,requests:[],responses:[],calls:[],errors:[]};const id=randomUUID();backend.trials.set(id,trial);
    const job={caseId:task.id,harness:h,stage,directory:leg,runtime:routes[h],recovery:rec,rgPath:rg,providerURL:backend.url+id+'/v1',modelId:'native-coding-fixture',expectedGit:previousGit};
    const spec=join(leg,'job.json');put(spec,job);
    const worker=i===0?'relay/seed-worker.ts':i===2?'relay/verify-worker.ts':'native-coding/worker.ts';
    await run('leg-'+i,[...(h==='codex'?[]:['--tsconfig-override',join(routes[h],'tsconfig.json')]),join(project,'benchmark',worker),spec],true);
    const raw=readFileSync(join(leg,'runtime-result.json'));const result=JSON.parse(raw.toString());
    assert(trial.calls.length&&trial.calls.every(c=>c.schemaValid));assert.equal(trial.errors.length,0);assert(result.newResults.every((c:any)=>!c.isError));
    if(i)assert(JSON.stringify(trial.requests[0]).includes('Stop at this checkpoint'));
    if(i===2)assert(JSON.stringify(trial.requests[0]).includes('The remaining scope is only'));
    previousGit=JSON.parse(await run('git-'+i,[join(project,'benchmark/relay/git-proof.ts'),result.workspace]));
    legs.push({harness:h,calls:result.newCalls,results:result.newResults,testsPassed:result.testsPassed??null,receipt:sha(raw)});
    if(i===2)break;
    const target=i===0?'pi':'dsh',name=i===0?'seed':'next',count=backend.requestCount();
    await cli('save-'+h,'agent-go save --harness '+h+' --runtime "$RUNTIME" --session "$SESSION" --workspace "$WORKSPACE" --resources "$RESOURCES" --store cas --ref '+name+(i?' --parent seed':''),{RUNTIME:routes[h],SESSION:result.session,WORKSPACE:result.workspace,RESOURCES:result.resources});
    const hop=await cli('migrate-'+target,'agent-go migrate '+name+' --store cas --to peer --into to-'+target+' --target '+target);
    rec=hop.output.restored;assert.deepEqual(JSON.parse(await run('restored-git-'+i,[join(project,'benchmark/relay/git-proof.ts'),rec.workspace])),previousGit);
    assert.equal(backend.requestCount(),count);hops.push({...hop,migrationModelCalls:backend.requestCount()-count});
  }
  put(join(root,'hero-recording.json'),{legs,hops,providerRequests:backend.requestCount(),externalRequests:0,policies});
}finally{backend.stop();}
