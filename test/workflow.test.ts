import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {convertSessionRows} from '../src/migration/conversion/stream.ts';
import {legacyTemplate} from '../scripts/legacy-template.ts';
import {load,saveCaptureRecords} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {operations} from '../src/native-operations.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {projectChat} from '../src/save-chat.ts';
import {nativeBytes} from '../src/native-objects.ts';
import type {Json,RecordValue} from '../src/types.ts';

const paths:string[]=[];
afterEach(()=>{for(const root of paths.splice(0))rmSync(root,{recursive:true,force:true});});
const put=(path:string,content:string)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,content);};
const skill=(name:string,body:string)=>'---\nname: '+name+'\ndescription: Skill for reviewing a paper.\n---\n'+body;
function fixture(){
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'workflow-'));paths.push(root);
  const workspace=join(root,'mentor'),resources=join(root,'material'),student=join(root,'student'),store=new Store(join(root,'store'));
  put(join(workspace,'AGENTS.md'),'Review the evidence.');
  put(join(workspace,'mentor_private.tex'),'PRIVATE-DRAFT');
  put(join(workspace,'assets','macros.sty'),'style');
  put(join(workspace,'.pi/skills/reviewer/SKILL.md'),skill('reviewer','Project reviewer '+workspace+'/AGENTS.md'));
  put(join(resources,'skills/reviewer/SKILL.md'),skill('reviewer','RESOURCE-SHADOWED'));
  put(join(resources,'skills/citations/SKILL.md'),skill('citations','Use resources/example.txt'));
  put(join(resources,'skills/citations/resources/example.txt'),'Citation example');
  put(join(student,'student_paper.tex'),'STUDENT-CONTENT');
  const user=(content:string)=>({role:'user',content});
  const assistant=(text:string)=>({role:'assistant',content:[{type:'text',text}]});
  const message=(id:string,parentId:string|null,message:Json)=>({type:'message',id,parentId,timestamp:'2000-01-01T00:00:00Z',message});
  const header={type:'session',version:3,id:'mentor',cwd:workspace,timestamp:'2000-01-01T00:00:00Z'};
  const native:RecordValue[]=[header,message('u',null,user('PRIVATE-OLD-INSTRUCTION')),message('a','u',assistant('Good.')),
    {type:'context_edit',id:'edit',parentId:'a',targetId:'u',replacement:{content:'Apply the writing rules.'}},
    message('skip-u','edit',user('PRIVATE-DEBUG')),message('skip-a','skip-u',assistant('PRIVATE-REPLY')),
    {type:'compaction',id:'compact',parentId:'skip-a',summary:'PRIVATE-UNFILTERED-SUMMARY',firstKeptEntryId:'skip-a'},
    message('read-u','compact',user('Read the template in '+workspace)),
    message('read-call','read-u',{role:'assistant',content:[{type:'toolCall',id:'c1',name:'read',arguments:{path:'assets/macros.sty'}}]}),
    message('read-result','read-call',{role:'toolResult',toolCallId:'c1',toolName:'read',isError:false,details:{exitCode:0,trace:'PRIVATE-TRACE'},content:[{type:'text',text:'PRIVATE-TOOL-OUTPUT'.repeat(1000)}]}),
    message('gold','read-result',assistant('The template is ready.')),
    message('other-u','edit',user('PRIVATE-ABANDONED')),message('other-a','other-u',assistant('PRIVATE-BRANCH'))];
  const capture={harness:'pi' as const,harnessVersion:'1.5.2',header:{effectiveSystem:workspace+' PRIVATE-HEADER'},model:{provider:'benchmark',modelId:'test'},native,
    messages:native.filter(row=>row.type==='message').map(row=>row.message),notes:['PRIVATE-NOTES'],leafId:'gold'};
  const options={workspace,resources,session:'fixture'};
  const source=saveCaptureRecords(store,capture,{...options,ref:'mentor'}).image;
  const template=()=>legacyTemplate(store,source,{leaf:'gold',turns:'1,3',include:['assets/macros.sty'],maxToolOutputBytes:128,ref:'teach'});
  return {root,workspace,resources,student,store,source,template,capture,options};
}

test('distillation physically removes private branches, superseded edits, unselected turns, raw tool output and instance metadata',()=>{
  const f=fixture(),{image}=f.template(),template=f.store.image(image);
  expect(f.template().image).toBe(image);
  expect(template.workflow).toEqual({source:f.source,sourceTurns:3,selectedTurns:[1,3],foldedToolResults:1});
  expect(template.parent).toBeUndefined();
  const objectIds=f.store.reachable(image);
  expect(objectIds.has(f.source)).toBe(false);
  const text=[...objectIds].map(id=>f.store.get(id).toString()).join('\n');
  for(const privateText of ['PRIVATE-','mentor_private.tex',f.workspace,f.resources,'RESOURCE-SHADOWED'])expect(text).not.toContain(privateText);
  expect(text).toContain('Apply the writing rules.');expect(text).toContain('"exitCode":0');
  const restored=load(f.store,image,join(f.root,'first'),'pi',{attach:f.student});
  expect(readFileSync(join(f.student,'student_paper.tex'),'utf8')).toBe('STUDENT-CONTENT');
  expect(readFileSync(join(f.student,'assets/macros.sty'),'utf8')).toBe('style');
  const rows=[...rowsFromFile(restored.session)];
  expect(rows[0].cwd).toBe(f.student);expect(rows[0].id).not.toBe('mentor');
  for(let i=1;i<rows.length;i++)expect(rows[i].parentId).toBe(i===1?null:rows[i-1].id);
  expect(JSON.stringify(rows)).toContain('Read the template in '+f.student);
  expect(readFileSync(join(f.student,'.pi/skills/reviewer/SKILL.md'),'utf8')).toContain(f.student+'/AGENTS.md');
  expect(()=>legacyTemplate(f.store,f.source,{turns:'99',ref:'teach'})).toThrow('outside');
  expect(f.store.resolve('teach')).toBe(image);
  expect(()=>legacyTemplate(f.store,f.source,{leaf:'read-result'})).toThrow('checkpoint');
});

test('explicit workspace modes, new identities, backup, skip and native cancellation undo preserve student files',()=>{
  const f=fixture(),{image}=f.template();
  for(const mode of ['none','skeleton'] as const){
    const id=saveCaptureRecords(f.store,f.capture,{...f.options,workspaceMode:mode,ref:'mentor'}).image;
    const state=f.store.image(id);
    expect(state.parent).toBeUndefined();
    expect(JSON.stringify(f.store.json(state.workspace))).not.toContain('mentor_private');
    if(mode==='none')expect(f.store.json<any>(state.workspace).entries).toEqual([]);
  }
  put(join(f.student,'AGENTS.md'),'Student conventions');
  const failed=join(f.root,'fail');
  expect(()=>load(f.store,image,failed,'dsh',{attach:f.student})).toThrow('conflict');
  expect(existsSync(failed)).toBe(false);expect(readdirSync(f.student).sort()).toEqual(['AGENTS.md','student_paper.tex']);
  let undo:(()=>void)|undefined;
  const sidecar=join(f.root,'backup');
  const attached=load(f.store,image,sidecar,'dsh',{attach:f.student,onConflict:'backup',onAttachRollback:f=>{undo=f;}});
  expect(attached.attachReceipt?.backedUp).toEqual(['AGENTS.md']);
  expect(readFileSync(join(sidecar,'backups/AGENTS.md'),'utf8')).toBe('Student conventions');
  expect(readFileSync(join(f.student,'.agents/skills/reviewer/SKILL.md'),'utf8')).toContain('Project reviewer');
  expect(()=>load(f.store,image,join(f.root,'competing'),'pi',{attach:f.student,onConflict:'backup'})).toThrow();
  expect(existsSync(join(f.root,'competing'))).toBe(false);
  undo!();expect(existsSync(sidecar)).toBe(false);
  expect(readdirSync(f.student).sort()).toEqual(['AGENTS.md','student_paper.tex']);expect(readFileSync(join(f.student,'AGENTS.md'),'utf8')).toBe('Student conventions');
  put(join(f.student,'.agents/skills/citations/SKILL.md'),skill('citations','Student precedence'));
  const skip=load(f.store,image,join(f.root,'skip'),'pi',{attach:f.student,onConflict:'skip-workspace'});
  expect(skip.sessionId).not.toBe(attached.sessionId);
  expect(existsSync(join(f.student,'assets'))).toBe(false);
  expect(readFileSync(join(f.student,'.agents/skills/citations/SKILL.md'),'utf8')).toContain('Student precedence');
  expect(existsSync(join(f.student,'.pi/skills/reviewer/SKILL.md'))).toBe(true);
  expect(existsSync(join(f.student,'.agent-go-attach.lock'))).toBe(false);
});

test('overlay rejects symlink ancestors and rolls back a late link escape after backups',()=>{
  const f=fixture();
  put(join(f.workspace,'a-file'),'Overlay');put(join(f.student,'a-file'),'Original');
  const outside=join(f.root,'outside');mkdirSync(outside);
  symlinkSync(outside,join(f.student,'external'));
  symlinkSync('external/file',join(f.workspace,'zz-link'));
  const full=saveCaptureRecords(f.store,f.capture,f.options).image;
  expect(()=>load(f.store,full,join(f.root,'unsafe'),'pi',{attach:f.student,onConflict:'backup'})).toThrow('escapes');
  expect(readFileSync(join(f.student,'a-file'),'utf8')).toBe('Original');
  expect(readdirSync(f.student).sort()).toEqual(['a-file','external','student_paper.tex']);
  symlinkSync(outside,join(f.student,'assets'));
  expect(()=>load(f.store,full,join(f.root,'unsafe'),'pi',{attach:f.student,onConflict:'backup'})).toThrow('conflict');
  expect(readdirSync(outside)).toEqual([]);
});

test('DSH native surface provenance keeps human turns separate from host-authored user-role material',()=>{
  const f=fixture(),question='Keep this convention.',answer='Understood.';
  const user=(text:string):RecordValue=>({role:'user',content:text});
  const assistant:RecordValue={role:'assistant',content:[{type:'text',text:answer}]};
  const make=(reminder:string)=>{
    const native:RecordValue[]=[];let seq=0;
    for(const row of convertSessionRows({},[user(question),assistant],{},'dsh',f.workspace,'dsh-fixture',[])){
      if(row.type==='session'){native.push(row);continue;}
      native.push({...row,seq:seq++});
      if(row.type==='user/message'){
        const data=row.data as RecordValue;
        native.push({...row,seq:seq++,data:{...data,id:'host-reminder',source:{kind:'runtime-context'},content:[{type:'text',text:reminder}]}});
      }
    }
    return saveCaptureRecords(f.store,{native,messages:[user(question),user(reminder),assistant],harness:'dsh',harnessVersion:'0.2.2-rc.3',
      header:{},model:{provider:'fixture',model:'fixture'},notes:[]},f.options).image;
  };
  const {image,sourceTurns}=legacyTemplate(f.store,make('PRIVATE-HOST-REMINDER'),{turns:'1'});expect(sourceTurns).toBe(1);
  for(const id of f.store.reachable(image))expect(f.store.get(id).toString()).not.toContain('PRIVATE-HOST-REMINDER');
  expect(()=>legacyTemplate(f.store,make(question))).toThrow('Ambiguous DSH');
});

test('portable workflow admits to native parsers and captured skills resolve without custom search paths',async()=>{
  const f=fixture(),{image}=f.template();
  const pi=process.env.AGENT_GO_PI_RUNTIME,dsh=process.env.AGENT_GO_DSH_RUNTIME;
  if(!pi||!dsh)throw new Error('Use the pinned Pi and DSH runtimes for native workflow verification');
  const upstream=(root:string,file:string)=>import(pathToFileURL(join(root,file)).href);
  const {SessionManager}=await upstream(pi,'packages/coding-agent/src/core/session-manager.ts');
  const {SettingsManager}=await upstream(pi,'packages/coding-agent/src/core/settings-manager.ts');
  const {DefaultResourceLoader}=await upstream(pi,'packages/coding-agent/src/core/resource-loader.ts');
  const home=join(f.root,'empty-pi-home');mkdirSync(home);
  const restored=load(f.store,image,join(f.root,'pi'),'pi',{attach:f.student});
  const session=SessionManager.open(restored.session);
  expect(session.getCwd()).toBe(f.student);
  expect(JSON.stringify(session.buildSessionProjection().messages)).toContain('Apply the writing rules.');
  const settings=SettingsManager.inMemory({});settings.setProjectTrusted(true);
  const loader=new DefaultResourceLoader({cwd:f.student,agentDir:home,settingsManager:settings,noExtensions:true,noThemes:true,noPromptTemplates:true});
  await loader.reload();
  const skills=loader.getSkills().skills;
  expect(skills.map((skill:any)=>skill.name).sort()).toEqual(['citations','reviewer']);
  const {FileSystemSkillProvider}=await upstream(dsh,'packages/skill/skill-filesystem/src/index.ts');
  const {Context}=await upstream(dsh,'vendor/cordis/src/index.ts');
  const target=load(f.store,image,join(f.root,'dsh'),'dsh');
  const ctx=new Context();
  const provider=new FileSystemSkillProvider(ctx,{signal:new AbortController().signal,invalidate:()=>{}},{watch:false,dshHome:home,agentsHome:home});
  try{
    const discovery=await provider.list({cwd:target.workspace});
    const observed=(Array.isArray(discovery)?discovery:discovery.candidates).map((c:any)=>c.name);
    expect(observed.sort()).toEqual(['citations','reviewer']);
    expect(readFileSync(join(target.workspace,'.agents/skills/citations/resources/example.txt'),'utf8')).toBe('Citation example');
  }finally{await provider.dispose();}
  const {SessionLogScanner}=await upstream(dsh,'packages/session/session-persistence-jsonl/src/format.ts');
  const {Session}=await upstream(dsh,'packages/core/session/src/index.ts');
  const check=(file:string)=>{
    const bytes=readFileSync(file),end=bytes.indexOf(10)+1;
    const scanner=new SessionLogScanner(bytes.subarray(0,end),'strict');scanner.write(bytes.subarray(end));
    const scanned=scanner.finish(),{type,...header}=JSON.parse(bytes.subarray(0,end).toString());
    return Session.create(header.id,scanned.events,header,scanned.inheritedEventCount);
  };
  const cross=check(target.session);expect(cross.deriveMessages().length).toBeGreaterThan(5);
  const rows=[...rowsFromFile(target.session)];
  const fromDsh=saveCaptureRecords(f.store,{harness:'dsh',harnessVersion:'0.2.2-rc.3',native:rows,header:{},
    model:{provider:'benchmark',model:'test'},messages:JSON.parse(readFileSync(join(target.directory,'view.json'),'utf8')).messages,notes:[]},f.options);
  const distilled=legacyTemplate(f.store,fromDsh.image,{turns:'1-2'});
  const homogeneous=check(load(f.store,distilled.image,join(f.root,'dsh-teach'),'dsh').session);
  expect(homogeneous.snapshotEvents().filter((event:any)=>event.type==='turn/end')).toHaveLength(2);
  expect(homogeneous.requestHeader().config.model).toBe('test');
},60000);

test('attaching a full image relocates project instructions and skill resources while preserving business bytes',()=>{
  const f=fixture();
  const sourcePath=f.workspace+'/assets/macros.sty', destination=f.student+'/assets/macros.sty';
  put(join(f.workspace,'AGENTS.md'),'Use '+sourcePath);
  put(join(f.workspace,'.pi/skills/reviewer/example.txt'),'Inspect '+sourcePath);
  put(join(f.workspace,'example.tex'),'Archived provenance '+sourcePath);
  const image=saveCaptureRecords(f.store,f.capture,f.options).image;
  load(f.store,image,join(f.root,'attach-full'),'dsh',{attach:f.student});
  expect(readFileSync(join(f.student,'AGENTS.md'),'utf8')).toBe('Use '+destination);
  expect(readFileSync(join(f.student,'.agents/skills/reviewer/example.txt'),'utf8')).toBe('Inspect '+destination);
  expect(readFileSync(join(f.student,'example.tex'),'utf8')).toBe('Archived provenance '+sourcePath);
  expect(readFileSync(join(f.student,'student_paper.tex'),'utf8')).toBe('STUDENT-CONTENT');
});

test('folding real Pi Bash results and DSH renderer collisions keeps a native-readable, closed tool trajectory',async()=>{
  const f=fixture(),pi=process.env.AGENT_GO_PI_RUNTIME!,dsh=process.env.AGENT_GO_DSH_RUNTIME!;
  const upstream=(root:string,file:string)=>import(pathToFileURL(join(root,file)).href);
  const {createBashTool}=await upstream(pi,'packages/coding-agent/src/core/tools/bash.ts');
  const {SessionManager}=await upstream(pi,'packages/coding-agent/src/core/session-manager.ts');
  const {renderResult}=await upstream(dsh,'packages/shell/tool-bash/src/render.ts');
  const {SessionLogScanner}=await upstream(dsh,'packages/session/session-persistence-jsonl/src/format.ts');
  const {Session}=await upstream(dsh,'packages/core/session/src/index.ts');
  const tool=createBashTool(f.workspace),hidden='TRANSIENT-STDOUT'.repeat(300);
  put(join(f.workspace,'out.log'),hidden);
  const args=(h:'pi'|'dsh')=>({command:'cat '+f.workspace+'/out.log; exit 23',...(h==='dsh'?{workdir:f.workspace}:{})});
  const piResult=await tool.execute('shell-1',args('pi'));
  expect(piResult.structuredContent.exit_code).toBe(23);
  expect(piResult.content[0].text.endsWith('\n\nCommand exited with code 23')).toBe(true);
  const dshResult=(exitCode:number,out:string)=>renderResult({exitCode,signal:null,timedOut:false,stdout:{text:out,truncated:false},stderr:{text:'',truncated:false}});
  const dshFailure=dshResult(23,hidden);
  expect(dshFailure).toBe(dshResult(0,hidden+'\n[exit code: 23]'));
  for(const harness of ['pi','dsh'] as const){
    const call={type:'toolCall',id:'shell-1',name:'bash',arguments:args(harness)};
    // Pi's public AgentTool response includes structuredContent, but its native
    // createToolResultMessage only persists content, details and isError.
    const result={role:'toolResult',toolCallId:'shell-1',toolName:'bash',isError:harness==='pi',
      content:harness==='pi'?piResult.content:[{type:'text',text:dshFailure}]};
    const messages:RecordValue[]=[{role:'user',content:'Check the build script.'},{role:'assistant',content:[call]},result,
      {role:'assistant',content:[{type:'text',text:'Inspection complete.'}]}];
    const model={provider:'benchmark',model:'test'};
    const native=[...convertSessionRows({},messages,model,harness,f.workspace,'native-fold',[])];
    const image=saveCaptureRecords(f.store,{harness,harnessVersion:harness==='pi'?'1.5.2':'0.2.2-rc.3',native,messages,model,
      header:{agentGoToolDialect:{version:1,harness,provenance:'registry-source',builtins:['bash']}},notes:[]},f.options).image;
    const folded=legacyTemplate(f.store,image,{maxToolOutputBytes:64});
    expect(folded.foldedToolResults).toBe(1);
    const restored=load(f.store,folded.image,join(f.root,harness+'-shell'),harness);
    const durable=readFileSync(restored.session,'utf8');
    expect(durable).not.toContain(hidden);expect(durable).toContain('exit 23');
    const raw=f.store.image(folded.image).view.messages.map(id=>f.store.json<RecordValue>(id));
    const msg=raw.find(m=>m.role==='toolResult')!,details=msg.details as RecordValue;
    if(harness==='pi'){
      expect(details.processStatus).toEqual({state:'exited',exitCode:23,source:'pi-bash-error'});
      const restoredMessages=SessionManager.open(restored.session).buildSessionProjection().messages;
      expect(JSON.stringify(restoredMessages)).toContain('Command exited with code 23');
      expect(JSON.stringify(restoredMessages)).toContain(restored.workspace+'/out.log');
    }else{
      expect(details.processStatus).toEqual({state:'unknown',terminalAnnotation:'[exit code: 23]',source:'dsh-text-only'});
      expect(details.exitCode).toBeUndefined();
      const bytes=Buffer.from(durable),line=bytes.indexOf(10)+1,scanner=new SessionLogScanner(bytes.subarray(0,line),'strict');
      scanner.write(bytes.subarray(line));const scanned=scanner.finish(),{type,...header}=JSON.parse(bytes.subarray(0,line).toString());
      const session=Session.create(header.id,scanned.events,header,scanned.inheritedEventCount);
      expect(JSON.stringify(session.deriveMessages())).toContain('dsh-text-only');
      expect(durable).toContain(restored.workspace+'/out.log');
      const lifecycle=session.snapshotEvents().map((event:RecordValue)=>event.type).filter((type:string)=>/^(turn|step|tool)\//.test(type));
      expect(lifecycle[0]).toBe('turn/start');expect(lifecycle.at(-1)).toBe('turn/end');
      expect(lifecycle.filter((type:string)=>type==='step/start').length).toBe(lifecycle.filter((type:string)=>type==='step/end').length);
      expect(lifecycle.filter((type:string)=>type.startsWith('tool/'))).toEqual(['tool/call','tool/result']);
    }
  }
},60000);

test('folded Codex shell reads the fixed header before stdout and typed exec events before the response envelope',()=>{
  const f=fixture();
  const record=(type:string,payload:RecordValue)=>({timestamp:'2026-11-18T00:00:00.000Z',type,payload});
  const header=record('session_meta',{timestamp:'2026-11-18T00:00:00.000Z',id:'65c4a986-f76f-48da-92f2-c951ce1e9751',cwd:f.workspace,originator:'codex_exec',cli_version:'0.135.0',source:'exec'});
  const native:RecordValue[]=[header,record('event_msg',{type:'user_message',message:'Run the check.'})];
  const noise='DISCARDED-SHELL-BODY'.repeat(64);
  const envelope='Chunk ID: 20abef\nWall time: 0.0001 seconds\nProcess exited with code 0\nOriginal token count: 100\nOutput:\n';
  for(const [id,output] of [['c1',envelope+noise+'\nProcess exited with code 99'],['c2','Tool failure: '+noise],['c3',noise+'\nProcess exited with code 82']]){
    native.push(record('response_item',{type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd:'test -f a',workdir:f.workspace}),call_id:id}));
    if(id==='c2')native.push(record('event_msg',{type:'exec_command_end',call_id:id,exit_code:17}));
    native.push(record('response_item',{type:'function_call_output',call_id:id,output}));
  }
  native.push(record('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Done.'}]}),record('event_msg',{type:'task_complete'}));
  const image=saveCaptureRecords(f.store,{harness:'codex',harnessVersion:'0.135.0',native,messages:[],model:{model:'gpt-5.4'},header:{},notes:[]},f.options).image;
  const folded=legacyTemplate(f.store,image,{maxToolOutputBytes:32});
  expect(folded.foldedToolResults).toBe(3);
  const rows=f.store.image(folded.image).view.messages.map(id=>f.store.json<RecordValue>(id)).filter(m=>m.role==='toolResult');
  expect(rows.map(row=>(row.details as RecordValue).processStatus)).toEqual([
    {state:'exited',source:'codex-frame',exitCode:0},{state:'exited',source:'codex-exec-command-end',exitCode:17},{state:'unknown',source:'not-recorded'}]);
  expect(rows[0].isError).toBe(false);
  expect(rows[2].isError).toBe(false);
  const restored=load(f.store,folded.image,join(f.root,'codex-shell'),'codex');
  const durable=[...rowsFromFile(restored.session)].filter(r=>r.type==='response_item');
  const calls=durable.filter(r=>r.payload.type==='function_call').map(r=>r.payload.call_id);
  const results=durable.filter(r=>r.payload.type==='function_call_output');
  expect(calls).toEqual(results.map(r=>r.payload.call_id));
  for(const result of results)expect(result.payload.output).not.toContain(noise);
  expect(results[0].payload.output).toContain('"exitCode":0');expect(results[1].payload.output).toContain('"exitCode":17');
  expect(results[2].payload.output).toContain('"state":"unknown"');
  for(const row of durable.filter(r=>r.payload.type==='function_call'))
    expect(JSON.parse(row.payload.arguments).workdir).toBe(restored.workspace);
});

test('selected Codex calls keep only the failure bit and text shares omit every process annotation',()=>{
  const f=fixture();
  const record=(type:string,payload:RecordValue)=>({timestamp:'2000-01-01T00:00:00Z',type,payload});
  const native=[
    record('session_meta',{timestamp:'2000-01-01T00:00:00Z',id:'65c4a986-f76f-48da-92f2-c951ce1e9751',cwd:f.workspace,originator:'codex_exec',cli_version:'0.135.0'}),
    record('event_msg',{type:'user_message',message:'Check it.'}),
    record('response_item',{type:'function_call',name:'exec_command',call_id:'check',arguments:'{"cmd":"check"}'}),
    record('response_item',{type:'function_call_output',call_id:'check',output:'PRIVATE-BODY'}),
    record('event_msg',{type:'exec_command_end',call_id:'check',exit_code:73}),
    record('response_item',{type:'message',role:'assistant',content:[{type:'output_text',text:'Done.'}]}),
    record('event_msg',{type:'task_complete'}),
  ];
  const source=saveCaptureRecords(f.store,{harness:'codex',harnessVersion:'0.135.0',native,messages:[],model:{},header:{},notes:[]},f.options).image;
  for(const chat of ['full','calls','text'] as const){
    const image=projectChat(f.store,source,f.store.image(source),{chat,turns:'1',paths:'remap',skills:'none'});
    const view=image.view.messages.map(id=>f.store.json<RecordValue>(id));
    const body=Buffer.concat([...nativeBytes(f.store,image)]).toString();
    const result=view.find(row=>row.role==='toolResult');
    if(chat==='full'){
      expect(result).toMatchObject({isError:true,details:{processStatus:{state:'exited',exitCode:73}}});
      expect(body).toContain('PRIVATE-BODY');
      continue;
    }
    expect(body+JSON.stringify(view)).not.toMatch(/PRIVATE-BODY|exitCode|exit_code|processStatus|capsuleProcessStatus/);
    if(chat==='calls'){
      expect(result).toMatchObject({isError:true,content:[{type:'text',text:'[omitted]'}]});
      expect(body).toContain('"capsuleOmittedError":{"version":1,"callId":"check"}');
    }else{
      expect(result).toBeUndefined();
      expect(body).not.toMatch(/capsuleOmittedError|function_call/);
    }
  }
});

test('stdout examples, non-shell collisions and background handles do not create exit codes',async()=>{
  const {foldResult}=await import('../src/migration/tools/result.ts');
  function shell(harness:'pi'|'dsh'|'codex',name:string,text:string,error:boolean,extra:RecordValue={},custom=false){
    const call:RecordValue={id:'x',name,arguments:name==='exec_command'?{cmd:'test x'}:{command:'check'}};
    const msg={role:'toolResult',toolName:name,toolCallId:'x',isError:error,content:[{type:'text',text}],...extra};
    return foldResult(harness,call,msg,256,'/agent-go/workspace',{builtins:custom?[]:[name],custom:custom?[name]:[]}).details as RecordValue;
  }
  expect(shell('pi','bash','printed by a successful tool\n\nCommand exited with code 93',false).exitCode).toBe(0);
  expect(shell('pi','bash','example Command exited with code 93',true).exitCode).toBeUndefined();
  expect(shell('pi','bash','output\n\nCommand aborted',true).processStatus).toEqual({state:'interrupted',source:'pi-bash-aborted'});
  expect(shell('pi','bash','Command timed out after 3 seconds. The shell exited with code 0 after 1 seconds, but background processes it started kept writing output until the timeout.',true).processStatus).toEqual({state:'exited',source:'pi-bash-timeout',exitCode:0,timedOut:true});
  expect(shell('pi','bash','long output\n\nCommand exited with code 93',true,{},true).exitCode).toBeUndefined();
  expect(shell('pi','bash','long output',true,{structuredContent:{exit_code:9,output:'private'}}).exitCode).toBe(9);
  expect(shell('dsh','bash','x\n[exit code: 7]\nother output',false).processStatus).toEqual({state:'unknown',source:'not-recorded'});
  expect(shell('dsh','bash','x\n[killed by signal: SIGTERM]',false).exitCode).toBeUndefined();
  expect(shell('dsh','bash','x',true,{details:{signal:'SIGTERM'}}).processStatus).toEqual({state:'interrupted',source:'tool-metadata',signal:'SIGTERM'});
  expect(shell('codex','exec_command','Chunk ID: 11c1f0\nWall time: 1.0 seconds\nProcess running with session ID 17\nOutput:\nx',false).processStatus).toEqual({state:'running',source:'codex-frame'});
  expect(shell('codex','exec_command','Chunk ID: 11c1f0\nWall time: bogus\nProcess exited with code 2\nOutput:\nx',true).exitCode).toBeUndefined();
  expect(shell('pi','read','Command exited with code 93',true).processStatus).toBeUndefined();
});

test('chat commits the attached workspace only if Pi accepts the session switch',async()=>{
  for(const outcome of ['cancel','error','accept']){
    const f=fixture(),{image}=f.template(),into=join(f.root,'sidecar');
    const file=join(f.student,'AGENTS.md');
    put(file,'Original conventions');
    let activations=0;
    const chat=operations({
      verify(){},
      async registerDsh(){throw new Error('Unexpected DSH registration');},
      async activate(recovery){
        activations++;
        expect(recovery.image).toBe(image);
        expect(readFileSync(file,'utf8')).toBe('Review the evidence.');
        if(outcome==='error')throw new Error('Switch failed');
        return outcome==='accept';
      },
    });
    const result=chat.open(f.store.root,'teach',f.student,'pi',{attach:f.student,onConflict:'backup'},
      {into,here:false,isolated:true,activate:true,direct:false});
    if(outcome==='error')await expect(result).rejects.toThrow('Switch failed');
    else await result;
    expect(activations).toBe(1);
    expect(readFileSync(file,'utf8')).toBe(outcome==='accept'?'Review the evidence.':'Original conventions');
    expect(existsSync(into)).toBe(outcome==='accept');
    expect(existsSync(join(f.student,'.agent-go-attach.lock'))).toBe(false);
  }
});

test('cancelling activation preserves concurrent edits and retains the original backup',()=>{
  const f=fixture(),{image}=f.template(),sidecar=join(f.root,'sidecar');
  const file=join(f.student,'AGENTS.md');
  put(file,'Original conventions');
  let undo:(()=>void)|undefined;
  load(f.store,image,sidecar,'dsh',{attach:f.student,onConflict:'backup',onAttachRollback:rollback=>{undo=rollback;}});
  writeFileSync(file,'Receiver changed this file during activation.');
  expect(()=>undo!()).toThrow('Receiving files changed');
  expect(readFileSync(file,'utf8')).toBe('Receiver changed this file during activation.');
  expect(readFileSync(join(sidecar,'backups','AGENTS.md'),'utf8')).toBe('Original conventions');
  expect(existsSync(join(f.student,'.agent-go-attach.lock'))).toBe(false);
});

test('DSH v4 restore rebinds only current delivery and feedback ownership and admits the new session',async()=>{
  const f=fixture(),runtime=process.env.AGENT_GO_DSH_RUNTIME!;
  const {SessionLogScanner}=await import(pathToFileURL(join(runtime,'packages/session/session-persistence-jsonl/src/format.ts')).href);
  const {Session}=await import(pathToFileURL(join(runtime,'packages/core/session/src/index.ts')).href);
  for(const seeded of [false,true]){
    const id='source-session',parent='parent-session';
    const messages:RecordValue[]=[{role:'user',content:'Review.'},{role:'assistant',content:[{type:'text',text:'Ready.'}]}];
    const rows=[...convertSessionRows({},messages,{},'dsh',f.workspace,id,[])];
    const add=(type:string,data:RecordValue)=>rows.push({type,seq:rows.length-1,time:0,data});
    const delivery=(sessionId:string,sessionFormatVersion:number)=>add('session-log-deepseek/delivery-accepted',
      {sessionId,sessionFormatVersion,throughSeq:0});
    const feedback=(sessionId:string)=>{
      add('feedback/message-put',{sessionId,item:{messageId:'m',rating:'positive',note:id,version:'v',createdAt:1,updatedAt:1}});
      add('feedback/message-delete',{sessionId,messageId:'m'});
    };
    if(seeded){
      Object.assign(rows[0],{isSeeded:true,parentSession:parent});
      delivery(parent,4);feedback(parent);
      add('session/end-seed',{inherited:true});
    }
    delivery(id,3);
    delivery(id,4);feedback(id);
    const {image}=saveCaptureRecords(f.store,{native:rows,messages,harness:'dsh',harnessVersion:'fixture',header:{},model:{},notes:[]},f.options);
    for(const freshSession of [true,false]){
      const target=load(f.store,image,join(f.root,'replay-'+seeded+'-'+freshSession),'dsh',{freshSession});
      const bytes=readFileSync(target.session),end=bytes.indexOf(10)+1;
      const {type,...header}=JSON.parse(bytes.subarray(0,end).toString());
      expect(header.id===id).toBe(!freshSession);
      expect(header.parentSession).toBe(seeded?parent:undefined);
      const scanner=new SessionLogScanner(bytes.subarray(0,end),'strict');
      scanner.write(bytes.subarray(end));
      const scanned=scanner.finish();
      const session=Session.create(header.id,scanned.events,header,scanned.inheritedEventCount);
      const owned=session.snapshotEvents().filter((event:any)=>event.data.sessionId);
      expect(owned.map((event:any)=>event.data.sessionId)).toEqual([
        ...(seeded?[parent,parent,parent]:[]),id,header.id,header.id,header.id,
      ]);
      expect(owned.at(-2).data.item.note).toBe(id);
    }
  }
});
