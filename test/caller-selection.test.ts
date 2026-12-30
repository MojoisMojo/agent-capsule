import {expect,test} from 'bun:test';
import {randomUUID} from 'node:crypto';
import {appendFileSync,mkdtempSync,mkdirSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {selectCaller} from '../src/caller-selection.ts';
import {writeCallerPrefix} from '../src/sessions/caller/checkpoint.ts';
import {codexRecord} from '../src/codex-rollout.ts';

test('without a host UUID only one pending invocation in this project can select its checkpoint',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-selection-')));
  const keys=['CODEX_HOME','CODEX_THREAD_ID','CLAUDE_CODE_SESSION_ID','CLAUDE_SESSION_ID'];
  const previous=keys.map(key=>process.env[key]);
  try {
    for(const key of keys)delete process.env[key];
    process.env.CODEX_HOME=join(root,'codex');
    const project=join(root,'paper'),other=join(root,'other');
    const pool=join(process.env.CODEX_HOME,'sessions/2026/11/30');
    mkdirSync(pool,{recursive:true});mkdirSync(project);mkdirSync(other);
    const args=['move','--harness','codex','--allow-active-caller-turn','--to','dsh','--json'];
    const time=new Date().toISOString();
    const write=(id:string,cwd:string,tool:string|null,callId='live')=>{
      const message=(role:string,text:string)=>codexRecord('response_item',{type:'message',role,content:[{type:role==='user'?'input_text':'output_text',text}]});
      const event=(type:string)=>codexRecord('event_msg',{type});
      const rows=[codexRecord('session_meta',{id,cwd,timestamp:time,cli_version:'0.166.0-alpha.6',originator:'Codex Desktop'}),event('task_started'),
        message('user','Revise the introduction.'),message('assistant','Business reply.'),event('task_complete')];
      if(tool!==null)rows.push(event('task_started'),message('user','$cap move this conversation to DSH'),
        codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:callId,arguments:JSON.stringify({cmd:tool})}));
      const path=join(pool,'rollout-2026-11-30T01-00-00-'+id+'.jsonl');
      writeFileSync(path,rows.map(r=>JSON.stringify(r)+'\n').join(''));return path;
    };
    const select=()=>selectCaller('codex',undefined,project,args);
    const command=['cap',...args].join(' ');
    const id=randomUUID(),sibling=randomUUID();
    write(id,project,null);
    write(randomUUID(),other,command);
    expect(select).toThrow('locate the caller');
    const file=write(id,project,command);
    write(sibling,project,'pwd');
    const match=select();
    expect(match.session).toBe(file);
    expect(match.caller.expectedCallId).toBe('live');
    const input=readFileSync(file,'utf8');
    const prefix=readFileSync(writeCallerPrefix('codex',file,root,match.caller),'utf8');
    expect(prefix).toContain('Business reply.');expect(prefix).not.toContain('--allow-active-caller-turn');
    expect(readFileSync(file,'utf8')).toBe(input);
    write(sibling,project,command);
    expect(select).toThrow('locate the caller');
    const another=codexRecord('response_item',{type:'function_call',name:'exec_command',call_id:'second-active-call',arguments:JSON.stringify({cmd:command})});
    appendFileSync(file,JSON.stringify(another)+'\n');
    // One session has two pending callers; its sibling has one. Neither can
    // be attributed to the current process without an ID.
    expect(select).toThrow('locate the caller');
    // The first pass must never authorize a different active turn on re-read.
    write(id,project,command,'replacement-call');
    const stage=join(root,'second-stage');mkdirSync(stage);
    expect(()=>writeCallerPrefix('codex',file,stage,match.caller)).toThrow();
    process.env.CODEX_THREAD_ID=id;
    expect(()=>selectCaller('codex',sibling,project,args)).toThrow('UUID');
    expect(select().session).toBe(file);
  }finally{
    for(let i=0;i<keys.length;i++){if(previous[i]===undefined)delete process.env[keys[i]];else process.env[keys[i]]=previous[i];}
    rmSync(root,{recursive:true,force:true});
  }
});

test('Claude fallback selection requires the exact pending save and never overrides the host session ID',()=>{
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'claude-selection-')));
  const keys=['HOME','CLAUDE_CONFIG_DIR','CLAUDE_CODE_SESSION_ID','CLAUDE_SESSION_ID'];
  const previous=keys.map(key=>process.env[key]);
  try{
    for(const key of keys)delete process.env[key];
    process.env.HOME=join(root,'home');
    process.env.CLAUDE_CONFIG_DIR=join(process.env.HOME,'.claude');
    const project=join(root,'work'),pool=join(process.env.CLAUDE_CONFIG_DIR,'projects','fixture');
    mkdirSync(pool,{recursive:true});mkdirSync(project);
    const args=['save','-t','shipped','--harness','claude','--allow-active-caller-turn','--json'];
    const select=()=>selectCaller('claude',undefined,project,args);
    const write=(sessionId:string,command?:string)=>{
      const head={sessionId,cwd:project,version:'2.1.348',timestamp:new Date().toISOString(),isSidechain:false};
      const uuid=randomUUID(),meta=randomUUID();
      const rows=[
        {...head,uuid,type:'user',parentUuid:null,message:{role:'user',content:'<command-name>/cap</command-name>'}},
        {...head,uuid:meta,type:'user',parentUuid:uuid,isMeta:true,message:{role:'user',content:'Save this chat.'}},
        ...command?[{...head,uuid:randomUUID(),type:'assistant',parentUuid:meta,message:{role:'assistant',
          content:[{type:'tool_use',name:'Bash',id:'save-call',input:{command}}]}}]:[],
      ];
      writeFileSync(join(pool,sessionId+'.jsonl'),rows.map(row=>JSON.stringify(row)+'\n').join(''));
    };
    const id=randomUUID(),other=randomUUID(),command='cap '+args.join(' ');
    write(id);write(other,command.replace('shipped','different'));
    expect(select).toThrow('locate the caller');
    write(id,command);
    expect(select().caller.expectedCallId).toBe('save-call');
    write(other,command);
    expect(select).toThrow('multiple candidates');
    // A host ID narrows the search before Bash has flushed. Checkpoint
    // verification still has to identify the command in this exact file.
    write(id);
    process.env.CLAUDE_SESSION_ID=id;
    expect(select().caller.id).toBe(id);
    expect(()=>selectCaller('claude',other,project,args)).toThrow('UUID');
  }finally{
    for(const [i,key] of keys.entries()){
      if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];
    }
    rmSync(root,{recursive:true,force:true});
  }
});
