import {expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {appendFileSync,copyFileSync,renameSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {shellWord} from '../src/cli-paths.ts';
import {nativeSessionFiles} from '../src/session-discovery.ts';
import {projectKey} from '../src/harnesses/layout.ts';
import {DatabaseSync} from '../src/sqlite.ts';
import {drain,inbox} from '../integrations/pi-roam/inbox.ts';

const shell=Bun.which('sh')!,python=Bun.which('python3')!;
const shellHeader='#!'+shell,pythonHeader='#!'+python;
const systemPath=[dirname(shell),dirname(Bun.which('git')!)].join(':');
const nodeHeader='#!'+Bun.which('env')!+' node';

const runner=resolve(import.meta.dir,'ssh-native-runner.ts');
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-native-ssh-'))),bin=join(root,'bin');mkdirSync(bin);
  const profile=(name:string)=>{
    const home=join(root,name+'-home'),project=join(root,name+'-project'),tools=join(root,name+'-bin');
    for(const path of [home,project,tools])mkdirSync(path);
    const env={HOME:home,CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),
      CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini/antigravity'),CAPSULE_HOME:join(home,'.capsule'),
      CAPSULE_CODEX_BIN:join(tools,'missing-codex'),PATH:tools+':'+bin+':'+systemPath,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8',
      GIT_CONFIG_GLOBAL:join(home,'empty-gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
    writeFileSync(join(project,'AGENTS.md'),'Keep '+name+' project rules.\n');writeFileSync(join(project,'CLAUDE.md'),'Keep '+name+' Claude rules.\n');writeFileSync(join(project,'business.txt'),'Keep '+name+' business files.\n');
    for(const path of [env.PI_CODING_AGENT_DIR,env.CLAUDE_CONFIG_DIR]){mkdirSync(path,{recursive:true});writeFileSync(join(path,'settings.json'),JSON.stringify({owner:name}));}
    return {home,project,tools,env,store:join(root,name+'-store')};
  };
  const local=profile('local'),peer=profile('peer');
  for(const name of ['source-only','shared-review']){
    const path=join(local.project,'.agents/skills',name);mkdirSync(path,{recursive:true});
    writeFileSync(join(path,'SKILL.md'),'# Synthetic review\nRead '+join(local.project,'business.txt')+'\n');
  }
  for(const prefix of ['.agents/skills','.claude/skills']){
    const shared=join(peer.project,prefix,'shared-review');mkdirSync(shared,{recursive:true});writeFileSync(join(shared,'SKILL.md'),'Keep receiving project skill.\n');
  }
  const peerEnv=join(root,'peer-env.json');writeFileSync(peerEnv,JSON.stringify(peer.env));
  writeFileSync(join(bin,'ssh'),shellHeader+'\nset -eu\n[ "$1" = -T ] && [ "$2" = -- ] && [ "$3" = peer ] && [ "$#" = 4 ] || exit 97\nexec sh -c "$4"\n',{mode:0o755});
  const remote=join(bin,"remote capsule's");writeFileSync(remote,shellHeader+'\nexec '+shellWord(process.execPath)+' --no-env-file '+shellWord(runner)+' "$@"\n',{mode:0o755});
  const session=join(local.env.PI_CODING_AGENT_DIR,'sessions','--synthetic--','source.jsonl');mkdirSync(dirname(session),{recursive:true});
  const timestamp='2025-01-01T00:00:00.000Z',ms=Date.parse(timestamp),id='11111111-1111-4111-8111-111111111111';
  writeFileSync(session,[
    {type:'session',version:3,id,cwd:local.project,timestamp},
    {type:'message',id:'user',parentId:null,timestamp,message:{role:'user',content:[{type:'text',text:'Review the synthetic SSH project.'}],timestamp:ms}},
    {type:'message',id:'answer',parentId:'user',timestamp,message:{role:'assistant',content:[{type:'text',text:'Source SSH reply.'}],timestamp:ms,
      stopReason:'stop',api:'openai-completions',provider:'fixture',model:'fixture',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}},
  ].map(row=>JSON.stringify(row)).join('\n')+'\n');
  const invoke=(host:typeof local,spec:Record<string,unknown>)=>{
    const input=join(root,'request.json'),output=join(root,'response.json');writeFileSync(input,JSON.stringify({...spec,output}));rmSync(output,{force:true});
    const result=spawnSync(process.execPath,['--no-env-file',runner,input],{env:{...host.env,CAPSULE_TEST_PEER_ENV:peerEnv,CAPSULE_SSH_REMOTE_BIN:remote},encoding:'utf8',timeout:20000});
    return {code:result.status,stderr:result.stderr,result:existsSync(output)?JSON.parse(readFileSync(output,'utf8')):undefined};
  };
  const saved=invoke(local,{action:'save',store:local.store,harness:'pi',session,workspace:local.project,ref:'source'});
  if(saved.code!==0)throw new Error(saved.stderr);
  const endpoint='ssh://peer'+encodeURI(peer.store),image=saved.result.image;
  return {root,bin,local,peer,peerEnv,session,image,invoke,endpoint,native:(host:typeof local,harness:'pi'|'claude'|'codex'|'dsh')=>[...nativeSessionFiles(harness,host.env,host.home)],close:()=>rmSync(root,{recursive:true,force:true})};
}

test('native SSH push binds a new project and publishes into the receiving host own native session home',()=>{
  const f=fixture();
  try{
    const project=join(f.root,"peer's new project");
    const pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}});
    expect(pushed.code,pushed.stderr).toBe(0);expect(pushed.result.restored.workspace).toBe(project);
    expect(f.native(f.peer,'pi')).toHaveLength(1);expect(pushed.result.restored.session.startsWith(f.peer.env.PI_CODING_AGENT_DIR+'/')).toBe(true);
    expect(readFileSync(pushed.result.restored.session,'utf8')).toContain('Source SSH reply.');
    expect(readFileSync(join(project,'business.txt'),'utf8')).toBe('Keep local business files.\n');
    expect(JSON.parse(readFileSync(join(f.peer.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).owner).toBe('peer');
    expect(pushed.result.restored.native).toBe(true);expect(pushed.result.restored.status).toBe('prepared');expect(pushed.result.restored.projectCreated).toBe(true);
    expect(pushed.result.restored.workspaceScope).toBe('workspace');expect(pushed.result.restored.launcher.available).toBe(false);
    expect(pushed.result.restored.launcher.message).toContain('receiving host');expect(pushed.result.restored.sshResume).toContain('ssh -t -- peer ');
    expect(existsSync(pushed.result.restored.recovery)).toBe(true);
    const argv=join(f.root,'resume-argv.json');
    writeFileSync(join(f.bin,'ssh'),pythonHeader+'\nimport json,os,sys\nwith open(os.environ["CAPSULE_TEST_RESUME_ARGV"],"w") as output: json.dump(sys.argv[1:],output)\n',{mode:0o755});
    const recorded=spawnSync(shell,['-c',pushed.result.restored.sshResume],{env:{...f.local.env,CAPSULE_TEST_RESUME_ARGV:argv},encoding:'utf8'});
    expect(recorded.status,recorded.stderr).toBe(0);expect(JSON.parse(readFileSync(argv,'utf8'))).toEqual(['-t','--','peer',pushed.result.restored.resume]);
  }finally{f.close();}
},30000);

test('a native Pi continuation command keeps its receiving profile in a different login shell',()=>{
  const f=fixture();
  try{
    f.peer.env.PI_CODING_AGENT_DIR=join(f.root,"peer's Pi profile");
    mkdirSync(f.peer.env.PI_CODING_AGENT_DIR);
    writeFileSync(join(f.peer.env.PI_CODING_AGENT_DIR,'settings.json'),JSON.stringify({owner:'peer'}));
    writeFileSync(f.peerEnv,JSON.stringify(f.peer.env));
    const pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,
      options:{native:true,target:'pi',into:f.peer.project}});
    expect(pushed.code,pushed.stderr).toBe(0);
    const observed=join(f.root,'opened-profile.txt'),other=join(f.root,'another-login-profile');
    writeFileSync(join(f.bin,'pi'),shellHeader+'\nprintf "%s" "$PI_CODING_AGENT_DIR" > "$CAPSULE_TEST_OPENED_PROFILE"\n',{mode:0o755});
    const opened=spawnSync(shell,['-c',pushed.result.restored.resume],{env:{...f.peer.env,
      PI_CODING_AGENT_DIR:other,CAPSULE_TEST_OPENED_PROFILE:observed},encoding:'utf8'});
    expect(opened.status,opened.stderr).toBe(0);
    expect(readFileSync(observed,'utf8')).toBe(f.peer.env.PI_CODING_AGENT_DIR);
    // Older native receipts have no piHome. Retrying must keep the same receiver.
    const receipt=JSON.parse(readFileSync(pushed.result.restored.recovery,'utf8'));delete receipt.piHome;
    writeFileSync(pushed.result.restored.recovery,JSON.stringify(receipt));
    const ledgerRoot=join(f.peer.env.CAPSULE_HOME,'ssh-native');
    const ledger=join(ledgerRoot,readdirSync(ledgerRoot).find(name=>name.endsWith('.json'))!);
    const record=JSON.parse(readFileSync(ledger,'utf8'));delete record.recovery.piHome;writeFileSync(ledger,JSON.stringify(record));
    const retried=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,
      options:{native:true,target:'pi',into:f.peer.project}});
    expect(retried.code,retried.stderr).toBe(0);expect(retried.result.restored.reused).toBe(true);
    const resumed=spawnSync(shell,['-c',retried.result.restored.resume],{env:{...f.peer.env,
      PI_CODING_AGENT_DIR:other,CAPSULE_TEST_OPENED_PROFILE:observed},encoding:'utf8'});
    expect(resumed.status,resumed.stderr).toBe(0);expect(readFileSync(observed,'utf8')).toBe(f.peer.env.PI_CODING_AGENT_DIR);
    expect(JSON.parse(readFileSync(join(f.peer.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).owner).toBe('peer');
    expect(f.native(f.peer,'pi')).toHaveLength(1);
  }finally{f.close();}
},30000);

test('native SSH resumes a lost completion record through its image-bound receiver recovery without publishing again',()=>{
  const f=fixture();
  try{
    const project=join(f.root,'interrupted-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
    const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);
    const root=join(f.peer.env.CAPSULE_HOME,'ssh-native'),file=join(root,readdirSync(root).find(name=>name.endsWith('.json'))!);
    const record=JSON.parse(readFileSync(file,'utf8'));record.phase='publishing';delete record.recovery;writeFileSync(file,JSON.stringify(record));
    const recovered=f.invoke(f.local,spec);expect(recovered.code,recovered.stderr).toBe(0);expect(recovered.result.restored.sessionId).toBe(first.result.restored.sessionId);
    expect(recovered.result.restored.reused).toBe(true);expect(f.native(f.peer,'pi')).toHaveLength(1);
  }finally{f.close();}
},30000);

test('native SSH retry keeps a missing receiving project review-only without recreating it or publishing again',()=>{
  for(const existing of [true,false]){
    const f=fixture();
    try{
      const project=existing?f.peer.project:join(f.root,'new-receiving-project');
      const spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
      const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);
      const session=first.result.restored.session,original=readFileSync(session),native=f.native(f.peer,'pi');
      rmSync(project,{recursive:true});
      for(let attempt=0;attempt<2;attempt++){
        const retried=f.invoke(f.local,spec);
        expect(retried.code).not.toBe(0);expect(retried.result).toBeUndefined();expect(retried.stderr).toContain('review');
        if(attempt===0)expect(retried.stderr).toContain('receiving project is missing');
        expect(existsSync(project)).toBe(false);expect(f.native(f.peer,'pi')).toEqual(native);expect(readFileSync(session)).toEqual(original);
      }
      const ledgerRoot=join(f.peer.env.CAPSULE_HOME,'ssh-native');
      const record=JSON.parse(readFileSync(join(ledgerRoot,readdirSync(ledgerRoot).find(name=>name.endsWith('.json'))!),'utf8'));
      expect(record.phase).toBe('needs-review');expect(record.recovery.session).toBe(session);
    }finally{f.close();}
  }
},30000);

test('an interrupted SSH publication with an unreadable receiver recovery remains review-only across retries',()=>{
  const f=fixture();
  try{
    const project=join(f.root,'uncertain-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
    const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);
    const root=join(f.peer.env.CAPSULE_HOME,'ssh-native'),file=join(root,readdirSync(root).find(name=>name.endsWith('.json'))!);
    const record=JSON.parse(readFileSync(file,'utf8'));record.phase='publishing';delete record.recovery;writeFileSync(file,JSON.stringify(record));writeFileSync(first.result.restored.recovery,'{');
    for(let attempt=0;attempt<2;attempt++){
      const retry=f.invoke(f.local,spec);expect(retry.code).not.toBe(0);expect(retry.stderr).toContain('review');expect(retry.result).toBeUndefined();
    }
    expect(f.native(f.peer,'pi')).toHaveLength(1);
  }finally{f.close();}
},30000);

test('a native SSH publication lock excludes a second process until the existing operation finishes',()=>{
  const f=fixture();let db:DatabaseSync|undefined;
  try{
    const project=join(f.root,'locked-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
    expect(f.invoke(f.local,spec).code).toBe(0);
    const root=join(f.peer.env.CAPSULE_HOME,'ssh-native'),file=join(root,readdirSync(root).find(name=>name.endsWith('.sqlite'))!);
    db=new DatabaseSync(file);db.exec('BEGIN EXCLUSIVE');
    const locked=f.invoke(f.local,spec);expect(locked.code).not.toBe(0);expect(locked.stderr).toContain('already running');
    db.close();db=undefined;
    const resumed=f.invoke(f.local,spec);expect(resumed.code,resumed.stderr).toBe(0);expect(resumed.result.restored.reused).toBe(true);expect(f.native(f.peer,'pi')).toHaveLength(1);
  }finally{db?.close();f.close();}
},30000);

test('native SSH refreshes a queued Roam import from the same instance without a second session',async()=>{
  const f=fixture();
  try{
    const into=join(f.root,'roam-project');
    const send=()=>f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi-roam',into}});
    const first=send();
    expect(first.code,first.stderr).toBe(0);
    const queued=first.result.restored;
    expect(queued.status).toBe('queued');
    expect(queued.sshResume).toBeUndefined();
    expect(send().result.restored.registration.key).toBe(queued.registration.key);
    const queue=inbox(f.peer.env.CAPSULE_HOME,queued.registration.instance);
    await drain(queue,{create:async()=>'allocated',commit:async()=>{}});
    expect(send().result.restored).toMatchObject({sessionId:'allocated',reused:true,status:'ready'});
    expect(readdirSync(queue.pending)).toEqual([]);
  }finally{f.close();}
},30000);

test('native SSH queues DSH once and adopts a profile-bound registered receipt without a duplicate job',()=>{
  const f=fixture();
  try{
    const project=join(f.root,'dsh-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'dsh',into:project}};
    const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);expect(first.result.restored.status).toBe('queued');expect(first.result.restored.sshResume).toBeUndefined();
    const second=f.invoke(f.local,spec);expect(second.code,second.stderr).toBe(0);expect(second.result.restored.status).toBe('queued');expect(second.result.restored.sessionId).toBe(first.result.restored.sessionId);
    const receipt=first.result.restored.registrationReceipt,id=first.result.restored.sessionId,job=join(dirname(dirname(receipt)),'pending',id);
    const native=join(f.peer.env.DSH_HOME,'sessions',projectKey(project),id,'session.v4.jsonl');mkdirSync(dirname(native),{recursive:true});copyFileSync(join(job,'session.jsonl'),native);
    mkdirSync(dirname(receipt),{recursive:true});writeFileSync(receipt,JSON.stringify({status:'registered',sessionId:id,workspace:project,profile:'web',shared:true,session:native}));
    const listener=join(f.peer.env.DSH_HOME,'capsule-imports','profiles','web','listeners',process.pid+'-live');
    mkdirSync(listener,{recursive:true});writeFileSync(join(listener,'listener.json'),JSON.stringify({home:f.peer.env.DSH_HOME,profile:'web'}));
    const registered=f.invoke(f.local,spec);expect(registered.code,registered.stderr).toBe(0);expect(registered.result.restored.status).toBe('ready');expect(registered.result.restored.session).toBe(native);
    expect(registered.result.restored.registration.profile).toBe('web');expect(registered.result.restored.reused).toBe(true);
    expect(f.invoke(f.local,spec).result.restored.sessionId).toBe(id);
    expect(f.native(f.peer,'dsh')).toHaveLength(1);expect(readdirSync(f.peer.env.DSH_HOME,{recursive:true}).filter(path=>String(path).endsWith('request.json'))).toHaveLength(1);
  }finally{f.close();}
},30000);

test('native SSH reports Codex index pending without confusing a written file with indexed availability',()=>{
  const f=fixture();
  try{
    mkdirSync(f.peer.env.CODEX_HOME,{recursive:true});const config=join(f.peer.env.CODEX_HOME,'config.toml');writeFileSync(config,'model = "receiver-only"\n');
    const project=join(f.root,'codex-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'codex',into:project}};
    const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);expect(first.result.restored.status).toBe('pending');expect(first.result.restored.codexIndex.status).not.toBe('indexed');
    const second=f.invoke(f.local,spec);expect(second.code,second.stderr).toBe(0);expect(second.result.restored.status).toBe('pending');expect(second.result.restored.sessionId).toBe(first.result.restored.sessionId);
    expect(f.native(f.peer,'codex')).toHaveLength(1);expect(readFileSync(config,'utf8')).toBe('model = "receiver-only"\n');
    expect(first.result.restored.resume).toContain('CODEX_HOME='+shellWord(f.peer.env.CODEX_HOME));
  }finally{f.close();}
},30000);

test('native cross-client SSH attaches history and missing skills while preserving the existing receiving project and client settings',()=>{
  const f=fixture();
  try{
    writeFileSync(join(f.peer.tools,'claude'),shellHeader+'\nexit 0\n',{mode:0o755});
    const pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,
      options:{native:true,target:'claude',into:f.peer.project}});
    expect(pushed.code,pushed.stderr).toBe(0);const result=pushed.result.restored;
    expect(result.native).toBe(true);expect(result.status).toBe('ready');expect(result.projectCreated).toBe(false);expect(result.workspaceScope).toBe('history-only');
    expect(f.native(f.peer,'claude')).toHaveLength(1);expect(result.session.startsWith(f.peer.env.CLAUDE_CONFIG_DIR+'/')).toBe(true);
    expect(readFileSync(result.session,'utf8')).toContain('Source SSH reply.');
    expect(readFileSync(join(f.peer.project,'business.txt'),'utf8')).toBe('Keep peer business files.\n');
    expect(readFileSync(join(f.peer.project,'AGENTS.md'),'utf8')).toBe('Keep peer project rules.\n');
    expect(readFileSync(join(f.peer.project,'CLAUDE.md'),'utf8')).toBe('Keep peer Claude rules.\n');
    expect(readFileSync(join(f.peer.project,'.claude/skills/shared-review/SKILL.md'),'utf8')).toBe('Keep receiving project skill.\n');
    expect(readFileSync(join(f.peer.project,'.claude/skills/source-only/SKILL.md'),'utf8')).toContain(join(f.peer.project,'business.txt'));
    expect(JSON.parse(readFileSync(join(f.peer.env.CLAUDE_CONFIG_DIR,'settings.json'),'utf8')).owner).toBe('peer');
    expect(result.resume).toContain('CLAUDE_CONFIG_DIR='+shellWord(f.peer.env.CLAUDE_CONFIG_DIR));
  }finally{f.close();}
},30000);

test('repeating a native SSH image reuses its target even after the target continued and its new project now exists',()=>{
  const f=fixture();
  try{
    const project=join(f.root,'repeat-project'),spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
    const first=f.invoke(f.local,spec);expect(first.code,first.stderr).toBe(0);
    appendFileSync(first.result.restored.session,'{"type":"custom","id":"continued","parentId":"answer","timestamp":"2025-02-01T00:00:00Z","customType":"fixture:continued","data":"Keep target history"}\n');
    const continued=readFileSync(first.result.restored.session);writeFileSync(join(project,'business.txt'),'Keep receiving edits after the first migration.\n');
    const second=f.invoke(f.local,spec);expect(second.code,second.stderr).toBe(0);
    expect(second.result.transferredObjects).toBe(0);expect(second.result.restored.sessionId).toBe(first.result.restored.sessionId);
    expect(second.result.restored.reused).toBe(true);expect(second.result.restored.projectCreated).toBe(false);expect(second.result.restored.workspaceScope).toBe('unchanged');
    expect(f.native(f.peer,'pi')).toHaveLength(1);expect(readFileSync(first.result.restored.session)).toEqual(continued);
    expect(readFileSync(join(project,'business.txt'),'utf8')).toBe('Keep receiving edits after the first migration.\n');
    const changed=f.invoke(f.local,{...spec,options:{...spec.options,loadOptions:{rewriteBuiltins:false}}});
    expect(changed.code).not.toBe(0);expect(changed.stderr).toContain('different conversion options');expect(f.native(f.peer,'pi')).toHaveLength(1);
  }finally{f.close();}
},30000);

test('a returned SSH image captures the receiving native continuation and publishes it into a distinct local native project',()=>{
  const f=fixture();
  try{
    const original=readFileSync(f.session),peerProject=join(f.root,'outbound-project');
    const pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:peerProject}});
    expect(pushed.code,pushed.stderr).toBe(0);
    const session=pushed.result.restored.session,rows=readFileSync(session,'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
    const timestamp='2025-02-01T00:00:00.000Z',ms=Date.parse(timestamp),tail=rows.at(-1).id;
    appendFileSync(session,[
      {type:'message',id:'return-user',parentId:tail,timestamp,message:{role:'user',content:[{type:'text',text:'Continue on the receiving machine.'}],timestamp:ms}},
      {type:'message',id:'return-answer',parentId:'return-user',timestamp,message:{role:'assistant',content:[{type:'text',text:'Receiver continuation survives the return.'}],timestamp:ms,
        stopReason:'stop',api:'openai-completions',provider:'fixture',model:'fixture',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}},
    ].map(row=>JSON.stringify(row)).join('\n')+'\n');
    writeFileSync(join(peerProject,'business.txt'),'Receiver workspace change selected for return.\n');
    const saved=f.invoke(f.peer,{action:'save',store:f.peer.store,harness:'pi',session,workspace:peerProject,ref:'returned'});expect(saved.code,saved.stderr).toBe(0);
    const localProject=join(f.root,'returned-project');
    const pulled=f.invoke(f.local,{action:'pull',store:f.local.store,endpoint:f.endpoint,selector:'returned',options:{native:true,target:'pi',into:localProject}});
    expect(pulled.code,pulled.stderr).toBe(0);expect(pulled.result.restored.workspace).toBe(localProject);
    expect(pulled.result.restored.session.startsWith(f.local.env.PI_CODING_AGENT_DIR+'/')).toBe(true);
    expect(readFileSync(pulled.result.restored.session,'utf8')).toContain('Receiver continuation survives the return.');
    expect(readFileSync(join(localProject,'business.txt'),'utf8')).toBe('Receiver workspace change selected for return.\n');
    expect(readFileSync(f.session)).toEqual(original);expect(f.native(f.local,'pi')).toHaveLength(2);expect(pulled.result.restored.sshResume).toBeUndefined();
    expect(JSON.parse(readFileSync(join(f.local.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).owner).toBe('local');
  }finally{f.close();}
},30000);

test('legacy SSH options still restore into isolated state without touching the receiving native roster',()=>{
  const f=fixture();
  try{
    const into=join(f.root,'legacy-output'),pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{target:'pi',into}});
    expect(pushed.code,pushed.stderr).toBe(0);expect(pushed.result.restored.workspace).toBe(join(into,'workspace'));
    expect(pushed.result.restored.native).toBeUndefined();expect(f.native(f.peer,'pi')).toHaveLength(0);
  }finally{f.close();}
},30000);

test('an older SSH receiver cannot report an isolated restore as successful native migration',()=>{
  const f=fixture();
  try{
    writeFileSync(f.peerEnv,JSON.stringify({...f.peer.env,CAPSULE_TEST_LEGACY_PEER:'1'}));
    const project=join(f.root,'older-peer-output'),pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}});
    expect(pushed.code).not.toBe(0);expect(pushed.stderr).toContain('Update Capsule on the receiving host');expect(pushed.result).toBeUndefined();expect(f.native(f.peer,'pi')).toHaveLength(0);
  }finally{f.close();}
},30000);

test('native SSH rejects source profile overrides before opening the transport',()=>{
  const f=fixture();
  try{
    const pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,
      options:{native:true,target:'pi',into:f.peer.project,loadOptions:{desktop:{home:f.local.env.PI_CODING_AGENT_DIR}}}});
    expect(pushed.code).not.toBe(0);expect(pushed.stderr).toContain('receiving host profile');expect(existsSync(f.peer.store)).toBe(false);expect(f.native(f.peer,'pi')).toHaveLength(0);
  }finally{f.close();}
},30000);

test('the native command helper publishes with a project, forwards no source roster or activation config, and keeps sync-only without a project',()=>{
  const f=fixture();
  try{
    const transferred=f.invoke(f.local,{action:'native-transfer',store:f.local.store,endpoint:f.endpoint,selector:f.image});
    expect(transferred.code,transferred.stderr).toBe(0);expect(transferred.result).toContain('Synced ');expect(transferred.result).not.toContain('Native status:');expect(f.native(f.peer,'pi')).toHaveLength(0);
    const project=join(f.root,'native-helper-project');
    const native=f.invoke(f.local,{action:'native-transfer',store:f.local.store,endpoint:f.endpoint,selector:f.image,into:project,target:'pi',
      loadOptions:{rewriteBuiltins:false,availableTargetTools:['source-only-roster'],desktop:{home:f.local.env.PI_CODING_AGENT_DIR},attach:f.local.project}});
    expect(native.code,native.stderr).toBe(0);expect(native.result).toContain('Native status: prepared');expect(native.result).toContain('ssh -t -- peer ');expect(f.native(f.peer,'pi')).toHaveLength(1);
    const root=join(f.peer.env.CAPSULE_HOME,'ssh-native'),file=join(root,readdirSync(root).find(name=>name.endsWith('.json'))!);
    expect(JSON.parse(JSON.parse(readFileSync(file,'utf8')).conversion)).toEqual([false,null,'skip-workspace']);
  }finally{f.close();}
},30000);

test('a receiving native publication failure fails SSH migration and rolls back its new project',()=>{
  const f=fixture();
  try{
    rmSync(f.peer.env.PI_CODING_AGENT_DIR,{recursive:true});writeFileSync(f.peer.env.PI_CODING_AGENT_DIR,'Synthetic profile obstruction');
    const project=join(f.root,'failed-peer-project'),pushed=f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}});
    expect(pushed.code).not.toBe(0);expect(pushed.result).toBeUndefined();expect(existsSync(project)).toBe(false);
    expect(readFileSync(f.peer.env.PI_CODING_AGENT_DIR,'utf8')).toBe('Synthetic profile obstruction');
  }finally{f.close();}
},30000);

function sparseLauncherFixture(harness:'pi'|'claude'|'codex'='pi'){
  const f=fixture(),node=process.env.CAPSULE_NODE24??process.env.AGENT_GO_NODE24??Bun.which('node')??process.execPath;
  const runtime=join(f.root,"receiver's runtime"),binary=join(f.peer.tools,harness),marker=join(f.root,'launched.txt'),sparse=join(f.root,'login-bin');
  mkdirSync(sparse);mkdirSync(runtime);symlinkSync(node,join(runtime,'node'));
  writeFileSync(binary,harness==='codex'?shellHeader+'\nprintf "synthetic-client-opened\\n" > "$CAPSULE_TEST_LAUNCH_MARKER"\n':
    nodeHeader+'\nrequire("node:fs").writeFileSync(process.env.CAPSULE_TEST_LAUNCH_MARKER,"synthetic-client-opened\\n");\n',{mode:0o755});
  f.peer.env.PATH=[f.peer.tools,runtime,join(f.peer.home,'unrelated-path'),f.bin,systemPath].join(':');
  writeFileSync(f.peerEnv,JSON.stringify(f.peer.env));
  const spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:harness,into:f.peer.project}};
  const pushed=f.invoke(f.local,spec);
  expect(pushed.code,pushed.stderr).toBe(0);expect(pushed.result.restored.launcher.available).toBe(true);
  expect(pushed.result.restored.launcher.binary).toBe(binary);expect(pushed.result.restored.status).toBe(harness==='codex'?'pending':'ready');
  const env={...f.peer.env,PATH:sparse,CAPSULE_TEST_LAUNCH_MARKER:marker};
  return {f,runtime,binary,marker,env,spec,recovery:pushed.result.restored};
}

test('a native Pi returned resume keeps its launcher and Node runtime with a sparse login PATH',()=>{
  const {f,binary,marker,env,recovery}=sparseLauncherFixture();
  try{
    const absoluteOnly=spawnSync(shell,['-c',shellWord(binary)],{env,encoding:'utf8'});
    expect(absoluteOnly.status).toBe(127);expect(absoluteOnly.stderr).toContain('node');expect(existsSync(marker)).toBe(false);
    const opened=spawnSync(shell,['-c',recovery.resume],{env,encoding:'utf8'});
    expect(opened.status,opened.stderr).toBe(0);expect(readFileSync(marker,'utf8')).toBe('synthetic-client-opened\n');
    expect(recovery.resume).not.toContain(f.bin);expect(recovery.resume).not.toContain('unrelated-path');
    expect(JSON.parse(readFileSync(join(f.peer.env.PI_CODING_AGENT_DIR,'settings.json'),'utf8')).owner).toBe('peer');
  }finally{f.close();}
},30000);

test('a native Pi returned SSH command keeps its receiver launcher across a new login and retry',()=>{
  const {f,runtime,binary,marker,env,spec,recovery}=sparseLauncherFixture();
  try{
    const transport=readFileSync(join(f.bin,'ssh'));
    const open=(command:string)=>{
      writeFileSync(f.peerEnv,JSON.stringify(env));
      writeFileSync(join(f.bin,'ssh'),pythonHeader+'\nimport json,os,sys\nassert sys.argv[1:4]==["-t","--","peer"]\nwith open('+JSON.stringify(f.peerEnv)+') as f: env=json.load(f)\nos.execve('+JSON.stringify(shell)+',["sh","-c",sys.argv[4]],env)\n',{mode:0o755});
      const result=spawnSync(shell,['-c',command],{env:f.local.env,encoding:'utf8'});
      expect(result.status,result.stderr).toBe(0);expect(readFileSync(marker,'utf8')).toBe('synthetic-client-opened\n');
    };
    open(recovery.sshResume);
    const tools=join(f.root,"receiver's new launcher");mkdirSync(tools);const updated=join(tools,'pi');copyFileSync(binary,updated);rmSync(binary);
    f.peer.env.PATH=[tools,runtime,f.bin,systemPath].join(':');writeFileSync(f.peerEnv,JSON.stringify(f.peer.env));
    writeFileSync(join(f.bin,'ssh'),transport,{mode:0o755});
    const retried=f.invoke(f.local,spec);expect(retried.code,retried.stderr).toBe(0);expect(retried.result.restored.reused).toBe(true);
    expect(retried.result.restored.launcher.binary).toBe(updated);expect(f.native(f.peer,'pi')).toHaveLength(1);
    rmSync(marker);open(retried.result.restored.sshResume);
  }finally{f.close();}
},30000);

test('a native Claude Node launcher also survives a sparse login PATH',()=>{
  const {f,marker,env,recovery}=sparseLauncherFixture('claude');
  try{
    const opened=spawnSync(shell,['-c',recovery.resume],{env,encoding:'utf8'});
    expect(opened.status,opened.stderr).toBe(0);expect(readFileSync(marker,'utf8')).toBe('synthetic-client-opened\n');
    expect(JSON.parse(readFileSync(join(f.peer.env.CLAUDE_CONFIG_DIR,'settings.json'),'utf8')).owner).toBe('peer');
  }finally{f.close();}
},30000);

test('a native Codex launcher stays executable without adding a Node runtime',()=>{
  const {f,marker,env,recovery}=sparseLauncherFixture('codex');
  try{
    expect(recovery.resume).not.toContain('PATH=');
    const opened=spawnSync(shell,['-c',recovery.resume],{env,encoding:'utf8'});
    expect(opened.status,opened.stderr).toBe(0);expect(readFileSync(marker,'utf8')).toBe('synthetic-client-opened\n');
  }finally{f.close();}
},30000);

test('native SSH cannot reuse a session when a different project occupies the same path',()=>{
  const f=fixture();
  try{
    const project=f.peer.project;
    const spec={action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{native:true,target:'pi',into:project}};
    const first=f.invoke(f.local,spec);
    expect(first.code,first.stderr).toBe(0);
    const native=f.native(f.peer,'pi');
    renameSync(project,project+'-old');
    mkdirSync(project);
    const retry=f.invoke(f.local,spec);
    expect(retry.code).not.toBe(0);
    expect(retry.stderr).toContain('Receiving project changed');
    expect(f.invoke(f.local,spec).stderr).toContain('needs review');
    expect(f.native(f.peer,'pi')).toEqual(native);
    expect(readdirSync(project)).toEqual([]);
  }finally{f.close();}
},30000);

test('a project replaced or created after SSH preflight receives neither a session nor a ref',()=>{
  for(const existing of [true,false]){
    const f=fixture();
    try{
      const into=existing?f.peer.project:join(f.root,'new-project');
      const result=f.invoke(f.local,{action:'race',store:f.local.store,endpoint:f.endpoint,selector:f.image,
        options:{target:'pi',into,ref:'changed'}});
      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('Receiving project changed');
      expect(f.native(f.peer,'pi')).toHaveLength(0);
      expect(readdirSync(into)).toEqual([]);
      expect(existsSync(join(f.peer.store,'refs','changed'))).toBe(false);
    }finally{f.close();}
  }
},30000);

test('an older SSH peer cannot trigger a fallback capture without project preflight',()=>{
  const f=fixture();
  try{
    writeFileSync(f.peerEnv,JSON.stringify({...f.peer.env,CAPSULE_TEST_LEGACY_PEER:'1'}));
    const into=join(f.root,'not-created');
    // The race callback creates this directory if invoked. It must never run.
    const result=f.invoke(f.local,{action:'race',store:f.local.store,endpoint:f.endpoint,selector:f.image,options:{target:'pi',into}});
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('Update Capsule on the receiving host');
    expect(existsSync(into)).toBe(false);
    expect(f.native(f.peer,'pi')).toHaveLength(0);
  }finally{f.close();}
});

test('T3 SSH delivers once to the peer provider and refuses forwarded project authorization',()=>{
  const f=fixture();
  try{
    const push=(loadOptions={})=>f.invoke(f.local,{action:'push',store:f.local.store,endpoint:f.endpoint,selector:f.image,
      options:{native:true,target:'t3code',into:f.peer.project,loadOptions}});
    expect(push({t3ImportProject:'demo'}).code).not.toBe(0);
    expect(f.native(f.peer,'codex')).toHaveLength(0);
    const first=push();
    expect(first.code,first.stderr).toBe(0);
    const receipt=first.result.restored;
    expect(receipt).toMatchObject({requestedHarness:'t3code',harness:'codex',t3code:{provider:'codex',status:'manual'}});
    expect(receipt.home).toBe(f.peer.env.CODEX_HOME);
    const retry=push();
    expect(retry.code,retry.stderr).toBe(0);
    expect(retry.result.restored).toMatchObject({sessionId:receipt.sessionId,reused:true,t3code:receipt.t3code});
    expect(f.native(f.peer,'codex')).toEqual([receipt.session]);
  }finally{f.close();}
},15000);
