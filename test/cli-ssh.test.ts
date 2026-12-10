import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nativeSessionFiles} from '../src/session-discovery.ts';

const cli=resolve(import.meta.dir,'../lib/cli.js');
const node=process.env.CAPSULE_NODE24??Bun.which('node')??process.execPath;
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-cli-ssh-')));roots.push(root);
  const bin=join(root,'bin');mkdirSync(bin);
  const profile=(name:string)=>{
    const home=join(root,name+'-home'),workspace=join(root,name+'-project');mkdirSync(home);mkdirSync(workspace);
    const env={HOME:home,TMPDIR:root,PATH:bin+':/usr/bin:/bin',LANG:'C.UTF-8',LC_ALL:'C.UTF-8',
      CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi/agent'),DSH_HOME:join(home,'.dsh'),
      CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(home,'.agentcapsule'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini/antigravity'),
      GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
    writeFileSync(join(workspace,'business.txt'),name+' business file\n');
    return {home,workspace,env};
  };
  const local=profile('local'),peer=profile('peer'),peerConfig=join(root,'peer.json');writeFileSync(peerConfig,JSON.stringify(peer.env));
  writeFileSync(join(bin,'ssh'),'#!/bin/sh\nset -eu\n[ "$1" = -T ] && [ "$2" = -- ] && [ "$3" = peer ] && [ "$#" = 4 ] || exit 97\nexec /bin/sh -c "$4"\n',{mode:0o755});
  const remote=join(bin,'remote-cap');
  writeFileSync(remote,'#!/usr/bin/python3\nimport json,os,sys\nwith open('+JSON.stringify(peerConfig)+') as f: profile=json.load(f)\nos.execve('+JSON.stringify(node)+', ['+JSON.stringify(node)+','+JSON.stringify(cli)+']+sys.argv[1:], profile)\n',{mode:0o755});
  const session=join(root,'source.jsonl'),timestamp='2025-01-01T00:00:00.000Z';
  writeFileSync(session,[
    {type:'session',version:3,id:'11111111-1111-4111-8111-111111111111',cwd:local.workspace,timestamp},
    {type:'message',id:'user',parentId:null,timestamp,message:{role:'user',content:[{type:'text',text:'Remember the synthetic migration sample.'}],timestamp:Date.parse(timestamp)}},
    {type:'message',id:'answer',parentId:'user',timestamp,message:{role:'assistant',content:[{type:'text',text:'The synthetic history is available.'}],timestamp:Date.parse(timestamp),stopReason:'stop',api:'openai-completions',provider:'fixture',model:'fixture',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}}},
  ].map(row=>JSON.stringify(row)).join('\n')+'\n');
  const run=(args:string[],cwd=local.workspace)=>spawnSync(node,[cli,...args,'--json'],{cwd,env:{...local.env,CAPSULE_SSH_REMOTE_BIN:remote},encoding:'utf8',timeout:20000});
  const saved=run(['save','source','--harness','pi','--session',session,'--workspace',local.workspace]);
  if(saved.status!==0)throw new Error(saved.stderr);
  const image=JSON.parse(saved.stdout).image,endpoint='ssh://peer'+encodeURI(join(peer.env.CAPSULE_HOME,'store'));
  return {root,local,peer,run,image,endpoint,native:(host:typeof local,harness:'pi'|'claude')=>[...nativeSessionFiles(harness,host.env,host.home)]};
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
  expect(existsSync(f.peer.env.CAPSULE_HOME+'/origins')).toBe(false);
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

test('SSH pull honors an explicit receiving DSH web profile without changing the default desktop profile',()=>{
  const f=fixture();
  const pushed=f.run(['sync',f.image,'--to',f.endpoint]);expect(pushed.status,pushed.stderr).toBe(0);
  const pulled=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--dsh-profile','web','--into',f.local.workspace]);
  expect(pulled.status,pulled.stderr).toBe(0);
  const result=JSON.parse(pulled.stdout);expect(result.restored.registration.profile).toBe('web');
  expect(result.restored.registration.status).toBe('queued');
  expect(result.restored.registrationReceipt).toContain('/profiles/web/');
  expect(existsSync(join(f.local.env.DSH_HOME,'capsule-imports/pending'))).toBe(false);
  const desktop=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--into',f.local.workspace]);
  expect(desktop.status,desktop.stderr).toBe(0);
  const other=JSON.parse(desktop.stdout);expect(other.restored.registration.profile).toBe('desktop');
  expect(other.restored.sessionId).not.toBe(result.restored.sessionId);
  const retry=f.run(['migrate',f.image,'--from',f.endpoint,'--target','dsh','--dsh-profile','web','--into',f.local.workspace]);
  expect(retry.status,retry.stderr).toBe(0);
  expect(JSON.parse(retry.stdout).restored.sessionId).toBe(result.restored.sessionId);
});
