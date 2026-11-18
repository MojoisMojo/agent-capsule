// Independent promotion gate for the measured Codex composite-patch profile.
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {cases,digest,expected,hashes,seed,type Fixture} from './patch-fixture.ts';

const hex=(value:unknown)=>assert.match(String(value),/^[a-f0-9]{64}$/);
function actual(output:any,id:string){
  assert.equal(output.id,id);
  assert.equal(typeof output.body,'string');
  assert.doesNotMatch(output.body,/\/(?:Users|home)\/[^\s]+|Bearer [A-Za-z0-9_-]{15}/);
  hex(output.sha256);
  if(!output.body.includes('<WORKSPACE>'))assert.equal(output.sha256,digest(output.body));
}
export function validatePatchEvidence(record:any,project:string){
  assert.equal(record.schema,1);
  const run=record.current,last=record.attempts.at(-1);
  assert(record.attempts.some((a:any)=>a.stages.some((s:any)=>s.exitCode!==0)));
  assert.equal(last.name,record.latest);
  assert.equal(digest(JSON.stringify(run,null,2)+'\n'),last.reportSha256);
  assert.deepEqual(run.stages.map((s:any)=>[s.harness,s.stage,s.exitCode,s.sandbox,s.timeout]),[
    ['codex','patch-host',0,'srt',false],['pi','patch-host',0,'srt',false],['dsh','patch-host',0,'srt',false],
    ['pi','patch-reverse',0,'srt',false],['dsh','patch-reverse',0,'srt',false]]);
  for(const stage of run.stages){hex(stage.policySha256);assert.equal(stage.sandboxVersion,'0.0.83');}
  assert.equal(run.mode,'native-host deterministic replay');assert.equal(run.externalModelCalls,0);
  assert.equal(run.runtime.codex,'0.135.0');hex(run.runtime.codexBinarySha256);
  assert.equal(run.runtime.pi.revision,'90ed3e3b14b58c48193a467e4d5af035570ce56d');
  assert.equal(run.runtime.dsh.revision,'39163dd30f703a79079e2d2446545cff3c453738');
  const files=readdirSync(join(project,'src')).filter(f=>f.endsWith('.ts')).map(f=>'src/'+f)
    .concat(['benchmark/probes/codex-host.ts','benchmark/native-coding/runtime.ts','benchmark/native-coding/schema.ts',
      ...['fixture','host','provider','reverse'].map(name=>'benchmark/codex/patch-'+name+'.ts'),'benchmark/codex/patch.ts']).sort();
  assert.deepEqual(Object.keys(run.sourceSha256).sort(),files);
  for(const file of files)assert.equal(digest(readFileSync(join(project,file))),run.sourceSha256[file],'Source drift: '+file);
  assert.deepEqual(run.scenarios.map((s:any)=>s.name),Object.keys(cases));
  for(const {hosts,name} of run.scenarios){
    assert.deepEqual(Object.keys(hosts).sort(),['codex','dsh','pi']);
    for(const harness of ['pi','dsh','codex']){
      const row=hosts[harness];
      assert.equal(row.harness,harness);assert.equal(row.scenario,name);
      assert.deepEqual(row.files,hashes(expected(name as Fixture)));
      assert.equal(row.failed,name!=='composite');
      assert.equal(row.requestSha256.length,2);row.requestSha256.forEach(hex);
      assert.equal(row.returned.length,1);actual(row.returned[0],'patch-1');
      const body=row.returned[0].body;
      if(harness==='codex'){
        assert.equal(row.id,'patch-1');
        assert.equal(digest(JSON.stringify([{type:'text',text:body}])),row.normalizedOutputSha256);
        assert.match(body,name==='composite'?/A nested\/greeting.txt\nM nested\/new.txt\nD delete.txt/:name==='partial'?/Exit code: 1[\s\S]*blocked\/child.txt/:/apply_patch verification failed/);
      }else{
        assert.equal(row.tool,'bash');assert.equal(row.history.calls,1);assert.equal(row.history.results,1);
        assert.equal(row.history.idMatched,true);assert.equal(row.history.originalError,row.failed);
        assert.equal(row.history.originalOutputSha256,hosts.codex.outputSha256);
        assert.match(body,name==='composite'?/^\(no output\)$/:name==='partial'?/EEXIST/:/Missing edit context/);
      }
    }
  }
  assert.deepEqual(run.reverse.map((r:any)=>r.harness),['pi','dsh']);
  for(const row of run.reverse){
    assert.equal(row.callIdsPreserved,true);
    assert.deepEqual(row.sourceTools,['read','edit','write']);assert.deepEqual(row.receiverTools,Array(3).fill('exec_command'));
    const old=row.harness==='pi'?'first\nleft\nsecond\nright\nending\n':seed['old.txt'].replaceAll('value','edited');
    assert.deepEqual(row.files,hashes({...seed,'old.txt':old,'notes.txt':'new file\n'}));
    for(const returned of [row.sourceReturned,row.receiverReturned]){
      assert.equal(returned.length,3);
      returned.forEach((output:any,i:number)=>actual(output,'patch-'+(i+1)));
    }
    row.receiverReturned.forEach((o:any)=>assert.match(o.body,/Process exited with code 0/));
    for(const requests of [row.sourceRequestSha256,row.receiverRequestSha256]){
      assert.equal(requests.length,4);requests.forEach(hex);
    }
  }
}
