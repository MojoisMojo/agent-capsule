import {afterEach,expect,test} from 'bun:test';
import {stripVTControlCharacters} from 'node:util';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,symlinkSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {Store} from '../src/store.ts';
import {version} from '../package.json' with {type:'json'};
import {displayText} from '../src/cli-confirm.ts';
import {progressLine} from '../src/cli-progress.ts';
import {resultText} from '../src/cli-result.ts';
import {callerError,errorText,setupError} from '../src/cli-error.ts';
import {doctorText} from '../src/cli-render.ts';
import type {doctor} from '../src/doctor.ts';
import {progressChannel,type ProgressEvent} from '../src/progress.ts';
import {createBundle,unbundle} from '../src/bundle.ts';
import {claudeProjectDirectory} from '../src/claude-transcript.ts';
import {listStoredImages} from '../src/cli-images.ts';
import {canonical} from '../src/store.ts';
import {withHistory} from '../src/history/collect.ts';
import {createHash,randomUUID} from 'node:crypto';

const cli=resolve(import.meta.dir,'../lib/cli.js'),node=process.env.CAPSULE_NODE24??Bun.which('node')!;
const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))rmSync(root,{recursive:true,force:true});});

// Write only after each prompt. An unexpected prompt hangs until the timeout
// instead of consuming input intended for a later step.
const terminal=String.raw`
import errno, json, os, pty, sys, termios, fcntl, struct
actions=json.loads(sys.argv[1])
pid,fd=pty.fork()
if not pid:
    fcntl.ioctl(1,termios.TIOCSWINSZ,struct.pack('HHHH',28,100,0,0))
    os.execv(sys.argv[2],sys.argv[2:])
pending=b""
while True:
    try: data=os.read(fd,8192)
    except OSError as e:
        if e.errno==errno.EIO: break
        raise
    if not data: break
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    if actions:
        pending+=data
        if actions[0][0].encode() in pending:
            prompt,answer,*change=actions.pop(0)
            if len(change)==2:
                with open(change[0],'w') as f: f.write(change[1]+'\n')
            elif change:
                with open(change[0],'a') as f: f.write('\n')
            os.write(fd,answer.encode())
            pending=b""
sys.exit(os.waitstatus_to_exitcode(os.waitpid(pid,0)[1]))
`;

function fixture(){
  const root=realpathSync(mkdtempSync(join(process.env.AGENT_GO_TEST_TMP??tmpdir(),'cap-feedback-')));roots.push(root);
  const setup=spawnSync(process.execPath,[resolve(import.meta.dir,'../examples/quickstart/setup.ts'),root]);
  if(setup.status!==0)throw new Error(setup.stderr.toString());
  const home=join(root,'home'),project=join(root,'project'),capsule=join(home,'.capsule');
  const sessions=join(home,'.codex/sessions/2025/01/01'),file=join(sessions,'rollout-example.jsonl');
  mkdirSync(sessions,{recursive:true});
  copyFileSync(join(root,'rollout.jsonl'),file);
  const env={HOME:home,CAPSULE_NO_UPDATE_CHECK:'1',CAPSULE_HOME:capsule,CODEX_HOME:join(home,'.codex'),TMPDIR:root,PATH:process.env.PATH,
    TERM:'xterm',TERM_SESSION_ID:'feedback-test',LANG:'C.UTF-8',GIT_CONFIG_NOSYSTEM:'1'};
  const tty=(args:string[],actions:string[][]=[],extra:Record<string,string>={},runtime=node)=>{
    const scoped=['sessions','save','load','move','mv','plan'].includes(args[0]) && !args.includes('--from') && !args.includes('--dir') && !args.includes('-a');
    const child=spawnSync(Bun.which('python3')!,['-c',terminal,JSON.stringify(actions),runtime,cli,...args,...(scoped?['--dir',project]:[])],
      {cwd:project,env:{...env,...extra},timeout:8000,encoding:'utf8'});
    if(child.error)throw new Error(child.error.message+' '+stripVTControlCharacters(child.stdout));
    const raw=child.stdout+child.stderr;
    return {status:child.status,raw,text:stripVTControlCharacters(raw)};
  };
  return {root,project,file,env,tty,store:new Store(join(capsule,'store'))};
}

// Long temporary paths may wrap across rows of the 100-column preview box.
const unwrapPreview=(text:string)=>text.replace(/ *│\r?\n│ +/g,'');

const prompt='this session?';
test('recall Enter shows the effective scope in the terminal language and starts scanning',()=>{
  const f=fixture();
  const zh=f.tty(['recall'],[['选择来源','\r']],{LANG:'zh_CN.UTF-8'});
  expect(zh.status,zh.text).toBe(0);
  expect(zh.text).not.toContain('items selected');
  expect(zh.text).not.toContain('to navigate');
  const defaults=(text:string)=>text.split('\n').find(line=>/^(默认来源|Default sources) · /.test(line))!.split(' · ')[1].trim().split(', ');
  expect(defaults(zh.text)).toEqual(expect.arrayContaining(['Qoder 桌面','Qoder CLI']));
  expect(zh.text).toContain('已选 '+defaults(zh.text).length+' 个来源');
  expect(zh.text).toContain('正在收集');
  expect(zh.text).toContain('DeepSeek 网页版');
  expect(zh.text).toContain('系统设置 → 数据管理');
  expect(zh.text).toContain('按钮变成「下载」');
  expect(zh.text).toContain('ZIP');
  const en=f.tty(['recall'],[['Choose sources','\r']]);
  expect(en.status,en.text).toBe(0);
  expect(defaults(en.text)).toEqual(expect.arrayContaining(['Qoder Desktop','Qoder CLI']));
  expect(en.text).toContain(defaults(en.text).length+' sources selected');
  expect(en.text).not.toContain('0 items selected');
  const search=f.tty(['recall'],[['Choose sources','codex\r'],['Press Tab to select','\x03']]);
  expect(search.status,search.text).toBe(130);
  expect(search.text).not.toContain('Collecting');
  const single=f.tty(['recall'],[['Choose sources','codex\t\r']]);
  expect(single.status,single.text).toBe(0);
  expect(single.text).toContain('1 source selected');
  expect(JSON.parse(readFileSync(join(f.env.CAPSULE_HOME,'history/manifest.json'),'utf8')).selected).toEqual(['codex']);
},20000);

test.skipIf(process.platform!=='linux')('DeepSeek ZIP selection is optional after collection and can be skipped',()=>{
  const f=fixture();
  const step=f.tty(['recall'],[['Add sources','5,13\r'],['Enter skips','\r']],{TERM:'dumb'});
  expect(step.status,step.text).toBe(0);
  expect(step.text).toContain('ZIP · DeepSeek');
  expect(step.text).toContain('https://chat.deepseek.com/');
  expect(step.text).toContain('DeepSeek skipped');
  expect(step.text).toContain('cap recall import "export.zip" --harness deepseek');
  expect(JSON.parse(readFileSync(join(f.env.CAPSULE_HOME,'history/manifest.json'),'utf8')).selected).toEqual(['codex']);
},15000);

test.skipIf(process.platform!=='linux')('recall preserves the menu web range when the browser confirms the selection',async()=>{
  const f=fixture();
  // Advertise a desktop but leave the browser opener off PATH. Inspect only
  // this fixture's one-use loopback job and close it after each selection.
  const env={DISPLAY:':test',PATH:f.root,NO_COLOR:'1'};
  async function run(keys:string,expected:string,sites:string[],args:string[]=[],plain=false,chinese=false){
    const prompt=plain?'Add sources':chinese?'选择来源':'Choose sources';
    const result=f.tty(['recall',...args],[[prompt,keys]],{...env,TERM:plain?'dumb':'xterm',LANG:chinese?'zh_CN.UTF-8':'C.UTF-8'});
    expect(result.status).toBe(0);
    const ticketDir=join(f.env.CAPSULE_HOME,'browser','extension');
    const {key}=JSON.parse(readFileSync(join(ticketDir,'manifest.json'),'utf8'));
    const id=createHash('sha256').update(Buffer.from(key,'base64')).digest('hex').slice(0,32)
      .replace(/./g,c=>String.fromCharCode(97+parseInt(c,16)));
    const dir=join(ticketDir,'requests');
    const [file]=readdirSync(dir);
    const {port,secret}=JSON.parse(readFileSync(join(dir,file),'utf8'));
    const origin='http://127.0.0.1:'+port;
    const post=(path:string)=>fetch(origin+path,{method:'POST',
      headers:{origin:'chrome-extension://'+id,'x-capsule-web':secret}});
    expect((await post('/claim')).status).toBe(409);
    const confirm=await fetch(origin+'/'+file.slice(0,-5)+'/select',{method:'POST',
      headers:{origin,'sec-fetch-site':'same-origin','x-capsule-sites':sites.join(',')}});
    expect(confirm.status).toBe(204);
    const claim=await post('/claim').then(r=>r.json()) as {selected?:string[];sites:string[];range?:string};
    try{
      expect(claim.selected??claim.sites).toEqual(sites);
      expect(claim.range??'since').toBe(expected);
      if(!plain)expect(result.text).toContain(chinese?'网页范围':'Web range');
    }finally{await post('/done');}
  }
  const allSites=['chatgpt','gemini','doubao-web'];
  await run('\r','since',allSites);
  await run('\x1b[C\r','year',allSites,[],false,true);
  await run('\x1b[Dgemini\t\r','all',['gemini']);
  await run('chatgpt\t\x1bOQ\r','year',['chatgpt']);
  await run('\x1b[Cgemini\t\r','all',['gemini'],['--web-range','all']);
  await run('13,14 year\r','year',['chatgpt','gemini'],[],true);
  await run('16 year\r','year',['doubao-web'],[],true);
  await run('14 since\r','since',['gemini'],[],true);
  const fixed=f.tty(['recall','--web-range','year'],[['Add sources','13 all\r']],{...env,TERM:'dumb'});
  expect(fixed.status).toBe(1);
  expect(fixed.text).toContain('Conflicting web ranges');
  const localOnly=f.tty(['recall'],[['Add sources','3 year\r']],{...env,TERM:'dumb'});
  expect(localOnly.status).toBe(1);
  expect(localOnly.text).toContain('Select a web source');
  const native=f.tty(['recall'],[['Choose sources','\x1b[Ccodex\t\r']],env);
  expect(native.status).toBe(0);
  expect(native.text.split('✓').at(-1)).not.toContain('Web range');
  expect(native.text).not.toContain('Starting browser collection');
  const cancel=f.tty(['recall'],[['Choose sources','\x1b[C\x1b']],env);
  expect(cancel.status).toBe(130);
  expect(cancel.text).not.toContain('Starting browser collection');
},30000);

test('recall can stop during a synchronous native scan and immediately reopen History',()=>{
  const f=fixture();
  const slow=join(f.root,'slow.cjs');
  // Hold one actual session read while the terminal receives a stop key.
  writeFileSync(slow,[
    "const fs=require('node:fs'), original=fs.lstatSync;let held=false;",
    "fs.lstatSync=function(...args){",
    "  if(!held && String(args[0]).endsWith('rollout-example.jsonl')){",
    "    held=true;fs.writeSync(2,'scan started');",
    "    const end=Date.now()+3500;while(Date.now()<end){};fs.writeSync(2,'scan resumed');",
    "  }",
    "  return original.apply(this,args);",
    "};require('node:module').syncBuiltinESMExports();",
  ].join('\n'));
  for(const key of ['\x1b','\x03']){
    const run=f.tty(['recall'],[['Choose sources','\r'],['scan started',key]],{NODE_OPTIONS:'--require "'+slow+'"'});
    expect(run.status,run.text).toBe(130);
    expect(run.text).toContain('Cancelled');
    expect(run.text).not.toContain('scan resumed');
    expect(existsSync(join(f.env.CAPSULE_HOME,'history/manifest.json'))).toBeFalse();
  }
  const restart=f.tty(['recall','--local']);
  expect(restart.status,restart.text).toBe(0);
},20000);

test('recall explains a second collection without changing the active lock',async()=>{
  const f=fixture();
  await withHistory(f.env.CAPSULE_HOME,async()=>{
    const run=f.tty(['recall','--local'],[],{LANG:'zh_CN.UTF-8'});
    expect(run.status,run.text).toBe(1);
    expect(run.text).toContain('历史库正忙');
    expect(run.text).not.toContain('cap setup');
  });
  expect(f.tty(['recall','--local']).status).toBe(0);
});

test('recall recovers a hot journal before the picker and preserves the last committed web import',()=>{
  const f=fixture();
  const sample=join(f.root,'saved.capchat');
  writeFileSync(sample,JSON.stringify({format:'capsule.browser.v1',client:'chatgpt',conversation:'a'.repeat(64),
    messages:[{role:'user',text:'retained question',postedOn:'2026-02-01'}]}));
  expect(f.tty(['recall','import',sample,'--json']).status).toBe(0);
  const db=join(f.env.CAPSULE_HOME,'history','index.sqlite');
  // Spill uncommitted pages to disk and exit without SQLite cleanup.
  const crash=spawnSync(Bun.which('python3')!,['-c',[
    'import os,sqlite3,sys',
    'db=sqlite3.connect(sys.argv[1])',
    'db.executescript("PRAGMA journal_mode=DELETE; PRAGMA cache_size=4; BEGIN IMMEDIATE; DELETE FROM messages; CREATE TABLE spill(data blob);")',
    'for i in range(100):db.execute("INSERT INTO spill VALUES(zeroblob(4096))")',
    'os._exit(31)',
  ].join('\n'),db],{env:f.env});
  expect(crash.status,crash.stderr.toString()).toBe(31);
  const journal=readFileSync(db+'-journal');
  const status=['history','--status','--year','2026','--json'];
  const read=f.tty(status);
  expect(read.status,read.text).toBe(1);
  expect(JSON.parse(read.text).error).toContain('cap recall');
  expect(readFileSync(db+'-journal')).toEqual(journal);
  const reopen=f.tty(['recall'],[['选择来源','\x03']],{LANG:'zh_CN.UTF-8'});
  expect(reopen.status,reopen.text).toBe(130);
  expect(reopen.text).toContain('选择来源');
  expect(reopen.text).not.toContain('readonly database');
  expect(existsSync(db+'-journal')).toBeFalse();
  expect(JSON.parse(f.tty(status).text).annual.clients.chatgpt.messages).toBe(1);
  expect(JSON.parse(f.tty(['history','retained','--json']).text).items.length).toBe(1);
  expect(JSON.parse(f.tty(['recall','import',sample,'--json']).text).duplicates).toBe(1);
},15000);

test('recall contacts only checked SSH aliases and cancellation precedes collection',()=>{
  const f=fixture();
  const bin=join(f.root,'bin'),contacted=join(f.root,'contacted');
  mkdirSync(bin);
  mkdirSync(join(f.env.HOME,'.ssh'));
  writeFileSync(join(f.env.HOME,'.ssh','config'),'Host alpha beta gamma\nHost *\n');
  writeFileSync(join(bin,'ssh'),'#!'+Bun.which('sh')+'\nwhile [ "$1" != -- ]; do shift; done\necho "$2" >> "$CONTACTED"\nexit 255\n',{mode:0o700});
  const env={PATH:bin,CONTACTED:contacted};
  const run=(keys:string,term='xterm')=>f.tty(['recall'],[[term==='dumb'?'Add sources':'Choose sources',keys]],{...env,TERM:term});
  const cancelled=run('\x03');
  expect(cancelled.status,cancelled.text).toBe(130);
  expect(existsSync(join(f.env.CAPSULE_HOME,'history'))).toBeFalse();
  const empty=run('\r');
  expect(empty.status,empty.text).toBe(0);
  expect(empty.text).toContain('This computer');
  expect(empty.text).toContain('install or upgrade Capsule');
  const invalid=run('1,99\r','dumb');
  expect(invalid.status,invalid.text).toBe(1);
  expect(existsSync(contacted)).toBeFalse();
  const selected=run('ssh\t\x1b[B\x1b[B\t\r');
  expect(selected.status,selected.text).toBe(0);
  expect(readFileSync(contacted,'utf8').trim().split('\n').sort()).toEqual(['alpha','gamma']);
  writeFileSync(contacted,'');
  const plain=run('2-3\r','dumb');
  expect(plain.status,plain.text).toBe(0);
  expect(readFileSync(contacted,'utf8').trim().split('\n').sort()).toEqual(['beta','gamma']);
},30000);

test('a private archive shows the selected session and scope before saving',()=>{
  const f=fixture();
  expect(f.tty(['sessions']).text).toContain('Review the evidence');
  const run=f.tty(['save','1','-t','demo','-o','demo.capsule'],[[prompt,'\r']]);
  expect(run.status,run.text).toBe(0);
  expect(run.text).toContain('Capture preview');
  expect(run.text).toContain('Selected  Codex');
  expect(run.text).toContain('Review the evidence');
  expect(run.text).toContain('Scope     used');
  expect(run.text).toContain('Image     demo');
  expect(run.text).toContain('✓ Saved demo');
  expect(run.text).toContain('→ cap load '+join(f.project,'demo.capsule'));
  expect(f.store.readRef('demo')).toBeTruthy();
});

test('interactive usage errors give one relevant hint and runtime failures keep their recovery step',()=>{
  const f=fixture();
  for(const [args,message,hint] of [
    [['--bad-option'],'--bad-option','cap --help'],
    [['sav'],'Unknown command sav','Did you mean "cap save"?'],
    [['save','-v'],'Unknown option -v for cap save','cap save --help'],
    [['images','--to','pi'],'Unknown option --to for cap images','cap images --help'],
    [['save','--bad-option'],'--bad-option','cap save --help'],
    [['-y','save','--bad-option'],'--bad-option','cap save --help'],
    [['sav','-v'],'Unknown command sav','Did you mean "cap save"?'],
    [['save','1','-t','demo'],'Run cap sessions','in this directory first'],
  ] as const){
    const run=f.tty([...args]);
    expect(run.status,run.text).toBe(1);
    expect(run.text).toContain(message);
    expect(run.text).toContain(hint);
    expect(run.text).not.toContain('Core workflow:');
    expect(run.text.trim().split('\n').length).toBeLessThanOrEqual(3);
  }
  const json=f.tty(['--bad-option','--json']);
  expect(json.status).toBe(1);
  expect(JSON.parse(json.raw).error).toContain('--bad-option');
  const ci=f.tty(['unknown'],[],{CI:'true'});
  expect(ci.status).toBe(1);
  expect(ci.raw).not.toContain('\x1b');
});

test('negative, unrecognized, interrupt and EOF responses never publish or export',()=>{
  const f=fixture(),archive=join(f.root,'demo.capsule');
  for(const answer of ['no\r','maybe\r','oops\r','\x1b[C\r','\x03','\x04']){
    const run=f.tty(['save','-t','demo','--workspace','none','--include','notes','-o',archive],[[prompt,answer]]);
    expect(run.status,run.text).toBe(130);
    expect(run.text).not.toContain('Usage: cap <command>');
    expect(run.text).toContain('Scope     none');
    expect(run.text).toContain('Include   notes');
    expect(unwrapPreview(run.text)).toContain(archive);
    expect(f.store.readRef('demo')).toBeNull();
    expect(existsSync(archive)).toBe(false);
  }
},15000);

test('pasted confirmation requires a complete affirmative response on both runtimes',()=>{
  const f=fixture();
  for(const runtime of [node,process.execPath]){
    for(const [name,input,accepted] of [['partial','ye',false],['longer','yesterday',false],['complete','YES',true]] as const){
      const ref=name+(runtime===node?'-node':'-bun');
      const run=f.tty(['save','-w','all','-t',ref],[[prompt,input+'\r']],{},runtime);
      expect(run.status,run.text).toBe(accepted?0:130);
      expect(!!f.store.readRef(ref)).toBe(accepted);
    }
  }
},15000);

test('move confirms the actual receiving scope and cancels before restore',()=>{
  const f=fixture(),args=['mv','--to','claude'],dest=join(f.root,'new-project');
  const local=f.tty(args,[[prompt,'n\r']]);
  expect(local.status,local.text).toBe(130);
  expect(local.text).toContain('Scope     none');
  expect(local.text).toContain('reuse source project');
  const fresh=f.tty([...args,'--into',dest],[[prompt,'n\r']]);
  expect(fresh.text).toContain('Scope     full');
  expect(fresh.text).toContain('create new project');
  expect(existsSync(dest)).toBe(false);
  expect(existsSync(join(f.root,'home/.claude/projects'))).toBe(false);
});

test('the picked session must still match after the confirmation delay',()=>{
  const f=fixture(),run=f.tty(['save','-w','all','-t','demo','--pick'],[['Select a session','1\r'],[prompt,'y\r',f.file]]);
  expect(run.status,run.text).toBe(1);
  expect(run.text).toContain('Session changed');
  expect(run.text).toContain('run cap sessions');
  expect(f.store.readRef('demo')).toBeNull();
});

test('the picker accepts arrows, row numbers and ID prefixes without shifting disabled rows',()=>{
  const f=fixture(), original=readFileSync(f.file,'utf8');
  utimesSync(f.file,new Date('2025-01-01'),new Date('2025-01-01'));
  const add=(id:string,day:string,title:string,broken=false)=>{
    const text=original.replace(/1edcb87b-[0-9a-f-]+/g,id).replaceAll('2025-01-01',day).replaceAll('Review the evidence',title);
    const file=join(dirname(f.file),'rollout-'+id+'.jsonl');
    writeFileSync(file,text+(broken?'{invalid\n':''));
    utimesSync(file,new Date(day),new Date(day));
  };
  add('bbbbbbbb-63a7-418e-9262-a4b9ef1cecc9','2025-01-03','First choice');
  add('aaaaaaaa-63a7-418e-9262-a4b9ef1cecc9','2025-01-02','Blocked',true);
  for(const runtime of [node,process.execPath]){
    for(const answer of ['\x1b[B\r','3\r','1edcb8\r']){
      const run=f.tty(['save','-w','all','-t','pick','--pick'],[['Select a session',answer],[prompt,'n']],{},runtime);
      expect(run.status,run.text).toBe(130);
      expect(run.text).toContain('skipped');
      expect(run.text.split('Capture preview').at(-1)).toContain('Review the evidence');
    }
  }
  for(const answer of ['\x03','\x04']){
    const run=f.tty(['save','-w','all','-t','pick','--pick'],[['Select a session',answer]]);
    expect(run.status,run.text).toBe(130);
    expect(run.text).not.toContain(prompt);
  }
  expect(f.store.readRef('pick')).toBeNull();
},20000);

test('plain terminals still ask for selection and consent without cursor controls',()=>{
  const f=fixture();
  for(const [key,value] of [['TERM','dumb']]){
    const run=f.tty(['save','-w','all','-t','plain','--pick'],[['ID prefix:','1\r'],['[Y/n]','n\r']],{[key]:value});
    expect(run.status,run.text).toBe(130);
    expect(run.raw).not.toContain('\x1b');
    expect(run.text).toContain('Review the evidence');
  }
  expect(f.store.readRef('plain')).toBeNull();
});

test('SSH preflight chooses the scope before asking, without copying a cancelled capture',()=>{
  const f=fixture(),bin=join(f.root,'bin'),dest=join(f.root,'peer-project');
  mkdirSync(bin);
  writeFileSync(join(bin,'ssh'),'#!'+Bun.which('sh')+'\nexec "$NODE_BIN" "$CAP_CLI" transport-stdio\n',{mode:0o755});
  const env={PATH:bin+':'+process.env.PATH,NODE_BIN:node,CAP_CLI:cli};
  const args=['move','--host','peer','--into',dest,'--to','pi','--ref','demo'];
  for(const mode of ['full','none']){
    const run=f.tty(args,[[prompt,'n\r']],env);
    expect(run.status,run.text).toBe(130);
    expect(run.text).toContain('Scope     '+mode);
    expect(unwrapPreview(run.text)).toContain('peer:'+dest);
    expect(f.store.readRef('demo')).toBeNull();
    if(mode==='full')mkdirSync(dest);
  }
});

// The remote shell has its own HOME and PATH. Only the installer is a stub.
// Run the packaged transport over the same pipes npm would inherit.
function sshTransferFixture(direction:'push'|'pull'='pull'){
  const f=fixture(),home=join(f.root,'remote home'),bin=join(home,'bin'),log=join(home,'npm.log');
  const sh=Bun.which('sh')!,peer=new Store(join(home,'.capsule','store'));
  const source=direction==='push'?f.store:peer;
  const skill=join(home,'.codex','skills','cap','SKILL.md');
  mkdirSync(join(home,'.codex','sessions'),{recursive:true});
  mkdirSync(bin,{recursive:true});
  const seed=f.tty(['save','-t','demo','-y','--store',source.root]);
  expect(seed.status,seed.text).toBe(0);
  symlinkSync(node,join(bin,'node'));
  writeFileSync(join(bin,'ssh'),'#!'+sh+`
[ "$1" = -T ] && [ "$2" = -- ] && [ "$3" = peer ] && [ "$#" = 4 ] || exit 97
export HOME="$PEER" PATH="$PEER/bin" CAPSULE_HOME="$PEER/.capsule" CODEX_HOME="$PEER/.codex"
exec "$SHELL_BIN" -c "$4"
`,{mode:0o755});
  writeFileSync(join(bin,'npm'),'#!'+node+`
const fs=require('node:fs'),args=process.argv.slice(2);
if(args[0]==='--version')process.exit(0);
fs.appendFileSync(process.env.HOME+'/npm.log',JSON.stringify(args)+'\\n');
if(process.env.FAIL_NPM || fs.readFileSync(0).length)process.exit(2);
console.log('installer output');
const bin=args[args.indexOf('--prefix')+1]+'/bin';
fs.mkdirSync(bin,{recursive:true});
fs.symlinkSync(process.env.CAP_CLI,bin+'/capsule');
`,{mode:0o755});
  const env={...f.env,PATH:bin,PEER:home,SHELL_BIN:sh,CAP_CLI:cli};
  const args=[direction,'demo',direction==='push'?'--to':'--from','ssh://peer'];
  const run=(args:string[],extra:Record<string,string>={})=>spawnSync(node,[cli,...args],{
    cwd:f.project,env:{...env,...extra},encoding:'utf8',timeout:8000});
  return {...f,home,bin,env,log,args,run,peer,skill,image:source.readRef('demo')};
}

test('SSH pull automatically sets up the local version once and never prompts',()=>{
  const f=sshTransferFixture();
  const first=f.tty(f.args,[],f.env);
  expect(first.status,first.text).toBe(0);
  expect(first.text).not.toContain('[y/N]');
  expect(f.store.readRef('demo')).toBe(f.image);
  expect(readFileSync(f.skill,'utf8')).toContain(join(f.home,'.capsule','bin','cap'));
  expect(existsSync(join(f.env.CODEX_HOME,'skills'))).toBe(false);
  const again=f.tty(f.args,[],f.env);
  expect(again.status,again.text).toBe(0);
  expect(again.text).not.toContain('[y/N]');
  expect(JSON.parse(readFileSync(f.log,'utf8'))).toEqual(['install','-g','--prefix',
    join(f.home,'.local/share/agent-capsule/ssh'),'--ignore-scripts','--no-audit','--no-fund','agent-capsule@'+version]);
},15000);

test('scripted SSH pull installs without a flag and keeps npm output out of the protocol',()=>{
  const f=sshTransferFixture();
  const ok=f.run([...f.args,'--json']);
  expect(ok.status,ok.stderr).toBe(0);
  expect(JSON.parse(ok.stdout).image).toBe(f.image);
  expect(ok.stderr).toBe('');
  const missing=f.run(['pull','absent','ssh://peer','--install-remote','--json']);
  expect(missing.status).toBe(1);
  expect(JSON.parse(missing.stderr).error).toContain('absent');
  expect(readFileSync(f.log,'utf8').trim().split('\n')).toHaveLength(1);
},15000);

test('SSH push installs on an empty host without waiting for input',()=>{
  const f=sshTransferFixture('push');
  const accepted=f.tty(f.args,[],f.env);
  expect(accepted.status,accepted.text).toBe(0);
  expect(accepted.text).not.toContain('[y/N]');
  expect(f.peer.readRef('demo')).toBe(f.image);
  const pulled=f.run(['pull','demo','ssh://peer','--ref','copy','--json']);
  expect(pulled.status,pulled.stderr).toBe(0);
  expect(f.store.readRef('copy')).toBe(f.image);
  expect(readFileSync(f.log,'utf8').trim().split('\n')).toHaveLength(1);
},15000);

test('scripted SSH push installs only for a valid local image',()=>{
  const f=sshTransferFixture('push');
  for(const missing of ['absent','0'.repeat(64)]){
    const run=f.run(['push',missing,'ssh://peer','--install-remote','--json']);
    expect(run.status,run.stderr).toBe(1);
    expect(run.stderr).not.toContain('--install-remote');
  }
  const pi=join(f.home,'.pi','agent');
  mkdirSync(join(pi,'sessions'),{recursive:true});
  const args=[...f.args,'--ref','backup','--json'];
  expect(existsSync(f.log)).toBe(false);
  expect(existsSync(f.peer.root)).toBe(false);
  const pushed=f.run([...args,'--expected','absent']);
  expect(pushed.status,pushed.stderr).toBe(0);
  expect(JSON.parse(pushed.stdout).image).toBe(f.image);
  expect(pushed.stderr).toBe('');
  expect(f.peer.readRef('backup')).toBe(f.image);
  expect(f.peer.readRef('demo')).toBeNull();
  expect(existsSync(f.skill)).toBe(true);
  expect(JSON.parse(readFileSync(join(pi,'settings.json'),'utf8')).packages).toHaveLength(1);
  // A new client appearing later must not trigger setup on an existing CLI.
  mkdirSync(join(f.home,'.claude','projects'),{recursive:true});
  const again=f.run([...args,'--install-remote']);
  expect(again.status,again.stderr).toBe(0);
  expect(JSON.parse(again.stdout).transferredObjects).toBe(0);
  expect(existsSync(join(f.home,'.claude','commands','cap.md'))).toBe(false);
  expect(readFileSync(f.log,'utf8').trim().split('\n')).toHaveLength(1);
},15000);

test('SSH setup failure preserves custom skills, stops the transfer and explains how to finish setup',()=>{
  const f=sshTransferFixture('push');
  mkdirSync(dirname(f.skill),{recursive:true});
  writeFileSync(f.skill,'User-owned skill');
  const failed=f.run([...f.args,'--install-remote','--json']);
  expect(failed.status,failed.stderr).toBe(1);
  expect(failed.stdout).toBe('');
  const {error}=JSON.parse(failed.stderr);
  expect(error).toContain('independently edited file');
  expect(error).toContain('installed but setup failed');
  expect(error).toContain('commands/capsule setup');
  expect(readFileSync(f.skill,'utf8')).toBe('User-owned skill');
  expect(existsSync(f.peer.root)).toBe(false);
});

test('SSH installation respects existing launchers, explicit overrides and failures',()=>{
  const f=sshTransferFixture(),install=[...f.args,'--install-remote'];
  for(const args of [['move','demo','--host','peer'],['sync','demo','--to','ssh://peer'],
    ...['push','pull'].flatMap(verb=>[[verb,'demo','./shared'],[verb,'demo','https://example.invalid']])]){
    const run=f.run([...args,'--install-remote']);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('--install-remote');
  }
  const override=f.run(install,{CAPSULE_SSH_REMOTE_BIN:join(f.home,'missing')});
  expect(override.status).toBe(1);
  expect(override.stderr).toContain('missing');
  const broken=join(f.bin,'capsule');
  writeFileSync(broken,'#!'+Bun.which('sh')+'\necho "broken launcher" >&2\nexit 127\n',{mode:0o755});
  expect(f.run(install).stderr).toContain('broken launcher');
  rmSync(broken);
  const launcher=join(f.home,'.capsule','bin','cap');
  mkdirSync(dirname(launcher),{recursive:true});
  symlinkSync(cli,launcher);
  const exists=f.run(install);
  expect(exists.status,exists.stderr).toBe(0);
  expect(existsSync(f.log)).toBe(false);
  expect(existsSync(f.skill)).toBe(false);
  rmSync(launcher);
  const failed=f.run(install,{FAIL_NPM:'1'});
  expect(failed.status).toBe(1);
  expect(failed.stderr).toContain('installation failed');
  rmSync(join(f.bin,'npm'));
  expect(f.run(install).stderr).toContain('Node.js 22+ and npm');
  writeFileSync(join(f.bin,'ssh'),'#!'+Bun.which('sh')+'\necho "Permission denied" >&2\nexit 255\n',{mode:0o755});
  const denied=f.tty(f.args,[],f.env);
  expect(denied.status,denied.text).toBe(1);
  expect(denied.text).toContain('Permission denied');
  expect(denied.text).not.toContain('[y/N]');
},15000);

test('explicit consent, CI and JSON never wait for confirmation',()=>{
  const f=fixture();
  for(const flag of ['-y','--yes','--json','CI']){
    const run=f.tty(['save','-t','demo',...flag==='CI'?[]:[flag]],[],flag==='CI'?{CI:'true'}:{});
    expect(run.status,run.text).toBe(0);
    expect(run.text).not.toContain(prompt);
    if(flag==='--json')expect(JSON.parse(run.raw).image).toBe(f.store.readRef('demo'));
  }
},15000);

test('terminal previews remove injected control characters and redact secrets',()=>{
  const text=displayText('title\n\x1b[2K\u202e https://name:example@host/');
  expect(text).not.toMatch(/[\p{Cc}\p{Cf}]|example/gu);
});

test('discovery, picker and confirmation keep joined emoji intact even at the excerpt boundary',()=>{
  const f=fixture(),title='修复界面 👩🏽‍💻';
  const prefix=title+' '+'a'.repeat(43-Array.from(title).length);
  const log=readFileSync(f.file,'utf8').replaceAll('Review the evidence',prefix+'👨‍👩‍👦');
  writeFileSync(f.file,log);
  expect(JSON.parse(f.tty(['sessions','--json']).raw).sessions[0].firstMessage).toBe(prefix);
  expect(f.tty(['sessions']).text).toContain(title);
  for(const plain of [false,true]){
    const actions=[['Select a session','界面\r'],[prompt,'n']];
    const run=f.tty(['save','-w','all','-t','demo','--pick'],actions,{NO_COLOR:plain?'1':''});
    expect(run.status,run.text).toBe(130);
    const [picker,preview]=run.text.split('Selected  Codex');
    expect(picker).toContain(title);
    expect(preview).toContain(title);
  }
});

test('archive bars use completed objects and actual byte totals, while workspace scans have no percentage',async()=>{
  const f=fixture(),archive=join(f.root,'test.capsule');
  const saved=f.tty(['save','-t','source','-y']);
  expect(saved.status,saved.text).toBe(0);
  const events:ProgressEvent[]=[];
  const observe=(event:unknown)=>{if(event)events.push(event as ProgressEvent);};
  progressChannel.subscribe(observe);
  try{
    const receipt=await createBundle(f.store,'source',archive);
    await unbundle(new Store(join(f.root,'imported')),archive);
    for(const stage of ['export','import']){
      // Before the archive header is read the total isn't known yet.
      const updates=events.filter(event=>event.stage===stage && event.total!==undefined);
      expect(updates.map(event=>event.count)).toEqual(Array.from({length:receipt.transferredObjects+1},(_,i)=>i));
      expect(updates.every(event=>event.total===receipt.transferredObjects)).toBe(true);
      expect(updates.at(-1)?.bytes).toBe(receipt.transferredBytes);
      expect(progressLine(updates[1],1200,80)).toContain('1/'+receipt.transferredObjects);
    }
  }finally{progressChannel.unsubscribe(observe);}
  const scan={stage:'workspace' as const,count:52,bytes:4096};
  expect(progressLine(scan,1600,80)).toContain('52 files · 4.0 KiB · 1.6s');
  expect(progressLine(scan,1600,80)).not.toMatch(/[%\[]/);
  expect(progressLine(scan,1600,30).length).toBeLessThan(30);
  const download={stage:'download' as const,bytes:4096};
  expect(progressLine(download,1600,80)).toContain('Downloading archive · 4.0 KiB ·');
  expect(progressLine({...download,total:8192},1600,80)).toContain('[========--------] 4.0 KiB/8.0 KiB');
});

test('slow session scans clear feedback before listing and keep machine output clean',()=>{
  const f=fixture(),bin=join(f.root,'bin');
  mkdirSync(bin);
  mkdirSync(join(f.project,'.git'));
  // Delay project discovery without depending on the size of a real history.
  writeFileSync(join(bin,'git'),'#!'+Bun.which('sh')+'\nsleep 0.35\nexit 1\n',{mode:0o755});
  const slow={PATH:bin+':'+process.env.PATH};
  const run=f.tty(['sessions','--dir',f.project],[],slow);
  expect(run.status,run.text).toBe(0);
  const last=run.raw.lastIndexOf('\x1b[2K');
  expect(run.text).toContain('Scanning sessions');
  expect(last).toBeGreaterThan(run.raw.indexOf('Scanning sessions'));
  expect(run.raw.slice(last)).toContain('Review the evidence');
  const json=f.tty(['sessions','--json'],[],slow);
  expect(JSON.parse(json.raw).sessions[0].status).toBe('ready');
  for(const [key,value] of [['TERM','dumb'],['CI','true']]){
    const plain=f.tty(['sessions'],[],{...slow,[key]:value});
    expect(plain.status,plain.text).toBe(0);
    expect(plain.raw).not.toContain('\x1b');
    expect(plain.text).not.toContain('Scanning sessions');
  }
  const neutral=f.tty(['sessions'],[],{...slow,NO_COLOR:'1'});
  expect(neutral.text).toContain('Scanning sessions');
  expect(neutral.raw).not.toMatch(/\x1b\[\d+m/);
  const failed=f.tty(['sessions'],[],{...slow,CAPSULE_HOME:f.file});
  expect(failed.status).toBe(1);
  expect(failed.text).toContain('Scanning sessions');
  expect(failed.raw.lastIndexOf('\x1b[2K')).toBeGreaterThan(failed.raw.indexOf('Scanning sessions'));
  expect(failed.raw.indexOf('✗')).toBeGreaterThan(failed.raw.lastIndexOf('\x1b[2K'));
  expect(progressLine({stage:'scan',count:14},1200,80)).toContain('Scanning sessions · 14 files checked · 1.2s');
},15000);

test('an empty project points to a working cross-project search only in the terminal',()=>{
  const f=fixture(),empty=join(f.root,'empty');
  mkdirSync(empty);
  const args=['sessions','--dir',empty];
  const local=f.tty(args);
  expect(local.status,local.text).toBe(0);
  expect(local.text).toContain('cap sessions -a');
  const all=f.tty(['sessions','-a']);
  expect(all.text).toContain('Review the evidence');
  const filtered=f.tty(['sessions','-a','--grep','unmatched-term']);
  expect(filtered.text).toContain('without filters');
  expect(filtered.text).not.toContain('Finish a conversation');
  const json=f.tty([...args,'--json']);
  expect(JSON.parse(json.raw).sessions).toEqual([]);
  expect(json.raw).not.toContain('cap sessions -a');
});

test('a missing Codex CLI is explained before the resume command',()=>{
  const f=fixture();
  const saved=f.tty(['save','-t','source','-y']);
  expect(saved.status,saved.text).toBe(0);
  const run=f.tty(['load','source','--to','codex'],[],{PATH:f.root,CAPSULE_CODEX_BIN:''});
  expect(run.status,run.text).toBe(0);
  expect(run.text).toContain('Codex indexing unavailable');
  expect(run.text).toMatch(/add it to PATH[\s\S]+codex resume/);
});

test('a slow index wait clears the progress line before results and stays silent in machine mode',()=>{
  const f=fixture(),binary=join(f.root,'slow-index');
  writeFileSync(binary,'#!'+Bun.which('sh')+'\nsleep 0.6\nexit 1\n',{mode:0o755});
  const slow={CAPSULE_CODEX_BIN:binary};
  const saved=f.tty(['save','-t','source','-y']);
  expect(saved.status,saved.text).toBe(0);
  const args=['load','source','--to','codex'];
  const run=f.tty(args,[],slow);
  expect(run.status,run.text).toBe(0);
  const last=run.raw.lastIndexOf('\x1b[2K');
  expect(run.text).toContain('Waiting for Codex indexing');
  expect(last).toBeGreaterThan(run.text.indexOf('Waiting for Codex indexing'));
  expect(run.raw.slice(last)).toContain('codex resume');
  expect(run.raw.slice(last)).toContain('Codex indexing pending');
  expect(run.raw.slice(last)).toContain('may not appear in the sidebar');
  expect(run.raw.slice(last)).toContain('CODEX_HOME=');
  const json=f.tty([...args,'--json'],[],slow);
  expect(json.raw).not.toContain('\x1b');
  expect(JSON.parse(json.raw).codexIndex.status).toBe('pending');
  const plain=f.tty(args,[],{...slow,TERM:'dumb'});
  expect(plain.raw).not.toContain('\x1b');
},15000);

test('an accepted in-place handoff identifies both clients and keeps the resume environment',()=>{
  const f=fixture(),moved=f.tty(['mv','--to','claude'],[[prompt,'yes\r']]);
  expect(moved.status,moved.text).toBe(0);
  expect(moved.text).toContain('Codex → Claude Code');
  expect(moved.text).toContain('existing project files preserved');
  expect(moved.text).toContain('image scope none');
  expect(moved.text).toContain('CLAUDE_CONFIG_DIR=');
  expect(moved.text).toContain('claude --resume');
});

test('remote results distinguish queued, prepared, indexed, missing index and reused sessions',()=>{
  const options={elapsed:1249,isolated:false,workspaceHandoff:false};
  const result={image:'demo',transferredBytes:0,transferredObjects:0};
  const prepared=resultText('move',{...result,restored:{status:'prepared',sessionId:'test',reused:true,
    workspaceScope:'unchanged',harness:'pi',resume:'pi --session example',sshResume:'ssh peer pi --session example'}},options);
  expect(prepared).toContain('Prepared · launcher unavailable');
  expect(prepared).toContain('test (reused)');
  expect(prepared).toContain('0 B · 0 objects');
  expect(prepared).toContain('→ ssh peer pi');
  expect(prepared).toContain('1.2s');
  const queued=resultText('migrate',{...result,restored:{status:'queued',harness:'dsh'}},options);
  expect(queued).toContain('Queued for plugin registration');
  expect(queued).not.toContain('✓');
  const indexed=resultText('load',{...result,harness:'codex',codexIndex:{status:'indexed',method:'app-server'}},options);
  expect(indexed).toContain('Codex indexed');
  expect(indexed).not.toContain('sidebar');
  const unavailable=resultText('load',{...result,harness:'codex',codexIndex:{status:'unavailable',method:'app-server'}},options);
  expect(unavailable).toContain('Codex indexing unavailable');
  expect(unavailable).not.toContain('✓');
});

test('indexed Codex sessions show one sidebar hint next to a usable resume command',()=>{
  const options={elapsed:100,isolated:false,workspaceHandoff:false};
  const receipt={harness:'codex',codexIndex:{status:'indexed',method:'app-server'},resume:'codex resume sample'} as const;
  const local=resultText('load',{image:'demo',...receipt},options);
  const remote=resultText('move',{image:'demo',restored:{...receipt,sshResume:'ssh peer codex resume sample'}},options);
  for(const text of [local,remote]){
    expect(text.match(/sidebar/g)).toHaveLength(1);
    expect(text.indexOf('sidebar')).toBeLessThan(text.indexOf('codex resume'));
  }
  expect(remote).toContain('→ ssh peer codex resume sample');
  const hidden=resultText('load',{image:'demo',...receipt,resume:'codex resume\nsample'},options);
  expect(hidden).not.toContain('sidebar');
});

test('a failed export reports the completed save without replacing the archive',()=>{
  const f=fixture(),archive=join(f.root,'demo.capsule');
  writeFileSync(archive,'original archive');
  const run=f.tty(['save','-t','demo','-o',archive,'-y']);
  expect(run.status,run.text).toBe(1);
  expect(run.text).toContain('✓ Saved demo · '+f.store.readRef('demo')!.slice(0,12));
  expect(run.text).toContain('Archive already exists');
  expect(run.text).toContain('cap export');
  expect(run.text).not.toContain('.bundle.tmp');
  expect(readFileSync(archive,'utf8')).toBe('original archive');
  const conflict=f.tty(['load','demo','--into',f.project,'--to','pi']);
  expect(conflict.status).toBe(1);
  expect(conflict.text).toContain('Choose an unused directory');
  const json=f.tty(['load','demo','--into',f.project,'--to','pi','--json']);
  expect(JSON.parse(json.raw)).toEqual({error:'Destination already exists'});
});

test('JSON output conflicts let agents export the exact saved image without recapturing',()=>{
  const f=fixture(),archive=join(f.root,'taken.capsule');
  writeFileSync(archive,'original archive');
  for(const options of [[],['--from','original','--share','-s','none']]){
    const name=options.length?'copy':'original';
    const run=f.tty(['save',...options,'-t',name,'-o',archive,'--json']);
    expect(run.status,run.text).toBe(1);
    const result=JSON.parse(run.raw);
    expect(result.error).toContain('EEXIST');
    expect(result.saved).toEqual({name,image:f.store.readRef(name)});
    if(options.length)expect(result.shareReview.warnings).toBeArray();
    else expect(result.shareReview).toBeUndefined();
    const output=join(f.root,name+'.capsule');
    const retry=f.tty(['export',result.saved.image,'-o',output,'--json']);
    expect(retry.status,retry.text).toBe(0);
    expect(JSON.parse(retry.raw).image).toBe(result.saved.image);
    expect(readFileSync(archive,'utf8')).toBe('original archive');
  }
  const failed=f.tty(['export','original','-o',archive,'--json']);
  expect(failed.status).toBe(1);
  expect(JSON.parse(failed.raw).saved).toBeUndefined();
});

test('safety and preflight failures give a next step without revealing diagnostic content',()=>{
  const blocked=errorText('Unterminated private key cannot be safely captured: private diagnostic','capture');
  expect(blocked).toContain('Security check blocked capture');
  expect(blocked).not.toContain('private diagnostic');
  const remote=errorText('Update Capsule on the receiving host to support SSH project preflight.: peer diagnostic','connect');
  expect(remote).toContain('→ Update Capsule on the receiving host');
  expect(remote).not.toContain('peer diagnostic');
  expect(errorText('problem with a file','workspace')).toContain('Scanning workspace failed');
});

test('self-capture errors distinguish the failed check and give a concrete action',()=>{
  for(const [detail,code,action] of [
    ['Cannot uniquely locate the caller in its native session pool.','CALLER_NOT_FOUND','source chat'],
    ['Cannot uniquely locate the caller: multiple candidates.','CALLER_AMBIGUOUS','UUID'],
    ['Caller session does not belong to the current workspace','CALLER_WORKSPACE','project'],
    ['This turn includes a file-changing operation.','CALLER_WRITE','separate'],
    ['Self-capture needs a preceding completed business turn.','CALLER_NO_HISTORY','complete'],
    ['Could not identify the running Capsule command in this conversation.','CALLER_COMMAND','directly'],
    ['Capsule could not verify the other work in this turn was read-only.','CALLER_UNVERIFIED','other tools'],
    ['CODEX_LINEAGE missing physical ancestor rollout','CODEX_LINEAGE','ancestor'],
  ]){
    const hint=callerError(detail);
    expect(hint?.code).toBe(code);
    expect(hint?.next.toLowerCase()).toContain(action.toLowerCase());
    expect(errorText(detail)).toBe('✗ '+hint!.message+'\n→ '+hint!.next);
  }
  expect(callerError('unrelated error')).toBeUndefined();
});

test('diagnostics, transfer and maintenance summarize the actual receipt in a terminal',()=>{
  const f=fixture(),archive=join(f.root,'demo.capsule'),peer=join(f.root,'peer');
  const check=(args:string[],message:string)=>{
    const run=f.tty(args,[],args[0]==='doctor'?{PATH:f.root}:{});
    expect(run.status,run.text).toBe(0);
    expect(run.text,args.join(' ')).toContain(message);
    expect(run.raw).toContain('\x1b');
    expect(run.text).not.toContain('"image":');
  };
  check(['plan'],'--estimate-cas');
  check(['plan','--estimate-cas','--large-file-bytes','1'],'Extra storage');
  check(['save','-t','demo','-o',archive,'-y'],'Saved demo');
  check(['images'],'demo');
  check(['doctor'],'not tested');
  check(['inspect',archive],'History');
  check(['inspect','demo'],'Image '+f.store.readRef('demo')!.slice(0,12));
  check(['fork','demo','--ref','child'],'cap load child');
  check(['diff','demo','child'],'Common ancestor');
  check(['save','--from','demo','--share','--turns','1','--ref','lesson'],'Saved lesson');
  check(['push','demo','--to',peer],'Pushed demo');
  check(['pull','demo','--from',peer,'--ref','copy'],'cap load copy');
  check(['store','gc','--dry-run'],'dry run');
  check(['store','fsck'],'Store healthy');
  check(['store','unlock','absent'],'No lock removed');
  for(const args of [['doctor'],['inspect',archive],['plan'],['diff','demo','child'],['store','fsck']]){
    const plain=f.tty(args,[],{NO_COLOR:'1',...(args[0]==='doctor'?{PATH:f.root}:{})});
    expect(plain.raw).not.toContain('\x1b');
    expect(plain.text).not.toStartWith('{');
    for(const ci of [true,false]){
      const machine=f.tty(ci?args:[...args,'--json'],[],{CI:ci?'true':'',...(args[0]==='doctor'?{PATH:f.root}:{})});
      expect(machine.status,machine.raw).toBe(0);
      expect(machine.raw).not.toContain('\x1b');
      expect(JSON.parse(machine.raw)).toBeObject();
    }
  }
},30000);

test('blocked audits keep their exit status without displaying the matching content',()=>{
  const f=fixture(),terms=join(f.root,'terms'),archive=join(f.root,'demo.capsule');
  writeFileSync(terms,'Review the evidence');
  expect(f.tty(['save','-t','demo','-o',archive,'-y']).status).toBe(0);
  for(const source of ['demo',archive]){
    const args=['audit',source,'--deny-terms',terms];
    const run=f.tty(args);
    expect(run.status,run.text).toBe(1);
    expect(run.text).toContain('Share audit blocked');
    expect(run.text).toContain('deny-term');
    expect(run.text).not.toContain('Review the evidence');
    const json=f.tty([...args,'--json']);
    expect(json.status).toBe(1);
    expect(JSON.parse(json.raw).passed).toBe(false);
  }
});

test('NO_COLOR retains the picker and estimate without a redundant confirmation',()=>{
  const f=fixture();
  const run=f.tty(['save','-t','demo','-i'],[
    ['Select sessions','\t\r'],['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],['Workspace paths','\r'],
  ],{NO_COLOR:'1'});
  expect(run.status,run.text).toBe(0);
  expect(run.text).toContain('Estimate');
  expect(run.text).toContain('redacted');
  expect(run.raw).not.toMatch(/\x1b\[(?:3|4)\d+m/);
  expect(f.store.readRef('demo')).toBeTruthy();
},12000);

test('interactive cross-project picks suggest separate save commands',()=>{
  const f=fixture(),other=join(f.root,'another project');
  mkdirSync(other);
  const second=readFileSync(f.file,'utf8').replace(/1edcb87b-[0-9a-f-]+/g,'accedaaa-63a7-418e-9262-a4b9ef1cecc9')
    .replaceAll(f.project,other);
  writeFileSync(join(dirname(f.file),'rollout-second.jsonl'),second);
  writeFileSync(join(dirname(f.file),'rollout-third.jsonl'),second.replaceAll('accedaaa-','accedbbb-').replaceAll(other,f.project));
  const picked=f.tty(['sessions','-a','-i'],[['Select sessions','\t\x1b[B \x1b[B \r']]);
  expect(picked.status,picked.text).toBe(0);
  const tips=[...picked.text.matchAll(/→ cap save ([\d,]+)\s*$/gm)].map(match=>match[1]);
  expect(tips).toHaveLength(2);
  expect(tips.flatMap(tip=>tip.split(',')).sort()).toEqual(['1','2','3']);
  for(const index of tips){
    const home=join(f.root,'home');
    const result=spawnSync(node,[cli,'save',index,'-w','none','--json'],{
      cwd:f.project,encoding:'utf8',env:{HOME:home,PATH:process.env.PATH,TERM_SESSION_ID:'feedback-test'},
    });
    expect(result.status,result.stderr).toBe(0);
  }
},12000);

test('interactive load keeps the displayed collection when its name changes during selection',()=>{
  const f=fixture();
  const second=readFileSync(f.file,'utf8').replace(/1edcb87b-[0-9a-f-]+/g,'accedaaa-63a7-418e-9262-a4b9ef1cecc9')
    .replaceAll('Review the evidence','Review the draft');
  writeFileSync(join(dirname(f.file),'rollout-second.jsonl'),second);
  const pick=f.tty(['save','-t','set','-i'],[
    ['Select sessions','\t\x1b[B \r'],['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],['Workspace paths','\r'],
  ]);
  expect(pick.status,pick.text).toBe(0);
  const collection=f.store.collection(f.store.resolve('set'))!;
  expect(collection.members).toHaveLength(2);
  expect(f.tty(['inspect','set']).text).toContain('2 sessions');
  expect(f.tty(['images']).text).toContain('2 sessions');
  // Repoint the name to a single image while the picker is waiting. Selecting
  // the second member must still use the collection the user saw.
  const replacement=collection.members[0].image;
  const load=f.tty(['load','set','pi','-i','-d',join(f.root,'copy')],[
    ['Select sessions to restore','\x1b[B \r',join(f.store.root,'refs','set'),replacement],
  ]);
  expect(f.store.resolve('set')).toBe(replacement);
  expect(load.status,load.text).toBe(0);
  expect(load.text).toContain('1/1');
  expect(load.text).toContain(collection.members[1].title);
  expect(load.text).not.toContain('2/2');
},20000);

test('setupError, errorText and doctorText give actionable recovery steps for install errors',()=>{
  for(const [detail,code,action] of [
    ['Capsule setup found an independently edited file: ~/.claude/commands/cap.md','SETUP_FILE_CONFLICT','Back up or remove'],
    ['Setup directory is a symlink or file: ~/.codex/skills','SETUP_DIR_INVALID','real directory'],
    ['SQLITE_BUSY: database is locked','SETUP_DB_LOCKED','cap setup'],
    ['EACCES: permission denied, mkdir \'/usr/local/lib/node_modules\'','PERMISSION_DENIED','NPM_CONFIG_PREFIX'],
  ] as const){
    const hint=setupError(detail);
    expect(hint?.code).toBe(code);
    expect(hint?.next).toContain(action);
    expect(errorText(detail)).toBe('✗ '+hint!.message+'\n→ '+hint!.next);
  }
  const report={
    runtime:{name:'bun',version:'1.4.5'},
    integrations:{launcherPath:true,piExtension:false,dshDesktopPlugin:false,dshWebPlugin:false,dshProfile:'desktop',dshPlugin:false,codexSkill:true,claudeSkill:true,antigravitySkill:false},
    codecs:{sqlite:'node',zstd:'node'},
    platform:{os:'linux',arch:'x64'},
    harnesses:[
      {name:'pi',installed:true,compatibility:'verified',version:'1.5.2'},
      {name:'dsh',installed:true,compatibility:'verified',version:'0.3.0'},
      {name:'codex',installed:true,compatibility:'verified',version:'0.1.0'},
      {name:'claude',installed:true,compatibility:'verified',version:'2.0.0'},
      {name:'antigravity',installed:false,compatibility:'unavailable'},
    ],
    store:{valid:true,objects:0,unreferenced:0,refs:{},temporaryRefs:[],locks:[],errors:[]},
    sandbox:{runtimeInstalled:false,tools:{},dependenciesDetected:false,boundaryTested:false},
  } as unknown as ReturnType<typeof doctor>;
  const doc=doctorText(report,{columns:100});
  expect(doc).toContain('cap setup --dsh-desktop');
  expect(doc).toContain('cap setup --dsh-profile web');
  expect(doc).toContain('cap setup --pi');
});

test('interactive save prompts for tag/name when omitted and guards existing names with keep/overwrite/cancel',()=>{
  const f=fixture();
  // 1. Omitted -t: pressing Enter uses auto-generated default name
  const auto=f.tty(['save','-i'],[
    ['Select sessions','\t\r'],['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],['Workspace paths','\r'],
    ['Image name / tag','\r'],
  ]);
  expect(auto.status,auto.text).toBe(0);
  expect(auto.text).toContain('✓ Saved project-');
  expect(listStoredImages(f.store).some(item=>/^project-\d{4}-\d{4}$/.test(item.name))).toBe(true);

  // 2. Omitted -t: typing custom tag saves under that custom name
  const custom=f.tty(['save','-i'],[
    ['Select sessions','\t\r'],['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],['Workspace paths','\r'],
    ['Image name / tag','named-run\r'],
  ]);
  expect(custom.status,custom.text).toBe(0);
  const original=f.store.readRef('named-run');
  expect(original).toBeTruthy();

  // 3. Conflict: default (Enter) saves as suffixed name and preserves existing
  const suffixed=f.tty(['save','-i'],[
    ['Select sessions','\t\r'],['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],['Workspace paths','\r'],
    ['Image name / tag','named-run\r'],['Save as "named-run-2"','\r'],
  ]);
  expect(suffixed.status,suffixed.text).toBe(0);
  expect(suffixed.text).toContain('! Warning: image "named-run" already exists');
  expect(suffixed.text).toContain('named-run-2');
  expect(suffixed.text).toContain('Renamed');
  expect(f.store.readRef('named-run')).toBe(original);
  expect(f.store.readRef('named-run-2')).toBeTruthy();

  // 4. Conflict via -t: Cancel (3rd option) aborts with exit 130 without touching store
  const cancelled=f.tty(['save','1','-t','named-run'],[['Cancel','\x1b[B\x1b[B\r']]);
  expect(cancelled.status,cancelled.text).toBe(130);
  expect(f.store.readRef('named-run')).toBe(original);

  // 5. Conflict via -t: Overwrite (2nd option) updates the existing ref
  writeFileSync(join(f.project,'notes.txt'),'updated note');
  const overwritten=f.tty(['save','1','-t','named-run','-w','all'],[['Overwrite "named-run"','\x1b[B\r']]);
  expect(overwritten.status,overwritten.text).toBe(0);
  expect(f.store.readRef('named-run')).not.toBe(original);
},25000);

test('multi-harness save -i and sessions -i support interactive harness filtering and @harness search',()=>{
  const f=fixture();
  const claudeId=randomUUID(),u1=randomUUID(),a1=randomUUID(),reqId=randomUUID();
  const claudePool=join(f.root,'home','.claude','projects',claudeProjectDirectory(f.project));
  mkdirSync(claudePool,{recursive:true});
  const ts=new Date(Date.now()-1000).toISOString();
  const hash=(v:unknown)=>createHash('sha256').update(canonical(v as never)).digest('hex');
  const userMsg={role:'user',content:[{type:'text',text:'Claude release checklist'}]};
  const shape={system:[],tools:[]},params={model:'fixture',max_tokens:100};
  writeFileSync(join(claudePool,claudeId+'.jsonl'),[
    {type:'user',uuid:u1,parentUuid:null,sessionId:claudeId,cwd:f.project,version:'2.1.332',timestamp:ts,isSidechain:false,message:userMsg},
    {type:'api-request-shape',sessionId:claudeId,shape,shapeHash:hash(shape)},
    {type:'api-request-blob',sessionId:claudeId,message:userMsg,hash:hash(userMsg)},
    {type:'api-request',sessionId:claudeId,id:reqId,shapeHash:hash(shape),params,keep:0,tail:[hash(userMsg)],cacheControl:[],
      requestDigest:hash({...params,...shape,messages:[userMsg]})},
    {type:'assistant',uuid:a1,parentUuid:u1,sessionId:claudeId,cwd:f.project,version:'2.1.332',timestamp:ts,isSidechain:false,
      requestRef:reqId,apiBlockIndex:0,message:{id:'m1',role:'assistant',stop_reason:'end_turn',content:[{type:'text',text:'Checked release checklist'}]}},
  ].map(row=>JSON.stringify(row)).join('\n')+'\n');

  // Filter harness narrows to Codex (3rd option: All, Claude Code, Codex) in save -i
  const picked=f.tty(['save','-t','codex-only','-i'],[
    ['Filter harness','\x1b[B\x1b[B\r'],
    ['Select sessions','\t\r'],
    ['Chat depth','\r'],['Workspace mode','\r'],['Skills and rules','\r'],['Personal paths','\r'],
    ['Workspace paths','\r'],
  ]);
  expect(picked.status,picked.text).toBe(0);
  expect(picked.text).toContain('used · Codex');
  expect(f.store.readRef('codex-only')).toBeTruthy();

  // sessions -i keeps All, filters via @claude, selects and prints cap save tip
  const browsed=f.tty(['sessions','-i'],[
    ['Filter harness','\r'],
    ['Select sessions','@claude\t\r'],
  ]);
  expect(browsed.status,browsed.text).toBe(0);
  expect(browsed.text).toContain('Claude release checklist');
  expect(browsed.text).toContain('→ cap save 1 -t <name>');
},20000);

test('new local saves and clean shares need no confirmation, including image derivation',()=>{
  const f=fixture();
  for(const args of [
    ['save','-t','backup'],
    ['save','--share','-t','lesson','-o','lesson.capsule'],
    ['save','--from','backup','--share','-t','second'],
  ]){
    const run=f.tty(args);
    expect(run.status,run.text).toBe(0);
    expect(run.text).not.toContain(prompt);
    if(args.includes('--share'))expect(run.text).toContain('No matches');
  }
  expect(f.tty(['audit','lesson.capsule']).status).toBe(0);
  const original=f.store.readRef('backup');
  const renamed=f.tty(['save','--from','second','-t','backup'],[['Save as "backup-2"','\r']]);
  expect(renamed.status,renamed.text).toBe(0);
  expect(f.store.readRef('backup')).toBe(original);
  expect(f.store.readRef('backup-2')).toBeTruthy();
},18000);

test('privacy and collision are one decision with a safe default, including collections and --from',()=>{
  const f=fixture(),archive=join(f.root,'review.capsule');
  const sample='git@internal.example:lab/draft.git';
  const text=readFileSync(f.file,'utf8').replaceAll('Review the evidence',sample+' file://lab/private');
  writeFileSync(f.file,text);
  const args=['save','--share','-p','remap','-t','demo','-o',archive];
  for(const [answer,term] of [['\r','xterm'],['maybe\r','xterm'],['\r','dumb'],['n\r','dumb']]){
    const run=f.tty(args,[['Save locally anyway?',answer]],{TERM:term});
    expect(run.status,run.text).toBe(130);
    expect(run.text).toContain('Git remote addresses');
    expect(run.text).toContain('host addresses');
    expect(run.text).not.toContain('internal.example');
    expect(f.store.readRef('demo')).toBeNull();
    expect(existsSync(archive)).toBe(false);
    expect(existsSync(join(f.store.root,'objects'))).toBe(false);
  }
  const changed=f.tty(args,[['Save locally anyway?','y\r',f.file]]);
  expect(changed.status,changed.text).toBe(1);
  expect(changed.text).toContain('Session changed');
  expect(f.store.readRef('demo')).toBeNull();
  writeFileSync(f.file,text);
  const accepted=f.tty(args,[['Save locally anyway?','y\r']]);
  expect(accepted.status,accepted.text).toBe(0);
  expect(accepted.text).toContain('→ cap audit demo');
  expect(existsSync(archive)).toBe(true);
  const original=f.store.resolve('demo');
  const derived=['save','--from','demo','--share','-p','remap','-t','demo'];
  const cancel=f.tty(derived,[['Overwrite "demo"','\r']]);
  expect(cancel.status,cancel.text).toBe(130);
  expect(cancel.text).toContain('Git remote addresses');
  expect(cancel.text).not.toContain('Save locally anyway?');
  const renamed=f.tty(derived,[['or cancel','s\r']],{TERM:'dumb'});
  expect(renamed.status,renamed.text).toBe(0);
  expect(f.store.readRef('demo-2')).toBeTruthy();
  expect(f.store.readRef('demo')).toBe(original);
  writeFileSync(join(dirname(f.file),'rollout-second.jsonl'),text.replace(/1edcb87b-[0-9a-f-]+/g,randomUUID()));
  const multi=f.tty(['save','--recent','2','--share','-t','set'],[['Save locally anyway?','y\r']]);
  expect(multi.status,multi.text).toBe(0);
  expect(f.store.collection(f.store.resolve('set'))?.members).toHaveLength(2);
  for(const flag of ['--json','CI']){
    const run=f.tty(['save','--share','-p','remap','-t','script',...flag==='CI'?[]:[flag]],[],flag==='CI'?{CI:'1'}:{});
    expect(run.status,run.text).toBe(0);
    expect(JSON.parse(run.raw).shareReview).toMatchObject({passed:false,counts:{'git-remote':expect.any(Number)}});
    expect(run.raw).not.toContain('internal.example');
  }
},30000);

test('automatic masking precedes the final audit, without changing the private backup or including it in the share',()=>{
  const f=fixture();
  const terms=['git@internal.example:team/topic.git','https://internal.example/topic.git',
    join(String.fromCharCode(47),'Users','fixture','draft'),'a10bc234de'.repeat(4),'fedcba9876543210'.repeat(4)];
  const log=readFileSync(f.file,'utf8').replaceAll('Review the evidence',terms.join(' '));
  writeFileSync(f.file,log);
  const run=f.tty(['save','--share','-t','example','-o','lesson.capsule']);
  expect(run.status,run.text).toBe(0);
  expect(run.text).toContain('Masked');
  expect(run.text).toContain('No matches');
  expect(f.tty(['audit','lesson.capsule']).status).toBe(0);
  expect(f.tty(['save','-t','backup']).status).toBe(0);
  expect(f.tty(['save','--from','backup','--share','-t','lesson']).status).toBe(0);
  const graph=(name:string)=>[...f.store.reachable(f.store.resolve(name))].map(id=>f.store.get(id).toString()).join(' ');
  const privateText=graph('backup');
  for(const term of terms)expect(privateText).toContain(term);
  for(const name of ['example','lesson']){
    const shared=graph(name);
    for(const term of terms)expect(shared).not.toContain(term);
    expect(shared).toContain('[repository]');
    expect(shared).toContain('[identifier]');
    expect(shared).toContain('[home]');
  }
  expect(readFileSync(f.file,'utf8')).toBe(log);
});

test('a dirty project gets a usable inspection command and clean checkout guidance',()=>{
  const f=fixture();
  const git=(...args:string[])=>expect(spawnSync('git',args,{cwd:f.project}).status).toBe(0);
  git('init','-q');
  git('add','.');
  git('-c','user.name=Example','-c','user.email=example@example.invalid','commit','-qm','fixture');
  writeFileSync(join(f.project,'notes.txt'),'pending revision');
  const saved=f.tty(['save','-t','backup']);
  expect(saved.status,saved.text).toBe(0);
  expect(saved.text).toContain('clean checkout');
  expect(saved.text).toContain('→ cap inspect backup');
  expect(saved.text).not.toContain('→ cap load');
  expect(f.tty(['inspect','backup']).status).toBe(0);
  const shared=f.tty(['save','--share','-t','copy']);
  expect(shared.text).toContain('→ cap load copy --here');
  const loaded=f.tty(['load','copy','--here','--to','pi']);
  expect(loaded.status,loaded.text).toBe(0);
  expect(readFileSync(join(f.project,'notes.txt'),'utf8')).toBe('pending revision');
});
