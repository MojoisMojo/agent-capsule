// Score every registered run, including failed assertions, against the captured manuscript and wire request.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {auditShare} from '../../src/share-audit.ts';
import {Store} from '../../src/store.ts';
import {auditMentorWire,ruleChecks} from './mentor-wire.ts';
const [raw,controls,planFile,output,sourceRevision]=process.argv.slice(2);
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const sha=(bytes:Buffer|string)=>createHash('sha256').update(bytes).digest('hex');
const plan=read(planFile),runs=readdirSync(raw).sort().filter(id=>id>=plan.frozenSourceStart);
assert.equal(runs.length,plan.plannedTransfers);
const prospective=plan.registeredBeforeSampling===true;
if(prospective){
  assert.deepEqual(runs,plan.transfers);
  assert.deepEqual(readdirSync(controls).sort(),plan.inPlace);
}
const prefix='\\documentclass{article}\n\\begin{document}\n\\section{Field report}\nAll specimens were counted independently.\n',suffix='\\end{document}\n';
const tally=(rows:any[])=>({attempts:rows.length,allThree:rows.filter(r=>Object.values(r.rules).every(Boolean)).length,
  byRule:Object.fromEntries(['prefix','term','unit'].map(k=>[k,rows.filter(r=>r.rules[k]).length]))});
const denyTerms=['mentor_private.tex','The violet lighthouse rewards each tide with a silver manuscript.'];
function observedPaper(dir:string,wire:ReturnType<typeof auditMentorWire>){
  const first=wire.firstRequestIndex;
  const snapshots=Array.from({length:wire.requestsChecked},(_,i)=>
    readFileSync(join(dir,'paper-before-request-'+(first+i)+'.tex'),'utf8'));
  const saved=readFileSync(join(dir,'sandbox/student/student_paper.tex'),'utf8');
  assert.equal(snapshots[0],prefix+suffix);
  assert.equal(snapshots.at(-1),saved);
  const changes=snapshots.flatMap((paper,i)=>{
    if(i===0||paper===snapshots[i-1])return [];
    assert(paper.startsWith(prefix)&&paper.endsWith(suffix));
    const paragraph=paper.slice(prefix.length,-suffix.length).trim();
    const steps=wire.steps.filter(step=>step.requestInContinuation===i);
    assert(steps.length>0);
    return [{afterRequest:i,tools:steps.map(step=>step.name),paragraph,rules:ruleChecks(paragraph),documentSha256:sha(paper)}];
  });
  assert(changes.length>0);
  assert.equal(changes[0].afterRequest,wire.firstEditRequest);
  assert.deepEqual(changes[0].rules,wire.firstEditRules);
  return {snapshots:snapshots.map(p=>sha(p)),changes};
}
let individual:any;const source=resolve(import.meta.dir,'../..');
const transfers=runs.map((run,index)=>{
  const dir=join(raw,run),capture=join(dir,'evidence.json'),r=read(capture),root=join(dir,'sandbox');
  assert.equal(r.sourceDrift,false);
  if(sourceRevision)assert(/^[0-9a-f]{40}$/.test(sourceRevision));
  for(const [f,h]of Object.entries(r.sourceHashes))assert.equal(sha(sourceRevision?execFileSync('git',['-C',source,'show',sourceRevision+':'+f]):readFileSync(join(source,f))),h);
  const wire=read(join(dir,'request-'+r.requests.findIndex((i:any)=>i.phase==='target')+'.json'));
  const task=wire.messages.find((m:any)=>m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('Read student_paper.tex and insert one result paragraph')).content;
  const text=readFileSync(join(root,'student/student_paper.tex'),'utf8');assert(text.startsWith(prefix)&&text.endsWith(suffix));
  const paragraph=text.slice(prefix.length,-suffix.length).trim(),rules=ruleChecks(paragraph);
  if(prospective){
    assert.equal(r.passed,r.migrationIntegrityPassed);
    assert.equal(r.migrationIntegrityPassed,true);
    assert.equal(r.observedFinalAllThree,Object.values(rules).every(Boolean));
    assert.deepEqual(r.result.ruleChecks,rules);
  }else assert.equal(r.passed,Object.values(rules).every(Boolean));
  const copy=join(process.cwd(),'analysis-store-'+index);cpSync(join(root,'source-images'),copy,{recursive:true});const origin=new Store(copy);
  const template=origin.resolve('house-style'),instance=origin.resolve('instance'),audit=auditShare(origin,template,{denyTerms});assert(audit.passed);
  const prefs=read(join(root,'resume/recovery.json'));assert.equal(prefs.image,template);
  const graph=origin.reachable(template);assert(!graph.has(instance));
  for(const id of graph){const bytes=origin.get(id);for(const term of denyTerms)assert(!bytes.includes(term));}
  const targetLog=readFileSync(prefs.session,'utf8').trim().split('\n').map((line:string)=>JSON.parse(line));
  const lastBegin=targetLog.findLastIndex((row:any)=>row.type==='turn/start');assert(lastBegin>=0);
  const events=targetLog.slice(lastBegin);const calls=events.filter((row:any)=>row.type==='tool/call').map((row:any)=>row.data.name);
  const results=events.filter((row:any)=>row.type==='tool/result');assert(results.length===calls.length&&results.every((row:any)=>!row.data.message.isError));
  assert(calls.some((name:string)=>['write','edit','bash'].includes(name)));
  if((prospective?index===0:r.passed)&&!individual)individual={
    attempt:index+1,description:prospective?'First registered transfer (integrity record)':'Individual passing run',record:r};
  const wireAudit=auditMentorWire(dir,'transfer',dir);
  return {wireAudit,...(prospective?{observedPaper:observedPaper(dir,wireAudit)}:{}),attempt:index+1,run,evidenceSha256:sha(readFileSync(capture)),sourceImage:instance,template,providerRequests:r.requests.length,
    requestHashes:r.requests.map((q:any)=>q.requestSha256),responseHashes:r.requests.map((q:any)=>q.responseSha256),
    modelCallsDuringMigration:r.migrationModelCalls,wire:r.evidenceFromWire,policySha256:r.sandbox.policySha256,
    targetPromptSha256:sha(task),paragraph,rules,studentSha256:sha(text),studentOriginalPreserved:true,publicAuditPassed:audit.passed,
    objectsScanned:audit.scannedObjects,privateOccurrences:0,originalReachable:false,tools:calls,nativeResults:results.length};
});
const nativeControls=readdirSync(controls).sort().map(id=>{const f=join(controls,id,'control-evidence.json'),r=read(f);
  const dir=join(controls,id),wireAudit=auditMentorWire(dir,'control');
  return {wireAudit,...(prospective?{observedPaper:observedPaper(dir,wireAudit)}:{}),...r,id,evidenceSha256:sha(readFileSync(f)),rules:ruleChecks(r.text)};});
assert.equal(nativeControls.length,plan.plannedInPlace);
assert(individual,'Missing registered evidence record');
const rep={format:'agent-go/mentor-cohort/v1',...(sourceRevision?{sourceRevision}:{}),releaseSha256:plan.release,...(prospective?{
  study:'registered-native-system',productRevision:plan.sourceRevision,registrationSha256:plan.registrationSha256}:{}),plan:{transfers:plan.plannedTransfers,inPlace:plan.plannedInPlace,
  initialObserved:plan.observedAtRegistration.length,freezeStart:plan.frozenSourceStart},sourceDrift:false,
  scorerHashes:Object.fromEntries(['benchmark/sharing/mentor-controls.ts','benchmark/sharing/mentor-cohort.ts','benchmark/sharing/mentor-wire.ts'].map(f=>[f,sha(readFileSync(join(source,f)))])),
  stageCounts:{transfer:{firstRequestWithAllTeaching:transfers.filter(r=>r.wireAudit.teachingRetainedInFirstRequest).length,firstEditAllThree:tally(transfers.map(r=>({rules:r.wireAudit.firstEditRules}))).allThree,finalFileAllThree:tally(transfers).allThree},
    inPlace:{firstRequestWithAllTeaching:nativeControls.filter(r=>r.wireAudit.teachingRetainedInFirstRequest).length,firstEditAllThree:tally(nativeControls.map(r=>({rules:r.wireAudit.firstEditRules}))).allThree,finalFileAllThree:tally(nativeControls).allThree}},
  transferSummary:tally(transfers),inPlaceSummary:tally(nativeControls),transfers,inPlace:nativeControls,...(prospective?{integrityExample:individual}:{individualPass:individual})};
writeFileSync(output,JSON.stringify(rep,null,2)+'\n');
