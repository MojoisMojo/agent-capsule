import assert from 'node:assert/strict';

const hosts=['claude','codex','pi','dsh'];
const digest=/^[0-9a-f]{64}$/;

/** Validate the registered unit of evidence: one real case on each route. */
export function checkFourHostCoding(proof:any) {
  assert.equal(proof.version,1);
  assert.equal(proof.scope,'macOS x64');
  assert(digest.test(proof.runtime['cli.js']) && digest.test(proof.archiveSha256));
  for(const [mode,cohort] of [['replay',proof.replay],['live',proof.live]] as const){
    const live=mode==='live',targets=live?hosts.filter(h=>h!=='claude'):hosts;
    assert.equal(cohort.sourceDrift,false);
    assert(digest.test(cohort.reportSha256));
    assert.equal(cohort.cases.length,live?1:10);
    assert.equal(new Set(cohort.cases.map((task:any)=>task.id)).size,cohort.cases.length);
    let calls=0;
    for(const task of cohort.cases){
      const expected=new Set(hosts.flatMap(from=>targets.map(to=>from+'>'+to)));
      const seedRoots=new Map<string,string>();
      for(const r of task.routes){
        assert(expected.delete(r.from+'>'+r.to),'Missing, duplicate or extraneous harness route');
        assert.equal(r.externalTarget,live);
        assert(digest.test(r.image) && digest.test(r.requestLog) && digest.test(r.nativeResult));
        assert(digest.test(r.schemaReceipt));
        if(r.to==='claude')assert(digest.test(r.officialProcess),'Claude requires the official CLI process receipt');
        assert.equal(r.inPlacePayload,r.from===r.to?true:null);
        assert(r.firstCalls>0 && r.requests>=2);
        assert.equal(r.staged.length,1);assert.equal(r.worktree.length,1);
        assert.notDeepEqual(r.staged,r.worktree);
        assert(!seedRoots.has(r.from)||seedRoots.get(r.from)===r.image);
        seedRoots.set(r.from,r.image);calls+=r.firstCalls;
      }
      assert.equal(expected.size,0);
    }
    assert.equal(calls,cohort.legalFirstCalls);
    assert.equal(cohort.passed,cohort.cases.length*hosts.length*targets.length);
    assert.equal(cohort.migrationCalls,0);
    if(live)assert(cohort.externalCalls>0 && cohort.anthropicPaid===false);
    else assert.equal(cohort.externalCalls,0);
  }
  assert.deepEqual(proof.relay.map((r:any)=>r.host),['claude','codex','pi','dsh']);
  for(const leg of proof.relay)assert(digest.test(leg.image));
  for(const profile of ['legacy','tasks']){
    const observed=proof.failover[profile];
    assert.deepEqual(Object.keys(observed).sort(),['codex','dsh','pi']);
    for(const target of Object.values(observed) as any[]){
      assert.deepEqual(target.statuses,['completed','pending']);
      assert(digest.test(target.recoverySha256));
    }
  }
  assert.deepEqual(proof.protocolStatuses,[200,400,400,400]);
}
