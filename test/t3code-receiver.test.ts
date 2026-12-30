import {test,expect} from 'bun:test';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,sep} from 'node:path';
import {resultText} from '../src/cli-result.ts';
import {save} from '../src/image.ts';
import {closeGraphSeal} from '../src/storage/graph/seal.ts';
import {Store} from '../src/store.ts';
import {rowsFromFile} from '../src/session-io.ts';
import {nativeSurface} from './regression-corpus/native-surface.ts';
import {writeNativeFixture,question,finalAnswer} from './regression-corpus/RC-002-codex-ambient-xml-and-file-mentions/fixture.ts';
import {t3Fixture} from './t3code-fixture.ts';

function fixture(source:'pi'|'dsh'|'claude'|'codex'='pi'){
  const f=t3Fixture();
  f.add();
  const files=[f.session,f.session+'-wal'];
  const before=files.map(path=>readFileSync(path));
  const session=writeNativeFixture(source,f.root,f.cwd);
  const store=new Store(join(f.env.CAPSULE_HOME,'store'));
  const {image}=save(store,{harness:source,session,workspace:f.cwd,statCache:false});
  closeGraphSeal(store.root);
  const env:NodeJS.ProcessEnv={PATH:process.env.PATH,...f.env};
  async function cli(...args:string[]){
    const child=Bun.spawn([process.execPath,join(import.meta.dir,'../src/cli.ts'),...args,'--json'],
      {cwd:f.cwd,env,stdout:'pipe',stderr:'pipe'});
    const [code,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    if(code!==0)throw new Error(stderr||stdout);
    return JSON.parse(stdout);
  }
  return {...f,cli,env,image,sessionPath:session,close(){
    try{expect(files.map(path=>readFileSync(path))).toEqual(before);}finally{f.close();}
  }};
}

for(const [source,provider] of [['pi','codex'],['dsh','claude'],['claude','claude'],['codex','codex']] as const){
  test('T3 offline '+source+' publishes a resumable '+provider+' log and leaves projections intact',async()=>{
    const f=fixture(source);
    try{
      // Keep both PATH and Windows Store provider discovery inside the
      // fixture. Offline delivery must not invoke a locally installed CLI.
      Object.assign(f.env,{PATH:f.root,SystemRoot:f.root,USERPROFILE:f.root,CAPSULE_NO_UPDATE_CHECK:'1'});
      const options=source==='dsh'?['--t3-provider','claude']:[];
      const r=source==='pi'?(await f.cli('move','--image',f.image,'--to','t3code')).restored:
        await f.cli('load',f.image,'--to','t3code',...options);
      expect(r).toMatchObject({workspace:f.cwd,harness:provider,requestedHarness:'t3code',t3code:{provider,status:'manual'}});
      expect(r.t3code.instructions).toContain('import local');
      const summary=resultText('load',r,{elapsed:1,isolated:false,workspaceHandoff:false});
      expect(summary).toContain('T3 Code · native session only');
      expect(summary).toContain(r.t3code.instructions);
      expect(r.resumeArgv).toContain(r.sessionId);
      expect(r.session.startsWith(join(f.root,'.'+provider))).toBe(true);
      expect(JSON.parse(readFileSync(join(r.directory,'recovery.json'),'utf8')).t3code).toEqual(r.t3code);
      const chat=nativeSurface(provider,rowsFromFile(r.session));
      if(source===provider)expect(chat.conversation.some(m=>m.role==='user'&&m.text.endsWith(question))).toBe(true);
      else expect(chat.conversation).toContainEqual({role:'user',text:question});
      expect(chat.conversation.at(-1)).toEqual({role:'assistant',text:finalAnswer});
    }finally{f.close();}
  },15000);
}

test('T3 isolated state and invalid options leave active profiles alone',async()=>{
  const f=fixture();
  try{
    const args=['load',f.image,'--to','t3code'];
    await expect(f.cli(...args,'--t3-provider','other')).rejects.toThrow('--t3-provider');
    await expect(f.cli('load',f.image,'--to','claude','--t3-provider','codex')).rejects.toThrow('--to t3code');
    const r=await f.cli(...args,'--t3-provider','claude','--isolated-state');
    expect(r.t3code).toMatchObject({status:'isolated',provider:'claude'});
    expect(r.session.startsWith(r.directory)).toBe(true);
    expect(existsSync(join(f.root,'.claude'))).toBe(false);
    expect(existsSync(join(f.root,'.codex'))).toBe(false);
  }finally{f.close();}
});

test('T3 can bind a registered linked checkout while protecting the profile',async()=>{
  const f=fixture();
  try{
    const parent=join(f.home,'worktrees'),checkout=join(parent,'feature');
    mkdirSync(parent);
    const git=(...args:string[])=>execFileSync('git',args,{cwd:f.cwd,env:f.env,stdio:'pipe'});
    git('init','-q');
    git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-m','initial');
    git('worktree','add','-b','fixture',checkout);
    const move=(into:string)=>f.cli('move','--image',f.image,'--to','t3code','--into',into);
    for(const path of [parent,join(parent,'other'),f.directory,f.home])await expect(move(path)).rejects.toThrow('receiving profiles');
    const mock=server(f);
    try{
      const {restored}=await f.cli('move','--image',f.image,'--to','t3code','--into',checkout,...authorized);
      expect(restored.workspace).toBe(checkout);
      expect([...rowsFromFile(restored.session)][0].payload.cwd).toBe(checkout);
      expect(restored.t3code).toMatchObject({workspaceRoot:f.cwd,status:'project-imported'});
      expect(mock.calls[1].payload).toEqual({projectId:'demo',expectedWorkspaceRoot:f.cwd});
    }finally{mock.stop();}
  }finally{f.close();}
},15000);

const authorized=['--t3-import-project','demo'];
interface Frame {_tag:'Request';id:string;tag:string;payload:Record<string,string>;headers:[]}
function nativeLogs(root:string,provider:string){
  const home=join(root,'.'+provider);
  const prefix=(provider==='codex'?'sessions':'projects')+sep;
  return readdirSync(home,{recursive:true,encoding:'utf8'}).filter(p=>p.startsWith(prefix)&&p.endsWith('.jsonl')).map(p=>join(home,p));
}

function server(f:ReturnType<typeof fixture>,provider='codex'){
  const calls:Frame[]=[],token=randomUUID(),ticket=randomUUID();
  let tickets=0;
  const controls={
    scan:(c:object):object=>({candidates:[c]}),
    exit:():object|undefined=>({importedCount:1,skippedCount:0}),
    delay:Promise.resolve(),
  };
  const listener=Bun.serve({
    hostname:'127.0.0.1',port:0,
    fetch(req,server){
      const url=new URL(req.url);
      if(url.pathname==='/api/auth/websocket-ticket/rpc'&&req.method==='POST'&&req.headers.get('authorization')==='Bearer '+token){
        tickets++;
        return Response.json({ticket,expiresAt:new Date(Date.now()+60000).toISOString()});
      }
      if(url.pathname==='/ws'&&url.searchParams.get('orchestrationProtocol')==='2'&&url.searchParams.get('wsTicket')===ticket&&server.upgrade(req))return;
      return new Response('Denied',{status:403});
    },
    websocket:{async message(socket,data){
      const frame=JSON.parse(String(data)) as Frame;
      calls.push(frame);
      let value;
      if(frame.tag==='agentSessions.scan'){
        await controls.delay;
        const [log]=nativeLogs(f.root,provider);
        const lastActiveAt=statSync(log).mtime.toISOString();
        const candidate={title:'fixture',path:f.cwd,projectId:'demo',alreadyImported:true,threadCount:1,
          sources:[provider==='claude'?'claudeAgent':'codex'],lastActiveAt};
        value={scannedAt:new Date().toISOString(),...controls.scan(candidate)};
      }else if(frame.tag==='agentSessions.import')value=controls.exit();
      if(value===undefined){socket.close();return;}
      socket.send(JSON.stringify({_tag:'Exit',requestId:frame.id,exit:{_tag:'Success',value}}));
    }},
  });
  f.env.CAPSULE_T3_TOKEN=token;
  const runtime={version:1,port:listener.port,pid:process.pid,origin:listener.url.origin,startedAt:new Date().toISOString()};
  writeFileSync(join(f.directory,'server-runtime.json'),JSON.stringify(runtime));
  return {calls,controls,token,ticket,get tickets(){return tickets;},stop:()=>listener.stop(true)};
}

test('T3 authenticated project scan, explicit import and durable reuse across load and move',async()=>{
  const f=fixture(),mock=server(f);
  try{
    const args=['load',f.image,'--to','t3code'];
    const first=await f.cli(...args);
    expect(first.t3code).toMatchObject({status:'manual',projectId:'demo'});
    expect(first.t3code.reason).toContain('--t3-import-project demo');
    expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan']);
    const result=await f.cli(...args,...authorized);
    expect(mock.tickets).toBe(2);
    expect(mock.calls.slice(1)).toEqual([
      {_tag:'Request',id:'1',tag:'agentSessions.scan',headers:[],payload:{}},
      {_tag:'Request',id:'2',tag:'agentSessions.import',headers:[],payload:{projectId:'demo',expectedWorkspaceRoot:f.cwd}},
    ]);
    expect(result).toMatchObject({reused:true,sessionId:first.sessionId,t3code:{provider:'codex',status:'project-imported',importedCount:1,skippedCount:0}});
    const again=(await f.cli('move','--image',f.image,'--to','t3code',...authorized)).restored;
    expect(again.sessionId).toBe(result.sessionId);
    expect(again.t3code).toEqual(result.t3code);
    expect(nativeLogs(f.root,'codex')).toEqual([result.session]);
    expect(mock.calls).toHaveLength(3);
    const receipt=readFileSync(join(result.directory,'recovery.json'),'utf8');
    expect(JSON.parse(receipt).t3code).toEqual(result.t3code);
    const ledger=join(f.env.CAPSULE_HOME!,'t3code-receipts');
    const audit=receipt+JSON.stringify(again)+readFileSync(join(ledger,readdirSync(ledger).find(file=>file.endsWith('.json'))!),'utf8');
    for(const secret of [mock.ticket,mock.token])expect(audit).not.toContain(secret);
  }finally{mock.stop();f.close();}
},15000);

test('T3 does not authorize an unrelated, mixed, ambiguous, truncated or stale project scan',async()=>{
  const f=fixture(),mock=server(f);
  try{
    const args=['load',f.image,'--to','t3code',...authorized];
    const cases=[
      (c:object)=>({candidates:[{...c,path:f.root}]}),
      (c:object)=>({candidates:[{...c,threadCount:2}]}),
      (c:object)=>({candidates:[{...c,sources:['claudeAgent','codex']}]}),
      (c:object)=>({candidates:[{...c,sources:['pi']}]}),
      (c:object)=>({candidates:[{...c,lastActiveAt:null}]}),
      (c:object)=>({candidates:[{...c,lastActiveAt:new Date(0).toISOString()}]}),
      (c:object)=>({candidates:[{...c,projectId:'different'}]}),
      (c:object)=>({candidates:[{...c,alreadyImported:false,projectId:undefined}]}),
      (c:object)=>({candidates:[c,c]}),
      (c:object)=>({candidates:[c],truncated:true}),
      (c:object)=>({candidates:[c,{path:f.cwd}]}),
    ];
    for(const scan of cases){
      mock.controls.scan=scan;
      const result=await f.cli(...args);
      expect(result.t3code.status).toBe('manual');
      expect(existsSync(result.session)).toBe(true);
    }
    expect(mock.calls.map(c=>c.tag)).toEqual(cases.map(()=>'agentSessions.scan'));
    expect(nativeLogs(f.root,'codex')).toHaveLength(1);
  }finally{mock.stop();f.close();}
},15000);

for(const outcome of ['disconnect','zero','skipped','invalid'] as const){
  test('T3 '+outcome+' after import keeps native state without resubmission',async()=>{
    const f=fixture('dsh'),mock=server(f,'claude');
    try{
      delete f.env.CAPSULE_T3_TOKEN;
      f.env.CAPSULE_T3_WS_TICKET=mock.ticket;
      mock.controls.exit=()=>outcome==='disconnect'?undefined:outcome==='invalid'?{importedCount:'1'}:
        {importedCount:0,skippedCount:outcome==='skipped'?1:0};
      const into=join(f.root,'restored');
      mock.controls.scan=c=>({candidates:[{...c,path:into}]});
      const args=['load',f.image,'--to','t3code','--t3-provider','claude','--into',into,...authorized];
      const first=await f.cli(...args);
      expect(first.t3code.status).toBe('unconfirmed');
      const second=await f.cli(...args);
      expect(second.sessionId).toBe(first.sessionId);
      expect(second.t3code).toEqual(first.t3code);
      expect(mock.tickets).toBe(0);
      expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan','agentSessions.import']);
      expect(nativeLogs(f.root,'claude')).toEqual([first.session]);
    }finally{mock.stop();f.close();}
  },10000);
}

test('T3 scope and authentication failure never roll back publication or send an import',async()=>{
  const f=fixture(),mock=server(f);
  try{
    const args=['load',f.image,'--to','t3code',...authorized];
    await expect(f.cli(...args,'--isolated-state')).rejects.toThrow('--t3-import-project');
    await f.cli('load',f.image,'--to','t3code','--isolated-state');
    f.env.CAPSULE_T3_URL='http://example.invalid';
    const offline=await f.cli(...args);
    expect(offline.t3code.status).toBe('manual');
    delete f.env.CAPSULE_T3_URL;
    f.env.CAPSULE_T3_TOKEN=randomUUID();
    const denied=await f.cli(...args);
    expect(denied.t3code.status).toBe('manual');
    expect(denied.sessionId).toBe(offline.sessionId);
    expect(mock.calls).toEqual([]);
    expect(mock.tickets).toBe(0);
    writeFileSync(denied.session,'changed');
    f.env.CAPSULE_T3_TOKEN=mock.token;
    await expect(f.cli(...args)).rejects.toThrow('native session has changed');
    expect(nativeLogs(f.root,'codex')).toHaveLength(1);
    expect(mock.calls).toEqual([]);
  }finally{mock.stop();f.close();}
},10000);

test('T3 concurrent retry cannot publish or authorize the same delivery twice',async()=>{
  const f=fixture(),mock=server(f);
  const args=['load',f.image,'--to','t3code',...authorized];
  let release!:()=>void;
  mock.controls.delay=new Promise<void>(resolve=>{release=resolve;});
  const initial=f.cli(...args);
  try{
    for(let attempt=0;attempt<100&&!mock.calls.length;attempt++)await Bun.sleep(25);
    expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan']);
    await expect(f.cli(...args)).rejects.toThrow('already running');
    release();
    const result=await initial;
    expect(result.t3code.status).toBe('project-imported');
    expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan','agentSessions.import']);
    expect(nativeLogs(f.root,'codex')).toHaveLength(1);
  }finally{release();await initial.catch(()=>{});mock.stop();f.close();}
},10000);

test('T3 repeated live handoff reuses the same session after creating a project',async()=>{
  const f=fixture(),mock=server(f);
  try{
    const into=join(f.root,'another-project');
    mock.controls.scan=c=>({candidates:[{...c,path:into}]});
    const args=['move','--session',f.sessionPath,'--harness','pi','--into',into,'--to','t3code',...authorized];
    const first=await f.cli(...args);
    const again=await f.cli(...args);
    expect(first.restored.t3code.status).toBe('project-imported');
    expect(again.restored).toMatchObject({reused:true,sessionId:first.restored.sessionId,workspaceScope:'unchanged'});
    expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan','agentSessions.import']);
    expect(nativeLogs(f.root,'codex')).toHaveLength(1);
  }finally{mock.stop();f.close();}
},10000);

test('T3 archive retry authorizes the existing native publication and preserves local edits',async()=>{
  const f=fixture(),mock=server(f);
  try{
    const archive=join(f.root,'transfer.capsule'),into=join(f.root,'new-project');
    await f.cli('export',f.image,'-o',archive);
    mock.controls.scan=c=>({candidates:[{...c,path:into}]});
    const args=['load',archive,'--to','t3code','--into',into];
    const first=await f.cli(...args);
    expect(first.restored.t3code.status).toBe('manual');
    const local=join(into,'local.txt');
    writeFileSync(local,'preserve this edit');
    const second=await f.cli(...args,...authorized);
    expect(second.restored.t3code.status).toBe('project-imported');
    expect(second.restored.sessionId).toBe(first.restored.sessionId);
    expect(readFileSync(local,'utf8')).toBe('preserve this edit');
    expect(mock.calls.map(c=>c.tag)).toEqual(['agentSessions.scan','agentSessions.scan','agentSessions.import']);
    expect(nativeLogs(f.root,'codex')).toHaveLength(1);
  }finally{mock.stop();f.close();}
},10000);
