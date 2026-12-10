import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,readFileSync,realpathSync,statfsSync,statSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureSession} from '../../src/adapter.ts';
import {save,load} from '../../src/image.ts';
import {fileBuffers,rowsFromFile} from '../../src/session-io.ts';
import {Store} from '../../src/store.ts';
import {isHarness,type Harness,type ReceiverHarness} from '../../src/harnesses/catalog.ts';

// Opt-in structural validation for private native transcripts. The manifest,
// sources and results stay outside the checkout. This does not call a model and
// must not be reported as live inference or a native compaction operation.
interface Source {id:string;harness:Harness;session:string;workspace:string;runtime?:string;requireCompaction?:boolean}
interface Manifest {output:string;sources:Source[];targets:ReceiverHarness[]}
const manifestPath=process.argv[2];
assert(manifestPath,'Usage: bun benchmark/probes/private-native-sessions.ts /private/manifest.json');
const checkout=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
function outsideCheckout(path:string):string {
  const absolute=resolve(path);
  let ancestor=absolute;
  while(!existsSync(ancestor))ancestor=dirname(ancestor);
  const canonical=resolve(realpathSync(ancestor),relative(ancestor,absolute));
  const rel=relative(checkout,canonical);
  assert(rel==='..'||rel.startsWith('../')||isAbsolute(rel),'Private artifacts must be outside the checkout');
  return absolute;
}
const manifest=JSON.parse(readFileSync(outsideCheckout(manifestPath),'utf8')) as Manifest;
assert(Array.isArray(manifest.sources)&&manifest.sources.length>0,'At least one source is required');
assert(Array.isArray(manifest.targets)&&manifest.targets.length>0,'At least one target is required');
assert(manifest.targets.every(h=>['codex','pi','dsh','claude'].includes(h)),'Unsupported target');
assert(new Set(manifest.sources.map(s=>s.id)).size===manifest.sources.length,'Source ids must be unique');
const output=outsideCheckout(manifest.output);
process.umask(0o077);
mkdirSync(output,{recursive:true,mode:0o700});chmodSync(output,0o700);
function diskGuard() {
  for(const [path,reserve] of [[homedir(),15n*1024n**3n],[tmpdir(),2n*1024n**3n]] as const){
    const fs=statfsSync(path,{bigint:true});
    assert(fs.bavail*fs.bsize>=reserve,'Disk reserve would be violated');
  }
}
function text(content:any):string {
  return typeof content==='string'?content:Array.isArray(content)?content.map(b=>typeof b?.text==='string'?b.text:'').join('\n'):'';
}
function compactions(source:Source):string[] {
  const summaries:string[]=[];
  for(const row of rowsFromFile(source.session)){
    if(source.harness==='pi'&&row.type==='compaction'&&typeof row.summary==='string')summaries.push(row.summary);
    if(source.harness==='codex'&&row.type==='compacted'){
      const payload=row.payload as any;
      if(typeof payload?.message==='string'&&payload.message)summaries.push(payload.message);
      else if(Array.isArray(payload?.replacement_history))summaries.push('');
    }
    if(source.harness==='dsh'&&row.type==='user/message'){
      const data=row.data as any;
      if(data?.source?.kind==='compact-checkpoint')summaries.push(text(data.content));
    }
  }
  return summaries;
}
const records:any[]=[];
let failures=0;
for(const source of manifest.sources){
  assert(/^[a-zA-Z0-9_-]+$/.test(source.id),'Source id must be a simple label');
  assert(isHarness(source.harness),'Unsupported source harness');
  outsideCheckout(source.session);
  assert(statSync(source.session).size<=64*1024*1024,'Select a representative transcript at most 64 MiB');
  diskGuard();
  const summaries=compactions(source);
  assert(!source.requireCompaction||summaries.length>0,'Required native compaction record is missing');
  const hash=createHash('sha256');
  for(const bytes of fileBuffers(source.session))hash.update(bytes);
  const sourceDigest=hash.digest('hex');
  const store=new Store(join(output,source.id,'store'));
  let image:string;
  try{
    image=save(store,{...source,workspaceMode:'none',statCache:false}).image;
    records.push({stage:'save',source:source.id,harness:source.harness,sourceDigest,nativeCompactions:summaries.length,image});
  }catch(error){
    failures++;records.push({stage:'save',source:source.id,error:String(error)});continue;
  }
  for(const target of manifest.targets){
    diskGuard();
    try{
      const restored=load(store,image,join(output,source.id,target),target);
      const captured=captureSession(target,undefined,restored.session);
      const messages=captured.context.messages;
      assert(Array.isArray(messages),'Native view must contain a message array');
      const projected=messages.map(m=>text((m as any)?.content)).join('\n');
      for(const summary of summaries.filter(Boolean)){
        const relocated=summary.split(source.workspace).join(restored.workspace);
        assert(projected.includes(relocated),'Readable native compaction summary was lost');
      }
      records.push({stage:'restore-recapture',source:source.id,target,session:restored.session,
        viewMessages:messages.length,readableSummariesChecked:summaries.filter(Boolean).length,
        sessionBytes:statSync(restored.session).size,recovery:join(output,source.id,target,'recovery.json')});
    }catch(error){failures++;records.push({stage:'restore-recapture',source:source.id,target,error:String(error)});}
  }
}
const report={evidenceTier:'native-reader-structural',liveModelRequests:0,failures,records};
writeFileSync(join(output,'report.json'),JSON.stringify(report,null,2),{mode:0o600});
console.log(JSON.stringify({evidenceTier:report.evidenceTier,sources:manifest.sources.length,targets:manifest.targets.length,failures,reportWritten:true}));
process.exitCode=failures?1:0;
