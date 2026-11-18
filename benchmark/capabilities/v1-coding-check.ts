import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {codingCases,corePath,helperPath} from '../native-coding/cases.ts';
const hosts=['codex','dsh','pi'];
const digest=(s:unknown)=>assert(typeof s==='string' && /^[0-9a-f]{64}$/.test(s),'Missing SHA-256 receipt');
const operations=['search','read','localEdit','write','shell','testRunner','gitDiff','gitStagedDiff'];
export function validateThreeHarness(e:any,root:string) {
  assert.equal(e.profile,'three-harness-native-coding-v1');
  const expectedSources=['src','benchmark/native-coding'].flatMap(dir=>readdirSync(join(root,dir)).filter(f=>f.endsWith('.ts')).map(f=>dir+'/'+f)).concat('benchmark/probes/codex-host.ts').sort();
  for(const mode of ['replay','live']){
    const r=e[mode];assert.equal(r.mode,mode);assert.equal(r.sourceDrift,false);assert.equal(r.platform,'darwin-x64');
    assert.equal(r.harnesses.pi.revision,'90ed3e3b14b58c48193a467e4d5af035570ce56d');
    assert.equal(r.harnesses.dsh.revision,'39163dd30f703a79079e2d2446545cff3c453738');
    assert.deepEqual(r.harnesses.codex,{version:'0.135.0',binarySha256:'891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692'});
    assert.deepEqual(Object.keys(r.sourceHashes).sort(),expectedSources);
    for(const file of expectedSources)assert.equal(r.sourceHashes[file],createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),'Coding source drift '+file);
    assert.equal(r.customTools,0);assert.equal(r.summary.errors,0);
    if(mode==='live'){assert.equal(r.model,'deepseek-flash');assert(r.modelRequests>=18);}else assert.equal(r.modelRequests,0);
    assert.equal(r.sandbox.backend,'srt');assert.equal(r.sandbox.version,'0.0.83');
    assert(r.sandbox.harnessProcessesIsolated&&!r.sandbox.caseEnvironmentContainsCredentials);
    assert(r.sandbox.policies.length>=r.routes.length*2);
    for(const policy of r.sandbox.policies){assert.equal(policy.exitCode,0);assert.equal(policy.timedOut,false);digest(policy.policySha256);}
    const selected=mode==='live'?codingCases.filter(t=>t.id==='slug'):codingCases;
    const expected=new Set(selected.flatMap(t=>hosts.flatMap(a=>hosts.map(b=>[t.id,a,b].join('/')))));
    let calls=0;
    for(const row of r.routes) {
      assert(expected.delete([row.case,row.from,row.to].join('/')),'Unexpected or duplicate native route');
      const task=selected.find(t=>t.id===row.case)!;
      assert(row.passed && row.testsPassed && row.gitStateMatchesBaseline);
      assert(row.requests>=2 && row.first>0 && row.calls>=row.first);
      assert.equal(row.legalFirst,row.first);assert.equal(row.legal,row.calls);
      assert.deepEqual(Object.keys(row.operations).sort(),[...operations].sort());
      for(const op of operations)assert.equal(row.operations[op],true,'Missing coding operation '+op);
      assert.equal(row.nativeCalls.length,row.calls);assert(!row.nativeCalls.includes('project_io'));
      assert(row.nativeCalls.some((n:string)=>row.to==='codex'?n==='apply_patch':n==='edit'));
      assert.equal(row.unknownTools,0);assert.equal(row.criticalToolErrors,0);assert.equal(row.migrationModelCalls,0);
      assert.equal(row.nextModelViewEqual,row.from===row.to?true:null);
      assert.deepEqual(row.staged,[corePath(task)]);assert.deepEqual(row.worktree,[helperPath(task)]);
      digest(row.image);calls+=row.first;
      for(const receipt of [row.sourceReceipt,row.receiverReceipt]){
        assert.deepEqual(Object.keys(receipt).sort(),['call-audit','http-requests','http-responses','runtime-result']);
        Object.values(receipt).forEach(digest);
      }
    }
    assert.equal(expected.size,0,'Missing direction or coding case');assert.equal(r.summary.firstToolCalls,calls);assert.equal(r.summary.legalFirstToolCalls,calls);
    assert.equal(r.summary.passedRoutes,selected.length*9);
    digest(r.rawReportSha256);assert(e.attempts.some((a:any)=>a.runId===r.runId&&a.sha256===r.rawReportSha256));
  }
  for(const a of e.attempts)digest(a.sha256);
  for(const sha of Object.values(e.launcherLogs))digest(sha);
}
