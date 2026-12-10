import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,readdirSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {nativeSessionFiles} from '../src/session-discovery.ts';

const cli=resolve(import.meta.dir,'../lib/cli.js');
const node=process.env.CAPSULE_NODE24??Bun.which('node')??process.execPath;
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});
function fixture(blocked=false,large=false){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-batch-cli-')));roots.push(root);
  const home=join(root,'home'),workspace=join(root,'project');mkdirSync(home);mkdirSync(workspace);
  const env={HOME:home,TMPDIR:root,PATH:process.env.PATH,LANG:'C.UTF-8',LC_ALL:'C.UTF-8',
    CODEX_HOME:join(home,'.codex'),PI_CODING_AGENT_DIR:join(home,'.pi','agent'),DSH_HOME:join(home,'.dsh'),
    CLAUDE_CONFIG_DIR:join(home,'.claude'),CAPSULE_HOME:join(root,'capsule-home'),CAPSULE_ANTIGRAVITY_HOME:join(home,'.gemini','antigravity'),
    GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'};
  const directory=join(env.CODEX_HOME,'sessions','2025','01','01');mkdirSync(directory,{recursive:true});
  for(let index=1;index<=3;index++){
    const id=String(index).repeat(8)+'-1111-4111-8111-'+String(index).repeat(12),timestamp='2025-01-0'+index+'T00:00:00Z';
    const rows=[
      {type:'session_meta',payload:{id,cwd:workspace,originator:'codex_exec',timestamp,cli_version:'0.135.0'}},
      {type:'event_msg',payload:{type:'task_started'}},
      {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Synthetic batch '+index}]}},
      {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Completed synthetic batch '+index}]}},
      {type:'event_msg',payload:{type:blocked&&index===3?'turn_aborted':'task_complete'}},
    ];
    if(large&&index===1){
      const calls=[];
      for(let call=0;call<2000;call++)calls.push(
        {type:'response_item',payload:{type:'function_call',call_id:'fixture-'+call,name:'mcp__fixture__read',arguments:JSON.stringify({query:'fixture'})}},
        {type:'response_item',payload:{type:'function_call_output',call_id:'fixture-'+call,output:'Fixture evidence returned.'}});
      rows.splice(rows.length-1,0,...calls as typeof rows);
    }
    const file=join(directory,'rollout-'+index+'.jsonl');writeFileSync(file,rows.map(row=>JSON.stringify({timestamp,...row})).join('\n')+'\n');utimesSync(file,index,index);
  }
  const run=(args:string[])=>spawnSync(node,[cli,'migrate',...args],{cwd:workspace,env,encoding:'utf8',timeout:20000});
  return {root,home,workspace,env,run};
}

test('batch CLI previews without state, imports a fixed recent range, and resumes without duplicate native sessions',()=>{
  const f=fixture();
  const args=['--harness','codex','--to','pi','--last','2','--workspace',f.workspace,'--json'];
  const preview=f.run([...args,'--dry-run']);expect(preview.status,preview.stderr).toBe(0);
  const plan=JSON.parse(preview.stdout);expect(plan.batch.total).toBe(2);expect(plan.batch.dryRun).toBe(true);
  expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
  const result=f.run(args);expect(result.status,result.stderr).toBe(0);
  const batch=JSON.parse(result.stdout).batch;expect(batch.counts.succeeded).toBe(2);
  const sessions=[...nativeSessionFiles('pi',f.env,f.home)];expect(sessions).toHaveLength(2);
  expect(sessions.map(path=>readFileSync(path,'utf8')).join('\n')).not.toContain('Synthetic batch 1');
  const before=sessions.map(path=>readFileSync(path,'utf8'));
  const resumed=f.run(['--resume',batch.manifestPath,'--json']);expect(resumed.status,resumed.stderr).toBe(0);
  expect(JSON.parse(resumed.stdout).batch.counts['already-migrated']).toBe(2);
  expect([...nativeSessionFiles('pi',f.env,f.home)]).toEqual(sessions);
  expect(sessions.map(path=>readFileSync(path,'utf8'))).toEqual(before);
});

test('batch CLI retains blocked conversations in the selected denominator and reports partial completion',()=>{
  const f=fixture(true);
  const result=f.run(['--harness','codex','--to','pi','--all','--workspace',f.workspace,'--json']);
  expect(result.status,result.stderr).toBe(1);
  const batch=JSON.parse(result.stdout).batch;
  expect(batch.total).toBe(3);expect(batch.counts.blocked).toBe(1);expect(batch.counts.succeeded).toBe(2);
  expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(2);
});

test('invalid batch selectors fail before creating a store or target session',()=>{
  const f=fixture();
  for(const args of [
    ['--all','--last','2','--harness','codex','--to','pi'],
    ['--last','0','--harness','codex','--to','pi'],
    ['--all','--harness','codex','--to','pi','--session','not-a-selection'],
    ['--all','--to','pi'],
  ]){
    const result=f.run([...args,'--json']);expect(result.status).toBe(1);expect(JSON.parse(result.stderr)).toHaveProperty('error');
    expect(existsSync(f.env.CAPSULE_HOME)).toBe(false);expect([...nativeSessionFiles('pi',f.env,f.home)]).toHaveLength(0);
  }
});

test('large batch JSON results survive a slow pipe reader before the command exits',()=>{
  const f=fixture(false,true);
  const script='import json, subprocess, sys, select, time\nconfig=json.load(sys.stdin)\nchild=subprocess.Popen(config["argv"],cwd=config["cwd"],env=config["env"],stdout=subprocess.PIPE,stderr=subprocess.PIPE)\nselect.select([child.stdout],[],[],15)\ntime.sleep(0.1)\nout,err=child.communicate(timeout=15)\nprint(json.dumps({"status":child.returncode,"stdout":out.decode(),"stderr":err.decode()}))\n';
  const probe=spawnSync('python3',['-c',script],{input:JSON.stringify({argv:[node,cli,'migrate','--harness','codex','--to','pi','--all','--workspace',f.workspace,'--json'],cwd:f.workspace,env:f.env}),encoding:'utf8',timeout:20000});
  expect(probe.status,probe.stderr).toBe(0);
  const result=JSON.parse(probe.stdout);
  expect(result.status,result.stderr).toBe(0);
  expect(result.stdout.length).toBeGreaterThan(64*1024);
  const parsed=JSON.parse(result.stdout);expect(parsed.batch.counts.succeeded).toBe(3);
  expect(parsed.batch.items).toHaveLength(3);
},15000);
