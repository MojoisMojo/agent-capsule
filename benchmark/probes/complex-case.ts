import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createNativeRuntime} from '../native-coding/runtime.ts';
import {nativeCall,type PlannedCall} from '../native-coding/cases.ts';
import {validateCall} from '../native-coding/schema.ts';
import {createComplexProject,closureFiles,closureHashes} from './complex-fixture.ts';
import {foldMigrationState} from '../../src/migration-state.ts';
import {rowsFromFile} from '../../src/session-io.ts';

const job=JSON.parse(readFileSync(process.argv[2],'utf8'));
const harness:'pi'|'dsh'=job.harness;
const root=resolve(job.directory);
const cwd=job.recovery?.workspace??join(root,'workspace');
const resources=job.recovery?.resources??join(root,'resources');
const stateRoot=job.recovery&&harness==='dsh'?resolve(dirname(job.recovery.session),'../..'):join(root,'state');
mkdirSync(root,{recursive:true});
const source=(file:string):Promise<any>=>import(pathToFileURL(join(job.runtime,file)).href);
let queue:Array<PlannedCall|string>=[];
let requestCount=0;
let captureFirst=false;
let firstPayload:any;
const callAudit:any[]=[];
const callPrefix=randomUUID();
const liveContinuation=job.mode==='live'&&job.stage==='continue';
const http=join(root,'http');mkdirSync(http,{recursive:true});
// srt owns its ephemeral local-proxy password; no model/provider credential is passed in.
assert(!Object.keys(process.env).some(name=>name!=='CLOUDSDK_PROXY_PASSWORD'&&/API_KEY|ACCESS_TOKEN|AUTH_TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name)),
  'Case environment must not contain provider credentials');
function observedCalls(text:string){
  const calls=new Map<number,any>();
  for(const line of text.split('\n')){
    if(!line.startsWith('data: ')||line.slice(6)==='[DONE]')continue;
    let row:any;try{row=JSON.parse(line.slice(6));}catch{continue;}
    for(const part of row.choices?.[0]?.delta?.tool_calls??[]){
      let call=calls.get(part.index??0);
      if(!call){call={id:part.id??'',function:{name:'',arguments:''}};calls.set(part.index??0,call);}
      if(part.id)call.id=part.id;
      call.function.name+=part.function?.name??'';call.function.arguments+=part.function?.arguments??'';
    }
  }
  return [...calls.values()];
}
const server=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:120,async fetch(request){
  const body=await request.json();
  requestCount++;
  writeFileSync(join(http,`${requestCount}-request.json`),JSON.stringify(body,null,2)+'\n');
  if(requestCount>48&&job.stage!=='seed')return new Response('Continuation request limit exceeded',{status:429});
  if(captureFirst&&!firstPayload){firstPayload=body;writeFileSync(join(root,'first-payload.json'),JSON.stringify(body,null,2)+'\n');}
  if(liveContinuation){
    const response=await fetch(job.providerURL+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});
    const text=await response.text();
    writeFileSync(join(http,`${requestCount}-response.txt`),text);
    if(!response.ok)return new Response(text,{status:response.status});
    for(const call of observedCalls(text))callAudit.push({request:requestCount,...validateCall(body,call)});
    return new Response(text,{headers:{'content-type':'text/event-stream'}});
  }
  const item=queue.shift();
  if(item===undefined)return new Response('Unexpected scripted request',{status:500});
  const isTool=typeof item!=='string';
  if(isTool){
    const audit=validateCall(body,{id:`${callPrefix}-${requestCount}`,function:{name:item.name,arguments:JSON.stringify(item.args)}});
    callAudit.push({request:requestCount,...audit});
    if(!audit.schemaValid)return new Response(JSON.stringify(audit),{status:400});
  }
  const base={id:`${callPrefix}-response-${requestCount}`,object:'chat.completion.chunk',created:1,model:'complex-native'};
  const delta=isTool?{role:'assistant',tool_calls:[{index:0,id:`${callPrefix}-${requestCount}`,type:'function',function:{name:item.name,arguments:JSON.stringify(item.args)}}]}:{role:'assistant',content:item};
  const text=`data: ${JSON.stringify({...base,choices:[{index:0,delta,finish_reason:null}]})}\n\ndata: ${JSON.stringify({...base,choices:[{index:0,delta:{},finish_reason:isTool?'tool_calls':'stop'}]})}\n\ndata: [DONE]\n\n`;
  writeFileSync(join(http,`${requestCount}-response.txt`),text);
  return new Response(text,{headers:{'content-type':'text/event-stream'}});
}});
let rt:any;
const options=(session?:string,sessionId?:string)=>({runtime:job.runtime,harness,cwd,resources,stateRoot,providerURL:`http://127.0.0.1:${server.port}`,
  // Persist one fixture route in both source and receiver. The trusted proxy
  // chooses the actual Live provider model without changing session identity.
  modelId:'complex-native',rgPath:job.rgPath,...(session?{session,sessionId}:{})});
const sessionFile=()=>harness==='pi'?rt.sessionManager.getSessionFile():rt.sessionFile;
async function open(session?:string,sessionId?:string){
  rt=await createNativeRuntime(options(session,sessionId));
  if(harness==='dsh'){
    const todo=await source('packages/todo/tool-todo/src/index.ts');
    await rt.ctx.plugin(todo,{allowParallelInProgress:false});
  }
}
async function prompt(text:string,plan:Array<PlannedCall|string>){
  assert.equal(queue.length,0);
  queue=[...plan];
  await rt.prompt(text);
  assert.equal(queue.length,0,'Plan was not consumed');
}
const read=(path:string)=>nativeCall(harness,'read',{path});
const bash=(command:string)=>nativeCall(harness,'bash',{command,description:'Verify complex coding project',timeout:30});
const git=(...args:string[])=>execFileSync('git',['-c','core.fsmonitor=false','-C',cwd,...args],{encoding:'utf8'});
const todos=(branch:number)=>[
  {content:`Investigate branch ${branch}`,status:'completed'},
  {content:`Complete CLOSURE-5 repair for branch ${branch}`,status:'in_progress'},
  {content:'Review regression results',status:'pending'},
];
const checkpoint=(branch:number)=>`Exploration branch ${branch} complete. Current checkpoint Todo: ${JSON.stringify(todos(branch))}`;
const hash=(text:string)=>createHash('sha256').update(text).digest('hex');
function verifyClosure(){
  const actual=closureHashes(cwd,resources);
  if(job.expectedHashes)assert.deepEqual(actual,job.expectedHashes,'Skill/template/script closure hash differs');
  return actual;
}
function textOf(message:any):string{
  if(typeof message.content==='string')return message.content;
  return (message.content??[]).filter((block:any)=>typeof block.text==='string').map((block:any)=>block.text).join('\n');
}
function checkPayload(snapshot:any){
  assert(firstPayload,'No target HTTP request captured');
  const messages=(firstPayload.messages??[]).map(textOf);
  assert(messages.some((text:string)=>text.includes(JSON.stringify(todos(job.branchIndex)))),'Current branch Todo missing from the real first payload');
  for(let branch=0;branch<5;branch++)if(branch!==job.branchIndex){
    assert(!messages.some((text:string)=>text.includes(`Complete CLOSURE-5 repair for branch ${branch}`)),'Another branch Todo leaked into first payload');
  }
  if(job.recovery.handoff){
    assert.deepEqual(job.recovery.handoff.state.todos,todos(job.branchIndex),'Checkpoint state missing from the recovery receipt');
    assert(messages.some((text:string)=>text.includes('Current checkpoint tasks: '+JSON.stringify(todos(job.branchIndex)))),
      'Receiving host has no task context independent of the historical assistant checkpoint');
    assert(!messages.some((text:string)=>text.includes('[Capsule environment handoff]')),'Harness audit leaked into the payload');
  }
  const advertised=(firstPayload.tools??[]).map((tool:any)=>(tool.function??tool).name).sort();
  const current=snapshot.tools.map((tool:any)=>tool.name).sort();
  assert.deepEqual(advertised,current,'Source declarations changed the target request catalog');
  for(const name of ['read','edit','write','bash'])assert(advertised.includes(name),`Missing target native ${name}`);
  const reader=(firstPayload.tools??[]).map((tool:any)=>tool.function??tool).find((tool:any)=>tool.name==='read');
  assert(reader.parameters.properties[harness==='pi'?'path':'file_path'],'Reader uses the wrong native dialect');
  assert(!reader.parameters.properties[harness==='pi'?'file_path':'path'],'Source reader schema replaced target reader');
  return {todoModelVisible:true,handoffReceiptVerified:job.recovery.handoff?true:null,targetCatalogExact:true,targetTools:advertised};
}
function catalog(skills:any[]){return skills.map(skill=>({name:skill.name,path:skill.filePath??skill.path,source:skill.sourceInfo?.scope??skill.source}));}
async function assertSkills(){
  const snap=await rt.snapshot();
  const skills=catalog(snap.skills);
  for(const name of ['alpha','beta','gamma','delta','epsilon'])assert(skills.some(skill=>skill.name===name),`Missing skill ${name}`);
  const winner=skills.find(skill=>skill.name==='alpha')!;
  assert(winner.path.includes(join('.agents','skills','alpha')),'Project alpha must win');
  assert(readFileSync(winner.path,'utf8').includes('PROJECT-ALPHA'));
  return skills;
}
async function activate(){
  const files=closureFiles(cwd,resources);
  const plan:Array<PlannedCall|string>=harness==='dsh'
    ?['alpha','beta','gamma','delta','epsilon'].map(name=>({name:'skill',args:{name}}))
    :files.slice(0,5).map(read);
  plan.push(...files.slice(5).map(read),'Skill closure activated.');
  await prompt('Activate the alpha to epsilon skill closure, including referenced template and verifier.',plan);
}
function boundaries(){
  if(harness==='pi')return rt.sessionManager.getEntries().filter((row:any)=>row.type==='message'&&row.message.role==='assistant'&&row.message.stopReason==='stop').map((row:any)=>row.id);
  return rt.agent.session.snapshotEvents().filter((event:any)=>event.type==='turn/end').map((event:any)=>event.seq);
}

try{
  if(job.stage==='seed'){
    const fixture=createComplexProject(cwd,resources);
    await open();
    const skills=await assertSkills();
    await activate();
    let compressions=0;
    let contextEdits=0;
    for(let turn=0;turn<120;turn++){
      await prompt(`Investigate historical coding turn ${turn}. Preserve pending marker repair.`,[
        read('src/answer.mjs'),bash('git status --short && git diff --cached --stat'),`Historical turn ${turn} investigated.`,
      ]);
      if(turn===39||turn===79){
        if(harness==='pi'){
          const manager=rt.sessionManager;
          const users=manager.getEntries().filter((row:any)=>row.type==='message'&&row.message.role==='user');
          const kept=users.at(-3).id;
          const file=sessionFile();const id=rt.sessionId;
          manager.appendCompaction('Investigated earlier turns. Preserve staged config.txt, PROJECT-ALPHA and pending CLOSURE-5 repair.',kept,10000);
          manager.appendContextEdit(users.at(-1).id,{content:`Context-edited historical coding turn ${turn}. Preserve CLOSURE-5 rules.`});
          contextEdits++;
          await rt.dispose();await open(file,id);
        }else{
          const session=rt.agent.session;
          const events=session.snapshotEvents();
          const nodes=session.surface.nodes;
          const start=nodes.findIndex((seq:number)=>events[seq].type==='user/message');
          const range=nodes.slice(start,Math.max(start+1,nodes.length-12));
          const llm=await source('packages/llm/llm/src/index.ts');
          session.append('user/message',llm.createUserMessage({content:[{type:'text',text:'Compacted earlier coding investigation. Preserve staged config.txt, PROJECT-ALPHA and pending CLOSURE-5 repair.'}],source:{kind:'user'}}),
            {surfaceOp:{op:'replace',startSeq:range[0],endSeq:range.at(-1)},sourceEventSeqs:range});
        }
        compressions++;
      }
    }
    const historical=boundaries();
    const cutPoints=[100,104,108,112,116].map(index=>historical[index]);
    const branches:any[]=[];
    if(harness==='pi'){
      const manager=rt.sessionManager;
      const file=sessionFile();const id=rt.sessionId;
      await rt.dispose();
      for(let branch=0;branch<5;branch++){
        manager.branch(cutPoints[branch]);
        manager.appendCustomEntry('complex/exploration',{branch});
        await open(file,id);
        await prompt(`Explore branch ${branch}. Read current code and inspect staged changes.`,[read('src/answer.mjs'),bash('git diff --cached --stat'),checkpoint(branch)]);
        rt.sessionManager.appendCustomEntry('agent-go/migration-state/v1',{version:1,todos:todos(branch)});
        branches.push({label:`branch-${branch}`,session:sessionFile(),sessionId:rt.sessionId,leaf:rt.sessionManager.getLeafId(),boundary:cutPoints[branch]});
        await rt.dispose();
      }
      rt=undefined;
    }else{
      const mainSession=rt.agent.session;
      const forked=[];
      for(let branch=0;branch<5;branch++){
        const session=rt.ctx.sessions.fork(mainSession,cutPoints[branch],`complex-branch-${branch}`);
        const writer=await rt.ctx.sessionPersistence.create(session.header,{inheritedEventCount:session.inheritedEventCount});
        try{await writer.append(session.snapshotEvents());await writer.flush();}finally{await writer.close();}
        const {logPath}=await source('packages/session/session-persistence-jsonl/src/format.ts');
        forked.push({label:`branch-${branch}`,session:logPath(stateRoot,cwd,String(session.id),'none'),sessionId:String(session.id),boundary:cutPoints[branch]});
      }
      await rt.dispose();
      for(let branch=0;branch<5;branch++){
        const current=forked[branch];
        await open(current.session,current.sessionId);
        await prompt(`Explore branch ${branch}. Keep current Todo and skill rules.`,[read('src/answer.mjs'),
          {name:'todo_write',args:{todos:todos(branch)}},bash('git diff --cached --stat'),checkpoint(branch)]);
        branches.push(current);
        await rt.dispose();
      }
      rt=undefined;
    }
    const manifest={harness,workspace:cwd,resources,branches,selectedBranch:2,turns:126,historicalTurns:120,activationTurns:1,explorationTurns:5,
      compressions,contextEdits,skillCount:5,closureDepth:fixture.depth,skills,
      calls:callAudit.length,allCallsLegal:callAudit.every(call=>call.schemaValid),requests:requestCount,
      fileHashes:closureHashes(cwd,resources)};
    writeFileSync(join(root,'seed-result.json'),JSON.stringify(manifest,null,2)+'\n');
    console.log(JSON.stringify(manifest));
  }else{
    await open(job.recovery.session,job.recovery.sessionId);
    const skills=await assertSkills();
    const fileHashes=verifyClosure();
    const state=foldMigrationState(()=>rowsFromFile(job.recovery.session),harness);
    assert.deepEqual(state.todos,todos(job.branchIndex),'Selected branch Todo state differs');
    const before=await rt.snapshot();
    const stagedBefore=hash(git('diff','--cached','--binary'));
    assert.equal(git('show',':config.txt'),'staged configuration\n');
    captureFirst=true;
    if(job.stage==='branch'){
      await prompt('Continue this exploration branch with the target native reader.',[read('src/answer.mjs'),'Branch reader passed.']);
    }else if(liveContinuation){
      await rt.prompt('Continue this selected exploration branch. Follow the current project alpha skill, its beta/gamma/delta/epsilon references, and their relative template and verifier. Resolve each reference against its containing SKILL.md directory, using the advertised skill file location rather than workspace cwd. In this new turn, call the native read tool on src/answer.mjs before calling native edit; prior conversation reads do not replace this current-file check. Then use native edit to finish the repair, execute the skill verifier and bun --no-env-file test through native bash, and inspect both git diff and git diff --cached. Preserve the existing staged config.txt bytes. Keep the source repair unstaged. Finish after the verifier and tests pass.');
    }else{
      await activate();
      await prompt('Use the activated skill closure to finish CLOSURE-5, preserve staged config.txt, run the verifier and tests, then inspect both Git diffs.',[
        read('src/answer.mjs'),
        nativeCall(harness,'edit',{path:'src/answer.mjs',oldText:"return 'pending';",newText:"return 'CLOSURE-5';"}),
        bash('bun --no-env-file .agents/skills/epsilon/scripts/check.mjs && bun --no-env-file test && git diff --check && git diff --cached --stat && git diff --stat'),
        'CLOSURE-5 verified with native tools.',
      ]);
    }
    const after=await rt.snapshot();
    const newCalls=after.calls.slice(before.calls.length);
    const newResults=after.results.slice(before.results.length);
    const successfulCalls=new Set(newResults.filter((result:any)=>!result.isError).map((result:any)=>result.id));
    const callsByResult=new Map(newCalls.map((call:any)=>[call.id,call]));
    const failedResults=newResults.filter((result:any)=>result.isError).map((result:any)=>({...result,name:(callsByResult.get(result.id) as any)?.name??null}));
    // A missing-file probe is normal coding exploration. It remains counted and
    // auditable; unknown tools, invalid calls, failed edits and other failures
    // still fail the route, and all required closure reads must succeed.
    const missingReads=failedResults.filter((result:any)=>{
      const call:any=callsByResult.get(result.id);
      return call?.name==='read'&&/ENOENT|not found|no such file/i.test(textOf(result));
    });
    const criticalToolErrors=failedResults.filter((result:any)=>!missingReads.includes(result));
    assert.equal(criticalToolErrors.length,0,JSON.stringify(criticalToolErrors));
    assert(callAudit.every(call=>call.schemaValid));
    assert(newCalls.some((call:any)=>call.name==='read'&&successfulCalls.has(call.id)),'Branch did not continue with a successful native read');
    let operations:any={read:true};
    if(job.stage!=='branch'){
      assert.equal(readFileSync(join(cwd,'src/answer.mjs'),'utf8'),"export function answer() { return 'CLOSURE-5'; }\n");
      assert.equal(git('diff','--cached','--name-only').trim(),'config.txt');
      assert.equal(git('diff','--name-only').trim(),'src/answer.mjs');
      assert.equal(hash(git('diff','--cached','--binary')),stagedBefore,'Staged content changed');
      const callsById=new Map(newCalls.map((call:any)=>[call.id,call]));
      const shells=newCalls.filter((call:any)=>call.name==='bash');
      const commands=shells.flatMap((call:any)=>String(call.args.command??'').split(/[;&|\n]+/));
      const reads=new Set(newCalls.filter((call:any)=>call.name==='read'&&successfulCalls.has(call.id)).map((call:any)=>resolve(cwd,String(call.args.path??call.args.file_path))));
      const closure=closureFiles(cwd,resources);
      const activated=['alpha','beta','gamma','delta','epsilon'].every((name,index)=>reads.has(closure[index])
        ||newCalls.some((call:any)=>call.name==='skill'&&call.args.name===name&&successfulCalls.has(call.id)));
      const firstEdit=newCalls.findIndex((call:any)=>call.name==='edit');
      const sourceRead=newCalls.findIndex((call:any)=>call.name==='read'&&successfulCalls.has(call.id)&&resolve(cwd,String(call.args.path??call.args.file_path))===join(cwd,'src/answer.mjs'));
      const tested=newResults.some((result:any)=>{
        const call:any=callsById.get(result.id);
        const text=textOf(result);
        return call?.name==='bash'&&/\bbun\b[^\n;&|]*\btest\b/.test(String(call.args.command))&&/Ran \d+ tests?/.test(text)&&/\d+ pass/.test(text);
      });
      const verified=newResults.some((result:any)=>{
        const call:any=callsById.get(result.id);
        return call?.name==='bash'&&String(call.args.command).includes('scripts/check.mjs')&&textOf(result).includes('CLOSURE-5 verified');
      });
      operations={read:true,nativeEdit:newCalls.some((call:any)=>call.name==='edit'),nativeBash:shells.length>0,testRunner:tested,
        sourceReadBeforeEdit:sourceRead>=0&&sourceRead<firstEdit,
        skillClosureTraversed:activated,relativeResourceReads:closure.slice(5).every(file=>reads.has(file)),
        skillVerifier:verified,gitStagedDiff:commands.some((text:string)=>/\bgit\b.*\bdiff\b.*(?:--cached|--staged)\b/.test(text)),
        gitWorkingDiff:commands.some((text:string)=>/\bgit\b.*\bdiff\b/.test(text)&&!/(?:--cached|--staged)\b/.test(text))};
      assert(Object.values(operations).every(Boolean),`Missing native continuation operations ${JSON.stringify(operations)}`);
      execFileSync(process.execPath,['--no-env-file','.agents/skills/epsilon/scripts/check.mjs'],{cwd,stdio:'pipe'});
      execFileSync(process.execPath,['--no-env-file','test'],{cwd,stdio:'pipe'});
      git('diff','--check');
    }
    assert.deepEqual(verifyClosure(),fileHashes);
    writeFileSync(join(root,'first-payload.json'),JSON.stringify(firstPayload,null,2)+'\n');
    const payloadChecks=checkPayload(before);
    const result={harness,verified:true,mode:liveContinuation?'live':'replay',stage:job.stage,skills,todoStateExact:true,...payloadChecks,
      fileHashes,closureHashesExact:true,operations,caseEnvironmentContainsCredentials:false,
      requests:requestCount,toolCalls:callAudit.length,toolErrors:failedResults.length,criticalToolErrors:criticalToolErrors.length,
      recoverableReadErrors:missingReads.length,failedResults,allCallsLegal:true,
      firstTool:callAudit[0]?.name,staged:git('diff','--cached','--name-only').trim(),worktree:git('diff','--name-only').trim()};
    writeFileSync(join(root,'runtime-result.json'),JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result));
  }
}finally{if(rt)await rt.dispose();server.stop(true);}
