import {expect,test} from 'bun:test';
import {antigravityCallerFixture,confirmed,business} from './regression-corpus/RC-006-active-caller-multi-step-probe-and-retry/antigravity.ts';
import {createHash,randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {appendFileSync,existsSync,linkSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Store,canonical} from '../src/store.ts';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import {codexRecord} from '../src/codex-rollout.ts';
import type {Json,RecordValue} from '../src/types.ts';
import {load} from '../src/image.ts';
import {callerEffects} from '../src/sessions/caller/tools.ts';
import {callerTranscriptBytes,inspectCallerTail,writeCallerPrefix} from '../src/sessions/caller/checkpoint.ts';
import {registeredHarnesses,getHarnessAdapter} from '../src/harnesses/registry.ts';
const end='Completed business reply';
const meta='Capture this session with Capsule';
const cli=resolve(import.meta.dir,'../src/cli.ts');

for(const source of registeredHarnesses.filter(id=>getHarnessAdapter(id).caller))test('RC-006 '+source+' skill captures only the verified previous native turn',async()=>{
  if(source==='antigravity'){
    for(const scenario of ['safe','write','wrong-id','unbound','unowned-artifact'] as const){
      const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'caller-agy-'))),project=join(root,'paper');
      try{
        writeFileSync(join(root,'package.json'),'{}');
        const fixture=antigravityCallerFixture(root,project,scenario);
        if(scenario==='safe'){
          const {restored}=await fixture.run();
          const store=new Store(join(fixture.env.CAPSULE_HOME,'store'));
          const image=store.image(restored.image);
          const source=image.native.flatMap(id=>readFileSync(store.objectPath(id),'utf8').trimEnd().split('\n').map(s=>JSON.parse(s)));
          expect(source.map(row=>row.step_index)).toEqual([0,1]);
          expect(source[0].content).toContain(business);
          expect(source[1].content).toBe(confirmed);
          expect(restored.registration.status).toBe('queued');
        }else{
          const expected=scenario==='write'?/writ|chang|modif|写|修改/i:
            scenario==='unowned-artifact'?/artifact has no verified step owner/i:/caller|session|workspace|conversation/i;
          await expect(fixture.run()).rejects.toThrow(expected);
          expect(existsSync(join(fixture.env.DSH_HOME,'sessions'))).toBe(false);
        }
        expect(readFileSync(fixture.session)).toEqual(fixture.before);
      }finally{rmSync(root,{recursive:true,force:true});}
    }
    return;
  }
  if(source!=='codex' && source!=='claude')throw new Error('Add a native RC-006 active-turn fixture for '+source);
  const host=source;
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'caller-')));
  try{
    const project=join(root,'research paper'),home=join(root,'home'),capsule=join(home,'.capsule');
    const id=randomUUID(),sibling=randomUUID(),time=new Date().toISOString();
    const pool=host==='codex'?join(home,'.codex/sessions/2026/11/27'):join(home,'.claude/projects',claudeProjectDirectory(project));
    mkdirSync(pool,{recursive:true});mkdirSync(project);writeFileSync(join(project,'paper.tex'),'stable business file');
    const pathFor=(sid:string)=>join(pool,host==='codex'?'rollout-2026-11-27T08-00-00-'+sid+'.jsonl':sid+'.jsonl');
    const flags=['--harness',host,'--allow-active-caller-turn',...(host==='claude'?['--caller-id',id]:[]),'--json'];
    const args=['save','-t','current',...flags];
    const launcher=join(capsule,'bin/cap'),cmd=JSON.stringify(launcher)+' '+args.join(' ');
    const response=(p:RecordValue)=>codexRecord('response_item',p);
    const event=(type:string)=>codexRecord('event_msg',{type});
    const message=(role:string,text:string)=>({type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]});
    const auth={CODEX_THREAD_ID:host==='codex'?id:undefined,
      CLAUDE_CODE_SESSION_ID:host==='claude'?id:undefined,CLAUDE_SESSION_ID:undefined};
    const env={...process.env,HOME:home,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:capsule,PI_CODING_AGENT_DIR:join(home,'.pi','agent'),...auth};
    const run=(a:string[]=args)=>spawnSync(process.execPath,[cli,...a],{cwd:project,encoding:'utf8',env});
    function rows(sid:string,line:string,includePriorTool=false):RecordValue[]{
      if(host==='codex')return [
        codexRecord('session_meta',{id:sid,cwd:project,timestamp:time,cli_version:'0.166.0-alpha.6',originator:'Codex Desktop'}),
        event('task_started'),response(message('user','Apply my feedback')),response(message('assistant',end)),event('task_complete'),
        event('task_started'),response(message('user',meta)),
        ...(includePriorTool?[response({type:'function_call',name:'exec_command',arguments:'{"cmd":"pwd"}',call_id:'prior'})]:[]),
        response({type:'function_call',name:'exec_command',arguments:JSON.stringify({cmd:line}),call_id:'pkg'})];
      const hash=(v:Json)=>createHash('sha256').update(canonical(v)).digest('hex');
      const head={cwd:project,sessionId:sid,version:'2.1.332',timestamp:time,isSidechain:false};
      const u=randomUUID(),a=randomUUID(),u2=randomUUID(),request=randomUUID();
      const input={role:'user',content:[{type:'text',text:'Apply my feedback'}]};
      const shape={system:[],tools:[]},params={model:'fixture',max_tokens:100};
      return [
        {...head,type:'user',uuid:u,parentUuid:null,message:input},
        {type:'api-request-shape',sessionId:sid,shape,shapeHash:hash(shape)},
        {type:'api-request-blob',sessionId:sid,message:input,hash:hash(input)},
        {type:'api-request',sessionId:sid,id:request,shapeHash:hash(shape),params,keep:0,tail:[hash(input)],cacheControl:[],
          requestDigest:hash({...params,...shape,messages:[input]})},
        {...head,type:'assistant',uuid:a,parentUuid:u,requestRef:request,apiBlockIndex:0,message:{id:'msg-one',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:end}]}},
        {...head,type:'user',uuid:u2,parentUuid:a,message:{role:'user',content:meta}},
        {...head,type:'assistant',uuid:randomUUID(),parentUuid:u2,message:{role:'assistant',stop_reason:'tool_use',content:[
          ...(includePriorTool?[{type:'tool_use',id:'prior',name:'Read',input:{file_path:'business.tex'}}]:[]),
          {type:'tool_use',id:'pkg',name:'Bash',input:{command:line}}]}}
      ];
    }
    function put(sid:string,command:string,prior=false){
      const text=rows(sid,command,prior).map(row=>JSON.stringify(row)+'\n').join('');
      writeFileSync(pathFor(sid),text);return text;
    }
    // A marker in the parent must not expand the caller's workspace.
    writeFileSync(join(root,'package.json'),'{}');
    const original=put(id,cmd);put(sibling,cmd);
    const ok=run();expect(ok.status,ok.stderr).toBe(0);
    const saved=JSON.parse(ok.stdout),store=new Store(join(capsule,'store'));
    expect(saved.source.session).toBe(pathFor(id));
    expect(saved.source.workspace).toBe(project);
    const mismatch=run([...args,'--dir',root]);
    expect(JSON.parse(mismatch.stderr).code).toBe('CALLER_WORKSPACE');
    expect(readFileSync(pathFor(id),'utf8')).toBe(original);
    const restored=load(store,saved.image,join(root,'output'),host);
    const sealed=readFileSync(restored.session,'utf8');
    expect(sealed).toContain(end);expect(sealed).not.toContain(meta);
    expect(sealed).not.toContain('--allow-active-caller-turn');
    const move=['move','--to','pi',...flags];
    const beforeMove=put(id,JSON.stringify(launcher)+' '+move.join(' '));
    const moved=run(move);
    expect(moved.status,moved.stderr).toBe(0);
    const target=JSON.parse(moved.stdout).restored;
    expect(target.workspace).toBe(project);
    expect(target.workspaceMode).toBe('none');
    const received=readFileSync(target.session,'utf8');
    expect(received).toContain(end);
    expect(received).not.toContain(meta);
    expect(readFileSync(pathFor(id),'utf8')).toBe(beforeMove);
    if(host==='codex'){
      const interrupted=rows(id,cmd);
      interrupted.splice(5,0,event('task_started'),response(message('user','Canceled question')),event('turn_aborted'));
      writeFileSync(pathFor(id),interrupted.map(row=>JSON.stringify(row)+'\n').join(''));
      const previous=run();
      expect(previous.status,previous.stderr).toBe(0);
      const recovered=load(store,JSON.parse(previous.stdout).image,join(root,'previous'),host);
      expect(readFileSync(recovered.session,'utf8')).not.toContain('Canceled question');
    }
    const loading:RecordValue[]=rows(id,cmd);
    const tail=loading.pop()!;
    if(host==='codex'){
      loading.push(response({type:'function_call',name:'exec_command',call_id:'read-skill',
        arguments:JSON.stringify({cmd:'cat '+join(home,'.codex/skills/capsule/SKILL.md')})}),
        response({type:'function_call_output',call_id:'read-skill',output:'Skill documentation'}),
        response({type:'function_call',name:'functions.request_user_input_async',call_id:'choose',
          arguments:JSON.stringify({questions:[{title:'Keep both copies?'}]})}),
        response({type:'function_call_output',call_id:'choose',output:'{}'}),
        response({type:'custom_tool_call',name:'exec',call_id:'capture',
          input:'text(await tools.exec_command('+JSON.stringify({cmd})+'))'}));
    }else{
      const skill=randomUUID(),result=randomUUID();
      loading.push({...tail,uuid:skill,message:{role:'assistant',content:[{type:'tool_use',name:'Skill',id:'load',input:{skill:'capsule'}}]}},
        {...tail,type:'user',uuid:result,parentUuid:skill,message:{role:'user',content:[{type:'tool_result',tool_use_id:'load',content:'Skill documentation'}]}},
        {...tail,parentUuid:result});
    }
    writeFileSync(pathFor(id),loading.map(r=>JSON.stringify(r)+'\n').join(''));
    const afterSkill=run();expect(afterSkill.status,afterSkill.stderr).toBe(0);
    for(const directory of [JSON.stringify(project),"'"+project+"'",'.']){
      put(id,'cd '+directory+' && '+cmd);
      const result=run();expect(result.status,result.stderr).toBe(0);
    }
    if(host==='claude'){
      for(const [envName,provided,literal] of [
        ['CLAUDE_CODE_SESSION_ID','','""'],
        ['CLAUDE_CODE_SESSION_ID','','"${CLAUDE_SESSION_ID}"'],
        ['CLAUDE_SESSION_ID','  ','"  "'],
      ] as const){
        const cliArgs=args.map(arg=>arg===id?provided:arg);
        put(id,cmd.replace(id,literal));
        const single={...env,CLAUDE_CODE_SESSION_ID:undefined,CLAUDE_SESSION_ID:undefined,[envName]:id};
        const fallback=spawnSync(process.execPath,[cli,...cliArgs],{cwd:project,encoding:'utf8',env:single});
        expect(fallback.status,fallback.stderr).toBe(0);
      }
    }
    // Pure observers (including a simultaneous read) and shell pipelines do
    // not make a meta turn part of the captured business conversation.
    const ctx={id,nativeCwd:project,workspace:project,args};
    const direct='cap '+args.join(' ');
    function checkpoint():string{
      const directory=mkdtempSync(join(root,'prefix-'));
      return readFileSync(writeCallerPrefix(host,pathFor(id),directory,ctx),'utf8');
    }
    for(const line of [cmd+' && pwd','cd '+JSON.stringify(project)+' && pwd && '+cmd,
      'NO_COLOR=1 '+cmd+' 2>&1 | head -n 8', 'pwd; ls; '+cmd]){
      put(id,line.replace(JSON.stringify(launcher),'cap'),true);
      expect(checkpoint()).toContain(end);
      expect(inspectCallerTail(host,pathFor(id),ctx).pendingCallId).toBe('pkg');
    }
    if(host==='claude'){
      // The slash request and its expanded skill are flushed before the
      // executing Bash call in Claude Code 2.1.348.
      const batch=rows(id,direct);
      const bash=batch.pop()!,ask=batch.at(-1)!;
      const head={cwd:project,sessionId:id,version:'2.1.348',timestamp:time,isSidechain:false};
      Object.assign(ask,head,{message:{role:'user',content:'<command-message>cap</command-message>\n<command-name>/cap</command-name>'}});
      const skill={...head,type:'user',isMeta:true,uuid:randomUUID(),parentUuid:ask.uuid,message:{role:'user',content:[{type:'text',text:'Save the current chat.'}]}};
      Object.assign(bash,head,{parentUuid:skill.uuid});
      const initial=[...batch,skill].map(x=>JSON.stringify(x)+'\n').join('');
      const line=JSON.stringify(bash)+'\n';
      writeFileSync(pathFor(id),initial);
      const writer=Bun.spawn([process.execPath,'-e',
        "await Bun.sleep(65); require('node:fs').appendFileSync(process.argv[1],process.argv[2])",pathFor(id),line],
        {cwd:project,env,stdout:'ignore',stderr:'pipe'});
      const prefix=checkpoint();
      expect(await writer.exited).toBe(0);
      expect(prefix).toContain(end);
      expect(prefix).not.toContain('command-message');
      expect(prefix).not.toContain('Save the current chat.');
      const second={...bash,uuid:randomUUID(),parentUuid:bash.uuid,message:{role:'assistant',content:[
        {type:'tool_use',id:'second',name:'Bash',input:{command:direct}}]}};
      writeFileSync(pathFor(id),initial+line+JSON.stringify(second)+'\n');
      expect(checkpoint).toThrow('identify the running');
      writeFileSync(pathFor(id),initial);
      expect(checkpoint).toThrow('identify the running');
    }
    const beforeRejection=store.readRef('current');
    for(const shell of ['echo '+JSON.stringify(cmd),'cd '+JSON.stringify(root)+' && '+cmd,
      'cd "$(pwd)" && '+cmd,cmd+' > paper.tex','touch paper.tex; '+cmd,
      'cd . && '+cmd.replace(launcher,'$(pwd)/cap')]){
      put(id,shell.replace(JSON.stringify(launcher),'cap'));expect(checkpoint).toThrow();
      expect(store.readRef('current')).toBe(beforeRejection);
    }
    const calls=rows(id,direct);
    if(host==='codex'){
      const shell=response({type:'local_shell_call',id:'local',status:'completed',action:{type:'exec',command:['touch','draft.txt']}});
      writeFileSync(pathFor(id),[...calls.slice(0,-1),shell,calls.at(-1)].map(r=>JSON.stringify(r)+'\n').join(''));
      expect(checkpoint).toThrow('file-changing operation');
      for(const type of ['DynamicToolCall','CollabAgentToolCall','McpToolCall','ImageGeneration']){
        const tool=codexRecord('event_msg',{type:'item_completed',item:{type,id:'pending'}});
        writeFileSync(pathFor(id),[...calls.slice(0,-1),tool,calls.at(-1)].map(r=>JSON.stringify(r)+'\n').join(''));
        expect(checkpoint).toThrow('read-only');
      }
      calls.splice(-1,0,response({type:'custom_tool_call',name:'apply_patch',call_id:'patch',input:'recorded only'}));
    }else{
      const last=calls[calls.length-1].message as RecordValue;
      (last.content as RecordValue[]).unshift({type:'tool_use',id:'change-file',name:'Edit',input:{file_path:'paper.tex'}});
    }
    writeFileSync(pathFor(id),calls.map(r=>JSON.stringify(r)+'\n').join(''));
    // Fallback identity discovery must not silently ignore a matching sibling
    // just because the sibling's current turn also contains a file edit.
    expect(inspectCallerTail(host,pathFor(id),ctx).pendingCallId).toBe('pkg');
    const mixed=run();expect(mixed.status).toBe(1);
    expect(JSON.parse(mixed.stderr)).toMatchObject({code:'CALLER_WRITE',next:expect.stringContaining('separate')});
    expect(mixed.stderr).toContain('本轮有文件修改');expect(store.readRef('current')).toBe(beforeRejection);
    put(id,direct);
    expect(()=>writeCallerPrefix(host,pathFor(id),mkdtempSync(join(root,'stale-')),{...ctx,expectedCallId:'old'})).toThrow('invocation changed');
    if(host==='codex'){
      const first=rows(id,cmd);
      writeFileSync(pathFor(id),[first[0],...first.slice(5)].map(r=>JSON.stringify(r)+'\n').join(''));
      expect(run().stderr).toContain('preceding completed business turn');
    }
    rmSync(pathFor(id));
    const noFallback=run();expect(noFallback.status).toBe(1);expect(noFallback.stderr).toContain('locate the caller');
  }finally{rmSync(root,{recursive:true,force:true});}
},50000);

test('handoff aliases only identify the exact pending caller',()=>{
  for(const verb of ['move','mv','migrate']){
    const args=[verb,'--harness','codex','--allow-active-caller-turn','--to','pi','--json'];
    const ctx={args,workspace:realpathSync(tmpdir())};
    const effects=(cmd:string)=>callerEffects('codex','exec_command',{cmd},ctx);
    expect(effects('cap '+args.join(' '))).toEqual(['caller']);
    expect(effects('cap '+args.join(' ').replace('--to pi','--to claude'))).not.toContain('caller');
    expect(effects('cap load demo')).toEqual(['unknown']);
  }
});

test('classifies the effects of an observed JS and shell call without executing it',()=>{
  const ctx={args:['move','--to','dsh','--allow-active-caller-turn'],workspace:realpathSync(tmpdir())};
  const cmd='cap '+ctx.args.join(' ');
  const effects=(code:string)=>callerEffects('codex','js_repl',{code},ctx);
  expect(effects('await tools.exec_command({cmd:'+JSON.stringify(cmd+' 2>&1')+'})')).toEqual(['caller']);
  expect(effects('const r=await tools.exec_command({cmd:"pwd"}); nodeRepl.write(r.output);')).toEqual(['read']);
  expect(effects('await tools.exec_command({cmd:"ls"}); await tools.exec_command({cmd:'+JSON.stringify(cmd)+'})')).toEqual(['read','caller']);
  expect(effects('text(await tools.exec_command({cmd:"printf x > paper.tex; '+cmd+'"}));')).toEqual(['write','read','caller']);
  expect(effects('text(await tools.exec_command({cmd:"'+cmd+'"})); extraWork()')).toEqual(['unknown']);
  expect(callerEffects('codex','shell_command',{command:"echo '"+cmd+"'"},ctx)).toEqual(['read']);
  expect(callerEffects('claude','Bash',{command:'rm target; '+cmd},ctx)).toEqual(['write','caller']);
  expect(callerEffects('codex','exec_command',{cmd:"awk 'BEGIN{exit}' && "+cmd},ctx)).toEqual(['unknown','caller']);
});

test('a growing rollout yields appended operations and detects a rewritten prefix',()=>{
  const root=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-active-extent-'));
  try{
    const path=join(root,'session.jsonl');
    writeFileSync(path,'earlier');
    const growing=callerTranscriptBytes(path);
    expect(growing.next().value!.toString()).toBe('earlier');
    appendFileSync(path,'new file operation');
    expect(growing.next().value!.toString()).toBe('new file operation');
    expect(growing.next().done).toBe(true);
    const changed=callerTranscriptBytes(path);
    changed.next();
    writeFileSync(path,'different, much longer transcript entirely');
    expect(()=>changed.next()).toThrow('transcript changed');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('file redirects and tee permit private temporary logs outside the project only',()=>{
  const base=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'caller-redirect-')));
  const project=join(base,'project'),log=join(base,'capture.log');
  try{
    mkdirSync(project);writeFileSync(log,'');writeFileSync(join(project,'existing'),'');
    const ctx={workspace:project,args:['save','--allow-active-caller-turn']};
    const run=(command:string)=>callerEffects('claude','Bash',{command},ctx);
    const pack='cap '+ctx.args.join(' ');
    expect(run(pack+' 2>&1 | tee '+log)).toEqual(['caller','read']);
    expect(run(pack+' >> '+log)).toEqual(['caller']);
    expect(run(pack+' 2> missing.log')).toContain('write');
    expect(run(pack+' | tee '+join(project,'existing'))).toContain('write');
    const link=join(base,'linked.log');symlinkSync(log,link);
    expect(run(pack+' > '+link)).toContain('write');
    linkSync(log,join(project,'second-name'));
    expect(run(pack+' > '+log)).toContain('write');
    expect(run(pack+' -o existing')).toEqual(['unknown']);
    expect(callerEffects('claude','Bash',{command:pack+' -o existing'},{...ctx,args:[...ctx.args,'-o','existing']})).toEqual(['caller-output']);
  }finally{rmSync(base,{recursive:true,force:true});}
});

test('Antigravity CLI foreground caller uses its indexed workspace and excludes daemon or write calls', async()=>{
  const {antigravityCallerEffects}=await import('../src/harnesses/antigravity/caller-effects.ts');
  const args=['move','--harness','antigravity','--to','pi','--allow-active-caller-turn'];
  const ctx={args,workspace:process.cwd()};
  const call={toolSummary:'Move this conversation',CommandLine:'cap '+args.join(' ')};
  expect(antigravityCallerEffects('run_command',call,ctx)).toEqual(['caller']);
  expect(antigravityCallerEffects('run_command',{...call,IsDaemon:true},ctx)).toEqual(['unknown']);
  expect(antigravityCallerEffects('run_command',{...call,RequestedTerminalID:'another'},ctx)).toEqual(['unknown']);
  expect(antigravityCallerEffects('edit_file',{},ctx)).toEqual(['write']);
  expect(antigravityCallerEffects('read_file',{Path:'fixture.md'},ctx)).toEqual(['read']);
  expect(antigravityCallerEffects('ask_question',{questions:[]},ctx)).toEqual(['read']);
});

test('static Code Mode bindings preserve exact caller commands and reject unknown effects',()=>{
  const ctx={workspace:realpathSync(tmpdir()),args:['save','-t','demo','--allow-active-caller-turn']};
  const effects=(input:string)=>callerEffects('codex','functions.exec',{input},ctx);
  const cmd='cap '+ctx.args.join(' ');
  const setup='const name="demo"; const cmd=`cap save -t ${name} --allow-active-caller-turn`; ';
  expect(effects(setup+'const opts={cmd}; const result=await tools.exec_command(opts); text(JSON.stringify(result));')).toEqual(['caller']);
  expect(effects('const run=async cmd=>tools.exec_command({cmd}); text(await run("'+cmd+'"));')).toEqual(['caller']);
  expect(effects(setup+'const ok=true; if(ok){await tools.exec_command({cmd});}')).toEqual(['caller']);
  expect(effects('const cmd="touch data"; await tools.exec_command({cmd});')).toEqual(['write']);
  for(const code of [
    'let cmd="pwd"; await tools.exec_command({cmd})',
    'const cmd=process.env.CMD; await tools.exec_command({cmd})',
    'const cmd=`pwd ${unknown()}`; await tools.exec_command({cmd})',
    'if(flag) await tools.exec_command({cmd:"pwd"});',
    'const run=cmd=>{other();return tools.exec_command({cmd})};await run("pwd")',
    'const tools=1;await tools.exec_command({cmd:"pwd"})',
    'const result=await tools.exec_command({cmd:"pwd"}); text(JSON.stringify(other()))',
    'await tools.exec_command({cmd:"pwd",shell:"custom"})',
    'const opts={cmd:"pwd"};opts.cmd="touch x";await tools.exec_command(opts)',
    'const cmd="pwd";await tools.exec_command({cmd});sideEffect()',
  ])expect(effects(code)).toEqual(['unknown']);
});

test('read-only CLI probes do not authorize output paths, subprocesses or writes',()=>{
  const ctx={workspace:realpathSync(tmpdir()),args:[]};
  const effects=(cmd:string)=>callerEffects('codex','exec_command',{cmd},ctx);
  for(const cmd of ['cap images --json','cap image ls --json','cap inspect example','cap plan --estimate-cas','cap diff a b','cap audit a',
    'command -v cap','uname -s','du -sh .','df -h .','stat source','cap --version'])
    expect(effects(cmd)).toEqual(['read']);
  for(const cmd of ['cap plan > file','cap images -o file','cap image ls --store local','cap image rm demo','cap image rename a b','cap inspect foo --store local','cap save -t test --help > file',
    'find . -delete','git status --output=file','cap plan && touch file','stat source | tee file','cap export demo'])
    expect(effects(cmd).some(effect=>effect==='unknown'||effect==='write')).toBe(true);
  expect(callerEffects('claude','AskUserQuestion',{questions:[]},ctx)).toEqual(['read']);
  expect(callerEffects('codex','request_user_input',{questions:[]},ctx)).toEqual(['read']);
  expect(callerEffects('codex','functions.request_user_input',{questions:[]},ctx)).toEqual(['read']);
  const ask='request_user_input_async';
  for(const name of [ask,'functions.'+ask]){
    expect(callerEffects('codex',name,{questions:[]},ctx)).toEqual(['read']);
    expect(callerEffects('claude',name,{questions:[]},ctx)).toEqual(['unknown']);
    expect(callerEffects('codex',name,null,ctx)).toEqual(['unknown']);
  }
  for(const name of ['mcp__node_repl.'+ask,'mcp__other__'+ask,ask+'_write'])
    expect(callerEffects('codex',name,{questions:[]},ctx)).toEqual(['unknown']);
});
