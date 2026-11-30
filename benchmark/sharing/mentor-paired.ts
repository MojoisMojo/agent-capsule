import {benchmarkOption} from '../environment.ts';
// A prospective paired comparison loads the same verified template into both variants.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {runSandboxed} from '../../src/sandbox.ts';
import {load} from '../../src/image.ts';
import {Store} from '../../src/store.ts';
import {startHost} from '../domains/host-process.ts';
const sha=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex');
const read=(f:string)=>JSON.parse(readFileSync(f,'utf8'));
const [op,specArg]=process.argv.slice(2);
const spec=read(specArg);
if(op==='worker'){
  const cwd=join(spec.dir,'student');mkdirSync(cwd);
  const prefix='\\documentclass{article}\n\\begin{document}\n\\section{Field report}\nAll specimens were counted independently.\n',suffix='\\end{document}\n';
  const file=join(cwd,'student_paper.tex');writeFileSync(file,prefix+suffix);
  const store=new Store(spec.store);
  const rec=load(store,'workflow',join(spec.dir,'resume'),'dsh',{attach:cwd,onConflict:'fail'});
  assert.equal(readFileSync(file,'utf8'),prefix+suffix);
  const rt=await startHost(join(spec.dir,'host.json'),{harness:'dsh',runtime:spec.dsh,cwd,resources:join(spec.dir,'resources'),stateRoot:resolve(dirname(rec.session),'../..'),providerURL:spec.url,modelId:'deepseek-flash',system:'Assist the author by editing their LaTeX paper with your native file tools.',session:rec.session,sessionId:rec.sessionId});
  try{
    const before=await rt.snapshot();await rt.prompt(spec.task);const after=await rt.snapshot();
    const results=after.results.slice(before.results.length);assert(results.length&&results.every((r:any)=>!r.isError));
    const paper=readFileSync(file,'utf8');assert(paper.startsWith(prefix)&&paper.endsWith(suffix));
    writeFileSync(join(spec.dir,'result.json'),JSON.stringify({image:rec.image,text:paper.slice(prefix.length,-suffix.length).trim(),nativeResults:results.length,studentOriginalPreserved:true}));
  }finally{await rt.dispose();}
}else{
  assert.equal(op,'run');const key=benchmarkOption('API_KEY');assert(key);
  for(const [index,donor] of spec.donors.entries()){
    const source=join(spec.raw,donor),e=read(join(source,'evidence.json'));
    const original=read(join(source,'request-'+e.requests.findIndex((r:any)=>r.phase==='target')+'.json'));
    const task=original.messages.find((m:any)=>m.role==='user'&&typeof m.content==='string'&&m.content.startsWith('Read student_paper.tex and insert one result paragraph')).content;
    for(const variant of index%2?['B','A']:['A','B']){
      const project=spec[variant],dir=join(spec.output,'pair-'+index+'-'+variant);mkdirSync(dir);
      const requests:any[]=[];
      const server=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:120,async fetch(req){
        if(req.method!=='POST'||new URL(req.url).pathname!=='/v1/chat/completions'||requests.length>=24)return new Response(null,{status:404});
        const body=await req.json(),text=JSON.stringify({...body,model:'deepseek-flash',max_tokens:4096,temperature:0,thinking:{type:'disabled'}});
        const n=requests.length; const entry={requestSha256:sha(text),responseSha256:'',status:0};requests.push(entry);
        writeFileSync(join(dir,'request-'+n+'.json'),text);
        const resp=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',headers:{'content-type':'application/json',Authorization:'Bearer '+key},body:text,redirect:'error',signal:AbortSignal.timeout(90000)});
        const answer=await resp.text();entry.status=resp.status;entry.responseSha256=sha(answer);writeFileSync(join(dir,'response-'+n+'.txt'),answer);
        return new Response(answer,{status:resp.status,headers:{'content-type':'text/event-stream'}});
      }});
      try{
        const input=join(dir,'input.json'),store=join(source,'sandbox/recipient-images');
        writeFileSync(input,JSON.stringify({dir,task,store,dsh:spec.dsh,url:server.url.href+'v1'}));
        const proc=await runSandboxed({argv:[process.execPath,'--no-env-file','--no-install',join(project,'benchmark/sharing/mentor-paired.ts'),'worker',input],cwd:dir,read:[project,spec.dsh,store],write:[dir],localNetwork:true,timeoutMs:240000});
        writeFileSync(join(dir,'stderr.txt'),proc.stderr);writeFileSync(join(dir,'stdout.txt'),proc.stdout);
        const result=proc.exitCode?null:read(join(dir,'result.json'));const payload=requests.length?read(join(dir,'request-0.json')):null;
        const facts={variant,index,donor,taskSha256:sha(task),requests,result,exitCode:proc.exitCode,policySha256:proc.backend.policySha256,cuePresent:JSON.stringify(payload).includes(spec.cue),observedTeaching:e.evidenceFromWire.targetTeachingPromptHashes.every((hash:string)=>payload?.messages.some((m:any)=>m.role==='user'&&typeof m.content==='string'&&sha(m.content)===hash))};
        writeFileSync(join(dir,'evidence.json'),JSON.stringify(facts,null,2)+'\n');
        console.log(index,variant,proc.exitCode,result?.text??'incomplete');
      }finally{server.stop(true);}
    }
  }
}
