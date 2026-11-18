import {afterEach,expect,test} from 'bun:test';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {convertSessionRows} from '../src/convert-stream.ts';
import {distill} from '../src/distill.ts';
import {load,saveCaptureRecords} from '../src/image.ts';
import {Store} from '../src/store.ts';
import {rowsFromFile} from '../src/session-io.ts';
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
  const template=()=>distill(store,source,{leaf:'gold',turns:'1,3',include:['assets/macros.sty'],maxToolOutputBytes:128,ref:'teach'});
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
  expect(()=>distill(f.store,f.source,{turns:'99',ref:'teach'})).toThrow('outside');
  expect(f.store.resolve('teach')).toBe(image);
  expect(()=>distill(f.store,f.source,{leaf:'read-result'})).toThrow('checkpoint');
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
  const {image,sourceTurns}=distill(f.store,make('PRIVATE-HOST-REMINDER'),{turns:'1'});expect(sourceTurns).toBe(1);
  for(const id of f.store.reachable(image))expect(f.store.get(id).toString()).not.toContain('PRIVATE-HOST-REMINDER');
  expect(()=>distill(f.store,make(question))).toThrow('Ambiguous DSH');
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
  const distilled=distill(f.store,fromDsh.image,{turns:'1-2'});
  const homogeneous=check(load(f.store,distilled.image,join(f.root,'dsh-teach'),'dsh').session);
  expect(homogeneous.snapshotEvents().filter((event:any)=>event.type==='turn/end')).toHaveLength(2);
  expect(homogeneous.requestHeader().config.model).toBe('test');
},60000);
