// Invoke via scripts/sandbox-test.ts --local-network --read /etc --read DIR --write OUTPUT.
// No API credential is loaded. All responses are a versioned local fixture.
import {execFileSync} from 'node:child_process';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {runCodexTurn,codexSse} from './codex-host.ts';
import {Store} from '../../src/store.ts';
import {save,load} from '../../src/image.ts';
import {CODEX_VERSION} from '../../src/codex-rollout.ts';

const [binaryArg,outputArg]=process.argv.slice(2);
if(!binaryArg||!outputArg)throw new Error('Supply the pinned official Codex binary and a new fixture directory');
const binary=resolve(binaryArg),root=resolve(outputArg);
mkdirSync(root,{recursive:false});
const cwd=join(root,'workspace'),home=join(root,'home');
mkdirSync(cwd);mkdirSync(home);
execFileSync('git',['init','--quiet',cwd],{env:{...process.env,HOME:home,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}});
writeFileSync(join(cwd,'AGENTS.md'),'Always sign the test summary with the exact term SAPPHIRE.\n');
let stage='seed';
const requests:Record<string,any[]>={};
const sha=(v:string)=>createHash('sha256').update(v).digest('hex');
const server=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req) {
  const body=await req.json();
  const calls=requests[stage]??=[];calls.push(body);requests[stage]=calls;
  writeFileSync(join(root,stage+'-http-'+calls.length+'.json'),JSON.stringify(body)+'\n',{mode:0o600});
  const item=calls.length===1 ?
    stage==='seed'?{type:'custom_tool_call',id:'ctc-seed',call_id:'call_seed',name:'apply_patch',input:'*** Begin Patch\n*** Add File: source.txt\n+SAPPHIRE\n*** End Patch'}
      :{type:'function_call',id:'fc-verify',call_id:'call_verify',name:'exec_command',arguments:JSON.stringify({cmd:'cat source.txt > verified.txt'})}
    :{type:'message',id:'msg-fixture',role:'assistant',content:[{type:'output_text',text:'Verified SAPPHIRE.'}]};
  return codexSse(item,calls.length);
}});
const endpoint='http://127.0.0.1:'+server.port+'/v1';
try {
  const seeded=await runCodexTurn({binary,home,cwd,endpoint,prompt:'Create source.txt containing the project signing term.'});
  assert(JSON.stringify(requests.seed[0]).includes('Always sign the test summary'),'Project AGENTS.md did not reach Codex');
  assert.equal(readFileSync(join(cwd,'source.txt'),'utf8'),'SAPPHIRE\n');
  const store=new Store(join(root,'store'));
  const checkpoint=save(store,{harness:'codex',runtime:'',workspace:cwd,session:seeded.session,ref:'seed'});
  const recovery=load(store,'seed',join(root,'recovered'),'codex');
  const controlled=load(store,'seed',join(root,'controlled'),'codex');
  assert.equal(Object.values(requests).flat().length,2);
  const prompt='Use the native shell to verify source.txt and record its contents in verified.txt.';
  const results:any={};
  for(const [phase,workdir,state] of [['source',cwd,home],['receiver',recovery.workspace,recovery.codexHome!],['controlled',controlled.workspace,controlled.codexHome!]]){
    stage=phase;
    if(phase==='controlled')writeFileSync(join(state,'installation_id'),readFileSync(join(home,'installation_id')));
    assert(!existsSync(join(workdir,'verified.txt')));
    const result=await runCodexTurn({binary,home:state,cwd:workdir,endpoint,resume:seeded.id,prompt});
    assert.equal(readFileSync(join(workdir,'verified.txt'),'utf8'),'SAPPHIRE\n');
    assert.equal(result.id,seeded.id);
    const body=JSON.stringify(requests[stage][0]).replaceAll(workdir,'$WORKSPACE').replaceAll(state,'$CODEX_HOME');
    const normalized=JSON.parse(body);
    results[phase]={request:sha(JSON.stringify(normalized)),view:sha(JSON.stringify(Object.fromEntries(Object.entries(normalized).filter(([key])=>key!=='client_metadata')))),
      toolCalled:'exec_command',workspaceResult:'SAPPHIRE',requests:requests[phase].length};
  }
  const project=resolve(import.meta.dir,'../..');
  const sourceFiles=['src/adapter.ts','src/harnesses/codex/calls.ts','src/harnesses/codex/patch.ts','src/codex-rollout.ts','src/migration/conversion/stream.ts','src/migration/conversion/dialect.ts','src/image.ts',
    'src/harnesses/formats.ts','src/paths.ts','src/session-io.ts','src/tool-dialects.ts','benchmark/probes/codex-host.ts','benchmark/probes/codex-equivalence.ts'];
  const sourceHashes=Object.fromEntries(sourceFiles.map(file=>[file,createHash('sha256').update(readFileSync(join(project,file))).digest('hex')]));
  const report={version:1,sourceHashes,system:{os:process.platform,arch:process.arch},projectInstructionsObserved:true,codexVersion:CODEX_VERSION,image:checkpoint.image,raw:results,
    installationIndependentModelView:results.source.view===results.receiver.view,controlledFullRequestEqual:results.source.request===results.controlled.request,
    independentFullRequestEqual:results.source.request===results.receiver.request,migrationRequests:0,modelInference:false};
  writeFileSync(join(root,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
  assert(report.installationIndependentModelView);
  assert(report.controlledFullRequestEqual);
}finally{server.stop(true);}
