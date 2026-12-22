import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {Store} from '../src/store.ts';
import {nativeSessionFiles} from '../src/session-discovery.ts';

const shell=Bun.which('sh')!,python=Bun.which('python3')!;
const shellHeader='#!'+shell,pythonHeader='#!'+python;
const systemPath=[dirname(shell),dirname(Bun.which('git')!)].join(':');

const cli=resolve(import.meta.dir,'../lib/cli.js');
const node=process.env.CAPSULE_NODE24??Bun.which('node')??process.execPath;
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(withSkills=false){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-cli-ssh-')));roots.push(root);
  const bin=join(root,'bin');mkdirSync(bin);
  const profile=(name:string)=>{
    const home=join(root,name+'-home'),workspace=join(root,name+'-project');mkdirSync(home);mkdirSync(workspace);
    const env={HOME:home,TMPDIR:root,PATH:bin+':'+systemPath,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',
      CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),
      CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.capsule'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini/antigravity'),
      GIT_CONFIG_GLOBAL:join(home,'empty-gitconfig'),GIT_CONFIG_NOSYSTEM:'1'};
    writeFileSync(join(workspace,'business.txt'),name+' business file\n');
    return {home,workspace,env};
  };
  const local=profile('local'),peer=profile('peer'),peerConfig=join(root,'peer.json');writeFileSync(peerConfig,JSON.stringify(peer.env));
  if(withSkills){
    writeFileSync(join(local.workspace,'AGENTS.md'),'Source project instructions.\n');
    writeFileSync(join(local.workspace,'CLAUDE.md'),'Source Claude instructions.\n');
    const skill=join(local.workspace,'.agents/skills/source-review');mkdirSync(skill,{recursive:true});
    writeFileSync(join(skill,'SKILL.md'),'# Synthetic source review\n');
  }
  writeFileSync(join(bin,'ssh'),shellHeader+'\nset -eu\n[ "$1" = -T ] && [ "$2" = -- ] && [ "$3" = peer ] && [ "$#" = 4 ] || exit 97\nexec sh -c "$4"\n',{mode:0o755});
  const remote=join(bin,'remote-cap');
  writeFileSync(remote,pythonHeader+'\nimport json,os,sys\nwith open('+JSON.stringify(peerConfig)+') as f: profile=json.load(f)\nos.execve('+JSON.stringify(node)+', ['+JSON.stringify(node)+','+JSON.stringify(cli)+']+sys.argv[1:], profile)\n',{mode:0o755});
  const session=join(root,'source.jsonl'),timestamp='2025-01-01T00:00:00.000Z';
  writeFileSync(session,[
    {type:'session',version:3,id:'11111111-1111-4111-8111-111111111111',cwd:local.workspace,timestamp},
    {type:'message',id:'user',parentId:null,timestamp,message:{role:'user',content:[{type:'text',text:'Remember the synthetic migration sample.'}],timestamp:Date.parse(timestamp)}},
    {type:'message',id:'answer',parentId:'user',timestamp,message:{role:'assistant',content:[{type:'text',text:'The synthetic history is available.'}],timestamp:Date.parse(timestamp),stopReason:'stop',api:'openai-completions',provider:'fixture',model:'fixture',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}},
  ].map(row=>JSON.stringify(row)).join('\n')+'\n');
  const run=(args:string[],cwd=local.workspace)=>spawnSync(node,[cli,...args,'--json'],{cwd,env:{...local.env,CAPSULE_SSH_REMOTE_BIN:remote},encoding:'utf8',timeout:20000});
  const saved=run(['save','-t','source','--harness','pi','--session',session,'--workspace',local.workspace]);
  if(saved.status!==0)throw new Error(saved.stderr);
  const image=JSON.parse(saved.stdout).image,endpoint='ssh://peer'+encodeURI(join(peer.env.CAPSULE_HOME,'store'));
  return {root,local,peer,run,image,endpoint,session,native:(host:typeof local,harness:'pi'|'claude')=>[...nativeSessionFiles(harness,host.env,host.home)]};
}

test('packaged migrate CLI publishes over SSH, deduplicates retry, and pulls into the local native profile',()=>{
  const f=fixture(),args=['migrate',f.image,'--to',f.endpoint,'--target','pi','--into',f.peer.workspace];
  const pushed=f.run(args);expect(pushed.status,pushed.stderr).toBe(0);
  const result=JSON.parse(pushed.stdout);expect(result.restored.native).toBe(true);expect(result.restored.workspace).toBe(f.peer.workspace);
  expect(f.native(f.peer,'pi')).toEqual([result.restored.session]);expect(result.restored.sshResume).toContain('ssh -t -- peer ');
  expect(readFileSync(result.restored.session,'utf8')).toContain('The synthetic history is available.');
  expect(readFileSync(join(f.peer.workspace,'business.txt'),'utf8')).toBe('peer business file\n');
  const retried=f.run(args);expect(retried.status,retried.stderr).toBe(0);expect(JSON.parse(retried.stdout).restored.reused).toBe(true);
  expect(f.native(f.peer,'pi')).toEqual([result.restored.session]);
  const pulled=f.run(['migrate',f.image,'--from',f.endpoint,'--target','claude','--into',f.local.workspace]);
  expect(pulled.status,pulled.stderr).toBe(0);
  const returned=JSON.parse(pulled.stdout);expect(returned.restored.native).toBe(true);expect(returned.restored.workspace).toBe(f.local.workspace);
  expect(f.native(f.local,'claude')).toEqual([returned.restored.session]);expect(returned.restored.sshResume).toBeUndefined();
  expect(readFileSync(returned.restored.session,'utf8')).toContain('The synthetic history is available.');
  expect(readFileSync(join(f.local.workspace,'business.txt'),'utf8')).toBe('local business file\n');
},30000);

test('packaged migrate keeps explicit isolated SSH restores out of native profiles',()=>{
  const f=fixture(),into=join(f.root,'isolated-state');
  const isolated=f.run(['migrate',f.image,'--to',f.endpoint,'--target','pi','--into',into,'--isolated-state']);
  expect(isolated.status,isolated.stderr).toBe(0);expect(JSON.parse(isolated.stdout).restored.native).toBeUndefined();
  expect(existsSync(JSON.parse(isolated.stdout).restored.session)).toBe(true);expect(f.native(f.peer,'pi')).toHaveLength(0);
  expect(existsSync(join(f.peer.env.CAPSULE_HOME,'origins'))).toBe(false);
});

test('packaged local migrate uses the source project and native session home unless isolation is explicit',()=>{
  const f=fixture();
  const migrated=f.run(['migrate',f.image,'--to','pi']);expect(migrated.status,migrated.stderr).toBe(0);
  const result=JSON.parse(migrated.stdout);expect(result.restored.workspace).toBe(f.local.workspace);expect(f.native(f.local,'pi')).toEqual([result.restored.session]);
  const isolated=f.run(['migrate',f.image,'--to','claude','--into',join(f.root,'local-isolated'),'--isolated-state']);
  expect(isolated.status,isolated.stderr).toBe(0);expect(f.native(f.local,'claude')).toHaveLength(0);
});

test('saved image migration defaults to its source project from an unrelated current directory',()=>{
  const f=fixture(),other=join(f.root,'another-project');mkdirSync(other);
  const migrated=f.run(['migrate',f.image,'--to','pi'],other);expect(migrated.status,migrated.stderr).toBe(0);
  expect(JSON.parse(migrated.stdout).restored.workspace).toBe(f.local.workspace);
  const rebound=f.run(['migrate',f.image,'--to','pi','--here'],other);expect(rebound.status,rebound.stderr).toBe(0);
  expect(JSON.parse(rebound.stdout).restored.workspace).toBe(other);
});

test('single local migrations receive history and missing skills in an existing project while keeping its files and rules',()=>{
  const f=fixture(true),project=join(f.root,'receiving-project');mkdirSync(project);
  writeFileSync(join(project,'business.txt'),'Receiver business file.\n');
  writeFileSync(join(project,'AGENTS.md'),'Receiver project instructions.\n');
  writeFileSync(join(project,'CLAUDE.md'),'Receiver Claude instructions.\n');
  const original=readFileSync(f.session);
  for(const args of [
    ['migrate',f.image,'--to','pi','--into',project],
    ['move','--image',f.image,'--target','claude','--into',project],
    ['migrate','--harness','pi','--session',f.session,'--workspace',f.local.workspace,'--to','pi','--into',project],
  ]){
    const received=f.run(args);expect(received.status,received.stderr).toBe(0);
    const result=JSON.parse(received.stdout);expect(result.restored.workspace).toBe(project);
    expect(result.restored.workspaceScope).toBe('history-only');
    expect(readFileSync(result.restored.session,'utf8')).toContain('The synthetic history is available.');
    expect(readFileSync(join(project,'business.txt'),'utf8')).toBe('Receiver business file.\n');
    expect(readFileSync(join(project,'AGENTS.md'),'utf8')).toBe('Receiver project instructions.\n');
    expect(readFileSync(join(project,'CLAUDE.md'),'utf8')).toBe('Receiver Claude instructions.\n');
    expect(readFileSync(join(project,'.agents/skills/source-review/SKILL.md'),'utf8')).toContain('Synthetic source review');
  }
  expect(readFileSync(f.session)).toEqual(original);
});

test('local migration rejects state directories and their aliases without publishing a session',()=>{
  const f=fixture(),alias=join(f.root,'home-alias');symlinkSync(f.local.home,alias,'dir');
  for(const project of [f.local.home,alias,f.local.env.CAPSULE_HOME,f.local.env.CLAUDE_CONFIG_DIR]){
    const received=f.run(['migrate',f.image,'--to','pi','--into',project]);
    expect(received.status).toBe(1);expect(received.stderr).toContain('separate');
    expect(f.native(f.local,'pi')).toHaveLength(0);
  }
});

test('fresh cross-project migration respects Git-ignored project skills',()=>{
  const f=fixture(true),project=join(f.root,'policy-project');mkdirSync(project);
  const git=spawnSync('git',['init','-q',f.local.workspace],{env:f.local.env,encoding:'utf8'});expect(git.status,git.stderr).toBe(0);
  const ignored=join(f.local.workspace,'.agents/skills/private-review');mkdirSync(ignored,{recursive:true});
  writeFileSync(join(ignored,'SKILL.md'),'# Synthetic ignored local notes\n');
  writeFileSync(join(f.local.workspace,'.gitignore'),'.agents/skills/private-review/\n');
  const received=f.run(['migrate','--harness','pi','--session',f.session,'--workspace',f.local.workspace,'--to','pi','--into',project]);
  expect(received.status,received.stderr).toBe(0);
  expect(existsSync(join(project,'.agents/skills/source-review/SKILL.md'))).toBe(true);
  expect(existsSync(join(project,'.agents/skills/private-review'))).toBe(false);
});

test('a client destination cannot silently become a store when target aliases disagree',()=>{
  const f=fixture();
  const received=f.run(['migrate',f.image,'--to','pi','--target','claude','--into',join(f.root,'target')]);
  expect(received.status).toBe(1);expect(received.stderr).toContain('Conflicting');
  expect(existsSync(join(f.local.workspace,'pi'))).toBe(false);
  expect(f.native(f.local,'pi')).toHaveLength(0);expect(f.native(f.local,'claude')).toHaveLength(0);
});

test('unknown bare client names do not publish a Store into the current project',()=>{
  const f=fixture();
  for(const name of ['claud','p1'])for(const into of [join(f.root,name+'-new'),f.peer.workspace]){
    const received=f.run(['migrate',f.image,'--to',name,'--into',into]);
    expect(received.status).toBe(1);expect(received.stderr).toContain('Unknown destination harness');
    expect(existsSync(join(f.local.workspace,name))).toBe(false);
    expect(f.native(f.local,'pi')).toHaveLength(0);expect(f.native(f.local,'claude')).toHaveLength(0);
  }
  const explicit=f.run(['migrate',f.image,'--to','./explicit-store','--target','pi','--into',join(f.root,'explicit-restore')]);
  expect(explicit.status,explicit.stderr).toBe(0);expect(JSON.parse(explicit.stdout).restored.harness).toBe('pi');
  const sync=f.run(['sync',f.image,'--to','sync-store']);expect(sync.status,sync.stderr).toBe(0);
  expect(JSON.parse(sync.stdout).image).toBe(f.image);
});

test('SSH pull honors an explicit receiving DSH web profile without changing the shared inbox',()=>{
  const f=fixture();
  const pushed=f.run(['sync',f.image,'--to',f.endpoint]);expect(pushed.status,pushed.stderr).toBe(0);
  const pulled=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--dsh-profile','web','--into',f.local.workspace]);
  expect(pulled.status,pulled.stderr).toBe(0);
  const result=JSON.parse(pulled.stdout);expect(result.restored.registration.profile).toBe('web');
  expect(result.restored.registration.status).toBe('queued');
  expect(result.restored.registrationReceipt).toContain(join('profiles','web'));
  expect(existsSync(join(f.local.env.DSH_HOME,'capsule-imports/pending'))).toBe(false);
  const desktop=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--into',f.local.workspace]);
  expect(desktop.status,desktop.stderr).toBe(0);
  const other=JSON.parse(desktop.stdout);expect(other.restored.registration.profile).toBe('any');
  expect(other.restored.sessionId).not.toBe(result.restored.sessionId);
  const retry=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--dsh-profile','web','--into',f.local.workspace]);
  expect(retry.status,retry.stderr).toBe(0);
  expect(JSON.parse(retry.stdout).restored.sessionId).toBe(result.restored.sessionId);
});

test('SSH push selects the receiver web profile and returns the queued session on a retry',()=>{
  const f=fixture(),args=['migrate',f.image,'--to',f.endpoint,'--target','dsh','--dsh-profile','web','--into',f.peer.workspace];
  const first=f.run(args);
  expect(first.status,first.stderr).toBe(0);
  const {restored}=JSON.parse(first.stdout);
  expect(restored.status).toBe('queued');
  expect(restored.registration.profile).toBe('web');
  expect(restored.resume).toContain('Harness Web');
  expect(restored.resume).not.toContain('Desktop');
  const retry=f.run(args);
  expect(retry.status,retry.stderr).toBe(0);
  expect(JSON.parse(retry.stdout).restored).toMatchObject({sessionId:restored.sessionId,reused:true});
});

test('move preflights a remote project before capture and keeps ordinary files off the wire',()=>{
  const f=fixture(true);
  const sessions=join(f.local.env.PI_CODING_AGENT_DIR,'sessions','--example--');
  mkdirSync(sessions,{recursive:true});
  writeFileSync(join(sessions,'example.jsonl'),readFileSync(f.session));
  const run=(...args:string[])=>{const cli=f.run(args);expect(cli.status,cli.stderr).toBe(0);return JSON.parse(cli.stdout);};
  expect(run('sessions','--workspace',f.local.workspace).sessions).toHaveLength(1);
  const args=['1','--to','claude','--host','peer','--into',f.peer.workspace];
  const first=run('move',...args);
  expect(first.restored).toMatchObject({workspace:f.peer.workspace,workspaceScope:'history-only',workspaceMode:'none',native:true});
  expect(first.restored.sshResume).toContain('ssh -t -- peer ');
  const peerStore=new Store(join(f.peer.env.CAPSULE_HOME,'store'));
  const image=peerStore.image(first.image);
  expect(image.workspaceMode).toBe('none');
  expect(image.git).toBeUndefined();
  expect(peerStore.json(image.workspace)).toEqual({kind:'tree',entries:[]});
  expect(readFileSync(join(f.peer.workspace,'business.txt'),'utf8')).toBe('peer business file\n');
  expect(readFileSync(join(f.peer.workspace,'.claude/skills/source-review/SKILL.md'),'utf8')).toContain('Synthetic source review');
  writeFileSync(join(f.local.workspace,'business.txt'),'Unrelated change');
  const retry=run('move',...args);
  expect(retry.restored).toMatchObject({sessionId:first.restored.sessionId,reused:true});
  expect(retry.transferredBytes).toBe(0);
  const legacy=run('migrate','--pick','1','--target','claude','--to',f.endpoint,'--into',f.peer.workspace);
  expect(legacy.restored).toMatchObject({sessionId:first.restored.sessionId,reused:true});
  expect(f.native(f.peer,'claude')).toHaveLength(1);
  expect(run('images').images).toHaveLength(1);
  expect(f.run(['move',...args,'--workspace-mode','full']).status).toBe(1);
  expect(f.native(f.local,'claude')).toHaveLength(0);
},30000);

test('a fresh remote move copies the workspace once and reuses the session after a history-only retry',()=>{
  const f=fixture();
  const into='~/new project',project=join(f.peer.home,'new project');
  const args=['move','--workspace',f.local.workspace,'--session',f.session,'--harness','pi','--to','pi','--host',f.endpoint,'--into',into];
  const run=()=>{const cli=f.run(args);expect(cli.status,cli.stderr).toBe(0);return JSON.parse(cli.stdout);};
  const first=run();
  expect(first.restored).toMatchObject({workspace:project,workspaceMode:'full',projectCreated:true,reused:false});
  expect(readFileSync(join(project,'business.txt'),'utf8')).toBe('local business file\n');
  writeFileSync(join(project,'business.txt'),'Peer edits');
  const retry=run();
  expect(retry.image).not.toBe(first.image);
  expect(retry.restored).toMatchObject({sessionId:first.restored.sessionId,reused:true,workspaceScope:'unchanged',image:first.image});
  expect(f.native(f.peer,'pi')).toHaveLength(1);
  expect(readFileSync(join(project,'business.txt'),'utf8')).toBe('Peer edits');
  writeFileSync(f.session,readFileSync(f.session,'utf8').replace('history is available','history has changed'));
  const updated=run();
  expect(updated.restored.reused).toBe(false);
  expect(updated.restored.sessionId).not.toBe(first.restored.sessionId);
  expect(updated.restored.workspaceMode).toBe('none');
  expect(f.native(f.peer,'pi')).toHaveLength(2);
},30000);

test('invalid remote destinations and conflicting switches fail before capturing a new ref',()=>{
  const f=fixture();
  const args=['move','--workspace',f.local.workspace,'--session',f.session,'--harness','pi','--to','pi','--ref','blocked'];
  const store=new Store(join(f.local.env.CAPSULE_HOME,'store'));
  for(const extra of [
    ['--host','peer','--into',f.peer.env.CODEX_HOME],['--host','peer','--into',join(f.root,'absent','nested')],
    ['--host','peer','--into','relative'],['--host','peer'],['--host','peer','--from',f.endpoint,'--into',f.peer.workspace],
    ['--host','peer','--into',f.peer.workspace,'--isolated-state'],['--host','invalid/path','--into',f.peer.workspace],
    ['--host','peer','--into',f.peer.workspace,'--expected','a'.repeat(64)],
  ]){
    const child=f.run([...args,...extra]);expect(child.status,child.stderr).toBe(1);
    expect(store.readRef('blocked')).toBeNull();
  }
  expect(f.native(f.peer,'pi')).toHaveLength(0);
  expect(f.native(f.local,'pi')).toHaveLength(0);
},30000);

test('move can send and receive an explicitly named immutable image through SSH',()=>{
  const f=fixture();
  const pushed=f.run(['move','--image','source','--host','peer','--to','pi','--into',f.peer.workspace]);
  expect(pushed.status,pushed.stderr).toBe(0);
  expect(JSON.parse(pushed.stdout).image).toBe(f.image);
  const pulled=f.run(['move','--image',f.image,'--from',f.endpoint,'--to','claude','--into',f.local.workspace]);
  expect(pulled.status,pulled.stderr).toBe(0);
  expect(JSON.parse(pulled.stdout).restored).toMatchObject({native:true,workspace:f.local.workspace,harness:'claude'});
  expect(f.native(f.local,'claude')).toHaveLength(1);
});

test('remote aliases persist across projects, take precedence over SSH Host and reject ambiguous paths',()=>{
  const f=fixture();
  mkdirSync(join(f.local.home,'.ssh'));
  writeFileSync(join(f.local.home,'.ssh','config'),'Host *\n  BatchMode yes\nHost peer local-copy\n');
  const run=(...args:string[])=>{
    const result=f.run(args);
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  };
  const target=join(f.root,'archive');
  run('remote','add','local-copy','../archive');
  expect(JSON.parse(f.run(['remote','ls'],f.root).stdout).remotes).toEqual([{name:'local-copy',target}]);
  expect(run('push','source','local-copy').image).toBe(f.image);
  expect(new Store(target).readRef('source')).toBe(f.image);
  expect(run('pull','source','local-copy','--ref','alias-copy').image).toBe(f.image);
  for(const args of [['remote','add','bad/name','./dir'],['remote','add','bad','bare'],
    ['remote','add','local-copy','ssh://peer'],['remote','add','bad','ssh://-peer'],
    ['push','source','typo'],['pull','source','--from','typo'],['pull','source','local-copy','--from','./other']]){
    expect(f.run(args).status,args.join(' ')).toBe(1);
  }
  expect(existsSync(join(f.local.workspace,'typo'))).toBe(false);
  run('remote','rm','local-copy');
  expect(run('remote','ls').remotes).toEqual([]);
  expect(run('push','source','peer').image).toBe(f.image);
  expect(new Store(join(f.peer.env.CAPSULE_HOME,'store')).readRef('source')).toBe(f.image);
},15000);

test('pathless SSH uses the receiving cap images library and pulls into an empty store',()=>{
  const f=fixture();
  const remote=join(f.root,'remote-library');
  const env={...f.peer.env,CAPSULE_STORE:remote};
  writeFileSync(join(f.root,'peer.json'),JSON.stringify(env));
  const listed=()=>JSON.parse(spawnSync(node,[cli,'images','--json'],{env,encoding:'utf8'}).stdout).images;
  const push=f.run(['push','source','ssh://peer']);
  expect(push.status,push.stderr).toBe(0);
  expect(listed()).toContainEqual(expect.objectContaining({name:'source',image:f.image}));
  const fresh=join(f.root,'fresh');
  const pull=f.run(['pull','source','--from','ssh://peer','--store',fresh]);
  expect(pull.status,pull.stderr).toBe(0);
  expect(new Store(fresh).readRef('source')).toBe(f.image);
  expect(f.run(['push','source',f.endpoint,'--ref','specific']).status).toBe(0);
  expect(listed()).toHaveLength(1);
  expect(new Store(join(f.peer.env.CAPSULE_HOME,'store')).readRef('specific')).toBe(f.image);
});
