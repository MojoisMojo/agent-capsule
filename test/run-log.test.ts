import {afterEach,expect,test} from 'bun:test';
import {spawnSync} from 'node:child_process';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter,join,resolve} from 'node:path';
import {version} from '../package.json' with {type:'json'};
import {diagnosticError,diagnosticText} from '../src/diagnostics/privacy.ts';
import {activeRunLog,CommandLog,logPluginCommand,RunLog} from '../src/run-log.ts';
import {progress} from '../src/progress.ts';

const directories:string[]=[];
function temporary(){
  const dir=mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'capsule-run-log-'));
  directories.push(dir);
  return dir;
}
afterEach(()=>{for(const dir of directories.splice(0))rmSync(dir,{recursive:true,force:true});});

const sampleKey='sk-'+'A'.repeat(24);
const sampleGithub='ghp_'+'B'.repeat(30);
const sampleEnv='fixture-value-without-a-token-prefix';
const marker='-----BEGIN '+'PRIVATE KEY-----';
const closing='-----END '+'PRIVATE KEY-----';
const privateBody='fixture-private-key-body';
const chat='fixture confidential conversation with no credential pattern';
const source='const fixtureSource = "unstructured source excerpt";';

test('diagnostic text folds the home prefix only and filters credentials and sensitive environment values',()=>{
  const home=join(temporary(),'test home');
  const other=join(home+'-other','node');
  const outside=join(temporary(),'node');
  const input=[home,join(home,'.local','bin','cap'),other,outside,'prefix'+home+'/keep',
    sampleKey,sampleGithub,'Bearer '+sampleEnv,'API_KEY="fixture quoted value"',
    sampleEnv,encodeURIComponent('separate env value'),marker+'\n'+privateBody+'\n'+closing].join('\n');
  const safe=diagnosticText(input,home,{CAPSULE_REGISTRY_TOKEN:sampleEnv,PROVIDER_API_KEY:'separate env value'});
  expect(safe).toContain('~\n~/.local/bin/cap');
  expect(safe).toContain(other);
  expect(safe).toContain(outside);
  expect(safe).toContain('prefix'+home+'/keep');
  for(const secret of [sampleKey,sampleGithub,sampleEnv,'fixture quoted value',privateBody,marker,closing,encodeURIComponent('separate env value')])expect(safe).not.toContain(secret);
  expect(diagnosticText('before '+marker+'\n'+privateBody,home,{})).toBe('before [REDACTED]');
});

test('exception diagnostics keep stack sites and errno paths without error messages or parser excerpts',()=>{
  const home=process.env.HOME||tmpdir();
  const location=join(home,'fixture','code.ts');
  const error=Object.assign(new SyntaxError(chat+'\n'+source),{code:'EACCES',path:join(home,'fixture',sampleKey)});
  error.stack=source+'\n'+error.name+': '+error.message+'\n    at parse ('+location+':12:9)\n    at node:internal/main:2:1';
  const info=diagnosticError(error);
  expect(info).toMatchObject({type:'SyntaxError',code:'EACCES',path:'~/fixture/[REDACTED]',stack:['at parse (~/fixture/code.ts:12:9)','at node:internal/main:2:1']});
  const json=JSON.stringify(info);
  for(const value of [chat,source,sampleKey,home])expect(json).not.toContain(value);
});

test('logs rotate by bytes, retain a bounded number of private files and tolerate partial records',()=>{
  const dir=join(temporary(),'logs'),sink=new RunLog(dir,800,2);
  for(let i=0;i<20;i++){
    const log=new CommandLog('cli','save',sink);
    log.advance('capture');log.advance('write');log.finish(0);
  }
  const error=new CommandLog('cli','load',sink);
  error.failed(new Error(chat),'FIXTURE_FAILURE');error.finish(1);
  const files=readdirSync(dir);
  expect(files.length).toBe(3);
  expect(statSync(dir).mode&0o777).toBe(0o700);
  for(const file of files){
    const path=join(dir,file),info=statSync(path);
    expect(info.size).toBeLessThanOrEqual(800);
    expect(info.mode&0o777).toBe(0o600);
    expect(readFileSync(path,'utf8')).not.toContain(chat);
  }
  appendFileSync(join(dir,'run.jsonl'),'{incomplete');
  const {recent,errors}=sink.recent(20);
  expect(recent[0]).toMatchObject({command:'load',status:'error',exitCode:1,errorCode:'FIXTURE_FAILURE'});
  expect(errors).toHaveLength(1);
  expect(recent.some(entry=>entry.command==='save'&&entry.phase==='write')).toBe(true);
  expect(recent.every(entry=>Number.isFinite(entry.elapsedMs)&&!!Date.parse(entry.timestamp))).toBe(true);
  const next=new CommandLog('cli','doctor',sink);next.finish(0);
  expect(sink.recent(1).recent[0]).toMatchObject({command:'doctor',phase:'finish',status:'ok'});
  new CommandLog('cli','audit',sink).finish(0);
  expect(sink.recent(1).recent[0].command).toBe('audit');
});

test('concurrent plugin commands associate phases with their own invocations and hide raw input',async()=>{
  const root=temporary(),previous=process.env.CAPSULE_HOME;
  process.env.CAPSULE_HOME=root;
  try{
    let unblock!:()=>void;
    const blocked=new Promise<void>(done=>unblock=done);
    const first=logPluginCommand('pi','save '+chat,async()=>{
      progress('capture');await blocked;progress('write');
    });
    const second=logPluginCommand('dsh','load '+sampleKey,async()=>{
      progress('restore');unblock();await Promise.resolve();
      throw new Error(chat+'\n'+source);
    });
    expect((await Promise.allSettled([first,second])).map(result=>result.status)).toEqual(['fulfilled','rejected']);
    await logPluginCommand('pi','load',async()=>{activeRunLog()?.cancel();});
    const sink=new RunLog(join(root,'logs')),report=sink.recent(30);
    expect(report.recent.filter(entry=>entry.source==='pi'&&entry.command==='save').map(entry=>entry.phase)).toEqual(['write','write','capture','start']);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toMatchObject({source:'dsh',command:'load',phase:'restore',exitCode:1});
    expect(report.errors[0].error?.stack?.length).toBeGreaterThan(0);
    expect(report.recent[0]).toMatchObject({source:'pi',command:'load',status:'cancelled',exitCode:130});
    const bytes=readFileSync(join(root,'logs','run.jsonl'),'utf8');
    for(const secret of [sampleKey,source,chat])expect(bytes).not.toContain(secret);
  }finally{if(previous===undefined)delete process.env.CAPSULE_HOME;else process.env.CAPSULE_HOME=previous;}
});

function reportData(stdout:string){
  const match=stdout.match(/```json\n([\s\S]+)\n```/);
  expect(match).not.toBeNull();
  return JSON.parse(match![1]);
}

test('CLI bug report adds bounded history and environment paths while legacy JSON keeps its existing schema',()=>{
  const root=temporary(),home=join(root,'home'),bin=join(home,'bin'),otherBin=join(root,'other-bin');
  mkdirSync(bin,{recursive:true});mkdirSync(otherBin);
  const shellVersion=(dir:string,name:string,label:string)=>writeFileSync(join(dir,name),'#!/bin/sh\nprintf "%s\\n" '+label+'\n',{mode:0o700});
  shellVersion(bin,'codex','0.135.0');shellVersion(otherBin,'codex','0.134.0');
  shellVersion(bin,'cap','1.2.4');shellVersion(bin,'node','24.0.0');shellVersion(otherBin,'bun','1.4.0');
  shellVersion(bin,'pi','1.5.2');shellVersion(bin,'claude','2.1.332');shellVersion(bin,'dsh','0.2.2-rc.3');
  shellVersion(bin,'bwrap','1.0.0');shellVersion(bin,'socat','1.0.0');
  const store=join(home,'.capsule','store'),env={HOME:home,TMPDIR:root,PATH:[bin,otherBin,join(root,sampleEnv)].join(delimiter),CAPSULE_REGISTRY_TOKEN:sampleEnv};
  const cli=resolve(import.meta.dir,'../lib/cli.js');
  const invoke=(...args:string[])=>spawnSync(process.execPath,[cli,...args],{env,cwd:root,encoding:'utf8'});
  const failure=invoke('unknown-'+sampleKey,chat,source);
  expect(failure.status).toBe(1);
  expect(invoke('--version').status).toBe(0);
  const legacy=invoke('doctor','--json');
  expect(legacy.status,legacy.stderr).toBe(0);
  const json=JSON.parse(legacy.stdout);
  expect(Object.keys(json)).toEqual(['runtime','integrations','codecs','platform','harnesses','store','sandbox']);
  expect(json.store).toMatchObject({path:store,valid:true,initialized:false});
  expect(json.harnesses.find((h:{name:string})=>h.name==='codex').path).toBe(join(bin,'codex'));
  const report=invoke('doctor','--report','--limit','2');
  expect(report.status,report.stderr).toBe(0);
  const data=reportData(report.stdout);
  expect(data.environment.platform).toMatchObject({os:process.platform,arch:process.arch});
  expect(data.environment.runtime.node.version).toBeDefined();
  expect(data.environment.runtime.bun.version).toBeDefined();
  const node=process.env.CAPSULE_NODE24??Bun.which('node');
  if(node){
    const nodeReport=spawnSync(node,[cli,'doctor','--report','-n','1'],{env,cwd:root,encoding:'utf8'});
    expect(nodeReport.status,nodeReport.stderr).toBe(0);
    expect(reportData(nodeReport.stdout).environment.runtime).toMatchObject({active:{name:'node'},node:{pathVersion:'24.0.0'}});
  }
  expect(data.environment.capsule).toMatchObject({version,launcher:'~/.capsule/bin/cap',executables:[{path:'~/bin/cap'}]});
  expect(data.environment.harnesses.find((h:{name:string})=>h.name==='codex')).toMatchObject({version:'0.135.0',path:'~/bin/codex',compatibility:'verified-exact',stateDirectories:['~/.codex'],
    executables:[{path:'~/bin/codex'},{path:join(otherBin,'codex')}]});
  expect(data.environment.integrations).toEqual(json.integrations);
  expect(data.environment.codecs).toEqual(json.codecs);
  expect(data.environment.store).toMatchObject({path:'~/.capsule/store',valid:true,errorCount:0});
  expect(data.environment.sandbox.tools).toBeDefined();
  expect(data.logs.directory).toBe('~/.capsule/logs');
  expect(data.logs.recentRuns).toHaveLength(2);
  expect(data.logs.recentErrors[0]).toMatchObject({source:'cli',command:'unknown',status:'error',exitCode:1,errorCode:'CLI_USAGE'});
  expect(data.logs.recentErrors[0].error.stack.length).toBeGreaterThan(0);
  expect(data.logs.recentRuns.some((entry:{phase:string})=>entry.phase==='verify')).toBe(true);
  const alias=invoke('doctor','--log','-n','1');
  expect(alias.status,alias.stderr).toBe(0);
  expect(reportData(alias.stdout).logs.recentRuns).toHaveLength(1);
  for(const value of [home,chat,source,sampleKey,sampleEnv,'<detected>'])expect(report.stdout).not.toContain(value);
  expect(invoke('doctor','--report','--json').status).toBe(1);
  expect(invoke('doctor','--report','-n','0').status).toBe(1);
  const logs=join(home,'.capsule','logs');
  expect(existsSync(join(logs,'run.jsonl'))).toBe(true);
  const log=readFileSync(join(logs,'run.jsonl'),'utf8');
  for(const value of [chat,source,sampleKey,sampleEnv])expect(log).not.toContain(value);
  mkdirSync(join(store,'refs'),{recursive:true});
  writeFileSync(join(store,'refs','broken'),source);
  const damaged=invoke('doctor','--report');
  expect(damaged.status).toBe(1);
  expect(reportData(damaged.stdout).environment.store).toMatchObject({valid:false,errorCount:1});
  expect(damaged.stdout).not.toContain(source);
},30000);

test('logging failure leaves the normal CLI result and exit code intact',()=>{
  const root=temporary(),home=join(root,'home'),capsule=join(home,'.capsule');
  mkdirSync(capsule,{recursive:true});writeFileSync(join(capsule,'logs'),'unavailable');
  const cli=resolve(import.meta.dir,'../lib/cli.js');
  const run=spawnSync(process.execPath,[cli,'--version'],{env:{HOME:home,TMPDIR:root},cwd:root,encoding:'utf8'});
  expect(run.status).toBe(0);expect(run.stdout.trim()).toBe(version);expect(run.stderr).toBe('');
});
